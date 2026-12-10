(() => {
  'use strict';

  const {
    $, state: sharedState, escapeHtml, formatNumber, formatBaht, formatThaiDate,
    debounce, clearFuelCache, openModal, closeModal, initShell,
  } = window.FuelApp;

  const state = {
    data: null,
    scanAll: false,
    tab: 'all', // 'all' | 'confirmed' | 'same_liters' | 'same_day_amount'
    search: '',
    selectedIds: new Set(),
    filteredGroups: [],
    rowIndex: new Map(), // id -> { row, group }
    busy: false,
  };

  let toastTimer = null;

  function showToast(message, type = 'success') {
    let el = $('fuelToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'fuelToast';
      el.className = 'fuel-toast';
      el.setAttribute('role', 'status');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    el.textContent = message;
    el.className = `fuel-toast ${type} show`;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('show');
    }, 3400);
  }

  function setLoading(isLoading) {
    state.busy = isLoading;
    $('loadingBar')?.classList.toggle('show', isLoading);
    document.querySelector('main')?.classList.toggle('is-loading', isLoading);
    const btn = $('refreshBtn');
    if (btn) {
      btn.classList.toggle('spinning', isLoading);
      btn.disabled = isLoading;
    }
  }

  function showError(msg) {
    const el = $('errorBanner');
    if (!el) return;
    if (!msg) {
      el.classList.remove('show');
      return;
    }
    const textEl = $('errorText');
    if (textEl) textEl.textContent = msg;
    el.classList.add('show');
  }

  function updateHeaderFromMeta(meta) {
    const periodText = meta.start_date && meta.end_date
      ? (meta.start_date === meta.end_date
          ? formatThaiDate(meta.start_date)
          : `${formatThaiDate(meta.start_date)} – ${formatThaiDate(meta.end_date)}`)
      : 'ทุกช่วงเวลา';
    if ($('dateRangeLabel')) {
      $('dateRangeLabel').textContent = `${meta.range_label} (${periodText})`;
    }
    if ($('updatedAtLabel')) {
      $('updatedAtLabel').textContent = `สแกน ${formatNumber(meta.total_rows_scanned)} รายการ · ${String(meta.updated_at || '').slice(11, 16)} น.`;
    }
    if ($('sidebarLatestData') && meta.latest_data_date) {
      $('sidebarLatestData').textContent = `ข้อมูลล่าสุด: ${formatThaiDate(meta.latest_data_date)}`;
    }
  }

  function buildScanQuery() {
    if (state.scanAll) {
      return 'range=all';
    }
    if (sharedState.range === 'custom' && sharedState.customStart) {
      const end = sharedState.customEnd || sharedState.customStart;
      return `range=custom&start=${encodeURIComponent(sharedState.customStart)}&end=${encodeURIComponent(end)}`;
    }
    if (sharedState.range === 'month' && sharedState.selectedMonth) {
      return `range=month&month=${encodeURIComponent(sharedState.selectedMonth)}`;
    }
    return `range=${encodeURIComponent(sharedState.range || 'latest_month')}`;
  }

  function syncScanAllButton() {
    const btn = $('dupScanAllToggleBtn');
    const lbl = $('dupScanAllLabel');
    if (!btn || !lbl) return;
    if (state.scanAll) {
      btn.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-brand-600 bg-brand-600 text-white text-xs font-semibold transition-colors cursor-pointer';
      lbl.textContent = 'กำลังสแกนทั้งฐานข้อมูล (คลิกเพื่อกลับช่วงเวลาที่เลือก)';
    } else {
      btn.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer';
      lbl.textContent = 'สแกนทั้งฐานข้อมูล (ทุกเดือน)';
    }
  }

  async function loadDuplicates() {
    showError('');
    setLoading(true);
    try {
      const qs = buildScanQuery();
      const res = await fetch(`api/duplicates.php?${qs}`, {
        headers: { Accept: 'application/json' },
      });
      const rawText = await res.text();
      let json = null;
      try {
        json = JSON.parse(rawText);
      } catch (_) {
        throw new Error(`HTTP ${res.status}: ${rawText.replace(/<[^>]+>/g, ' ').trim().slice(0, 220)}`);
      }
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }

      state.data = json;
      state.selectedIds.clear();
      state.rowIndex.clear();
      (json.groups || []).forEach((g) => {
        (g.rows || []).forEach((r) => {
          state.rowIndex.set(r.id, { row: r, group: g });
        });
      });

      updateHeaderFromMeta(json.meta);
      renderKpis(json);
      updateTabCounts(json.groups || []);
      renderGroups();
      updateSelectionUi();
    } catch (err) {
      showError(`ไม่สามารถตรวจสอบรายการซ้ำได้: ${err.message}`);
      $('dupGroupsContainer').innerHTML = '<div class="bg-white rounded-2xl border border-rose-200 p-8 text-center text-rose-600 text-sm">เกิดข้อผิดพลาดในการโหลดข้อมูล</div>';
    } finally {
      setLoading(false);
    }
  }

  function renderKpis(data) {
    const s = data.summary || {};
    const m = data.meta || {};
    $('dupKpiGroups').textContent = `${formatNumber(s.total_groups || 0)} กลุ่ม`;
    $('dupKpiScanned').textContent = `สแกนทั้งหมด ${formatNumber(m.total_rows_scanned || 0)} รายการ`;

    $('dupKpiRecRows').textContent = `${formatNumber(s.recommended_delete_rows || 0)} แถว`;
    $('dupKpiRecDetail').textContent = `ซ้ำแน่นอน ${formatNumber(s.exact_groups || 0)} · น่าสงสัยสูง ${formatNumber(s.suspect_groups || 0)} กลุ่ม`;

    $('dupKpiExcessAmt').textContent = formatBaht(s.excess_amount || 0, 0);
    $('dupKpiExcessLiters').textContent = `ปริมาณเกินมา ${formatNumber(s.excess_liters || 0, 2)} ลิตร`;

    $('dupKpiVehicles').textContent = `${formatNumber(s.affected_vehicles || 0)} คัน`;
    $('dupKpiSameDay').textContent = `วัน/ยอดเท่ากัน ${formatNumber(s.same_day_groups || 0)} กลุ่ม`;
  }

  function updateTabCounts(groups) {
    let confirmed = 0;
    let suspect = 0;
    let sameDay = 0;
    groups.forEach((g) => {
      if (g.match_type === 'exact' || g.match_type === 'same_invoice') confirmed++;
      else if (g.match_type === 'same_liters') suspect++;
      else if (g.match_type === 'same_day_amount') sameDay++;
    });
    $('dupTabAllCnt').textContent = formatNumber(groups.length);
    $('dupTabConfirmedCnt').textContent = formatNumber(confirmed);
    $('dupTabSuspectCnt').textContent = formatNumber(suspect);
    $('dupTabSameDayCnt').textContent = formatNumber(sameDay);
  }

  function matchTypeBadge(matchType, label) {
    if (matchType === 'exact') return `<span class="badge danger">${escapeHtml(label)}</span>`;
    if (matchType === 'same_invoice') return `<span class="badge danger">${escapeHtml(label)}</span>`;
    if (matchType === 'same_liters') return `<span class="badge warn">${escapeHtml(label)}</span>`;
    return `<span class="badge info">${escapeHtml(label)}</span>`;
  }

  function updateSelectionUi() {
    const count = state.selectedIds.size;
    let totalAmt = 0;
    state.selectedIds.forEach((id) => {
      const entry = state.rowIndex.get(id);
      if (entry) totalAmt += Number(entry.row.amount) || 0;
    });

    const delBtn = $('dupDeleteSelectedBtn');
    const delLbl = $('dupDeleteBtnLabel');
    const sqlBtn = $('dupCopySqlBtn');
    if (delBtn) delBtn.disabled = count === 0 || state.busy;
    if (sqlBtn) sqlBtn.disabled = count === 0;
    if (delLbl) {
      delLbl.textContent = count > 0
        ? `ลบที่เลือก (${formatNumber(count)} แถว · ${formatBaht(totalAmt, 0)})`
        : 'ลบที่เลือก (0)';
    }

    // อัปเดตคำเตือนกรณีเลือกครบทุกแถวในกลุ่มใดกลุ่มหนึ่ง
    document.querySelectorAll('[data-group-warn]').forEach((warnEl) => {
      const gKey = warnEl.dataset.groupWarn;
      const g = state.filteredGroups.find((item) => item.group_key === gKey);
      if (!g) return;
      const allSelected = g.rows.every((r) => state.selectedIds.has(r.id));
      warnEl.classList.toggle('hidden', !allSelected);
    });
  }

  function renderGroups() {
    const container = $('dupGroupsContainer');
    if (!state.data) return;

    const q = state.search.trim().toLowerCase();
    const groups = (state.data.groups || []).filter((g) => {
      if (state.tab === 'confirmed' && g.match_type !== 'exact' && g.match_type !== 'same_invoice') return false;
      if (state.tab === 'same_liters' && g.match_type !== 'same_liters') return false;
      if (state.tab === 'same_day_amount' && g.match_type !== 'same_day_amount') return false;
      if (q) {
        const hay = [
          g.plate, g.plate_key, g.txn_date, g.match_label,
          ...(g.rows || []).map((r) => `${r.id} ${r.plate} ${r.tax_invoice} ${r.station} ${r.fuel_type} ${r.card_no} ${r.txn_time}`),
        ].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    state.filteredGroups = groups;

    if (groups.length === 0) {
      const hasAnyAtAll = (state.data.groups || []).length > 0;
      container.innerHTML = hasAnyAtAll
        ? '<div class="bg-white rounded-2xl border border-slate-200/80 p-10 text-center text-slate-500 text-sm">ไม่พบกลุ่มรายการซ้ำที่ตรงกับตัวกรองหรือคำค้นหา</div>'
        : `
          <div class="bg-white rounded-2xl border border-emerald-200 p-10 text-center space-y-2">
            <div class="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 grid place-items-center mx-auto">
              <svg class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
            </div>
            <div class="text-base font-bold text-slate-900">ไม่พบรายการซ้ำในช่วงเวลานี้</div>
            <div class="text-xs text-slate-500">ตรวจสอบแล้วทั้งหมด ${formatNumber(state.data.meta?.total_rows_scanned || 0)} รายการในตาราง ser_fleet_card · หากต้องการเช็กย้อนหลังทั้งหมด ให้กดปุ่ม "สแกนทั้งฐานข้อมูล (ทุกเดือน)" ด้านบน</div>
          </div>
        `;
      return;
    }

    container.innerHTML = groups.map((g) => {
      const allSelected = g.rows.every((r) => state.selectedIds.has(r.id));
      const keepRow = g.rows.find((r) => r.recommended_keep) || g.rows[0];
      const rowsHtml = g.rows.map((r) => {
        const checked = state.selectedIds.has(r.id);
        const plateDiff = r.plate !== keepRow.plate;
        const roleBadge = r.recommended_keep
          ? '<span class="badge completed">เก็บไว้ (ต้นฉบับ)</span>'
          : r.recommended_delete
            ? '<span class="badge danger">แถวซ้ำ (แนะนำลบ)</span>'
            : '<span class="badge neutral">ตรวจสอบเอง</span>';
        const rowBg = checked
          ? 'bg-rose-50/70'
          : r.recommended_keep
            ? 'bg-emerald-50/25'
            : '';

        return `
          <tr class="${rowBg}">
            <td class="w-10 text-center">
              <input type="checkbox" class="dup-row-chk w-4 h-4 rounded border-slate-300 text-rose-600 focus:ring-rose-500 cursor-pointer" data-row-id="${r.id}" ${checked ? 'checked' : ''} aria-label="เลือกรายการ #${r.id}">
            </td>
            <td class="whitespace-nowrap">
              <div class="mono font-semibold text-slate-800">#${r.id}</div>
              <div class="mt-1">${roleBadge}</div>
            </td>
            <td class="whitespace-nowrap">
              <div class="cell-primary">${formatThaiDate(r.txn_date)}</div>
              <div class="cell-sub mono">${escapeHtml(r.txn_time || '-')}</div>
            </td>
            <td class="whitespace-nowrap">
              <div class="cell-primary ${plateDiff || r.plate.includes('_') ? 'text-amber-700 bg-amber-100/80 px-2 py-0.5 rounded-md inline-block' : ''}">${escapeHtml(r.plate)}</div>
              ${r.card_no ? `<div class="cell-sub mono">${escapeHtml(r.card_no)}</div>` : ''}
            </td>
            <td class="mono text-xs text-slate-700 whitespace-nowrap">${escapeHtml(r.tax_invoice || '-')}</td>
            <td>
              <div class="cell-primary truncate max-w-[220px]" title="${escapeHtml(r.station)}">${escapeHtml(r.station)}</div>
              <div class="cell-sub">${escapeHtml(r.fuel_type)}</div>
            </td>
            <td class="text-right tabular-nums font-bold text-slate-900 whitespace-nowrap">${formatBaht(r.amount, 2)}</td>
            <td class="text-right tabular-nums whitespace-nowrap">${formatNumber(r.liters, 2)}</td>
            <td class="text-right tabular-nums whitespace-nowrap">${r.odometer > 0 ? formatNumber(r.odometer) : '<span class="text-slate-400">0</span>'}</td>
            <td class="text-right whitespace-nowrap">
              <button type="button" class="dup-single-del-btn px-2.5 py-1 rounded-lg border border-rose-200 bg-white hover:bg-rose-600 hover:text-white hover:border-rose-600 text-rose-600 text-xs font-semibold transition-colors cursor-pointer" data-del-id="${r.id}">ลบ</button>
            </td>
          </tr>
        `;
      }).join('');

      return `
        <article class="bg-white rounded-2xl border ${g.match_type === 'exact' || g.match_type === 'same_invoice' ? 'border-rose-200/90' : g.match_type === 'same_liters' ? 'border-amber-200/90' : 'border-slate-200/80'} shadow-xs overflow-hidden">
          <div class="px-5 py-3.5 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap">
            <div class="flex items-center gap-2.5 flex-wrap">
              ${matchTypeBadge(g.match_type, g.match_label)}
              <span class="font-bold text-slate-900 text-sm">${escapeHtml(g.plate)}</span>
              <span class="text-xs text-slate-500">· ${formatThaiDate(g.txn_date)}</span>
              <span class="tag-chip">${formatNumber(g.row_count)} แถว (เกินมา ${formatNumber(g.extra_count)} แถว)</span>
            </div>
            <div class="text-xs sm:text-sm font-bold text-rose-600 tabular-nums">
              ยอดเกินมา +${formatBaht(g.excess_amount, 2)} <span class="text-slate-500 font-normal">(${formatNumber(g.excess_liters, 2)} ลิตร)</span>
            </div>
          </div>
          <div class="px-5 py-2 bg-white border-b border-slate-100 text-xs text-slate-500 flex items-center justify-between gap-2 flex-wrap">
            <span>สาเหตุ: ${escapeHtml(g.reason)}</span>
            <span data-group-warn="${escapeHtml(g.group_key)}" class="${allSelected ? '' : 'hidden'} text-amber-800 bg-amber-100 px-2.5 py-0.5 rounded-lg font-semibold">
              คำเตือน: คุณเลือกครบทุกแถวในกลุ่มนี้แล้ว (จะไม่เหลือแถวต้นฉบับ)
            </span>
          </div>
          <div class="overflow-x-auto">
            <table class="data-table">
              <thead>
                <tr>
                  <th class="w-10 text-center">เลือก</th>
                  <th>ID / สถานะ</th>
                  <th>วันเวลาทำรายการ</th>
                  <th>ทะเบียนรถ / บัตร</th>
                  <th>เลขใบกำกับภาษี</th>
                  <th>สถานีบริการ / น้ำมัน</th>
                  <th class="text-right">ยอดรวม VAT</th>
                  <th class="text-right">ลิตร</th>
                  <th class="text-right">เลขไมล์</th>
                  <th class="text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody>${rowsHtml}</tbody>
            </table>
          </div>
        </article>
      `;
    }).join('');
  }

  function buildDeleteSql(ids) {
    const sorted = [...ids].sort((a, b) => a - b);
    return `DELETE FROM \`ser_fleet_card\` WHERE \`id\` IN (${sorted.join(', ')});`;
  }

  function openDeleteConfirmModal(idsToDelete) {
    const uniqueIds = Array.from(new Set(idsToDelete.map(Number).filter((n) => n > 0))).sort((a, b) => a - b);
    if (uniqueIds.length === 0) return;

    let totalAmt = 0;
    let totalLiters = 0;
    const platesSet = new Set();
    const fullyDeletedGroups = [];

    const idSet = new Set(uniqueIds);
    (state.data?.groups || []).forEach((g) => {
      if (g.rows.every((r) => idSet.has(r.id))) {
        fullyDeletedGroups.push(`${g.plate} (${formatThaiDate(g.txn_date)})`);
      }
    });

    const previewItems = uniqueIds.slice(0, 12).map((id) => {
      const entry = state.rowIndex.get(id);
      if (!entry) return `<div class="py-1 text-xs mono">#${id}</div>`;
      const r = entry.row;
      totalAmt += Number(r.amount) || 0;
      totalLiters += Number(r.liters) || 0;
      platesSet.add(r.plate);
      return `
        <div class="flex items-center justify-between gap-2 py-1.5 border-b border-slate-100 last:border-0 text-xs">
          <div class="min-w-0">
            <span class="mono font-semibold text-slate-700">#${r.id}</span>
            <span class="font-semibold text-slate-900 ml-1">${escapeHtml(r.plate)}</span>
            <span class="text-slate-500 ml-1">${formatThaiDate(r.txn_date)} ${escapeHtml(r.txn_time || '')}</span>
          </div>
          <div class="shrink-0 font-semibold text-rose-600 tabular-nums">${formatBaht(r.amount, 2)} (${formatNumber(r.liters, 2)} ล.)</div>
        </div>
      `;
    }).join('');

    // คำนวณยอดรวมกรณีเลือกมากกว่า 12 แถว
    if (uniqueIds.length > 12) {
      totalAmt = 0;
      totalLiters = 0;
      platesSet.clear();
      uniqueIds.forEach((id) => {
        const entry = state.rowIndex.get(id);
        if (entry) {
          totalAmt += Number(entry.row.amount) || 0;
          totalLiters += Number(entry.row.liters) || 0;
          platesSet.add(entry.row.plate);
        }
      });
    }

    const sqlPreview = buildDeleteSql(uniqueIds);
    const sub = [
      `<span class="badge danger">ลบ ${formatNumber(uniqueIds.length)} รายการ</span>`,
      `<span class="tag-chip">${formatBaht(totalAmt, 2)} · ${formatNumber(totalLiters, 2)} ลิตร</span>`,
      `<span class="tag-chip">${formatNumber(platesSet.size)} คัน</span>`,
    ].join('');

    const body = `
      <div class="space-y-4">
        <p class="text-sm text-slate-700">ยืนยันการลบรายการซ้ำจำนวน <strong>${formatNumber(uniqueIds.length)} แถว</strong> ออกจากตาราง <span class="font-mono text-brand-700">ser_fleet_card</span> ถาวรหรือไม่? การลบนี้ไม่สามารถย้อนกลับได้</p>
        ${fullyDeletedGroups.length > 0 ? `
          <div class="rounded-xl bg-amber-50 border border-amber-300 px-4 py-3 text-xs text-amber-900">
            <strong>คำเตือนสำคัญ:</strong> คุณเลือกแถวครบทั้งหมดในกลุ่มต่อไปนี้ (จะไม่เหลือแถวต้นฉบับ): ${escapeHtml(fullyDeletedGroups.slice(0, 5).join(', '))}${fullyDeletedGroups.length > 5 ? ` และอีก ${fullyDeletedGroups.length - 5} กลุ่ม` : ''}
          </div>
        ` : ''}
        <div class="rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-1.5 max-h-48 overflow-y-auto">
          ${previewItems}
          ${uniqueIds.length > 12 ? `<div class="py-1.5 text-xs text-slate-500 text-center">และอีก ${formatNumber(uniqueIds.length - 12)} รายการ...</div>` : ''}
        </div>
        <div>
          <div class="text-xs font-medium text-slate-500 mb-1">คำสั่ง SQL อ้างอิง</div>
          <pre class="p-3 rounded-xl bg-slate-900 text-slate-100 text-[11px] font-mono overflow-x-auto whitespace-pre-wrap break-all">${escapeHtml(sqlPreview)}</pre>
        </div>
        <div class="flex items-center justify-end gap-2 pt-1">
          <button type="button" id="dupModalCancelBtn" class="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 cursor-pointer">ยกเลิก</button>
          <button type="button" id="dupModalConfirmDelBtn" class="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold shadow-xs cursor-pointer">ยืนยันลบ ${formatNumber(uniqueIds.length)} รายการ</button>
        </div>
      </div>
    `;

    openModal('ยืนยันการลบรายการซ้ำ', sub, body);
    $('dupModalCancelBtn')?.addEventListener('click', closeModal);
    $('dupModalConfirmDelBtn')?.addEventListener('click', async () => {
      const btn = $('dupModalConfirmDelBtn');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'กำลังลบข้อมูล...';
      }
      await executeDelete(uniqueIds);
    });
  }

  async function executeDelete(ids) {
    showError('');
    try {
      const res = await fetch('api/duplicates.php', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ action: 'delete', ids }),
      });
      const rawText = await res.text();
      let json = null;
      try {
        json = JSON.parse(rawText);
      } catch (_) {
        throw new Error(`HTTP ${res.status}: ${rawText.replace(/<[^>]+>/g, ' ').trim().slice(0, 200)}`);
      }
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }

      closeModal();
      clearFuelCache();

      $('dupSuccessTitle').textContent = json.message || `ลบรายการซ้ำสำเร็จ ${formatNumber(json.deleted_count)} รายการ`;
      $('dupSuccessDetail').textContent = json.failed_count > 0
        ? `ลบสำเร็จ ${formatNumber(json.deleted_count)} รายการ · ลบไม่สำเร็จ ${formatNumber(json.failed_count)} รายการ (${json.error_detail || ''})`
        : 'ล้างแคชรายงานเรียบร้อยแล้ว ยอดค่าน้ำมันและอัตราสิ้นเปลืองในทุกหน้าจะอัปเดตทันที';
      $('dupSuccessBanner')?.classList.remove('hidden');

      showToast(`ลบรายการซ้ำสำเร็จ ${formatNumber(json.deleted_count)} รายการ`, 'success');
      await loadDuplicates();
    } catch (err) {
      closeModal();
      showError(`ลบรายการไม่สำเร็จ: ${err.message} (สามารถกดปุ่ม "คัดลอก SQL ลบ" เพื่อรันใน phpMyAdmin แทนได้)`);
      showToast('ลบข้อมูลผ่าน API ไม่สำเร็จ', 'error');
    }
  }

  function exportCsv() {
    if (!state.filteredGroups.length) return;
    const headers = ['ประเภทความซ้ำ', 'สาเหตุ', 'ID', 'คำแนะนำ', 'วันที่ทำรายการ', 'เวลา', 'ทะเบียนรถ', 'หมายเลขบัตร', 'เลขที่ใบกำกับภาษี', 'สถานีบริการ', 'ประเภทน้ำมัน', 'ยอดรวมVAT', 'จำนวนลิตร', 'เลขกิโลเมตร'];
    const lines = [headers.join(',')];
    state.filteredGroups.forEach((g) => {
      g.rows.forEach((r) => {
        const rec = r.recommended_keep ? 'เก็บไว้(ต้นฉบับ)' : r.recommended_delete ? 'แนะนำลบ(ซ้ำ)' : 'ตรวจสอบเอง';
        const vals = [
          g.match_label, g.reason, r.id, rec, r.txn_date, r.txn_time, r.plate,
          `'${r.card_no || ''}`, `'${r.tax_invoice || ''}`, r.station, r.fuel_type,
          r.amount, r.liters, r.odometer,
        ].map((x) => `"${String(x).replace(/"/g, '""')}"`);
        lines.push(vals.join(','));
      });
    });
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const meta = state.data?.meta;
    a.download = `fuel_duplicates_${meta?.start_date || 'all'}_${meta?.end_date || 'all'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('dupScanAllToggleBtn')?.addEventListener('click', () => {
      state.scanAll = !state.scanAll;
      syncScanAllButton();
      loadDuplicates();
    });

    document.querySelectorAll('.dup-filter-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tab = btn.dataset.tab;
        document.querySelectorAll('.dup-filter-tab').forEach((b) => b.classList.toggle('active', b === btn));
        renderGroups();
        updateSelectionUi();
      });
    });

    const debouncedSearch = debounce(() => {
      renderGroups();
      updateSelectionUi();
    }, 180);
    $('dupSearchInput')?.addEventListener('input', (e) => {
      state.search = e.target.value;
      debouncedSearch();
    });

    $('dupGroupsContainer')?.addEventListener('change', (e) => {
      const chk = e.target.closest('.dup-row-chk');
      if (!chk) return;
      const id = Number(chk.dataset.rowId);
      if (chk.checked) state.selectedIds.add(id);
      else state.selectedIds.delete(id);
      const tr = chk.closest('tr');
      if (tr) tr.classList.toggle('bg-rose-50/70', chk.checked);
      updateSelectionUi();
    });

    $('dupGroupsContainer')?.addEventListener('click', (e) => {
      const delBtn = e.target.closest('.dup-single-del-btn');
      if (!delBtn) return;
      const id = Number(delBtn.dataset.delId);
      if (id > 0) openDeleteConfirmModal([id]);
    });

    $('dupSelectRecBtn')?.addEventListener('click', () => {
      let added = 0;
      state.filteredGroups.forEach((g) => {
        (g.rows || []).forEach((r) => {
          if (r.recommended_delete) {
            state.selectedIds.add(r.id);
            added++;
          }
        });
      });
      renderGroups();
      updateSelectionUi();
      if (added > 0) {
        showToast(`เลือกแถวซ้ำที่แนะนำแล้ว ${formatNumber(added)} รายการ (ไม่รวมแถวต้นฉบับ)`, 'success');
      } else {
        showToast('ไม่มีแถวซ้ำที่แนะนำให้ลบในมุมมองนี้', 'error');
      }
    });

    $('dupClearSelBtn')?.addEventListener('click', () => {
      state.selectedIds.clear();
      renderGroups();
      updateSelectionUi();
    });

    $('dupCopySqlBtn')?.addEventListener('click', async () => {
      if (state.selectedIds.size === 0) return;
      const sql = buildDeleteSql(Array.from(state.selectedIds));
      try {
        await navigator.clipboard.writeText(sql);
        showToast(`คัดลอกคำสั่ง SQL สำหรับลบ ${formatNumber(state.selectedIds.size)} รายการแล้ว`, 'success');
      } catch (_) {
        openModal('คำสั่ง SQL สำหรับลบรายการที่เลือก', '', `<pre class="p-3 rounded-xl bg-slate-900 text-slate-100 text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all">${escapeHtml(sql)}</pre>`);
      }
    });

    $('dupDeleteSelectedBtn')?.addEventListener('click', () => {
      if (state.selectedIds.size === 0) return;
      openDeleteConfirmModal(Array.from(state.selectedIds));
    });

    $('dupExportCsvBtn')?.addEventListener('click', exportCsv);

    // เมื่อผู้ใช้เปลี่ยนช่วงเวลาที่แถบด้านบน ให้ปิดโหมด scanAll และโหลดช่วงเวลานั้น
    const exitScanAll = () => {
      if (state.scanAll) {
        state.scanAll = false;
        syncScanAllButton();
      }
    };
    document.querySelectorAll('.range-btn, #applyMonthBtn, #prevMonthBtn, #nextMonthBtn, #applyCustomDateBtn').forEach((el) => {
      el.addEventListener('click', exitScanAll);
    });
    document.querySelectorAll('#monthPickerMonth, #monthPickerYear').forEach((el) => {
      el.addEventListener('change', exitScanAll);
    });

    initShell(() => {
      $('dupSuccessBanner')?.classList.add('hidden');
      loadDuplicates();
    });
  });
})();
