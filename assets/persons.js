(() => {
  'use strict';

  const {
    $, escapeHtml, formatNumber, formatBaht, formatThaiDate, debounce,
    fetchFuelData, openModal, initShell, flagBadges, heatClass, compareNullable,
  } = window.FuelApp;

  const state = {
    data: null,
    view: 'summary', // 'summary' | 'monthly' | 'vehicles'
    topMetric: 'total_amount', // 'total_amount' | 'cost_per_plan' | 'km_per_liter'
    filteredPersons: [],
    filteredMonthly: [],
    filteredPersonVehicles: [],
    search: '',
    personFilter: '',
    branch: '',
    statusFilter: '',
    kmlGradeFilter: '',
    bpkGradeFilter: '',
    sortBy: 'total_amount',
    sortDir: 'desc', // 'desc' | 'asc'
    charts: {
      top: null,
      scatter: null,
    },
  };

  function destroyChart(key) {
    if (state.charts[key]) {
      state.charts[key].destroy();
      state.charts[key] = null;
    }
  }

  function gradeColor(grade, alpha = 0.85) {
    if (grade === 'excellent') return `rgba(34, 197, 94, ${alpha})`;
    if (grade === 'good') return `rgba(132, 204, 22, ${alpha})`;
    if (grade === 'fair') return `rgba(245, 158, 11, ${alpha})`;
    if (grade === 'poor') return `rgba(220, 38, 38, ${alpha})`;
    return `rgba(100, 116, 139, ${alpha})`;
  }

  function renderKpis(data) {
    const persons = data.persons || [];
    const count = persons.length;
    const totalAmt = persons.reduce((acc, p) => acc + (p.total_amount || 0), 0);
    const totalPlans = persons.reduce((acc, p) => acc + (p.plans || 0), 0);
    const totalCompleted = persons.reduce((acc, p) => acc + (p.completed_plans || 0), 0);
    const multiVehCount = persons.filter((p) => (p.vehicle_count || 0) > 1).length;
    const noPlanCount = persons.filter((p) => (p.plans || 0) === 0).length;
    const poorEffCount = persons.filter((p) => p.kml_grade === 'poor' || p.bpk_grade === 'poor').length;
    const flaggedCount = persons.filter((p) => (p.flagged_txns_count || 0) > 0).length;

    let wKm = 0;
    let wLiters = 0;
    let wCost = 0;
    persons.forEach((p) => {
      if (p.km_per_liter && p.valid_km > 0) {
        wKm += p.valid_km;
        wLiters += (p.valid_km_liters > 0 ? p.valid_km_liters : p.valid_km / p.km_per_liter);
        wCost += (p.valid_km_cost > 0 ? p.valid_km_cost : p.valid_km * p.baht_per_km);
      }
    });
    const avgKml = wLiters > 0 ? wKm / wLiters : null;
    const avgBpk = wKm > 0 ? wCost / wKm : null;

    const avgPerPerson = count > 0 ? totalAmt / count : 0;
    const topPerson = persons[0] || null;
    const costPerPlan = totalCompleted > 0 ? totalAmt / totalCompleted : null;

    $('pKpiCount').textContent = `${formatNumber(count)} คน`;
    $('pKpiMultiVeh').textContent = `ใช้รถ > 1 คัน ${formatNumber(multiVehCount)} คน · ไม่มีแผนงาน ${formatNumber(noPlanCount)} คน`;

    $('pKpiAvgPerson').textContent = formatBaht(avgPerPerson, 0);
    $('pKpiTopPerson').textContent = topPerson
      ? `สูงสุด: ${topPerson.name} (${formatBaht(topPerson.total_amount, 0)})`
      : 'สูงสุด: -';

    $('pKpiCostPlan').textContent = costPerPlan !== null ? formatBaht(costPerPlan, 2) : '-';
    $('pKpiPlansTotal').textContent = `งานเสร็จรวม ${formatNumber(totalCompleted)} / ${formatNumber(totalPlans)} แผนงาน`;

    $('pKpiKml').textContent = avgKml !== null ? `${formatNumber(avgKml, 2)} กม./ล.` : 'N/A';
    $('pKpiFlags').textContent = avgBpk !== null
      ? `${formatNumber(avgBpk, 2)} ฿/กม. · ปรับปรุง ${formatNumber(poorEffCount)} คน · ควรตรวจ ${formatNumber(flaggedCount)} คน`
      : `ปรับปรุง ${formatNumber(poorEffCount)} คน · มีจุดควรตรวจ ${formatNumber(flaggedCount)} คน`;
  }

  function renderTopChart(data) {
    destroyChart('top');
    const metric = state.topMetric;
    let list = [...(data.persons || [])];

    if (metric === 'cost_per_plan') {
      list = list.filter((p) => p.cost_per_plan !== null && (p.completed_plans || 0) >= 2);
      list.sort((a, b) => (b.cost_per_plan || 0) - (a.cost_per_plan || 0));
      $('personTopTitle').textContent = 'อันดับต้นทุนน้ำมันต่อ JOB สูงสุด (Top 12)';
    } else if (metric === 'km_per_liter') {
      list = list.filter((p) => p.km_per_liter !== null);
      list.sort((a, b) => (a.km_per_liter || 999) - (b.km_per_liter || 999));
      $('personTopTitle').textContent = 'อันดับอัตราสิ้นเปลืองรายบุคคล (สิ้นเปลืองสุด → ประหยัดสุด)';
    } else {
      list.sort((a, b) => (b.total_amount || 0) - (a.total_amount || 0));
      $('personTopTitle').textContent = 'อันดับค่าน้ำมันรายบุคคลสูงสุด (Top 12)';
    }

    const top = list.slice(0, 12);
    const ctx = $('personTopChart').getContext('2d');

    const bgColors = top.map((p) => {
      if (metric === 'km_per_liter') return gradeColor(p.kml_grade, 0.88);
      if (metric === 'cost_per_plan') return '#f59e0b';
      return '#0d6b57';
    });

    state.charts.top = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: top.map((p) => {
          const shortName = p.name.length > 22 ? `${p.name.slice(0, 22)}…` : p.name;
          const br = p.branch === 'ไม่ระบุ (ไม่มีแผนงาน)' ? 'ไม่มีแผน' : p.branch;
          return `${shortName} (${br})`;
        }),
        datasets: [{
          label: metric === 'total_amount' ? 'ค่าน้ำมัน (บาท)'
            : metric === 'cost_per_plan' ? 'ต้นทุน/JOB (บาท)' : 'อัตราสิ้นเปลือง (กม./ลิตร)',
          data: top.map((p) => p[metric] || 0),
          backgroundColor: bgColors,
          borderRadius: 6,
        }],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (c) => {
                const p = top[c.dataIndex];
                if (metric === 'cost_per_plan') {
                  return `${formatBaht(p.cost_per_plan, 2)}/JOB (เสร็จ ${formatNumber(p.completed_plans)}/${formatNumber(p.plans)} งาน · รวม ${formatBaht(p.total_amount, 0)})`;
                }
                if (metric === 'km_per_liter') {
                  return `${formatNumber(p.km_per_liter, 2)} กม./ลิตร (${formatNumber(p.baht_per_km, 2)} ฿/กม. · ${formatNumber(p.valid_km)} กม.)`;
                }
                return `${formatBaht(p.total_amount, 0)} (${formatNumber(p.total_liters, 1)} ลิตร · ${formatNumber(p.txns)} ครั้ง · ${formatNumber(p.completed_plans)} งานเสร็จ)`;
              },
            },
          },
        },
        scales: {
          x: {
            beginAtZero: true,
            grid: { color: '#f1f5f9' },
            ticks: {
              callback: (v) => (metric === 'km_per_liter' ? `${v}` : `${formatNumber(v)} ฿`),
            },
          },
          y: { grid: { display: false }, ticks: { font: { family: 'IBM Plex Sans Thai', size: 11.5 } } },
        },
      },
    });
  }

  function renderScatterChart(data) {
    destroyChart('scatter');
    const points = (data.persons || []).map((p) => ({
      x: p.completed_plans || 0,
      y: p.total_amount || 0,
      name: p.name,
      branch: p.branch,
      plans: p.plans || 0,
      vehicle_count: p.vehicle_count || 0,
      cost_per_plan: p.cost_per_plan,
      km_per_liter: p.km_per_liter,
      kml_grade: p.kml_grade,
    }));

    const ctx = $('personScatterChart').getContext('2d');
    state.charts.scatter = new Chart(ctx, {
      type: 'scatter',
      data: {
        datasets: [{
          label: 'พนักงานแต่ละบุคคล',
          data: points,
          pointRadius: 6.5,
          pointHoverRadius: 9,
          backgroundColor: points.map((pt) =>
            pt.x === 0 ? 'rgba(239, 68, 68, 0.78)'
              : pt.kml_grade && pt.kml_grade !== 'none' ? gradeColor(pt.kml_grade, 0.85)
                : 'rgba(13, 107, 87, 0.75)'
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
                const pt = c.raw;
                const cp = pt.cost_per_plan !== null ? ` · ${formatBaht(pt.cost_per_plan, 0)}/JOB` : ' · ไม่มีงานเสร็จ';
                const kml = pt.km_per_liter !== null ? ` · ${formatNumber(pt.km_per_liter, 2)} กม./ล.` : '';
                return `${pt.name} (${pt.branch}): เสร็จ ${formatNumber(pt.x)}/${formatNumber(pt.plans)} งาน, ${formatBaht(pt.y, 0)}${cp}${kml}`;
              },
            },
          },
        },
        scales: {
          x: {
            title: { display: true, text: 'จำนวนงานบริการที่เสร็จสิ้น (ser_plans)', font: { family: 'IBM Plex Sans Thai', size: 12 } },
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
    const persons = data.persons || [];
    const branchesSet = new Set();
    persons.forEach((p) => {
      if (p.branch) branchesSet.add(p.branch);
    });
    const branches = Array.from(branchesSet).sort((a, b) => a.localeCompare(b, 'th'));

    const bSel = $('personBranchFilter');
    const prevB = state.branch;
    bSel.innerHTML = '<option value="">ทุกสาขา</option>';
    branches.forEach((b) => {
      const opt = document.createElement('option');
      opt.value = b;
      opt.textContent = b;
      bSel.appendChild(opt);
    });
    bSel.value = branches.includes(prevB) ? prevB : '';
    state.branch = bSel.value;

    const pSel = $('personNameFilter');
    const prevP = state.personFilter;
    pSel.innerHTML = '<option value="">ทุกคน</option>';
    persons.forEach((p) => {
      const opt = document.createElement('option');
      opt.value = p.name;
      opt.textContent = `${p.name} (${p.branch === 'ไม่ระบุ (ไม่มีแผนงาน)' ? 'ไม่มีแผน' : p.branch})`;
      pSel.appendChild(opt);
    });
    pSel.value = persons.some((p) => p.name === prevP) ? prevP : '';
    state.personFilter = pSel.value;
  }

  function personFlagBadge(p) {
    const total = p.flagged_txns_count || 0;
    if (total === 0) {
      return '<span class="badge normal">ปกติ</span>';
    }
    const parts = [];
    if (p.same_day_repeat_count > 0) parts.push(`ซ้ำวัน ${p.same_day_repeat_count}`);
    if (p.missing_odo_count > 0) parts.push(`ไม่กรอกไมล์ ${p.missing_odo_count}`);
    if (p.no_plan_txn_count > 0) parts.push(`ไม่มีแผน ${p.no_plan_txn_count}`);
    return `
      <span class="badge ${p.same_day_repeat_count > 0 || p.missing_odo_count > 0 ? 'warn' : 'info'}">${formatNumber(total)} รายการ</span>
      ${parts.length ? `<div class="cell-sub">${escapeHtml(parts.join(' · '))}</div>` : ''}
    `;
  }

  function openPersonDetail(p) {
    const sub = [
      `<span class="tag-chip">สาขา ${escapeHtml(p.branch)}</span>`,
      `<span class="tag-chip">ใช้รถ ${formatNumber(p.vehicle_count)} คัน</span>`,
      p.km_per_liter !== null
        ? `<span class="px-2 py-0.5 rounded-lg text-xs ${heatClass(p.kml_grade)}">${formatNumber(p.km_per_liter, 2)} กม./ลิตร</span>`
        : '',
    ].join('');

    const vehiclesHtml = (p.vehicles || []).map((v) => `
      <div class="flex items-center justify-between gap-2 py-2 border-b border-slate-100 last:border-0 text-xs">
        <div class="min-w-0">
          <div class="font-semibold text-slate-800">${v.car_id && v.car_id !== '-' ? `<span class="mono text-slate-500 mr-1">[${escapeHtml(v.car_id)}]</span>` : ''}${escapeHtml(v.plate)} <span class="tag-chip ml-1">${escapeHtml(v.branch)}</span></div>
          <div class="text-slate-500">เติม ${formatNumber(v.txns)} ครั้ง · แผนงาน ${formatNumber(v.plans)} (เสร็จ ${formatNumber(v.completed_plans)})</div>
        </div>
        <div class="text-right shrink-0">
          <div class="font-semibold text-slate-900 tabular-nums">${formatBaht(v.amount, 0)}</div>
          <div class="text-slate-500 tabular-nums">${formatNumber(v.liters, 2)} ลิตร</div>
        </div>
      </div>
    `).join('') || '<div class="text-xs text-slate-400 py-2">ไม่มีข้อมูลรถ</div>';

    const monthlyHtml = (p.monthly_breakdown || []).length > 1
      ? `
        <div class="detail-item-full">
          <div class="detail-label mb-1.5">สรุปยอดค่าน้ำมันรายเดือน (${formatNumber(p.monthly_breakdown.length)} เดือน)</div>
          <div class="rounded-xl border border-slate-200/80 px-3.5 py-1 bg-slate-50/50 max-h-44 overflow-y-auto">
            ${p.monthly_breakdown.map((m) => `
              <div class="flex items-center justify-between gap-2 py-1.5 border-b border-slate-100 last:border-0 text-xs">
                <div class="font-semibold text-slate-700">${escapeHtml(m.label)} <span class="mono text-slate-400 font-normal">(${escapeHtml(m.month)})</span></div>
                <div class="text-right tabular-nums">
                  <span class="font-semibold text-slate-900">${formatBaht(m.amount, 0)}</span>
                  <span class="text-slate-500"> · ${formatNumber(m.liters, 1)} ล. · ${formatNumber(m.completed_plans)}/${formatNumber(m.plans)} งาน</span>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      `
      : '';

    const txnsHtml = (p.recent_txns || []).map((t) => `
      <div class="flex items-center justify-between gap-2 py-2 border-b border-slate-100 last:border-0 text-xs">
        <div class="min-w-0">
          <div class="font-medium text-slate-800">${formatThaiDate(t.txn_date)} ${escapeHtml(t.txn_time)} · <span class="font-semibold">${escapeHtml(t.plate)}</span> · ${escapeHtml(t.fuel_type)}</div>
          <div class="text-slate-500 truncate">${escapeHtml(t.station)} · ไมล์ ${t.odometer > 0 ? formatNumber(t.odometer) : 'ไม่ระบุ'}${t.delta_km ? ` (+${formatNumber(t.delta_km)} กม.)` : ''}</div>
          ${t.flags && t.flags.length ? `<div class="mt-1">${flagBadges(t.flags)}</div>` : ''}
        </div>
        <div class="text-right shrink-0">
          <div class="font-semibold text-slate-900 tabular-nums">${formatBaht(t.amount, 2)}</div>
          <div class="text-slate-500 tabular-nums">${formatNumber(t.liters, 2)} ลิตร</div>
        </div>
      </div>
    `).join('') || '<div class="text-xs text-slate-400 py-2">ไม่มีรายการเติมน้ำมัน</div>';

    const jobsHtml = (p.recent_jobs || []).map((j) => `
      <div class="flex items-center justify-between gap-2 py-2 border-b border-slate-100 last:border-0 text-xs">
        <div class="min-w-0">
          <div class="font-medium text-slate-800 truncate">${escapeHtml(j.customer || '-')}</div>
          <div class="text-slate-500">${formatThaiDate(j.date)} · SO ${escapeHtml(j.so_no || '-')} · รถ ${escapeHtml(j.plate || '-')} (${escapeHtml(j.branch || '-')})</div>
        </div>
        <span class="badge ${j.completed ? 'completed' : 'pending'} shrink-0">${j.completed ? 'เสร็จสิ้น' : 'แพลน'}</span>
      </div>
    `).join('') || '<div class="text-xs text-slate-400 py-2">ไม่พบแผนงานบริการในช่วงเวลานี้</div>';

    const body = `
      <div class="detail-grid">
        <div>
          <div class="detail-label">ค่าน้ำมันรวม (ก่อน VAT / VAT)</div>
          <div class="detail-val font-bold text-brand-700">${formatBaht(p.total_amount, 2)}</div>
          <div class="text-xs text-slate-500">ก่อน VAT ${formatBaht(p.total_before_vat, 2)} · VAT ${formatBaht(p.total_vat, 2)}</div>
        </div>
        <div>
          <div class="detail-label">ปริมาณน้ำมัน & เฉลี่ยต่อครั้ง</div>
          <div class="detail-val">${formatNumber(p.total_liters, 2)} ลิตร (${formatNumber(p.txns)} ครั้ง)</div>
          <div class="text-xs text-slate-500">เฉลี่ย ${formatBaht(p.avg_per_txn, 0)}/ครั้ง · ${formatNumber(p.avg_price, 2)} ฿/ลิตร</div>
        </div>
        <div>
          <div class="detail-label">แผนงานบริการ (ser_plans)</div>
          <div class="detail-val">${formatNumber(p.plans)} งาน (เสร็จ ${formatNumber(p.completed_plans)}) · ${formatNumber(p.active_plan_days)} วันทำงาน</div>
          <div class="text-xs text-slate-500">ค่าเฉลี่ย/JOB ${p.cost_per_plan !== null ? formatBaht(p.cost_per_plan, 2) : '-'} · ${p.liters_per_plan !== null ? `${formatNumber(p.liters_per_plan, 2)} ลิตร/งาน` : '-'}</div>
        </div>
        <div>
          <div class="detail-label">ระยะทางและอัตราสิ้นเปลือง</div>
          <div class="detail-val">${p.valid_km > 0 ? `${formatNumber(p.valid_km)} กม.` : '-'}${p.km_per_plan !== null ? ` <span class="text-xs font-normal text-slate-500">(${formatNumber(p.km_per_plan, 2)} กม./งาน)</span>` : ''}</div>
          <div class="text-xs text-slate-500">${p.km_per_liter !== null ? `${formatNumber(p.km_per_liter, 2)} กม./ลิตร · ${formatNumber(p.baht_per_km, 2)} ฿/กม.` : 'ข้อมูลเลขไมล์ไม่เพียงพอ'}</div>
        </div>
        <div class="detail-item-full">
          <div class="detail-label mb-1">สรุปจุดควรตรวจสอบ (Audit Flags)</div>
          <div class="flex flex-wrap gap-2 text-xs">
            <span class="tag-chip">เติมซ้ำวันเดียว: ${formatNumber(p.same_day_repeat_count)}</span>
            <span class="tag-chip">ไม่กรอกเลขไมล์: ${formatNumber(p.missing_odo_count)}</span>
            <span class="tag-chip">เติมวันที่ไม่มีแผน: ${formatNumber(p.no_plan_txn_count)}</span>
          </div>
        </div>
        <div class="detail-item-full mt-1">
          <div class="detail-label mb-1.5">รถที่ใช้งานในช่วงเวลานี้ (${formatNumber(p.vehicle_count)} คัน)</div>
          <div class="rounded-xl border border-slate-200/80 px-3.5 py-1 bg-slate-50/50">${vehiclesHtml}</div>
        </div>
        ${monthlyHtml}
        <div class="detail-item-full">
          <div class="detail-label mb-1.5">ประวัติการเติมน้ำมันล่าสุด (ser_fleet_card)</div>
          <div class="rounded-xl border border-slate-200/80 px-3.5 py-1 bg-slate-50/50 max-h-52 overflow-y-auto">${txnsHtml}</div>
        </div>
        <div class="detail-item-full">
          <div class="detail-label mb-1.5">ตัวอย่างแผนงานบริการล่าสุด (ser_plans)</div>
          <div class="rounded-xl border border-slate-200/80 px-3.5 py-1 bg-slate-50/50 max-h-48 overflow-y-auto">${jobsHtml}</div>
        </div>
      </div>
    `;
    openModal(`วิเคราะห์รายบุคคล: ${p.name}`, sub, body);
  }

  function renderSummaryView() {
    const q = state.search.trim().toLowerCase();
    let rows = (state.data.persons || []).filter((p) => {
      if (state.branch && p.branch !== state.branch) return false;
      if (state.statusFilter === 'poor_eff' && p.kml_grade !== 'poor' && p.bpk_grade !== 'poor') return false;
      if (state.statusFilter === 'flagged' && (p.flagged_txns_count || 0) === 0) return false;
      if (state.statusFilter === 'multi_vehicle' && (p.vehicle_count || 0) <= 1) return false;
      if (state.statusFilter === 'no_plan' && (p.plans || 0) > 0) return false;
      if (state.kmlGradeFilter && (p.kml_grade || 'none') !== state.kmlGradeFilter) return false;
      if (state.bpkGradeFilter && (p.bpk_grade || 'none') !== state.bpkGradeFilter) return false;
      if (q) {
        const hay = p._searchText || `${p.name} ${p.branch} ${p.primary_plate}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sortKey = state.sortBy;
    rows.sort((a, b) => compareNullable(a[sortKey], b[sortKey], state.sortDir));

    state.filteredPersons = rows;
    $('personCountBadge').textContent = `แสดง ${formatNumber(rows.length)} คน`;

    const tbody = $('personsTableBody');
    const tfoot = $('personsTableFoot');

    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="10" class="empty-state">ไม่พบข้อมูลรายบุคคลที่ตรงกับเงื่อนไข</td></tr>';
      tfoot.innerHTML = '';
      return;
    }

    let sumPlans = 0;
    let sumCompleted = 0;
    let sumAmount = 0;
    let sumLiters = 0;
    let sumTxns = 0;
    let sumKm = 0;
    let sumFlagged = 0;
    let wKm = 0;
    let wLiters = 0;
    let wCost = 0;

    tbody.innerHTML = rows.map((p, idx) => {
      sumPlans += p.plans || 0;
      sumCompleted += p.completed_plans || 0;
      sumAmount += p.total_amount || 0;
      sumLiters += p.total_liters || 0;
      sumTxns += p.txns || 0;
      sumKm += p.valid_km || 0;
      sumFlagged += p.flagged_txns_count || 0;
      if (p.km_per_liter && p.valid_km > 0) {
        wKm += p.valid_km;
        wLiters += (p.valid_km_liters > 0 ? p.valid_km_liters : p.valid_km / p.km_per_liter);
        wCost += (p.valid_km_cost > 0 ? p.valid_km_cost : p.valid_km * p.baht_per_km);
      }

      const extraVeh = (p.vehicle_count || 0) > 1
        ? `<span class="tag-chip ml-1 bg-amber-50 text-amber-700">+${p.vehicle_count - 1} คัน</span>`
        : '';

      return `
        <tr data-idx="${idx}">
          <td>
            <div class="cell-primary">${escapeHtml(p.name)}</div>
            <div class="cell-sub"><span class="tag-chip">${escapeHtml(p.branch)}</span> · ${escapeHtml(p.main_fuel)}</div>
          </td>
          <td>
            <div class="font-medium text-slate-800">${escapeHtml(p.primary_plate)}${extraVeh}</div>
            <div class="cell-sub">${formatNumber(p.vehicle_count)} คัน · ${formatNumber(p.active_months || 1)} เดือน</div>
          </td>
          <td class="text-right tabular-nums">
            <div class="font-medium">${formatNumber(p.plans)}</div>
            <div class="cell-sub">เสร็จ ${formatNumber(p.completed_plans)}</div>
          </td>
          <td class="text-right tabular-nums">
            <div class="font-semibold text-slate-900">${formatNumber(p.total_amount, 0)}</div>
            <div class="cell-sub">${formatNumber(p.txns)} ครั้ง</div>
          </td>
          <td class="text-right tabular-nums">
            <div>${formatNumber(p.total_liters, 2)}</div>
            <div class="cell-sub">${formatNumber(p.avg_price, 2)} ฿/ล.</div>
          </td>
          <td class="text-right tabular-nums">
            <div>${p.valid_km > 0 ? formatNumber(p.valid_km) : '<span class="text-slate-400">-</span>'}</div>
            ${p.km_per_plan !== null ? `<div class="cell-sub">${formatNumber(p.km_per_plan, 1)} กม./งาน</div>` : ''}
          </td>
          <td class="text-right tabular-nums font-bold text-rose-600">${p.cost_per_plan !== null ? formatNumber(p.cost_per_plan, 2) : '<span class="text-slate-400 font-normal">-</span>'}</td>
          <td class="${heatClass(p.kml_grade)}">${p.km_per_liter !== null ? formatNumber(p.km_per_liter, 2) : '-'}</td>
          <td class="${heatClass(p.bpk_grade)}">${p.baht_per_km !== null ? formatNumber(p.baht_per_km, 2) : '-'}</td>
          <td class="text-center">${personFlagBadge(p)}</td>
        </tr>
      `;
    }).join('');

    const totalCostPerJob = sumCompleted > 0 ? sumAmount / sumCompleted : null;
    const totalKml = wLiters > 0 ? wKm / wLiters : null;
    const totalBpk = wKm > 0 ? wCost / wKm : null;

    tfoot.innerHTML = `
      <tr>
        <td colspan="2" class="text-right">รวมทั้งหมด (${formatNumber(rows.length)} คน)</td>
        <td class="text-right">
          <div>${formatNumber(sumPlans)}</div>
          <div class="text-[11px] font-normal text-slate-500">เสร็จ ${formatNumber(sumCompleted)}</div>
        </td>
        <td class="text-right">
          <div>${formatNumber(sumAmount, 0)}</div>
          <div class="text-[11px] font-normal text-slate-500">${formatNumber(sumTxns)} ครั้ง</div>
        </td>
        <td class="text-right">${formatNumber(sumLiters, 2)}</td>
        <td class="text-right">
          <div>${sumKm > 0 ? formatNumber(sumKm) : '-'}</div>
          ${sumKm > 0 && sumCompleted > 0 ? `<div class="text-[11px] font-normal text-slate-500">${formatNumber(sumKm / sumCompleted, 1)} กม./งาน</div>` : ''}
        </td>
        <td class="text-right text-rose-600">${totalCostPerJob !== null ? formatNumber(totalCostPerJob, 2) : '-'}</td>
        <td class="text-center">${totalKml !== null ? formatNumber(totalKml, 2) : '-'}</td>
        <td class="text-center">${totalBpk !== null ? formatNumber(totalBpk, 2) : '-'}</td>
        <td class="text-center">${formatNumber(sumFlagged)} รายการ</td>
      </tr>
    `;
  }

  function renderMonthlyView() {
    const q = state.search.trim().toLowerCase();
    const rows = (state.data.person_monthly || []).filter((r) => {
      if (state.personFilter && r.name !== state.personFilter) return false;
      if (state.branch && r.branch !== state.branch) return false;
      if (state.kmlGradeFilter && (r.kml_grade || 'none') !== state.kmlGradeFilter) return false;
      if (state.bpkGradeFilter && (r.bpk_grade || 'none') !== state.bpkGradeFilter) return false;
      if (q) {
        const hay = `${r.name} ${r.branch} ${r.month} ${(r.plates || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const monthlyKeyMap = {
      total_amount: 'amount',
      total_liters: 'liters',
      valid_km: 'distance_km',
    };
    const mSortKey = monthlyKeyMap[state.sortBy] || state.sortBy;
    rows.sort((a, b) => {
      const cmp = compareNullable(a[mSortKey], b[mSortKey], state.sortDir);
      if (cmp !== 0) return cmp;
      return compareNullable(a.month, b.month, 'desc');
    });

    state.filteredMonthly = rows;
    $('personCountBadge').textContent = `แสดง ${formatNumber(rows.length)} แถวรายเดือน`;

    const tbody = $('personMonthlyTableBody');
    const tfoot = $('personMonthlyTableFoot');

    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="11" class="empty-state">ไม่พบข้อมูลรายเดือนที่ตรงกับเงื่อนไข (ลองเลือกช่วงเวลา 3 เดือน, 6 เดือน หรือ ปีนี้)</td></tr>';
      tfoot.innerHTML = '';
      return;
    }

    let sumPlans = 0;
    let sumCompleted = 0;
    let sumAmount = 0;
    let sumLiters = 0;
    let sumKm = 0;
    let wKm = 0;
    let wLiters = 0;
    let wCost = 0;

    tbody.innerHTML = rows.map((r) => {
      sumPlans += r.plans || 0;
      sumCompleted += r.completed_plans || 0;
      sumAmount += r.amount || 0;
      sumLiters += r.liters || 0;
      sumKm += r.distance_km || 0;
      if (r.km_per_liter && r.distance_km > 0) {
        wKm += r.distance_km;
        wLiters += (r.valid_km_liters > 0 ? r.valid_km_liters : r.distance_km / r.km_per_liter);
        wCost += (r.valid_km_cost > 0 ? r.valid_km_cost : r.distance_km * r.baht_per_km);
      }
      const platesText = (r.plates || []).join(', ') || '-';
      return `
        <tr class="cursor-default">
          <td>
            <div class="cell-primary">${escapeHtml(r.name)}</div>
            <div class="cell-sub">${escapeHtml(r.branch)}</div>
          </td>
          <td class="mono font-semibold text-slate-700">${escapeHtml(r.month)}<div class="cell-sub font-sans font-normal">${escapeHtml(r.month_label || '')}</div></td>
          <td class="text-xs text-slate-700 max-w-[200px] truncate" title="${escapeHtml(platesText)}">${escapeHtml(platesText)}</td>
          <td class="text-right tabular-nums">
            <div class="font-medium">${formatNumber(r.plans)}</div>
            <div class="cell-sub">เสร็จ ${formatNumber(r.completed_plans)}</div>
          </td>
          <td class="text-right tabular-nums font-semibold text-slate-900">${formatNumber(r.amount, 0)}</td>
          <td class="text-right tabular-nums">${formatNumber(r.liters, 2)}</td>
          <td class="text-right tabular-nums">
            <div>${r.distance_km > 0 ? formatNumber(r.distance_km) : '-'}</div>
            ${r.km_per_plan !== null ? `<div class="cell-sub">${formatNumber(r.km_per_plan, 1)} กม./งาน</div>` : ''}
          </td>
          <td class="text-right tabular-nums">${formatNumber(r.avg_price, 2)}</td>
          <td class="text-right tabular-nums font-bold text-rose-600">${r.cost_per_plan !== null ? formatNumber(r.cost_per_plan, 2) : '-'}</td>
          <td class="${heatClass(r.kml_grade)}">${r.km_per_liter !== null ? formatNumber(r.km_per_liter, 2) : '-'}</td>
          <td class="${heatClass(r.bpk_grade)}">${r.baht_per_km !== null ? formatNumber(r.baht_per_km, 2) : '-'}</td>
        </tr>
      `;
    }).join('');

    const totalAvgPrice = sumLiters > 0 ? sumAmount / sumLiters : 0;
    const totalCostPerJob = sumCompleted > 0 ? sumAmount / sumCompleted : null;
    const totalKml = wLiters > 0 ? wKm / wLiters : null;
    const totalBpk = wKm > 0 ? wCost / wKm : null;

    tfoot.innerHTML = `
      <tr>
        <td colspan="3" class="text-right">รวมทั้งหมด</td>
        <td class="text-right">
          <div>${formatNumber(sumPlans)}</div>
          <div class="text-[11px] font-normal text-slate-500">เสร็จ ${formatNumber(sumCompleted)}</div>
        </td>
        <td class="text-right">${formatNumber(sumAmount, 0)}</td>
        <td class="text-right">${formatNumber(sumLiters, 2)}</td>
        <td class="text-right">
          <div>${sumKm > 0 ? formatNumber(sumKm) : '-'}</div>
          ${sumKm > 0 && sumCompleted > 0 ? `<div class="text-[11px] font-normal text-slate-500">${formatNumber(sumKm / sumCompleted, 1)} กม./งาน</div>` : ''}
        </td>
        <td class="text-right">${formatNumber(totalAvgPrice, 2)}</td>
        <td class="text-right text-rose-600">${totalCostPerJob !== null ? formatNumber(totalCostPerJob, 2) : '-'}</td>
        <td class="text-center">${totalKml !== null ? formatNumber(totalKml, 2) : '-'}</td>
        <td class="text-center">${totalBpk !== null ? formatNumber(totalBpk, 2) : '-'}</td>
      </tr>
    `;
  }

  function renderPersonVehiclesView() {
    const q = state.search.trim().toLowerCase();
    const rows = (state.data.person_vehicles || []).filter((r) => {
      if (state.personFilter && r.name !== state.personFilter) return false;
      if (state.branch && r.branch !== state.branch && r.vehicle_branch !== state.branch) return false;
      if (state.kmlGradeFilter && (r.kml_grade || 'none') !== state.kmlGradeFilter) return false;
      if (state.bpkGradeFilter && (r.bpk_grade || 'none') !== state.bpkGradeFilter) return false;
      if (q) {
        const hay = `${r.name} ${r.branch} ${r.car_id} ${r.plate} ${r.vehicle_branch}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const pvKeyMap = {
      total_amount: 'amount',
      total_liters: 'liters',
      valid_km: 'distance_km',
      flagged_txns_count: 'amount',
      month: 'amount',
    };
    const pvSortKey = pvKeyMap[state.sortBy] || state.sortBy;
    rows.sort((a, b) => compareNullable(a[pvSortKey], b[pvSortKey], state.sortDir));

    state.filteredPersonVehicles = rows;
    $('personCountBadge').textContent = `แสดง ${formatNumber(rows.length)} คู่ (พนักงาน × รถ)`;

    const tbody = $('personVehiclesTableBody');
    const tfoot = $('personVehiclesTableFoot');

    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="10" class="empty-state">ไม่พบข้อมูลการจับคู่พนักงาน × รถยนต์ที่ตรงกับเงื่อนไข</td></tr>';
      tfoot.innerHTML = '';
      return;
    }

    let sumPlans = 0;
    let sumCompleted = 0;
    let sumAmount = 0;
    let sumLiters = 0;
    let sumTxns = 0;
    let sumKm = 0;
    let wKm = 0;
    let wLiters = 0;
    let wCost = 0;

    tbody.innerHTML = rows.map((r) => {
      sumPlans += r.plans || 0;
      sumCompleted += r.completed_plans || 0;
      sumAmount += r.amount || 0;
      sumLiters += r.liters || 0;
      sumTxns += r.txns || 0;
      sumKm += r.distance_km || 0;
      if (r.km_per_liter && r.distance_km > 0) {
        wKm += r.distance_km;
        wLiters += (r.valid_km_liters > 0 ? r.valid_km_liters : r.distance_km / r.km_per_liter);
        wCost += (r.valid_km_cost > 0 ? r.valid_km_cost : r.distance_km * r.baht_per_km);
      }

      return `
        <tr class="cursor-default">
          <td>
            <div class="cell-primary">${escapeHtml(r.name)}</div>
            <div class="cell-sub">${escapeHtml(r.branch)}</div>
          </td>
          <td>
            <div class="font-medium text-slate-900">
              ${r.car_id && r.car_id !== '-' ? `<span class="mono text-slate-500 mr-1">[${escapeHtml(r.car_id)}]</span>` : ''}${escapeHtml(r.plate)}
              <span class="tag-chip ml-1">${escapeHtml(r.vehicle_branch)}</span>
            </div>
          </td>
          <td class="text-right tabular-nums">
            <div class="font-medium">${formatNumber(r.plans)}</div>
            <div class="cell-sub">เสร็จ ${formatNumber(r.completed_plans)}</div>
          </td>
          <td class="text-right tabular-nums">
            <div class="font-semibold text-slate-900">${formatNumber(r.amount, 0)}</div>
            <div class="cell-sub">${formatNumber(r.txns)} ครั้ง</div>
          </td>
          <td class="text-right tabular-nums">${formatNumber(r.liters, 2)}</td>
          <td class="text-right tabular-nums">
            <div>${r.distance_km > 0 ? formatNumber(r.distance_km) : '-'}</div>
            ${r.km_per_plan !== null ? `<div class="cell-sub">${formatNumber(r.km_per_plan, 1)} กม./งาน</div>` : ''}
          </td>
          <td class="text-right tabular-nums">${formatNumber(r.avg_price, 2)}</td>
          <td class="text-right tabular-nums font-bold text-rose-600">${r.cost_per_plan !== null ? formatNumber(r.cost_per_plan, 2) : '-'}</td>
          <td class="${heatClass(r.kml_grade)}">${r.km_per_liter !== null ? formatNumber(r.km_per_liter, 2) : '-'}</td>
          <td class="${heatClass(r.bpk_grade)}">${r.baht_per_km !== null ? formatNumber(r.baht_per_km, 2) : '-'}</td>
        </tr>
      `;
    }).join('');

    const totalAvgPrice = sumLiters > 0 ? sumAmount / sumLiters : 0;
    const totalCostPerJob = sumCompleted > 0 ? sumAmount / sumCompleted : null;
    const totalKml = wLiters > 0 ? wKm / wLiters : null;
    const totalBpk = wKm > 0 ? wCost / wKm : null;

    tfoot.innerHTML = `
      <tr>
        <td colspan="2" class="text-right">รวมทั้งหมด</td>
        <td class="text-right">
          <div>${formatNumber(sumPlans)}</div>
          <div class="text-[11px] font-normal text-slate-500">เสร็จ ${formatNumber(sumCompleted)}</div>
        </td>
        <td class="text-right">
          <div>${formatNumber(sumAmount, 0)}</div>
          <div class="text-[11px] font-normal text-slate-500">${formatNumber(sumTxns)} ครั้ง</div>
        </td>
        <td class="text-right">${formatNumber(sumLiters, 2)}</td>
        <td class="text-right">${sumKm > 0 ? formatNumber(sumKm) : '-'}</td>
        <td class="text-right">${formatNumber(totalAvgPrice, 2)}</td>
        <td class="text-right text-rose-600">${totalCostPerJob !== null ? formatNumber(totalCostPerJob, 2) : '-'}</td>
        <td class="text-center">${totalKml !== null ? formatNumber(totalKml, 2) : '-'}</td>
        <td class="text-center">${totalBpk !== null ? formatNumber(totalBpk, 2) : '-'}</td>
      </tr>
    `;
  }

  function syncSortUi() {
    const sel = $('personSortSelect');
    if (sel) {
      const hasOpt = Array.from(sel.options).some((o) => o.value === state.sortBy);
      if (hasOpt) sel.value = state.sortBy;
    }
    const dirLabel = $('personSortDirLabel');
    const dirIcon = $('personSortDirIcon');
    if (dirLabel) dirLabel.textContent = state.sortDir === 'asc' ? 'น้อย → มาก' : 'มาก → น้อย';
    if (dirIcon) dirIcon.textContent = state.sortDir === 'asc' ? '↑' : '↓';

    document.querySelectorAll('th.sortable-th[data-sort]').forEach((th) => {
      const active = th.dataset.sort === state.sortBy;
      th.classList.toggle('sort-active', active);
      const ind = th.querySelector('.sort-ind');
      if (ind) {
        ind.textContent = active ? (state.sortDir === 'asc' ? '↑' : '↓') : '⇅';
      }
    });
  }

  function renderActiveView() {
    if (!state.data) return;
    $('viewPersonSummaryWrap').classList.toggle('hidden', state.view !== 'summary');
    $('viewPersonMonthlyWrap').classList.toggle('hidden', state.view !== 'monthly');
    $('viewPersonVehiclesWrap').classList.toggle('hidden', state.view !== 'vehicles');

    $('personNameFilter').classList.toggle('hidden', state.view === 'summary');
    $('personStatusFilter').classList.toggle('hidden', state.view !== 'summary');
    syncSortUi();

    if (state.view === 'summary') renderSummaryView();
    else if (state.view === 'monthly') renderMonthlyView();
    else renderPersonVehiclesView();
  }

  function exportCsv() {
    if (!state.data) return;
    const lines = [];
    let filename = '';

    if (state.view === 'monthly') {
      if (!state.filteredMonthly.length) return;
      lines.push(['ชื่อพนักงาน', 'สาขา', 'ประจำเดือน', 'รถที่ใช้', 'จำนวนงาน', 'งานที่เสร็จ', 'ค่าน้ำมัน(บาท)', 'จำนวนลิตร', 'ระยะทาง(กม.)', 'เฉลี่ย/ลิตร', 'ค่าเฉลี่ย/JOB', 'กม./ลิตร', 'บาท/กม.'].join(','));
      state.filteredMonthly.forEach((r) => {
        lines.push([
          r.name, r.branch, r.month, (r.plates || []).join(' / '), r.plans, r.completed_plans,
          r.amount, r.liters, r.distance_km, r.avg_price, r.cost_per_plan ?? '',
          r.km_per_liter ?? '', r.baht_per_km ?? '',
        ].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(','));
      });
      filename = `fuel_person_monthly_${state.data.meta.start_date}_${state.data.meta.end_date}.csv`;
    } else if (state.view === 'vehicles') {
      if (!state.filteredPersonVehicles.length) return;
      lines.push(['ชื่อพนักงาน', 'สาขาพนักงาน', 'CAR ID', 'ทะเบียนรถ', 'สาขารถ', 'จำนวนงาน', 'งานที่เสร็จ', 'จำนวนครั้งเติม', 'ค่าน้ำมัน(บาท)', 'จำนวนลิตร', 'ระยะทาง(กม.)', 'เฉลี่ย/ลิตร', 'ค่าเฉลี่ย/JOB', 'กม./ลิตร', 'บาท/กม.'].join(','));
      state.filteredPersonVehicles.forEach((r) => {
        lines.push([
          r.name, r.branch, r.car_id, r.plate, r.vehicle_branch, r.plans, r.completed_plans,
          r.txns, r.amount, r.liters, r.distance_km, r.avg_price, r.cost_per_plan ?? '',
          r.km_per_liter ?? '', r.baht_per_km ?? '',
        ].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(','));
      });
      filename = `fuel_person_vehicles_${state.data.meta.start_date}_${state.data.meta.end_date}.csv`;
    } else {
      if (!state.filteredPersons.length) return;
      lines.push(['ชื่อพนักงาน', 'สาขา', 'รถหลัก', 'จำนวนรถที่ใช้', 'จำนวนงาน', 'งานที่เสร็จ', 'จำนวนครั้งเติม', 'ค่าน้ำมันรวม(บาท)', 'จำนวนลิตร', 'ระยะทาง(กม.)', 'เฉลี่ย/ลิตร', 'ค่าเฉลี่ย/JOB', 'กม./ลิตร', 'บาท/กม.', 'จุดควรตรวจ(รายการ)'].join(','));
      state.filteredPersons.forEach((p) => {
        lines.push([
          p.name, p.branch, p.primary_plate, p.vehicle_count, p.plans, p.completed_plans,
          p.txns, p.total_amount, p.total_liters, p.valid_km, p.avg_price, p.cost_per_plan ?? '',
          p.km_per_liter ?? '', p.baht_per_km ?? '', p.flagged_txns_count,
        ].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(','));
      });
      filename = `fuel_persons_${state.data.meta.start_date}_${state.data.meta.end_date}.csv`;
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
    (data.persons || []).forEach((p) => {
      if (p._searchText === undefined) {
        const plates = (p.vehicles || []).map((v) => `${v.car_id} ${v.plate}`).join(' ');
        p._searchText = `${p.name} ${p.branch} ${p.primary_plate} ${plates}`.toLowerCase();
      }
    });
    state.data = data;
    renderKpis(data);
    renderTopChart(data);
    renderScatterChart(data);
    populateDropdowns(data);
    renderActiveView();
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('personsTableBody')?.addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-idx]');
      if (!tr) return;
      const p = state.filteredPersons[Number(tr.dataset.idx)];
      if (p) openPersonDetail(p);
    });

    document.querySelectorAll('.person-top-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.topMetric = btn.dataset.metric;
        document.querySelectorAll('.person-top-tab').forEach((b) => b.classList.toggle('active', b === btn));
        if (state.data) renderTopChart(state.data);
      });
    });

    document.querySelectorAll('.person-view-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.view = btn.dataset.view;
        document.querySelectorAll('.person-view-tab').forEach((b) => b.classList.toggle('active', b === btn));
        renderActiveView();
      });
    });

    const debouncedRender = debounce(() => renderActiveView(), 180);
    $('personSearchInput').addEventListener('input', (e) => {
      state.search = e.target.value;
      debouncedRender();
    });
    $('personNameFilter').addEventListener('change', (e) => {
      state.personFilter = e.target.value;
      renderActiveView();
    });
    $('personBranchFilter').addEventListener('change', (e) => {
      state.branch = e.target.value;
      renderActiveView();
    });
    $('personStatusFilter').addEventListener('change', (e) => {
      state.statusFilter = e.target.value;
      renderActiveView();
    });
    $('personKmlGradeFilter')?.addEventListener('change', (e) => {
      state.kmlGradeFilter = e.target.value;
      e.target.classList.toggle('border-brand-600', Boolean(state.kmlGradeFilter));
      e.target.classList.toggle('bg-brand-50', Boolean(state.kmlGradeFilter));
      renderActiveView();
    });
    $('personBpkGradeFilter')?.addEventListener('change', (e) => {
      state.bpkGradeFilter = e.target.value;
      e.target.classList.toggle('border-brand-600', Boolean(state.bpkGradeFilter));
      e.target.classList.toggle('bg-brand-50', Boolean(state.bpkGradeFilter));
      renderActiveView();
    });
    $('personSortSelect').addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      renderActiveView();
    });
    $('personSortDirBtn')?.addEventListener('click', () => {
      state.sortDir = state.sortDir === 'desc' ? 'asc' : 'desc';
      renderActiveView();
    });
    document.querySelectorAll('th.sortable-th[data-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.dataset.sort;
        if (state.sortBy === key) {
          state.sortDir = state.sortDir === 'desc' ? 'asc' : 'desc';
        } else {
          state.sortBy = key;
          state.sortDir = 'desc';
        }
        renderActiveView();
      });
    });
    $('exportPersonCsvBtn').addEventListener('click', exportCsv);

    initShell(loadPage);
  });
})();
