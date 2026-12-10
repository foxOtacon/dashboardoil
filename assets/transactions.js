(() => {
  'use strict';

  const {
    $, escapeHtml, formatNumber, formatBaht, formatThaiDate, debounce,
    fetchFuelData, openModal, initShell, flagBadges,
  } = window.FuelApp;

  const state = {
    data: null,
    filtered: [],
    tab: 'all',
    search: '',
    branch: '',
    fuel: '',
    page: 1,
    pageSize: 25,
  };

  function populateFilters(filters) {
    const bSel = $('txnBranchFilter');
    const prevB = state.branch;
    bSel.innerHTML = '<option value="">ทุกสาขา</option>';
    (filters.branches || []).forEach((b) => {
      const opt = document.createElement('option');
      opt.value = b;
      opt.textContent = b;
      bSel.appendChild(opt);
    });
    bSel.value = (filters.branches || []).includes(prevB) ? prevB : '';
    state.branch = bSel.value;

    const fSel = $('txnFuelFilter');
    const prevF = state.fuel;
    fSel.innerHTML = '<option value="">ทุกประเภทน้ำมัน</option>';
    (filters.fuel_types || []).forEach((f) => {
      const opt = document.createElement('option');
      opt.value = f;
      opt.textContent = f;
      fSel.appendChild(opt);
    });
    fSel.value = (filters.fuel_types || []).includes(prevF) ? prevF : '';
    state.fuel = fSel.value;
  }

  function updateTabCounts(rows) {
    let flagged = 0;
    let repeat = 0;
    let odo = 0;
    let noPlan = 0;
    rows.forEach((r) => {
      const f = r.flags || [];
      if (f.length > 0) flagged++;
      if (f.includes('same_day_repeat')) repeat++;
      if (f.includes('missing_odometer')) odo++;
      if (f.includes('no_plan_on_day')) noPlan++;
    });
    $('tabCountAll').textContent = formatNumber(rows.length);
    $('tabCountFlagged').textContent = formatNumber(flagged);
    $('tabCountRepeat').textContent = formatNumber(repeat);
    $('tabCountOdo').textContent = formatNumber(odo);
    $('tabCountNoPlan').textContent = formatNumber(noPlan);
  }

  function openTxnModal(r) {
    const sub = [
      `<span class="tag-chip">${escapeHtml(r.plate)}</span>`,
      r.driver && r.driver !== '-' && !r.plate.includes(`(${r.driver})`) ? `<span class="tag-chip">${escapeHtml(r.driver)}</span>` : '',
      `<span class="tag-chip">สาขา ${escapeHtml(r.branch)}</span>`,
      flagBadges(r.flags),
    ].join('');

    const dayPlansHtml = (r.day_plans || []).map((j) => `
      <div class="flex items-center justify-between gap-2 py-2 border-b border-slate-100 last:border-0 text-xs">
        <div class="min-w-0">
          <div class="font-medium text-slate-800 truncate">${escapeHtml(j.customer || '-')}</div>
          <div class="text-slate-500">SO ${escapeHtml(j.so_no || '-')} · ${escapeHtml(j.job_type || '-')} · ${escapeHtml(j.service_round || '-')}</div>
        </div>
        <span class="badge ${j.completed ? 'completed' : 'pending'} shrink-0">${j.completed ? 'เสร็จสิ้น' : 'แพลน'}</span>
      </div>
    `).join('') || '<div class="text-xs text-slate-400 py-2">ไม่พบแผนงานบริการของรถคันนี้ในวันดังกล่าว</div>';

    const receiptBtn = r.receipt_url
      ? `<a href="${escapeHtml(r.receipt_url)}" target="_blank" rel="noopener noreferrer" class="link-btn mt-1">เปิดดูหลักฐานใบเสร็จ &nearr;</a>`
      : '<span class="text-xs text-slate-400">ไม่มีลิงก์หลักฐานใบเสร็จ</span>';

    const mergedBillsHtml = (r.merged_count || 1) > 1 && Array.isArray(r.merged_bills) && r.merged_bills.length > 1
      ? `
        <div class="detail-item-full">
          <div class="detail-label mb-1.5">รวมบิลอัตโนมัติ (รูดบัตรเดียวกันห่างไม่เกิน 10 นาที · รวม ${formatNumber(r.merged_count)} บิล · ${escapeHtml(r.merged_time_range || '-')} น.)</div>
          <div class="rounded-xl border border-sky-200 bg-sky-50/60 px-3 py-2 space-y-1.5">
            ${r.merged_bills.map((mb, idx) => `
              <div class="flex items-center justify-between gap-2 text-xs ${idx > 0 ? 'pt-1.5 border-t border-sky-200/60' : ''}">
                <div class="text-slate-700">
                  <span class="font-semibold mono">#${escapeHtml(mb.id)}</span>
                  · เวลา <span class="mono">${escapeHtml(mb.time || '-')}</span>
                  · ไมล์ <span class="tabular-nums">${mb.odometer > 0 ? formatNumber(mb.odometer) : '0'}</span>
                  ${mb.tax_invoice ? `· ใบกำกับ <span class="mono">${escapeHtml(mb.tax_invoice)}</span>` : ''}
                </div>
                <div class="font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                  ${formatNumber(mb.liters, 2)} ล. · ${formatBaht(mb.amount, 2)}
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      `
      : '';

    const body = `
      <div class="detail-grid">
        <div>
          <div class="detail-label">วันเวลาที่ทำรายการ</div>
          <div class="detail-val">${formatThaiDate(r.txn_date)} เวลา ${escapeHtml(r.txn_time || '-')} น.</div>
        </div>
        <div>
          <div class="detail-label">วันที่เรียกเก็บเงิน</div>
          <div class="detail-val">${formatThaiDate(r.bill_date)}</div>
        </div>
        <div>
          <div class="detail-label">ยอดเงินรวมภาษีมูลค่าเพิ่ม</div>
          <div class="detail-val font-bold text-brand-700">${formatBaht(r.amount, 2)}</div>
          <div class="text-xs text-slate-500">ก่อน VAT ${formatBaht(r.before_vat, 2)} · VAT ${formatBaht(r.vat, 2)}</div>
        </div>
        <div>
          <div class="detail-label">ปริมาณน้ำมัน / ราคาต่อลิตร</div>
          <div class="detail-val">${formatNumber(r.liters, 3)} ลิตร (${formatNumber(r.unit_price, 2)} ฿/ลิตร)</div>
          <div class="text-xs text-slate-500">${escapeHtml(r.fuel_type)}</div>
        </div>
        <div>
          <div class="detail-label">เลขกิโลเมตรที่บันทึก</div>
          <div class="detail-val tabular-nums">${r.odometer > 0 ? formatNumber(r.odometer) + ' กม.' : 'ไม่ได้บันทึก (0)'}${r.delta_km ? ` <span class="text-emerald-700 font-semibold">(+${formatNumber(r.delta_km)} กม. จากครั้งก่อน)</span>` : ''}</div>
        </div>
        <div>
          <div class="detail-label">เลขที่ใบกำกับภาษี / หมายเลขบัตร</div>
          <div class="detail-val mono">${escapeHtml(r.tax_invoice || '-')}</div>
          <div class="text-xs text-slate-500 mono">บัตร: ${escapeHtml(r.card_no || '-')}</div>
        </div>
        <div class="detail-item-full">
          <div class="detail-label">สถานีบริการน้ำมัน</div>
          <div class="detail-val">${escapeHtml(r.station)} ${r.station_branch ? `(${escapeHtml(r.station_branch)})` : ''}</div>
          <div class="text-xs text-slate-500 mt-0.5">${escapeHtml(r.station_address || '-')}</div>
        </div>
        <div class="detail-item-full">
          <div class="detail-label">หลักฐานใบเสร็จ</div>
          <div>${receiptBtn}</div>
        </div>
        ${mergedBillsHtml}
        <div class="detail-item-full mt-1">
          <div class="detail-label mb-1.5">แผนงานบริการ (ser_plans) ของรถ ${escapeHtml(r.plate)} ในวันที่ ${formatThaiDate(r.txn_date)} (${formatNumber(r.day_plans_count)} งาน)</div>
          <div class="rounded-xl border border-slate-200/80 px-3.5 py-1 bg-slate-50/50">${dayPlansHtml}</div>
        </div>
      </div>
    `;
    openModal(`รายการเติมน้ำมัน #${r.id}`, sub, body);
  }

  function applyFilters() {
    if (!state.data) return;
    const q = state.search.trim().toLowerCase();

    const filtered = (state.data.rows || []).filter((r) => {
      const f = r.flags || [];
      if (state.tab === 'flagged' && f.length === 0) return false;
      if (state.tab === 'same_day_repeat' && !f.includes('same_day_repeat')) return false;
      if (state.tab === 'missing_odometer' && !f.includes('missing_odometer')) return false;
      if (state.tab === 'no_plan_on_day' && !f.includes('no_plan_on_day')) return false;
      if (state.branch && r.branch !== state.branch) return false;
      if (state.fuel && r.fuel_category !== state.fuel) return false;
      if (q) {
        const hay = r._searchText || `${r.plate} ${r.driver} ${r.branch} ${r.station} ${r.tax_invoice} ${r.card_no} ${r.fuel_type}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    state.filtered = filtered;
    state.page = 1;

    let sumAmount = 0;
    let sumLiters = 0;
    filtered.forEach((r) => {
      sumAmount += Number(r.amount) || 0;
      sumLiters += Number(r.liters) || 0;
    });
    const avgPrice = sumLiters > 0 ? sumAmount / sumLiters : 0;

    $('txnCountBadge').textContent = `แสดง ${formatNumber(filtered.length)} รายการ`;
    $('filteredSumAmount').textContent = formatBaht(sumAmount, 2);
    $('filteredSumLiters').textContent = `${formatNumber(sumLiters, 2)} ลิตร`;
    $('filteredAvgPrice').textContent = `${formatNumber(avgPrice, 2)} ฿/ลิตร`;

    renderTablePage();
  }

  function renderTablePage() {
    const total = state.filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;

    const startIdx = (state.page - 1) * state.pageSize;
    const pageRows = state.filtered.slice(startIdx, startIdx + state.pageSize);

    const tbody = $('txnsTableBody');
    if (pageRows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-state">ไม่พบรายการเติมน้ำมันที่ตรงกับเงื่อนไข</td></tr>';
    } else {
      tbody.innerHTML = pageRows.map((r, i) => {
        const mergedBadge = (r.merged_count || 1) > 1
          ? `<span class="inline-block px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold bg-sky-50 text-sky-700 border border-sky-200 ml-1" title="รวมบิลบัตรเดียวกันที่ห่างกัน ${formatNumber(r.merged_span_minutes, 1)} นาที">รวม ${formatNumber(r.merged_count)} บิล (≤10น.)</span>`
          : '';
        const timeText = (r.merged_count || 1) > 1 && r.merged_time_range
          ? `${escapeHtml(r.merged_time_range)} น.`
          : `${escapeHtml(r.txn_time || '-')} น.`;
        return `
        <tr data-idx="${startIdx + i}">
          <td class="whitespace-nowrap">
            <div class="cell-primary">${formatThaiDate(r.txn_date)}</div>
            <div class="cell-sub mono">${timeText}</div>
          </td>
          <td>
            <div class="cell-primary">${escapeHtml(r.plate)} <span class="tag-chip ml-1">${escapeHtml(r.branch)}</span>${mergedBadge}</div>
          </td>
          <td>
            <div class="cell-primary truncate max-w-[240px]">${escapeHtml(r.station)}</div>
            <div class="cell-sub">${escapeHtml(r.fuel_type)}</div>
          </td>
          <td class="text-right tabular-nums whitespace-nowrap">
            <div class="cell-primary">${formatBaht(r.amount, 2)}</div>
            <div class="cell-sub">${formatNumber(r.unit_price, 2)} ฿/ล.</div>
          </td>
          <td class="text-right tabular-nums whitespace-nowrap">
            <div class="cell-primary">${formatNumber(r.liters, 2)} ล.</div>
            <div class="cell-sub">${r.odometer > 0 ? `ไมล์ ${formatNumber(r.odometer)}` : 'ไมล์ 0'}${r.delta_km ? ` (+${formatNumber(r.delta_km)})` : ''}</div>
          </td>
          <td>
            <div class="flex items-center flex-wrap gap-1">${flagBadges(r.flags)}</div>
            <div class="cell-sub">${r.day_plans_count > 0 ? `มี ${formatNumber(r.day_plans_count)} แผนงานวันนั้น` : 'ไม่มีแผนงานวันนั้น'}</div>
          </td>
        </tr>
      `;
      }).join('');
    }

    const from = total === 0 ? 0 : startIdx + 1;
    const to = Math.min(total, startIdx + state.pageSize);
    $('txnPaginationInfo').textContent = `แสดง ${formatNumber(from)}–${formatNumber(to)} จาก ${formatNumber(total)} รายการ`;
    $('txnPageIndicator').textContent = `หน้า ${formatNumber(state.page)} / ${formatNumber(totalPages)}`;
    $('txnPrevBtn').disabled = state.page <= 1;
    $('txnNextBtn').disabled = state.page >= totalPages;
  }

  function exportCsv() {
    if (!state.filtered.length) return;
    const headers = ['ID', 'วันที่ทำรายการ', 'เวลา', 'ทะเบียนรถ', 'สาขา', 'พนักงานหลัก', 'หมายเลขบัตร', 'เลขใบกำกับภาษี', 'สถานีบริการ', 'ประเภทน้ำมัน', 'จำนวนลิตร', 'ราคาต่อลิตร', 'ก่อนVAT', 'VAT', 'รวมVAT(บาท)', 'เลขกิโลเมตร', 'ระยะทางเพิ่ม(กม.)', 'แผนงานวันนั้น', 'หมายเหตุตรวจสอบ'];
    const lines = [headers.join(',')];
    state.filtered.forEach((r) => {
      const vals = [
        r.id, r.txn_date, r.txn_time, r.plate, r.branch, r.driver,
        `'${r.card_no || ''}`, `'${r.tax_invoice || ''}`, r.station, r.fuel_type,
        r.liters, r.unit_price, r.before_vat, r.vat, r.amount,
        r.odometer, r.delta_km ?? '', r.day_plans_count, (r.flags || []).join('|'),
      ].map((x) => `"${String(x).replace(/"/g, '""')}"`);
      lines.push(vals.join(','));
    });
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fuel_transactions_${state.data.meta.start_date}_${state.data.meta.end_date}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function loadPage(options) {
    const data = await fetchFuelData(options);
    if (!data) return;
    (data.rows || []).forEach((r) => {
      if (r._searchText === undefined) {
        r._searchText = `${r.plate} ${r.driver} ${r.branch} ${r.station} ${r.tax_invoice} ${r.card_no} ${r.fuel_type}`.toLowerCase();
      }
    });
    state.data = data;
    populateFilters(data.filters);
    updateTabCounts(data.rows || []);
    applyFilters();
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('txnsTableBody')?.addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-idx]');
      if (!tr) return;
      const item = state.filtered[Number(tr.dataset.idx)];
      if (item) openTxnModal(item);
    });

    const params = new URLSearchParams(window.location.search);
    const initTab = params.get('tab');
    if (initTab && ['all', 'flagged', 'same_day_repeat', 'missing_odometer', 'no_plan_on_day'].includes(initTab)) {
      state.tab = initTab;
      document.querySelectorAll('.table-tab').forEach((t) => {
        t.classList.toggle('active', t.dataset.tab === initTab);
      });
    }

    document.querySelectorAll('.table-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.tab = btn.dataset.tab;
        document.querySelectorAll('.table-tab').forEach((b) => b.classList.toggle('active', b === btn));
        applyFilters();
      });
    });

    const debouncedApply = debounce(() => applyFilters(), 180);
    $('txnSearchInput').addEventListener('input', (e) => {
      state.search = e.target.value;
      debouncedApply();
    });
    $('txnBranchFilter').addEventListener('change', (e) => {
      state.branch = e.target.value;
      applyFilters();
    });
    $('txnFuelFilter').addEventListener('change', (e) => {
      state.fuel = e.target.value;
      applyFilters();
    });
    $('txnPrevBtn').addEventListener('click', () => {
      if (state.page > 1) {
        state.page--;
        renderTablePage();
      }
    });
    $('txnNextBtn').addEventListener('click', () => {
      state.page++;
      renderTablePage();
    });
    $('exportTxnCsvBtn').addEventListener('click', exportCsv);

    initShell(loadPage);
  });
})();
