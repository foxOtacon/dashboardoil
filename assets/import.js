(() => {
  'use strict';

  const { $, escapeHtml, formatNumber, formatBaht, formatThaiDate, debounce, clearFuelCache } = window.FuelApp;

  const FILE_HINT_TEXT = 'รองรับไฟล์ .xls, .xlsx, .csv ขนาดไม่เกิน 15 MB (ต้องมีอย่างน้อยคอลัมน์ "วันที่ทำรายการ" และ "ทะเบียนรถ")';
  const MAX_FILE_BYTES = 15 * 1024 * 1024;

  const state = {
    mode: 'file', // 'file' | 'paste'
    file: null,
    workbook: null,
    selectedSheet: '',
    convertedCsv: null,
    pastedText: '',
    preview: null,
    pvFilter: 'all', // 'all' | 'new' | 'dup'
    pvSearch: '',
    pvRenderLimit: 200,
    busy: false,
  };

  function pad2(n) {
    return String(Math.floor(Math.abs(Number(n) || 0))).padStart(2, '0');
  }

  function isExcelFile(file) {
    if (!file) return false;
    const name = String(file.name || '').toLowerCase();
    if (/\.(xls|xlsx|xlsm|xlsb)$/.test(name)) return true;
    const type = String(file.type || '').toLowerCase();
    return type.includes('excel') || type.includes('spreadsheetml') || type === 'application/vnd.ms-excel';
  }

  function ensureSheetJsLoaded() {
    if (window.XLSX && typeof window.XLSX.read === 'function') {
      return Promise.resolve(window.XLSX);
    }
    return new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-sheetjs-fallback="1"]');
      if (existing) {
        existing.addEventListener('load', () => resolve(window.XLSX));
        existing.addEventListener('error', () => reject(new Error('ไม่สามารถโหลดตัวอ่านไฟล์ Excel (SheetJS) ได้')));
        return;
      }
      const s = document.createElement('script');
      s.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
      s.dataset.sheetjsFallback = '1';
      s.onload = () => {
        if (window.XLSX && typeof window.XLSX.read === 'function') {
          resolve(window.XLSX);
        } else {
          reject(new Error('โหลดตัวอ่านไฟล์ Excel ไม่สำเร็จ'));
        }
      };
      s.onerror = () => reject(new Error('ไม่สามารถโหลดตัวอ่านไฟล์ Excel ได้ กรุณาตรวจสอบการเชื่อมต่ออินเทอร์เน็ตหรือแปลงเป็น CSV'));
      document.head.appendChild(s);
    });
  }

  function decodeBytesWithThaiFallback(uint8) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(uint8);
    } catch (_) {
      try {
        return new TextDecoder('windows-874').decode(uint8);
      } catch (__) {
        return new TextDecoder('utf-8').decode(uint8);
      }
    }
  }

  function formatExcelCell(cell, XLSX) {
    if (!cell) return '';

    if (cell.t === 'd' && cell.v instanceof Date && !Number.isNaN(cell.v.getTime())) {
      const y = cell.v.getFullYear();
      const m = cell.v.getMonth() + 1;
      const d = cell.v.getDate();
      const H = cell.v.getHours();
      const M = cell.v.getMinutes();
      const S = cell.v.getSeconds();
      if (y <= 1900) {
        return `${pad2(H)}:${pad2(M)}:${pad2(S)}`;
      }
      if (H || M || S) {
        return `${y}-${pad2(m)}-${pad2(d)} ${pad2(H)}:${pad2(M)}:${pad2(S)}`;
      }
      return `${y}-${pad2(m)}-${pad2(d)}`;
    }

    if (cell.t === 'n' && typeof cell.v === 'number') {
      const fmt = typeof cell.z === 'string' ? cell.z : '';
      const isDateFmt = fmt !== '' && XLSX?.SSF?.is_date?.(fmt);
      if (isDateFmt && XLSX?.SSF?.parse_date_code) {
        const dc = XLSX.SSF.parse_date_code(cell.v);
        if (dc) {
          if (cell.v >= 0 && cell.v < 1) {
            return `${pad2(dc.H)}:${pad2(dc.M)}:${pad2(dc.S)}`;
          }
          if (dc.y >= 1901 && dc.y <= 2650) {
            const datePart = `${dc.y}-${pad2(dc.m)}-${pad2(dc.d)}`;
            if (dc.H || dc.M || dc.S) {
              return `${datePart} ${pad2(dc.H)}:${pad2(dc.M)}:${pad2(dc.S)}`;
            }
            return datePart;
          }
        }
      }

      if (typeof cell.w === 'string') {
        const wTrim = cell.w.trim();
        if (wTrim !== '' && !/[eE][+-]?\d+/.test(wTrim)) {
          return wTrim;
        }
      }
      return String(cell.v);
    }

    if (cell.t === 's') {
      return String(cell.v ?? '');
    }

    if (typeof cell.w === 'string' && cell.w !== '') {
      return cell.w;
    }

    if (cell.v === null || cell.v === undefined) return '';
    return String(cell.v);
  }

  function escapeCsvField(val) {
    const str = String(val ?? '').replace(/\t+/g, ' ');
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function worksheetToCleanCsv(ws, XLSX) {
    if (!ws || !ws['!ref']) return '';
    const range = XLSX.utils.decode_range(ws['!ref']);
    const lines = [];

    for (let r = range.s.r; r <= range.e.r; r++) {
      const rowCells = [];
      let hasNonEmpty = false;
      for (let c = range.s.c; c <= range.e.c; c++) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const txt = formatExcelCell(ws[addr], XLSX);
        if (txt.trim() !== '') hasNonEmpty = true;
        rowCells.push(escapeCsvField(txt));
      }
      if (hasNonEmpty) {
        lines.push(rowCells.join(','));
      }
    }
    return lines.join('\r\n');
  }

  function scoreWorksheetForFleetCard(ws, XLSX) {
    if (!ws || !ws['!ref']) return 0;
    const range = XLSX.utils.decode_range(ws['!ref']);
    const maxRow = Math.min(range.e.r, range.s.r + 25);
    const maxCol = Math.min(range.e.c, range.s.c + 40);
    let score = 0;
    const keywords = [
      'วันที่ทำรายการ', 'transaction date', 'ทะเบียนรถ', 'license plate',
      'จำนวนลิตร', 'liter', 'litre', 'fleet card', 'หมายเลขบัตร', 'odometer', 'เลขกิโลเมตร',
    ];
    for (let r = range.s.r; r <= maxRow; r++) {
      let rowText = '';
      for (let c = range.s.c; c <= maxCol; c++) {
        const cell = ws[XLSX.utils.encode_cell({ r, c })];
        if (cell) rowText += ' ' + formatExcelCell(cell, XLSX).toLowerCase();
      }
      keywords.forEach((kw) => {
        if (rowText.includes(kw)) score++;
      });
    }
    return score;
  }

  async function parseExcelWorkbook(file) {
    const XLSX = await ensureSheetJsLoaded();
    const buf = await file.arrayBuffer();
    const uint8 = new Uint8Array(buf);

    const isOle2Xls = uint8.length >= 4 && uint8[0] === 0xD0 && uint8[1] === 0xCF && uint8[2] === 0x11 && uint8[3] === 0xE0;
    const isZipXlsx = uint8.length >= 4 && uint8[0] === 0x50 && uint8[1] === 0x4B && uint8[2] === 0x03 && uint8[3] === 0x04;

    if (isOle2Xls || isZipXlsx) {
      const wb = XLSX.read(uint8, {
        type: 'array',
        raw: false,
        codepage: 874,
        cellNF: true,
        cellText: true,
      });
      return { kind: 'workbook', workbook: wb, XLSX };
    }

    // ไฟล์ .xls จากระบบธนาคาร/พอร์ทัล มักเป็นตาราง HTML หรือ XML หรือข้อความคั่นด้วย Tab/Comma ที่เข้ารหัส Windows-874 หรือ UTF-8
    const text = decodeBytesWithThaiFallback(uint8);
    const head = text.slice(0, 4096);
    if (/<(html|table|!doctype)/i.test(head)) {
      // ใช้ raw: true สำหรับตาราง HTML เพื่อคงรูปแบบวันที่ DD/MM/YYYY และเลขศูนย์นำหน้าของเลขบัตร/สาขา
      const wb = XLSX.read(text, {
        type: 'string',
        raw: true,
        cellNF: true,
        cellText: true,
      });
      return { kind: 'workbook', workbook: wb, XLSX };
    }
    if (/<(workbook|\?xml)/i.test(head)) {
      const wb = XLSX.read(text, {
        type: 'string',
        raw: false,
        cellNF: true,
        cellText: true,
      });
      return { kind: 'workbook', workbook: wb, XLSX };
    }

    return { kind: 'csv', csvText: text, XLSX };
  }

  function hideSheetSelector() {
    $('sheetSelectBar')?.classList.add('hidden');
    if ($('excelSheetSelect')) $('excelSheetSelect').innerHTML = '';
  }

  function renderSheetSelector(sheetNames, activeSheet) {
    const bar = $('sheetSelectBar');
    const sel = $('excelSheetSelect');
    if (!bar || !sel) return;
    if (!sheetNames || sheetNames.length <= 1) {
      hideSheetSelector();
      return;
    }
    sel.innerHTML = sheetNames.map((name) => `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`).join('');
    sel.value = activeSheet;
    bar.classList.remove('hidden');
  }

  function setLoading(isLoading) {
    state.busy = isLoading;
    $('loadingBar')?.classList.toggle('show', isLoading);
    const btn = $('confirmImportBtn');
    if (btn) btn.disabled = isLoading;
    const pvBtn = $('previewPasteBtn');
    if (pvBtn) pvBtn.disabled = isLoading;
  }

  function showError(msg) {
    const el = $('errorBanner');
    if (!el) return;
    if (!msg) {
      el.classList.remove('show');
      return;
    }
    $('errorText').textContent = msg;
    el.classList.add('show');
  }

  function hideSuccess() {
    $('importSuccessBanner')?.classList.add('hidden');
  }

  function buildPayload(action) {
    const fd = new FormData();
    fd.append('action', action);
    if (state.mode === 'paste') {
      fd.append('pasted_text', state.pastedText);
    } else if (state.convertedCsv !== null) {
      const baseName = (state.file?.name || 'import').replace(/\.[^.]+$/, '');
      const csvBlob = new Blob([state.convertedCsv], { type: 'text/csv;charset=utf-8' });
      fd.append('csv_file', csvBlob, `${baseName}.csv`);
    } else if (state.file) {
      fd.append('csv_file', state.file);
    }
    return fd;
  }

  async function runPreview() {
    hideSuccess();
    showError('');
    setLoading(true);

    try {
      const fd = buildPayload('preview');
      const res = await fetch('api/import_fleet_card.php?action=preview', {
        method: 'POST',
        body: fd,
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }

      state.preview = json;
      renderPreview(json);
    } catch (err) {
      $('previewSection').classList.add('hidden');
      showError(`ไม่สามารถอ่านข้อมูลได้: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }

  async function previewFile(file) {
    if (!file) return;
    hideSuccess();
    showError('');

    if (file.size > MAX_FILE_BYTES) {
      showError('ไฟล์มีขนาดใหญ่เกิน 15 MB กรุณาแบ่งไฟล์ก่อนนำเข้า');
      return;
    }

    state.mode = 'file';
    state.file = file;
    state.workbook = null;
    state.selectedSheet = '';
    state.convertedCsv = null;
    hideSheetSelector();

    $('selectedFileLabel').textContent = `ไฟล์ที่เลือก: ${file.name} (${formatNumber(file.size / 1024, 1)} KB)`;

    if (isExcelFile(file)) {
      setLoading(true);
      try {
        const parsed = await parseExcelWorkbook(file);
        if (parsed.kind === 'csv') {
          state.convertedCsv = parsed.csvText;
        } else {
          const wb = parsed.workbook;
          const sheetNames = wb.SheetNames || [];
          if (sheetNames.length === 0) {
            throw new Error('ไม่พบชีตข้อมูลในไฟล์ Excel');
          }
          let bestSheet = sheetNames[0];
          if (sheetNames.length > 1) {
            let bestScore = -1;
            sheetNames.forEach((sn) => {
              const sc = scoreWorksheetForFleetCard(wb.Sheets[sn], parsed.XLSX);
              if (sc > bestScore) {
                bestScore = sc;
                bestSheet = sn;
              }
            });
          }
          state.workbook = wb;
          state.selectedSheet = bestSheet;
          renderSheetSelector(sheetNames, bestSheet);
          state.convertedCsv = worksheetToCleanCsv(wb.Sheets[bestSheet], parsed.XLSX);
          if (!state.convertedCsv.trim()) {
            throw new Error(`ชีต "${bestSheet}" ไม่มีข้อมูล`);
          }
          $('selectedFileLabel').textContent = `ไฟล์ที่เลือก: ${file.name} (${formatNumber(file.size / 1024, 1)} KB) · ชีต: ${bestSheet}`;
        }
      } catch (err) {
        setLoading(false);
        $('previewSection').classList.add('hidden');
        showError(`ไม่สามารถอ่านไฟล์ Excel ได้: ${err.message}`);
        return;
      }
      setLoading(false);
    }

    runPreview();
  }

  function previewPasted() {
    const text = ($('excelPasteArea')?.value || '').trim();
    if (!text) {
      showError('กรุณาวางข้อมูลที่คัดลอกจาก Excel ก่อนกดตรวจสอบข้อมูล');
      return;
    }
    state.mode = 'paste';
    state.pastedText = text;
    runPreview();
  }

  function renderPreview(data) {
    const s = data.summary;
    $('previewSection').classList.remove('hidden');

    $('pvTotalParsed').textContent = `${formatNumber(s.total_parsed)} แถว`;
    $('pvDateRange').textContent = s.min_date
      ? `${formatThaiDate(s.min_date)} – ${formatThaiDate(s.max_date)}`
      : '-';
    $('pvNewRows').textContent = `${formatNumber(s.new_rows)} แถว`;
    $('pvTotalAmount').textContent = `ยอดรวมในไฟล์ ${formatBaht(s.total_amount, 2)} · ${formatNumber(s.total_liters, 1)} ลิตร`;
    $('pvDupRows').textContent = `${formatNumber(s.duplicate_rows)} แถว`;
    $('pvInvalidRows').textContent = `${formatNumber(s.invalid_rows)} แถว`;
    $('pvMatchedCols').textContent = `จับคู่คอลัมน์ได้ ${formatNumber(data.columns.matched.length)} คอลัมน์`;

    const unmatched = data.columns.unmatched || [];
    const unmatchedEl = $('unmatchedColsWarn');
    if (unmatched.length > 0) {
      unmatchedEl.textContent = `คอลัมน์ที่ไม่ได้ถูกนำเข้า (${unmatched.length} คอลัมน์): ${unmatched.join(', ')}`;
      unmatchedEl.classList.remove('hidden');
    } else {
      unmatchedEl.classList.add('hidden');
    }

    const inv = data.invalid_sample || [];
    const invEl = $('invalidSampleWarn');
    if (inv.length > 0) {
      invEl.textContent = `พบแถวที่ไม่สมบูรณ์: ` + inv.slice(0, 5).map((x) => `บรรทัด ${x.line} (${x.reason})`).join(' · ');
      invEl.classList.remove('hidden');
    } else {
      invEl.classList.add('hidden');
    }

    updateConfirmButtonLabel();

    $('pvTabAllCnt').textContent = formatNumber(data.preview_rows?.length || 0);
    $('pvTabNewCnt').textContent = formatNumber((data.preview_rows || []).filter((r) => !r.is_duplicate).length);
    $('pvTabDupCnt').textContent = formatNumber(data.duplicate_rows_list?.length || 0);

    // ถ้ามีรายการซ้ำทั้งหมด ให้เปิดดูได้ทันที (ยังคง default ที่ 'all' หรือสลับเป็น 'dup' เมื่อกดการ์ด/แท็บ)
    state.pvFilter = s.duplicate_rows > 0 && s.new_rows === 0 ? 'dup' : 'all';
    document.querySelectorAll('.pv-filter-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.filter === state.pvFilter);
    });
    renderPreviewTable();
  }

  function renderPreviewTable() {
    if (!state.preview) return;
    const data = state.preview;
    let sourceRows = [];

    if (state.pvFilter === 'dup') {
      // แสดงข้อมูลซ้ำครบทุกแถวไม่จำกัดจำนวน
      sourceRows = data.duplicate_rows_list || [];
    } else if (state.pvFilter === 'new') {
      sourceRows = (data.preview_rows || []).filter((r) => !r.is_duplicate);
    } else {
      sourceRows = data.preview_rows || [];
    }

    const q = (state.pvSearch || '').trim().toLowerCase();
    const rows = q
      ? sourceRows.filter((r) => `${r.row_no} ${r.txn_date} ${r.plate} ${r.station} ${r.tax_invoice} ${r.fuel_type}`.toLowerCase().includes(q))
      : sourceRows;

    const titleMap = {
      all: `รายการในไฟล์ (${formatNumber(rows.length)} แถว)`,
      new: `รายการใหม่พร้อมนำเข้า (${formatNumber(rows.length)} แถว)`,
      dup: `รายการซ้ำทั้งหมด (${formatNumber(rows.length)} แถว — แสดงครบทุกอัน)`,
    };
    if ($('previewTableTitle')) {
      $('previewTableTitle').textContent = titleMap[state.pvFilter] || 'ตรวจสอบรายการ';
    }

    const tbody = $('previewTableBody');
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" class="empty-state">ไม่พบรายการที่ตรงกับเงื่อนไข</td></tr>';
      return;
    }

    const visibleRows = rows.slice(0, state.pvRenderLimit);
    const hasMore = rows.length > visibleRows.length;

    tbody.innerHTML = visibleRows.map((r) => {
      let badgeHtml = '<span class="badge completed">ใหม่</span>';
      if (r.is_duplicate) {
        badgeHtml = r.dup_source === 'file'
          ? '<span class="badge danger">ซ้ำในไฟล์เดียวกัน</span>'
          : '<span class="badge warn">ซ้ำในฐานข้อมูล</span>';
      }
      return `
        <tr class="${r.is_duplicate ? 'bg-amber-50/40' : ''}">
          <td class="mono text-xs text-slate-400">#${formatNumber(r.row_no || 0)}</td>
          <td>${badgeHtml}</td>
          <td class="whitespace-nowrap">
            <div class="cell-primary">${formatThaiDate(r.txn_date)}</div>
            <div class="cell-sub mono">${escapeHtml(r.txn_time || '-')}</div>
          </td>
          <td class="cell-primary whitespace-nowrap">${escapeHtml(r.plate)}</td>
          <td>
            <div class="cell-primary truncate max-w-[220px]">${escapeHtml(r.station)}</div>
            <div class="cell-sub">${escapeHtml(r.fuel_type)}</div>
          </td>
          <td class="mono text-xs text-slate-600">${escapeHtml(r.tax_invoice || '-')}</td>
          <td class="text-right tabular-nums font-semibold">${formatBaht(r.amount, 2)}</td>
          <td class="text-right tabular-nums">${formatNumber(r.liters, 2)}</td>
          <td class="text-right tabular-nums">${r.odometer > 0 ? formatNumber(r.odometer) : '<span class="text-slate-400">0</span>'}</td>
        </tr>
      `;
    }).join('') + (hasMore ? `
      <tr>
        <td colspan="9" class="text-center py-3 bg-slate-50/80">
          <button type="button" id="pvLoadMoreBtn" class="px-4 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer">
            แสดงเพิ่มอีก 200 แถว (เหลืออีก ${formatNumber(rows.length - visibleRows.length)} แถว)
          </button>
        </td>
      </tr>
    ` : '');

    if (hasMore) {
      $('pvLoadMoreBtn')?.addEventListener('click', () => {
        state.pvRenderLimit += 200;
        renderPreviewTable();
      });
    }
  }

  function updateConfirmButtonLabel() {
    if (!state.preview) return;
    const s = state.preview.summary;
    const skipDup = $('skipDuplicatesChk').checked;
    const count = skipDup ? s.new_rows : s.total_parsed;
    $('confirmImportLabel').textContent = `ยืนยันนำเข้า ${formatNumber(count)} รายการ`;
    $('confirmImportBtn').disabled = state.busy || count === 0;
  }

  async function executeImport() {
    const hasSource = state.mode === 'paste' ? state.pastedText.trim() !== '' : !!state.file;
    if (!hasSource || state.busy) return;
    showError('');
    hideSuccess();
    setLoading(true);
    $('confirmImportLabel').textContent = 'กำลังนำเข้าข้อมูล...';

    try {
      const fd = buildPayload('import');
      fd.append('skip_duplicates', $('skipDuplicatesChk').checked ? 'true' : 'false');

      const res = await fetch('api/import_fleet_card.php?action=import', {
        method: 'POST',
        body: fd,
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }

      if (json.inserted > 0 && typeof clearFuelCache === 'function') {
        clearFuelCache();
      }

      $('importSuccessTitle').textContent = json.message || 'นำเข้าข้อมูลสำเร็จ';
      $('importSuccessDetail').textContent = `เพิ่มใหม่ ${formatNumber(json.inserted)} รายการ · ข้ามรายการซ้ำ ${formatNumber(json.skipped_duplicates)} รายการ · แถวไม่สมบูรณ์ ${formatNumber(json.skipped_invalid)} รายการ`;
      $('importSuccessBanner').classList.remove('hidden');
      $('previewSection').classList.add('hidden');
      $('csvFileInput').value = '';
      if ($('excelPasteArea')) $('excelPasteArea').value = '';
      if ($('pasteLineInfo')) $('pasteLineInfo').textContent = 'ยังไม่ได้วางข้อมูล';
      state.file = null;
      state.workbook = null;
      state.selectedSheet = '';
      state.convertedCsv = null;
      state.pastedText = '';
      state.preview = null;
      hideSheetSelector();
      $('selectedFileLabel').textContent = FILE_HINT_TEXT;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      showError(`นำเข้าข้อมูลไม่สำเร็จ: ${err.message}`);
      updateConfirmButtonLabel();
    } finally {
      setLoading(false);
    }
  }

  function updatePasteLineInfo() {
    const raw = $('excelPasteArea')?.value || '';
    const lines = raw.split(/\r?\n/).filter((l) => l.trim() !== '');
    const infoEl = $('pasteLineInfo');
    if (!infoEl) return;
    if (lines.length === 0) {
      infoEl.textContent = 'ยังไม่ได้วางข้อมูล';
    } else if (lines.length === 1) {
      infoEl.textContent = 'พบ 1 บรรทัด (หัวตาราง — กรุณาวางข้อมูลแถวรายการด้วย)';
    } else {
      infoEl.textContent = `วางแล้ว ${formatNumber(lines.length)} บรรทัด (หัวตาราง 1 + ข้อมูล ${formatNumber(lines.length - 1)} แถว)`;
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    // Sidebar toggle for mobile
    const sidebar = $('sidebar');
    const backdrop = $('sidebarBackdrop');
    $('menuToggle')?.addEventListener('click', () => {
      sidebar?.classList.toggle('open');
      backdrop?.classList.toggle('show');
    });
    backdrop?.addEventListener('click', () => {
      sidebar?.classList.remove('open');
      backdrop?.classList.remove('show');
    });

    if ($('dateRangeLabel')) $('dateRangeLabel').textContent = 'ตารางปลายทาง: ser_fleet_card';
    if ($('updatedAtLabel')) $('updatedAtLabel').textContent = 'รองรับไฟล์ .xls, .xlsx, .csv & ก็อปปี้วางจาก Excel';

    // Mode tabs (CSV File vs Copy-Paste from Excel)
    document.querySelectorAll('.import-mode-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mode = btn.dataset.mode;
        document.querySelectorAll('.import-mode-tab').forEach((b) => b.classList.toggle('active', b === btn));
        $('modeFileWrap').classList.toggle('hidden', state.mode !== 'file');
        $('modePasteWrap').classList.toggle('hidden', state.mode !== 'paste');
        $('previewSection').classList.add('hidden');
        showError('');
      });
    });

    const dropZone = $('dropZone');
    const fileInput = $('csvFileInput');

    dropZone.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (f) previewFile(f);
    });

    $('excelSheetSelect')?.addEventListener('change', async (e) => {
      const sheetName = e.target.value;
      if (!state.workbook || !sheetName || !state.workbook.Sheets?.[sheetName]) return;
      try {
        const XLSX = await ensureSheetJsLoaded();
        state.selectedSheet = sheetName;
        state.convertedCsv = worksheetToCleanCsv(state.workbook.Sheets[sheetName], XLSX);
        if (state.file) {
          $('selectedFileLabel').textContent = `ไฟล์ที่เลือก: ${state.file.name} (${formatNumber(state.file.size / 1024, 1)} KB) · ชีต: ${sheetName}`;
        }
        runPreview();
      } catch (err) {
        showError(`ไม่สามารถอ่านชีต "${sheetName}" ได้: ${err.message}`);
      }
    });

    dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropZone.classList.add('border-brand-600', 'bg-brand-50/40');
    });
    dropZone.addEventListener('dragleave', () => {
      dropZone.classList.remove('border-brand-600', 'bg-brand-50/40');
    });
    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('border-brand-600', 'bg-brand-50/40');
      const f = e.dataTransfer?.files?.[0];
      if (f) previewFile(f);
    });

    // Paste mode handlers
    const pasteArea = $('excelPasteArea');
    pasteArea?.addEventListener('input', updatePasteLineInfo);
    pasteArea?.addEventListener('paste', () => {
      // อัปเดตจำนวนบรรทัดและแสดง Preview อัตโนมัติหลังวางข้อมูลจาก Excel
      setTimeout(() => {
        updatePasteLineInfo();
        const lines = (pasteArea.value || '').split(/\r?\n/).filter((l) => l.trim() !== '');
        if (lines.length >= 2) {
          previewPasted();
        }
      }, 60);
    });

    $('previewPasteBtn')?.addEventListener('click', previewPasted);
    $('clearPasteBtn')?.addEventListener('click', () => {
      if (pasteArea) pasteArea.value = '';
      state.pastedText = '';
      state.preview = null;
      updatePasteLineInfo();
      $('previewSection').classList.add('hidden');
      showError('');
    });

    $('skipDuplicatesChk').addEventListener('change', updateConfirmButtonLabel);
    $('confirmImportBtn').addEventListener('click', executeImport);

    // Preview table filter tabs & search & duplicate card shortcut
    document.querySelectorAll('.pv-filter-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.pvFilter = btn.dataset.filter;
        state.pvRenderLimit = 200;
        document.querySelectorAll('.pv-filter-tab').forEach((b) => b.classList.toggle('active', b === btn));
        renderPreviewTable();
      });
    });
    const debouncedPvRender = debounce(() => renderPreviewTable(), 180);
    $('pvSearchInput')?.addEventListener('input', (e) => {
      state.pvSearch = e.target.value;
      state.pvRenderLimit = 200;
      debouncedPvRender();
    });
    $('pvDupCardBtn')?.addEventListener('click', () => {
      state.pvFilter = 'dup';
      document.querySelectorAll('.pv-filter-tab').forEach((b) => b.classList.toggle('active', b.dataset.filter === 'dup'));
      renderPreviewTable();
      $('previewTableCard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('resetImportBtn').addEventListener('click', () => {
      state.file = null;
      state.workbook = null;
      state.selectedSheet = '';
      state.convertedCsv = null;
      state.pastedText = '';
      state.preview = null;
      fileInput.value = '';
      if (pasteArea) pasteArea.value = '';
      hideSheetSelector();
      updatePasteLineInfo();
      $('previewSection').classList.add('hidden');
      $('selectedFileLabel').textContent = FILE_HINT_TEXT;
      showError('');
    });
  });
})();
