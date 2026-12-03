(() => {
  'use strict';

  const {
    $, escapeHtml, formatNumber, formatBaht, formatThaiDate, debounce,
    fetchFuelData, openModal, initShell, limitStatusBadge, flagBadges,
    heatClass, gradeKmlClient, gradeBpkClient,
  } = window.FuelApp;

  const state = {
    data: null,
    view: 'summary', // 'summary' | 'monthly' | 'pivot'
    pivotMode: 'by_province', // 'by_province' | 'by_branch'
    filteredVehicles: [],
    filteredMonthly: [],
    search: '',
    plateFilter: '',
    branch: '',
    limitFilter: '',
    sortBy: 'total_amount',
    charts: {
      limitCompare: null,
      scatter: null,
    },
  };

  function destroyChart(key) {
    if (state.charts[key]) {
      state.charts[key].destroy();
      state.charts[key] = null;
    }
  }

  function renderKpis(data) {
    const s = data.summary;
    const a = data.alerts;
    $('vKpiCount').textContent = `${formatNumber(s.active_vehicles)} คัน`;
    $('vKpiNoPlan').textContent = `ไม่มีแผนงานบริการ ${formatNumber(a.no_plan_vehicles)} คัน`;

    const totalAlert = (a.over_limit_vehicles || 0) + (a.near_limit_vehicles || 0);
    $('vKpiOverLimit').textContent = `${formatNumber(totalAlert)} คัน`;
    $('vKpiLimitDetail').textContent = `เกินวงเงิน ${formatNumber(a.over_limit_vehicles)} คัน · ใกล้เต็ม ${formatNumber(a.near_limit_vehicles)} คัน`;

    $('vKpiKml').textContent = s.fleet_km_per_liter ? `${formatNumber(s.fleet_km_per_liter, 2)} กม./ล.` : 'N/A';
    $('vKpiBahtKm').textContent = s.fleet_baht_per_km ? `เฉลี่ย ${formatNumber(s.fleet_baht_per_km, 2)} บาท/กม.` : 'ข้อมูลเลขไมล์ไม่เพียงพอ';

    $('vKpiCostPlan').textContent = s.cost_per_plan !== null ? formatBaht(s.cost_per_plan, 2) : '-';
    $('vKpiAvgVeh').textContent = `เฉลี่ย ${formatBaht(s.avg_cost_per_vehicle, 0)}/คัน`;
  }

  function renderLimitCompareChart(data) {
    destroyChart('limitCompare');
    const withLimit = (data.vehicles || [])
      .filter((v) => v.monthly_limit > 0)
      .sort((a, b) => (b.limit_pct || 0) - (a.limit_pct || 0))
      .slice(0, 12);

    const ctx = $('limitCompareChart').getContext('2d');
    state.charts.limitCompare = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: withLimit.map((v) => v.plate),
        datasets: [
          {
            label: 'ยอดใช้จ่ายสูงสุด/เดือน (บาท)',
            data: withLimit.map((v) => v.peak_month_spend),
            backgroundColor: withLimit.map((v) =>
              v.limit_status === 'over_limit' ? '#dc2626'
                : v.limit_status === 'near_limit' ? '#f59e0b' : '#0d6b57'
            ),
            borderRadius: 5,
          },
          {
            label: 'วงเงินบัตรต่อเดือน (บาท)',
            data: withLimit.map((v) => v.monthly_limit),
            backgroundColor: 'rgba(148, 163, 184, 0.35)',
            borderColor: '#94a3b8',
            borderWidth: 1,
            borderRadius: 5,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { position: 'top', labels: { usePointStyle: true, font: { family: 'IBM Plex Sans Thai', size: 12 } } },
          tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${formatBaht(c.parsed.y, 0)}` } },
        },
        scales: {
          x: { grid: { display: false }, ticks: { font: { size: 11 } } },
          y: { beginAtZero: true, grid: { color: '#f1f5f9' }, ticks: { callback: (v) => `${formatNumber(v)} ฿` } },
        },
      },
    });
  }

  function renderScatterChart(data) {
    destroyChart('scatter');
    const points = (data.vehicles || []).map((v) => ({
      x: v.plans,
      y: v.total_amount,
      plate: v.plate,
      branch: v.branch,
      completed_plans: v.completed_plans || 0,
      cost_per_plan: v.cost_per_plan,
      limit_status: v.limit_status,
    }));

    const ctx = $('efficiencyScatterChart').getContext('2d');
    state.charts.scatter = new Chart(ctx, {
      type: 'scatter',
      data: {
        datasets: [{
          label: 'รถแต่ละคัน',
          data: points,
          pointRadius: 6,
          pointHoverRadius: 8,
          backgroundColor: points.map((p) =>
            p.x === 0 ? 'rgba(239, 68, 68, 0.75)'
              : p.limit_status === 'over_limit' ? 'rgba(245, 158, 11, 0.85)' : 'rgba(13, 107, 87, 0.72)'
          ),
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (c) => {
                const p = c.raw;
                const cp = p.cost_per_plan !== null ? ` · ${formatBaht(p.cost_per_plan, 0)}/JOB` : ' · ไม่มีงานเสร็จ';
                return `${p.plate} (${p.branch}): ${formatNumber(p.x)} งาน (เสร็จ ${formatNumber(p.completed_plans)}), ${formatBaht(p.y, 0)}${cp}`;
              },
            },
          },
        },
        scales: {
          x: {
            title: { display: true, text: 'จำนวนแผนงานบริการ (ser_plans)', font: { family: 'IBM Plex Sans Thai', size: 12 } },
            beginAtZero: true,
            grid: { color: '#f1f5f9' },
          },
          y: {
            title: { display: true, text: 'ค่าน้ำมันรวม (บาท)', font: { family: 'IBM Plex Sans Thai', size: 12 } },
            beginAtZero: true,
            grid: { color: '#f1f5f9' },
            ticks: { callback: (v) => `${formatNumber(v)} ฿` },
          },
        },
      },
    });
  }

  function populateDropdowns(data) {
    const bSel = $('vehBranchFilter');
    const prevB = state.branch;
    bSel.innerHTML = '<option value="">ทุกสาขา</option>';
    (data.filters.branches || []).forEach((b) => {
      const opt = document.createElement('option');
      opt.value = b;
      opt.textContent = b;
      bSel.appendChild(opt);
    });
    bSel.value = (data.filters.branches || []).includes(prevB) ? prevB : '';
    state.branch = bSel.value;

    const pSel = $('vehPlateFilter');
    const prevP = state.plateFilter;
    pSel.innerHTML = '<option value="">ทุกทะเบียนรถ</option>';
    (data.vehicles || []).forEach((v) => {
      const opt = document.createElement('option');
      opt.value = v.plate_key;
      const driverLabel = v.driver && v.driver !== '-' && !v.plate.includes(`(${v.driver})`) ? ` · ${v.driver}` : '';
      opt.textContent = `${v.car_id !== '-' ? `[${v.car_id}] ` : ''}${v.plate}${driverLabel} (${v.branch})`;
      pSel.appendChild(opt);
    });
    pSel.value = (data.vehicles || []).some((v) => v.plate_key === prevP) ? prevP : '';
    state.plateFilter = pSel.value;
  }

  function openVehicleDetail(v) {
    const sub = [
      v.car_id && v.car_id !== '-' ? `<span class="tag-chip mono">CAR ID ${escapeHtml(v.car_id)}</span>` : '',
      `<span class="tag-chip">สาขา ${escapeHtml(v.branch)}</span>`,
      limitStatusBadge(v.limit_status, v.limit_pct),
    ].join('');

    const txnsHtml = (v.recent_txns || []).map((t) => `
      <div class="flex items-center justify-between gap-2 py-2 border-b border-slate-100 last:border-0 text-xs">
        <div class="min-w-0">
          <div class="font-medium text-slate-800">${formatThaiDate(t.txn_date)} ${escapeHtml(t.txn_time)} · ${escapeHtml(t.fuel_type)}</div>
          <div class="text-slate-500 truncate">${escapeHtml(t.station)} · ไมล์ ${t.odometer > 0 ? formatNumber(t.odometer) : 'ไม่ระบุ'}${t.delta_km ? ` (+${formatNumber(t.delta_km)} กม.)` : ''}</div>
          ${t.flags && t.flags.length ? `<div class="mt-1">${flagBadges(t.flags)}</div>` : ''}
        </div>
        <div class="text-right shrink-0">
          <div class="font-semibold text-slate-900 tabular-nums">${formatBaht(t.amount, 2)}</div>
          <div class="text-slate-500 tabular-nums">${formatNumber(t.liters, 2)} ลิตร</div>
        </div>
      </div>
    `).join('') || '<div class="text-xs text-slate-400 py-2">ไม่มีรายการ</div>';

    const jobsHtml = (v.recent_jobs || []).map((j) => `
      <div class="flex items-center justify-between gap-2 py-2 border-b border-slate-100 last:border-0 text-xs">
        <div class="min-w-0">
          <div class="font-medium text-slate-800 truncate">${escapeHtml(j.customer || '-')}</div>
          <div class="text-slate-500">${formatThaiDate(j.date)} · SO ${escapeHtml(j.so_no || '-')} · ${escapeHtml(j.driver || '-')}</div>
        </div>
        <span class="badge ${j.completed ? 'completed' : 'pending'} shrink-0">${j.completed ? 'เสร็จสิ้น' : 'แพลน'}</span>
      </div>
    `).join('') || '<div class="text-xs text-slate-400 py-2">ไม่พบแผนงานบริการในช่วงเวลานี้</div>';

    const body = `
      <div class="detail-grid">
        <div>
          <div class="detail-label">พนักงานบริการหลัก</div>
          <div class="detail-val">${escapeHtml(v.driver)}</div>
        </div>
        <div>
          <div class="detail-label">หมายเลขบัตรฟลีทการ์ด</div>
          <div class="detail-val mono">${escapeHtml(v.card_no || '-')}</div>
        </div>
        <div>
          <div class="detail-label">ค่าน้ำมันรวม (ก่อน VAT / VAT)</div>
          <div class="detail-val font-bold text-brand-700">${formatBaht(v.total_amount, 2)}</div>
          <div class="text-xs text-slate-500">ก่อน VAT ${formatBaht(v.total_before_vat, 2)} · VAT ${formatBaht(v.total_vat, 2)}</div>
        </div>
        <div>
          <div class="detail-label">วงเงินบัตรต่อเดือน / สูงสุดต่อเดือน</div>
          <div class="detail-val">${v.monthly_limit > 0 ? formatBaht(v.monthly_limit, 0) : 'ไม่ระบุ'} / ${formatBaht(v.peak_month_spend, 0)}</div>
        </div>
        <div>
          <div class="detail-label">แผนงานบริการ (ser_plans)</div>
          <div class="detail-val">${formatNumber(v.plans)} งาน (เสร็จ ${formatNumber(v.completed_plans)}) · ค่าเฉลี่ย/JOB ${v.cost_per_plan !== null ? formatBaht(v.cost_per_plan, 2) : '-'}</div>
        </div>
        <div>
          <div class="detail-label">ระยะทางและอัตราสิ้นเปลือง</div>
          <div class="detail-val">${v.valid_km > 0 ? `${formatNumber(v.valid_km)} กม.` : '-'} · ${v.km_per_liter ? `${formatNumber(v.km_per_liter, 2)} กม./ลิตร (${formatNumber(v.baht_per_km, 2)} ฿/กม.)` : 'ข้อมูลเลขไมล์ไม่เพียงพอ'}</div>
        </div>
        <div class="detail-item-full mt-2">
          <div class="detail-label mb-1.5">ประวัติการเติมน้ำมันล่าสุด (ser_fleet_card)</div>
          <div class="rounded-xl border border-slate-200/80 px-3.5 py-1 bg-slate-50/50 max-h-52 overflow-y-auto">${txnsHtml}</div>
        </div>
        <div class="detail-item-full">
          <div class="detail-label mb-1.5">ตัวอย่างแผนงานบริการล่าสุด (ser_plans)</div>
          <div class="rounded-xl border border-slate-200/80 px-3.5 py-1 bg-slate-50/50 max-h-48 overflow-y-auto">${jobsHtml}</div>
        </div>
      </div>
    `;
    openModal(`ทะเบียนรถ ${v.plate}`, sub, body);
  }

  function renderSummaryView() {
    const q = state.search.trim().toLowerCase();
    let rows = (state.data.vehicles || []).filter((v) => {
      if (state.branch && v.branch !== state.branch) return false;
      if (state.limitFilter === 'over_limit' && !['over_limit', 'near_limit'].includes(v.limit_status)) return false;
      if (state.limitFilter === 'exceeded' && v.limit_status !== 'over_limit') return false;
      if (state.limitFilter === 'poor_eff' && v.kml_grade !== 'poor' && v.bpk_grade !== 'poor') return false;
      if (state.limitFilter === 'no_plan' && v.plans > 0) return false;
      if (q) {
        const hay = v._searchText || `${v.car_id} ${v.plate} ${v.driver} ${v.branch} ${v.card_no}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sortKey = state.sortBy;
    rows.sort((a, b) => (b[sortKey] ?? -1) - (a[sortKey] ?? -1));

    state.filteredVehicles = rows;
    $('vehCountBadge').textContent = `แสดง ${formatNumber(rows.length)} คัน`;

    const tbody = $('vehiclesTableBody');
    const tfoot = $('vehiclesTableFoot');

    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="11" class="empty-state">ไม่พบข้อมูลรถที่ตรงกับเงื่อนไข</td></tr>';
      tfoot.innerHTML = '';
      return;
    }

    let sumPlans = 0;
    let sumCompletedPlans = 0;
    let sumAmount = 0;
    let sumLiters = 0;
    let sumKm = 0;
    let sumKmlWeightedKm = 0;
    let sumKmlWeightedLiters = 0;
    let sumBpkWeightedCost = 0;

    tbody.innerHTML = rows.map((v, idx) => {
      sumPlans += v.plans;
      sumCompletedPlans += v.completed_plans || 0;
      sumAmount += v.total_amount;
      sumLiters += v.total_liters;
      sumKm += v.valid_km;
      if (v.km_per_liter && v.valid_km > 0) {
        sumKmlWeightedKm += v.valid_km;
        sumKmlWeightedLiters += (v.valid_km_liters > 0 ? v.valid_km_liters : v.valid_km / v.km_per_liter);
        sumBpkWeightedCost += (v.valid_km_cost > 0 ? v.valid_km_cost : v.valid_km * v.baht_per_km);
      }

      return `
        <tr data-idx="${idx}">
          <td class="mono text-slate-600 font-medium">${escapeHtml(v.car_id || '-')}</td>
          <td>
            <div class="cell-primary">${escapeHtml(v.plate)} <span class="tag-chip ml-1">${escapeHtml(v.branch)}</span></div>
            <div class="cell-sub">${escapeHtml(v.driver)}</div>
          </td>
          <td class="text-right tabular-nums">
            <div>${v.monthly_limit > 0 ? formatNumber(v.monthly_limit, 0) : '-'}</div>
            ${v.limit_pct !== null ? `<div class="cell-sub">${formatNumber(v.limit_pct, 0)}%</div>` : ''}
          </td>
          <td class="text-right tabular-nums">
            <div class="font-medium">${formatNumber(v.plans)}</div>
            <div class="cell-sub">เสร็จ ${formatNumber(v.completed_plans || 0)}</div>
          </td>
          <td class="text-right tabular-nums font-semibold text-slate-900">${formatNumber(v.total_amount, 0)}</td>
          <td class="text-right tabular-nums">${formatNumber(v.total_liters, 2)}</td>
          <td class="text-right tabular-nums">${v.valid_km > 0 ? formatNumber(v.valid_km) : '<span class="text-slate-400">-</span>'}</td>
          <td class="text-right tabular-nums">${formatNumber(v.avg_price, 2)}</td>
          <td class="text-right tabular-nums font-bold text-rose-600">${v.cost_per_plan !== null ? formatNumber(v.cost_per_plan, 2) : '<span class="text-slate-400 font-normal">-</span>'}</td>
          <td class="${heatClass(v.kml_grade)}">${v.km_per_liter !== null ? formatNumber(v.km_per_liter, 2) : '-'}</td>
          <td class="${heatClass(v.bpk_grade)}">${v.baht_per_km !== null ? formatNumber(v.baht_per_km, 2) : '-'}</td>
        </tr>
      `;
    }).join('');

    const totalAvgPrice = sumLiters > 0 ? sumAmount / sumLiters : 0;
    const totalCostPerJob = sumCompletedPlans > 0 ? sumAmount / sumCompletedPlans : null;
    const totalKml = sumKmlWeightedLiters > 0 ? sumKmlWeightedKm / sumKmlWeightedLiters : null;
    const totalBpk = sumKmlWeightedKm > 0 ? sumBpkWeightedCost / sumKmlWeightedKm : null;

    tfoot.innerHTML = `
      <tr>
        <td colspan="3" class="text-right">รวมทั้งหมด</td>
        <td class="text-right">
          <div>${formatNumber(sumPlans)}</div>
          <div class="text-[11px] font-normal text-slate-500">เสร็จ ${formatNumber(sumCompletedPlans)}</div>
        </td>
        <td class="text-right">${formatNumber(sumAmount, 0)}</td>
        <td class="text-right">${formatNumber(sumLiters, 2)}</td>
        <td class="text-right">${sumKm > 0 ? formatNumber(sumKm) : '-'}</td>
        <td class="text-right">${formatNumber(totalAvgPrice, 2)}</td>
        <td class="text-right text-rose-600">${totalCostPerJob !== null ? formatNumber(totalCostPerJob, 2) : '-'}</td>
        <td class="text-center">${totalKml !== null ? formatNumber(totalKml, 2) : '-'}</td>
        <td class="text-center">${totalBpk !== null ? formatNumber(totalBpk, 2) : '-'}</td>
      </tr>
    `;
  }

  function renderMonthlyView() {
    const q = state.search.trim().toLowerCase();
    const rows = (state.data.vehicle_monthly || []).filter((r) => {
      if (state.plateFilter && r.plate_key !== state.plateFilter) return false;
      if (state.branch && r.branch !== state.branch) return false;
      if (q) {
        const hay = `${r.car_id} ${r.plate} ${r.driver || ''} ${r.month} ${r.branch}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    state.filteredMonthly = rows;
    $('vehCountBadge').textContent = `แสดง ${formatNumber(rows.length)} แถวรายเดือน`;

    const tbody = $('monthlyTableBody');
    const tfoot = $('monthlyTableFoot');

    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="12" class="empty-state">ไม่พบข้อมูลรายเดือนที่ตรงกับเงื่อนไข (ลองเลือกช่วงเวลา 3 เดือน, 6 เดือน หรือ ปีนี้)</td></tr>';
      tfoot.innerHTML = '';
      return;
    }

    let sumPlans = 0;
    let sumCompletedPlans = 0;
    let sumAmount = 0;
    let sumLiters = 0;
    let sumKm = 0;
    let wKm = 0;
    let wLiters = 0;
    let wCost = 0;

    tbody.innerHTML = rows.map((r) => {
      sumPlans += r.plans;
      sumCompletedPlans += r.completed_plans || 0;
      sumAmount += r.amount;
      sumLiters += r.liters;
      sumKm += r.distance_km;
      if (r.km_per_liter && r.distance_km > 0) {
        wKm += r.distance_km;
        wLiters += (r.valid_km_liters > 0 ? r.valid_km_liters : r.distance_km / r.km_per_liter);
        wCost += (r.valid_km_cost > 0 ? r.valid_km_cost : r.distance_km * r.baht_per_km);
      }
      return `
        <tr>
          <td class="mono text-slate-600 font-medium">${escapeHtml(r.car_id || '-')}</td>
          <td>
            <div class="cell-primary">${escapeHtml(r.plate)}</div>
            ${r.driver && r.driver !== '-' ? `<div class="cell-sub">${escapeHtml(r.driver)}</div>` : ''}
          </td>
          <td class="mono font-semibold text-slate-700">${escapeHtml(r.month)}</td>
          <td class="text-right tabular-nums">${r.monthly_limit > 0 ? formatNumber(r.monthly_limit, 0) : '-'}</td>
          <td class="text-right tabular-nums">
            <div class="font-medium">${formatNumber(r.plans)}</div>
            <div class="cell-sub">เสร็จ ${formatNumber(r.completed_plans || 0)}</div>
          </td>
          <td class="text-right tabular-nums font-semibold text-slate-900">${formatNumber(r.amount, 0)}</td>
          <td class="text-right tabular-nums">${formatNumber(r.liters, 2)}</td>
          <td class="text-right tabular-nums">${r.distance_km > 0 ? formatNumber(r.distance_km) : '-'}</td>
          <td class="text-right tabular-nums">${formatNumber(r.avg_price, 2)}</td>
          <td class="text-right tabular-nums font-bold text-rose-600">${r.cost_per_plan !== null ? formatNumber(r.cost_per_plan, 2) : '-'}</td>
          <td class="${heatClass(r.kml_grade)}">${r.km_per_liter !== null ? formatNumber(r.km_per_liter, 2) : '-'}</td>
          <td class="${heatClass(r.bpk_grade)}">${r.baht_per_km !== null ? formatNumber(r.baht_per_km, 2) : '-'}</td>
        </tr>
      `;
    }).join('');

    const totalAvgPrice = sumLiters > 0 ? sumAmount / sumLiters : 0;
    const totalCostPerJob = sumCompletedPlans > 0 ? sumAmount / sumCompletedPlans : null;
    const totalKml = wLiters > 0 ? wKm / wLiters : null;
    const totalBpk = wKm > 0 ? wCost / wKm : null;

    tfoot.innerHTML = `
      <tr>
        <td colspan="4" class="text-right">รวมทั้งหมด</td>
        <td class="text-right">
          <div>${formatNumber(sumPlans)}</div>
          <div class="text-[11px] font-normal text-slate-500">เสร็จ ${formatNumber(sumCompletedPlans)}</div>
        </td>
        <td class="text-right">${formatNumber(sumAmount, 0)}</td>
        <td class="text-right">${formatNumber(sumLiters, 2)}</td>
        <td class="text-right">${sumKm > 0 ? formatNumber(sumKm) : '-'}</td>
        <td class="text-right">${formatNumber(totalAvgPrice, 2)}</td>
        <td class="text-right text-rose-600">${totalCostPerJob !== null ? formatNumber(totalCostPerJob, 2) : '-'}</td>
        <td class="text-center">${totalKml !== null ? formatNumber(totalKml, 2) : '-'}</td>
        <td class="text-center">${totalBpk !== null ? formatNumber(totalBpk, 2) : '-'}</td>
      </tr>
    `;
  }

  function renderPivotView() {
    const pivot = state.data.pivots?.[state.pivotMode];
    const thead = $('pivotTableHead');
    const tbody = $('pivotTableBody');
    const tfoot = $('pivotTableFoot');

    if (!pivot || !pivot.rows || pivot.rows.length === 0) {
      thead.innerHTML = '';
      tbody.innerHTML = '<tr><td class="empty-state">ไม่พบข้อมูล Pivot ในช่วงเวลานี้</td></tr>';
      tfoot.innerHTML = '';
      $('vehCountBadge').textContent = '0 แถว';
      return;
    }

    const cols = pivot.columns || [];
    const labelHeading = state.pivotMode === 'by_province' ? 'โซนจังหวัดที่เติมน้ำมัน' : 'สาขาแผนงาน (ser_plans)';
    $('vehCountBadge').textContent = `${formatNumber(pivot.rows.length)} โซน · ${formatNumber(cols.length)} คัน`;

    thead.innerHTML = `
      <tr>
        <th rowspan="2" class="text-left align-bottom border-r border-slate-200">${labelHeading}</th>
        ${cols.map((c) => `<th class="text-center mono text-[11px] text-slate-400 pb-0.5">${escapeHtml(c.car_id || '-')}</th>`).join('')}
        <th rowspan="2" class="text-right align-bottom border-l border-slate-200">รวมทั้งหมด</th>
      </tr>
      <tr>
        ${cols.map((c) => `
          <th class="text-center pt-0.5 text-slate-800" title="${escapeHtml(c.driver || '')}">
            <div>${escapeHtml(c.plate)}</div>
            ${c.driver && c.driver !== '-' && !c.plate.includes(`(${c.driver})`) ? `<div class="text-[10px] font-normal text-slate-400 max-w-[84px] truncate mx-auto">${escapeHtml(c.driver)}</div>` : ''}
          </th>
        `).join('')}
      </tr>
    `;

    tbody.innerHTML = pivot.rows.map((r) => `
      <tr>
        <td class="font-medium text-slate-800 border-r border-slate-100 whitespace-nowrap">${escapeHtml(r.label)}</td>
        ${cols.map((c) => {
          const v = r.cells[c.plate_key] || 0;
          return `<td class="text-center ${v > 0 ? 'text-slate-900 font-medium' : 'text-slate-300'}">${v > 0 ? formatNumber(v) : '-'}</td>`;
        }).join('')}
        <td class="text-right font-bold text-slate-900 border-l border-slate-100">${formatNumber(r.total)}</td>
      </tr>
    `).join('');

    tfoot.innerHTML = `
      <tr>
        <td class="border-r border-slate-200">รวมทั้งหมด</td>
        ${cols.map((c) => `<td class="text-center">${formatNumber(pivot.col_totals[c.plate_key] || 0)}</td>`).join('')}
        <td class="text-right border-l border-slate-200 text-brand-700">${formatNumber(pivot.grand_total)}</td>
      </tr>
    `;
  }

  function renderActiveView() {
    if (!state.data) return;
    $('viewSummaryWrap').classList.toggle('hidden', state.view !== 'summary');
    $('viewMonthlyWrap').classList.toggle('hidden', state.view !== 'monthly');
    $('viewPivotWrap').classList.toggle('hidden', state.view !== 'pivot');
    $('vehFilterBar').classList.toggle('hidden', state.view === 'pivot');
    $('vehPlateFilter').classList.toggle('hidden', state.view !== 'monthly');
    $('vehLimitFilter').classList.toggle('hidden', state.view !== 'summary');
    $('vehSortSelect').classList.toggle('hidden', state.view !== 'summary');

    if (state.view === 'summary') renderSummaryView();
    else if (state.view === 'monthly') renderMonthlyView();
    else renderPivotView();
  }

  function exportCsv() {
    if (!state.data) return;
    let lines = [];
    let filename = '';

    if (state.view === 'monthly') {
      if (!state.filteredMonthly.length) return;
      lines.push(['CAR ID', 'ทะเบียนรถยนต์', 'ชื่อผู้ใช้งาน/พนักงานหลัก', 'ประจำเดือน', 'วงเงินบัตร/เดือน', 'จำนวนงาน/เดือน', 'งานที่เสร็จ/เดือน', 'ค่าน้ำมัน/เดือน', 'จำนวนลิตร/เดือน', 'ระยะทาง/เดือน', 'เฉลี่ย/ลิตร', 'ค่าเฉลี่ย/JOB (งานเสร็จ)', 'กม./ลิตร', 'บาท/กม.'].join(','));
      state.filteredMonthly.forEach((r) => {
        lines.push([
          r.car_id, r.plate, r.driver || '-', r.month, r.monthly_limit, r.plans, r.completed_plans || 0, r.amount,
          r.liters, r.distance_km, r.avg_price, r.cost_per_plan ?? '',
          r.km_per_liter ?? '', r.baht_per_km ?? '',
        ].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(','));
      });
      filename = `fuel_monthly_${state.data.meta.start_date}_${state.data.meta.end_date}.csv`;
    } else {
      if (!state.filteredVehicles.length) return;
      lines.push(['CAR ID', 'ทะเบียนรถ', 'สาขา', 'พนักงานหลัก', 'วงเงินบัตร/เดือน', 'จำนวนงาน', 'งานที่เสร็จ', 'ค่าน้ำมันรวม', 'จำนวนลิตร', 'ระยะทาง(กม.)', 'เฉลี่ย/ลิตร', 'ค่าเฉลี่ย/JOB (งานเสร็จ)', 'กม./ลิตร', 'บาท/กม.'].join(','));
      state.filteredVehicles.forEach((v) => {
        lines.push([
          v.car_id, v.plate, v.branch, v.driver, v.monthly_limit, v.plans, v.completed_plans || 0,
          v.total_amount, v.total_liters, v.valid_km, v.avg_price,
          v.cost_per_plan ?? '', v.km_per_liter ?? '', v.baht_per_km ?? '',
        ].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(','));
      });
      filename = `fuel_vehicles_${state.data.meta.start_date}_${state.data.meta.end_date}.csv`;
    }

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function loadPage(options) {
    const data = await fetchFuelData(options);
    if (!data) return;
    (data.vehicles || []).forEach((v) => {
      if (v._searchText === undefined) {
        v._searchText = `${v.car_id} ${v.plate} ${v.driver} ${v.branch} ${v.card_no}`.toLowerCase();
      }
    });
    state.data = data;
    renderKpis(data);
    renderLimitCompareChart(data);
    renderScatterChart(data);
    populateDropdowns(data);
    renderActiveView();
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('vehiclesTableBody')?.addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-idx]');
      if (!tr) return;
      const v = state.filteredVehicles[Number(tr.dataset.idx)];
      if (v) openVehicleDetail(v);
    });

    const params = new URLSearchParams(window.location.search);
    const initFilter = params.get('filter');
    if (initFilter && ['over_limit', 'exceeded', 'poor_eff', 'no_plan'].includes(initFilter)) {
      state.limitFilter = initFilter;
      $('vehLimitFilter').value = initFilter;
    }

    document.querySelectorAll('.veh-view-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.view = btn.dataset.view;
        document.querySelectorAll('.veh-view-tab').forEach((b) => b.classList.toggle('active', b === btn));
        renderActiveView();
      });
    });

    document.querySelectorAll('.pivot-mode-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.pivotMode = btn.dataset.mode;
        document.querySelectorAll('.pivot-mode-tab').forEach((b) => b.classList.toggle('active', b === btn));
        renderPivotView();
      });
    });

    const debouncedRender = debounce(() => renderActiveView(), 180);
    $('vehSearchInput').addEventListener('input', (e) => {
      state.search = e.target.value;
      debouncedRender();
    });
    $('vehPlateFilter').addEventListener('change', (e) => {
      state.plateFilter = e.target.value;
      renderActiveView();
    });
    $('vehBranchFilter').addEventListener('change', (e) => {
      state.branch = e.target.value;
      renderActiveView();
    });
    $('vehLimitFilter').addEventListener('change', (e) => {
      state.limitFilter = e.target.value;
      renderActiveView();
    });
    $('vehSortSelect').addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      renderActiveView();
    });
    $('exportVehCsvBtn').addEventListener('click', exportCsv);

    initShell(loadPage);
  });
})();
