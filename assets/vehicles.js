(() => {
  'use strict';

  const {
    $, escapeHtml, formatNumber, formatBaht, formatThaiDate, debounce,
    fetchFuelData, openModal, initShell, limitStatusBadge, flagBadges,
    heatClass, gradeKmlClient, gradeBpkClient, compareNullable,
  } = window.FuelApp;

  const state = {
    data: null,
    view: 'summary', // 'summary' | 'monthly' | 'pivot'
    pivotMode: 'by_province', // 'by_province' | 'by_branch'
    trendTarget: '__top5__', // '__top5__' | '__fleet__' | plate_key
    trendMetric: 'amount', // 'amount' | 'km_per_liter' | 'baht_per_km' | 'cost_per_plan' | 'distance_km'
    trendAvailableMonths: [],
    trendSelectedMonths: null, // null = all months, or Set<string>
    filteredVehicles: [],
    filteredMonthly: [],
    search: '',
    plateFilter: '',
    branch: '',
    limitFilter: '',
    kmlGradeFilter: '',
    bpkGradeFilter: '',
    sortBy: 'total_amount',
    sortDir: 'desc', // 'desc' | 'asc'
    charts: {
      limitCompare: null,
      scatter: null,
      trendLine: null,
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

    const tSel = $('vehTrendTargetSelect');
    if (tSel) {
      const prevT = state.trendTarget;
      tSel.innerHTML = [
        '<option value="__top5__">เปรียบเทียบ Top 5 รถใช้น้ำมันสูงสุด</option>',
        '<option value="__fleet__">ภาพรวมฟลีท (ทุกคัน)</option>',
      ].join('');
      (data.vehicles || []).forEach((v) => {
        const opt = document.createElement('option');
        opt.value = v.plate_key;
        const driverLabel = v.driver && v.driver !== '-' && !v.plate.includes(`(${v.driver})`) ? ` · ${v.driver}` : '';
        opt.textContent = `${v.car_id !== '-' ? `[${v.car_id}] ` : ''}${v.plate}${driverLabel} (${v.branch})`;
        tSel.appendChild(opt);
      });
      const validTargets = new Set(['__top5__', '__fleet__', ...(data.vehicles || []).map((v) => v.plate_key)]);
      tSel.value = validTargets.has(prevT) ? prevT : '__top5__';
      state.trendTarget = tSel.value;
    }
  }

  function formatMonthShort(ym) {
    if (!ym || ym.length < 7) return ym || '';
    const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    const y = Number(ym.slice(0, 4));
    const m = Number(ym.slice(5, 7));
    return `${THAI_MONTHS[Math.max(1, Math.min(12, m)) - 1]} ${String(y + 543).slice(-2)}`;
  }

  function renderTrendMonthBar(rawMonthKeys) {
    const bar = $('vehTrendMonthBar');
    if (!bar) return;
    if (!rawMonthKeys || rawMonthKeys.length < 2) {
      bar.classList.add('hidden');
      bar.innerHTML = '';
      return;
    }
    bar.classList.remove('hidden');
    const isAll = state.trendSelectedMonths === null;
    const allCls = isAll
      ? 'bg-brand-600 text-white border-brand-600 font-semibold'
      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 font-medium';
    const chipsHtml = rawMonthKeys.map((mk) => {
      const selected = isAll || state.trendSelectedMonths.has(mk);
      const cls = selected
        ? 'bg-brand-50 text-brand-700 border-brand-600/40 font-semibold'
        : 'bg-white text-slate-400 border-slate-200 hover:text-slate-700 hover:bg-slate-50 font-medium';
      return `<button type="button" class="veh-trend-month-chip px-2.5 py-1 rounded-lg border text-xs transition-colors cursor-pointer" data-month="${escapeHtml(mk)}">${escapeHtml(formatMonthShort(mk))}</button>`.replace('class="veh-trend-month-chip', `class="veh-trend-month-chip ${cls}`);
    }).join('');

    bar.innerHTML = `
      <span class="text-xs font-medium text-slate-500 mr-1">เลือกเดือนบนกราฟ:</span>
      <button type="button" class="veh-trend-month-all px-2.5 py-1 rounded-lg border text-xs transition-colors cursor-pointer ${allCls}">ทุกเดือน (${rawMonthKeys.length})</button>
      ${chipsHtml}
    `;
  }

  function renderVehicleTrendLineChart(data) {
    destroyChart('trendLine');
    const canvas = $('vehicleTrendLineChart');
    if (!canvas) return;

    const metric = state.trendMetric;
    const target = state.trendTarget;
    const palette = ['#0d6b57', '#0284c7', '#f59e0b', '#e11d48', '#7c3aed'];

    const metricMeta = {
      amount: { label: 'ค่าน้ำมัน (บาท)', unit: '฿', decimals: 0 },
      km_per_liter: { label: 'อัตราสิ้นเปลือง (กม./ลิตร)', unit: 'กม./ลิตร', decimals: 2 },
      baht_per_km: { label: 'ค่าใช้จ่ายต่อระยะทาง (บาท/กม.)', unit: '฿/กม.', decimals: 2 },
      cost_per_plan: { label: 'ค่าเฉลี่ยน้ำมันต่อ JOB (บาท/งาน)', unit: '฿/JOB', decimals: 0 },
      distance_km: { label: 'ระยะทางที่วิ่งได้ (กม.)', unit: 'กม.', decimals: 0 },
    };
    const mInfo = metricMeta[metric] || metricMeta.amount;

    const vehMonthly = data.vehicle_monthly || [];
    const periodMonths = Array.from(new Set(vehMonthly.map((r) => r.month).filter(Boolean))).sort();
    const useCmp3m = periodMonths.length < 2 && Boolean(data.comparison_3m?.month_keys?.length);

    const rawMonthKeys = useCmp3m ? [...data.comparison_3m.month_keys] : periodMonths;
    const prevAvailKey = state.trendAvailableMonths.join(',');
    const nextAvailKey = rawMonthKeys.join(',');
    if (prevAvailKey !== nextAvailKey) {
      state.trendAvailableMonths = rawMonthKeys;
      state.trendSelectedMonths = null;
    }
    renderTrendMonthBar(rawMonthKeys);

    let monthKeys = state.trendSelectedMonths
      ? rawMonthKeys.filter((mk) => state.trendSelectedMonths.has(mk))
      : [...rawMonthKeys];
    if (monthKeys.length === 0) monthKeys = [...rawMonthKeys];

    let labels = monthKeys.map((mk) => formatMonthShort(mk));
    const datasets = [];
    let subtitleText = '';
    const periodSpan = labels.length > 1
      ? `${labels[0]} – ${labels[labels.length - 1]}`
      : (labels[0] || '');

    // Lookup helpers
    const vehByKey = new Map((data.vehicles || []).map((v) => [v.plate_key, v]));

    if (useCmp3m) {
      const cmp = data.comparison_3m;
      const cmpByPlate = new Map((cmp.by_vehicle || []).map((v) => [v.plate, v]));

      if (target === '__fleet__') {
        const cmpMonthsByKey = new Map((cmp.months || []).map((m) => [m.month, m]));
        datasets.push({
          label: `ภาพรวมฟลีท · ${mInfo.label}`,
          data: monthKeys.map((mk) => {
            const md = cmpMonthsByKey.get(mk);
            if (!md) return null;
            const val = md[metric];
            return val !== undefined && val !== null && (metric !== 'distance_km' || val > 0) ? val : null;
          }),
          borderColor: '#0d6b57',
          backgroundColor: 'rgba(13, 107, 87, 0.12)',
          borderWidth: 2.8,
          pointRadius: 4.5,
          pointHoverRadius: 7,
          tension: 0.3,
          fill: true,
          spanGaps: true,
        });
        subtitleText = `ภาพรวมฟลีท (ทุกคัน) · แนวโน้มย้อนหลัง 3 เดือน (${periodSpan})`;
      } else if (target === '__top5__') {
        const top5 = (cmp.by_vehicle || []).slice(0, 5);
        top5.forEach((v, idx) => {
          const color = palette[idx % palette.length];
          datasets.push({
            label: v.plate,
            data: monthKeys.map((mk) => {
              const md = v.months?.[mk];
              if (!md) return null;
              const val = md[metric];
              if (val === undefined || val === null) return null;
              if ((metric === 'amount' || metric === 'distance_km') && val <= 0) return null;
              return val;
            }),
            borderColor: color,
            backgroundColor: color,
            borderWidth: 2.5,
            pointRadius: 4,
            pointHoverRadius: 6.5,
            tension: 0.28,
            fill: false,
            spanGaps: true,
          });
        });
        subtitleText = `เปรียบเทียบ Top 5 รถใช้น้ำมันสูงสุด · แนวโน้มย้อนหลัง 3 เดือน (${periodSpan})`;
      } else {
        const selVeh = vehByKey.get(target);
        const cmpVeh = selVeh ? cmpByPlate.get(selVeh.plate) : null;
        if (cmpVeh) {
          datasets.push({
            label: `${cmpVeh.plate} · ${mInfo.label}`,
            data: monthKeys.map((mk) => {
              const md = cmpVeh.months?.[mk];
              if (!md) return null;
              const val = md[metric];
              if (val === undefined || val === null) return null;
              if ((metric === 'amount' || metric === 'distance_km') && val <= 0) return null;
              return val;
            }),
            borderColor: '#0d6b57',
            backgroundColor: 'rgba(13, 107, 87, 0.12)',
            borderWidth: 2.8,
            pointRadius: 5,
            pointHoverRadius: 7.5,
            tension: 0.3,
            fill: true,
            spanGaps: true,
          });
          if (metric === 'amount' && cmpVeh.monthly_limit > 0) {
            datasets.push({
              label: `วงเงินบัตร/เดือน (${formatBaht(cmpVeh.monthly_limit, 0)})`,
              data: monthKeys.map(() => cmpVeh.monthly_limit),
              borderColor: '#ef4444',
              borderWidth: 1.8,
              borderDash: [6, 4],
              pointRadius: 0,
              fill: false,
            });
          }
          subtitleText = `ทะเบียน ${cmpVeh.plate} (${cmpVeh.branch}) · แนวโน้มย้อนหลัง 3 เดือน (${periodSpan})`;
        } else if (selVeh) {
          // รถสำนักงาน/รถที่ไม่อยู่ใน comparison_3m: แสดงแนวโน้มรายวันตามรอบการเติมจริงในเดือนนี้
          const txns = (data.rows || [])
            .filter((r) => r.plate_key === selVeh.plate_key)
            .slice()
            .sort((a, b) => `${a.txn_date} ${a.txn_time}`.localeCompare(`${b.txn_date} ${b.txn_time}`));
          labels = txns.map((t) => formatThaiDate(t.txn_date));
          datasets.push({
            label: `${selVeh.plate} · ยอดเติมแต่ละครั้ง (บาท)`,
            data: txns.map((t) => (metric === 'distance_km' ? (t.delta_km ?? null) : t.amount)),
            borderColor: '#0d6b57',
            backgroundColor: 'rgba(13, 107, 87, 0.12)',
            borderWidth: 2.5,
            pointRadius: 4.5,
            tension: 0.28,
            fill: true,
            spanGaps: true,
          });
          subtitleText = `ทะเบียน ${selVeh.plate} · แสดงแนวโน้มตามรอบการเติมน้ำมันในช่วงเวลาที่เลือก (${txns.length} ครั้ง)`;
        }
      }
    } else {
      // Index vehicle_monthly by plate_key|month
      const vmIndex = new Map();
      vehMonthly.forEach((r) => {
        vmIndex.set(`${r.plate_key}|${r.month}`, r);
      });

      if (target === '__fleet__') {
        const fleetByMonth = new Map();
        monthKeys.forEach((mk) => {
          fleetByMonth.set(mk, { amount: 0, completed: 0, distance_km: 0, wKm: 0, wLiters: 0, wCost: 0 });
        });
        vehMonthly.forEach((r) => {
          const agg = fleetByMonth.get(r.month);
          if (!agg) return;
          agg.amount += r.amount || 0;
          agg.completed += r.completed_plans || 0;
          agg.distance_km += r.distance_km || 0;
          if (r.km_per_liter && r.distance_km > 0) {
            agg.wKm += r.distance_km;
            agg.wLiters += (r.valid_km_liters > 0 ? r.valid_km_liters : r.distance_km / r.km_per_liter);
            agg.wCost += (r.valid_km_cost > 0 ? r.valid_km_cost : r.distance_km * r.baht_per_km);
          }
        });

        datasets.push({
          label: `ภาพรวมฟลีท · ${mInfo.label}`,
          data: monthKeys.map((mk) => {
            const a = fleetByMonth.get(mk);
            if (!a) return null;
            if (metric === 'amount') return a.amount > 0 ? Math.round(a.amount) : null;
            if (metric === 'distance_km') return a.distance_km > 0 ? Math.round(a.distance_km) : null;
            if (metric === 'cost_per_plan') return a.completed > 0 ? Number((a.amount / a.completed).toFixed(2)) : null;
            if (metric === 'km_per_liter') return a.wLiters > 0 ? Number((a.wKm / a.wLiters).toFixed(2)) : null;
            if (metric === 'baht_per_km') return a.wKm > 0 ? Number((a.wCost / a.wKm).toFixed(2)) : null;
            return null;
          }),
          borderColor: '#0d6b57',
          backgroundColor: 'rgba(13, 107, 87, 0.12)',
          borderWidth: 2.8,
          pointRadius: 4.5,
          pointHoverRadius: 7,
          tension: 0.3,
          fill: true,
          spanGaps: true,
        });
        subtitleText = `ภาพรวมฟลีท (ทุกคัน) · แนวโน้มรายเดือน (${periodSpan})`;
      } else if (target === '__top5__') {
        const top5 = (data.vehicles || []).slice(0, 5);
        top5.forEach((v, idx) => {
          const color = palette[idx % palette.length];
          datasets.push({
            label: v.plate,
            data: monthKeys.map((mk) => {
              const r = vmIndex.get(`${v.plate_key}|${mk}`);
              if (!r) return null;
              const val = r[metric];
              if (val === undefined || val === null) return null;
              if ((metric === 'amount' || metric === 'distance_km') && val <= 0) return null;
              return val;
            }),
            borderColor: color,
            backgroundColor: color,
            borderWidth: 2.5,
            pointRadius: 4,
            pointHoverRadius: 6.5,
            tension: 0.28,
            fill: false,
            spanGaps: true,
          });
        });
        subtitleText = `เปรียบเทียบ Top 5 รถใช้น้ำมันสูงสุด · แนวโน้มรายเดือน (${periodSpan})`;
      } else {
        const selVeh = vehByKey.get(target);
        if (selVeh) {
          datasets.push({
            label: `${selVeh.plate} · ${mInfo.label}`,
            data: monthKeys.map((mk) => {
              const r = vmIndex.get(`${selVeh.plate_key}|${mk}`);
              if (!r) return null;
              const val = r[metric];
              if (val === undefined || val === null) return null;
              if ((metric === 'amount' || metric === 'distance_km') && val <= 0) return null;
              return val;
            }),
            borderColor: '#0d6b57',
            backgroundColor: 'rgba(13, 107, 87, 0.12)',
            borderWidth: 2.8,
            pointRadius: 5,
            pointHoverRadius: 7.5,
            tension: 0.3,
            fill: true,
            spanGaps: true,
          });
          if (metric === 'amount' && selVeh.monthly_limit > 0) {
            datasets.push({
              label: `วงเงินบัตร/เดือน (${formatBaht(selVeh.monthly_limit, 0)})`,
              data: monthKeys.map(() => selVeh.monthly_limit),
              borderColor: '#ef4444',
              borderWidth: 1.8,
              borderDash: [6, 4],
              pointRadius: 0,
              fill: false,
            });
          }
          subtitleText = `ทะเบียน ${selVeh.plate} (${selVeh.branch}) · แนวโน้มรายเดือน (${periodSpan})`;
        }
      }
    }

    // เส้นอ้างอิงเกณฑ์มาตรฐานสำหรับอัตราสิ้นเปลือง
    if (labels.length > 0 && metric === 'km_per_liter') {
      datasets.push({
        label: 'เกณฑ์มาตรฐานดี (11.0 กม./ลิตร)',
        data: labels.map(() => 11.0),
        borderColor: 'rgba(16, 185, 129, 0.7)',
        borderWidth: 1.5,
        borderDash: [5, 5],
        pointRadius: 0,
        fill: false,
      });
    } else if (labels.length > 0 && metric === 'baht_per_km') {
      datasets.push({
        label: 'เกณฑ์มาตรฐานดี (3.10 ฿/กม.)',
        data: labels.map(() => 3.10),
        borderColor: 'rgba(245, 158, 11, 0.8)',
        borderWidth: 1.5,
        borderDash: [5, 5],
        pointRadius: 0,
        fill: false,
      });
    }

    const subEl = $('vehTrendSubtitle');
    if (subEl && subtitleText) {
      subEl.textContent = subtitleText;
    }

    const ctx = canvas.getContext('2d');
    state.charts.trendLine = new Chart(ctx, {
      type: 'line',
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'top',
            labels: {
              usePointStyle: true,
              boxWidth: 8,
              padding: 14,
              font: { family: 'IBM Plex Sans Thai', size: 12 },
            },
          },
          tooltip: {
            callbacks: {
              label: (c) => {
                const v = c.parsed.y;
                if (v === null || v === undefined) return `${c.dataset.label}: ไม่มีข้อมูล`;
                return `${c.dataset.label}: ${formatNumber(v, mInfo.decimals)} ${mInfo.unit}`;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { font: { family: 'IBM Plex Sans Thai', size: 11.5 } },
          },
          y: {
            beginAtZero: metric !== 'km_per_liter' && metric !== 'baht_per_km',
            grid: { color: '#f1f5f9' },
            ticks: {
              callback: (v) => `${formatNumber(v, mInfo.decimals === 2 ? 1 : 0)} ${mInfo.unit}`,
              font: { size: 11 },
            },
          },
        },
      },
    });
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
          <div class="detail-val">${v.valid_km > 0 ? `${formatNumber(v.valid_km)} กม.` : '-'}${v.km_per_plan !== null && v.km_per_plan !== undefined ? ` <span class="text-xs font-normal text-slate-500">(${formatNumber(v.km_per_plan, 2)} กม./งานเสร็จ)</span>` : ''} · ${v.km_per_liter ? `${formatNumber(v.km_per_liter, 2)} กม./ลิตร (${formatNumber(v.baht_per_km, 2)} ฿/กม.)` : 'ข้อมูลเลขไมล์ไม่เพียงพอ'}</div>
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
      if (state.kmlGradeFilter && (v.kml_grade || 'none') !== state.kmlGradeFilter) return false;
      if (state.bpkGradeFilter && (v.bpk_grade || 'none') !== state.bpkGradeFilter) return false;
      if (q) {
        const hay = v._searchText || `${v.car_id} ${v.plate} ${v.driver} ${v.branch} ${v.card_no}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sortKey = state.sortBy;
    rows.sort((a, b) => compareNullable(a[sortKey], b[sortKey], state.sortDir));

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
          <td class="text-right tabular-nums">
            <div>${v.valid_km > 0 ? formatNumber(v.valid_km) : '<span class="text-slate-400">-</span>'}</div>
            ${v.km_per_plan !== null && v.km_per_plan !== undefined ? `<div class="cell-sub">${formatNumber(v.km_per_plan, 1)} กม./งาน</div>` : ''}
          </td>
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
        <td class="text-right">
          <div>${sumKm > 0 ? formatNumber(sumKm) : '-'}</div>
          ${sumKm > 0 && sumCompletedPlans > 0 ? `<div class="text-[11px] font-normal text-slate-500">${formatNumber(sumKm / sumCompletedPlans, 1)} กม./งาน</div>` : ''}
        </td>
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
      if (state.kmlGradeFilter && (r.kml_grade || 'none') !== state.kmlGradeFilter) return false;
      if (state.bpkGradeFilter && (r.bpk_grade || 'none') !== state.bpkGradeFilter) return false;
      if (q) {
        const hay = `${r.car_id} ${r.plate} ${r.driver || ''} ${r.month} ${r.branch}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const monthlyKeyMap = {
      total_amount: 'amount',
      total_liters: 'liters',
      valid_km: 'distance_km',
      limit_pct: 'amount',
    };
    const mSortKey = monthlyKeyMap[state.sortBy] || state.sortBy;
    rows.sort((a, b) => {
      const cmp = compareNullable(a[mSortKey], b[mSortKey], state.sortDir);
      if (cmp !== 0) return cmp;
      return compareNullable(a.month, b.month, 'desc');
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
          <td class="text-right tabular-nums">
            <div>${r.distance_km > 0 ? formatNumber(r.distance_km) : '-'}</div>
            ${r.km_per_plan !== null && r.km_per_plan !== undefined ? `<div class="cell-sub">${formatNumber(r.km_per_plan, 1)} กม./งาน</div>` : ''}
          </td>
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
        <td class="text-right">
          <div>${sumKm > 0 ? formatNumber(sumKm) : '-'}</div>
          ${sumKm > 0 && sumCompletedPlans > 0 ? `<div class="text-[11px] font-normal text-slate-500">${formatNumber(sumKm / sumCompletedPlans, 1)} กม./งาน</div>` : ''}
        </td>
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

  function syncSortUi() {
    const sel = $('vehSortSelect');
    if (sel) {
      const hasOpt = Array.from(sel.options).some((o) => o.value === state.sortBy);
      if (hasOpt) sel.value = state.sortBy;
    }
    const dirLabel = $('vehSortDirLabel');
    const dirIcon = $('vehSortDirIcon');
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
    $('viewSummaryWrap').classList.toggle('hidden', state.view !== 'summary');
    $('viewMonthlyWrap').classList.toggle('hidden', state.view !== 'monthly');
    $('viewPivotWrap').classList.toggle('hidden', state.view !== 'pivot');
    $('vehFilterBar').classList.toggle('hidden', state.view === 'pivot');
    $('vehPlateFilter').classList.toggle('hidden', state.view !== 'monthly');
    $('vehLimitFilter').classList.toggle('hidden', state.view !== 'summary');
    $('vehSortSelect').classList.toggle('hidden', state.view === 'pivot');
    $('vehSortDirBtn')?.classList.toggle('hidden', state.view === 'pivot');
    syncSortUi();

    if (state.view === 'summary') renderSummaryView();
    else if (state.view === 'monthly') renderMonthlyView();
    else renderPivotView();
  }

  function exportVehicleTrendChartPng() {
    const chart = state.charts.trendLine;
    const srcCanvas = $('vehicleTrendLineChart');
    if (!chart || !srcCanvas || srcCanvas.width === 0 || srcCanvas.height === 0) return;

    const cssW = srcCanvas.clientWidth || srcCanvas.width;
    const cssH = srcCanvas.clientHeight || srcCanvas.height;
    const scale = Math.max(2, srcCanvas.width / Math.max(1, cssW));

    const padX = 28;
    const headerH = 74;
    const footerH = 30;
    const outCssW = cssW + padX * 2;
    const outCssH = cssH + headerH + footerH;

    const out = document.createElement('canvas');
    out.width = Math.round(outCssW * scale);
    out.height = Math.round(outCssH * scale);
    const ctx = out.getContext('2d');
    if (!ctx) return;

    ctx.scale(scale, scale);

    // พื้นหลังสีขาว
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outCssW, outCssH);

    // หัวข้อและคำอธิบายกราฟ
    const title = 'กราฟเส้นแนวโน้มการใช้น้ำมัน & อัตราสิ้นเปลืองรายคัน';
    const subtitle = $('vehTrendSubtitle')?.textContent?.trim() || '';
    const metricLabels = {
      amount: 'ค่าน้ำมัน (บาท)',
      km_per_liter: 'อัตราสิ้นเปลือง (กม./ลิตร)',
      baht_per_km: 'อัตราสิ้นเปลือง (บาท/กม.)',
      cost_per_plan: 'ค่าเฉลี่ย/JOB (บาท)',
      distance_km: 'ระยะทาง (กม.)',
    };
    const metricLabel = metricLabels[state.trendMetric] || '';

    ctx.fillStyle = '#0f172a';
    ctx.font = '700 16px "IBM Plex Sans Thai", system-ui, sans-serif';
    ctx.fillText(title, padX, 30);

    ctx.fillStyle = '#64748b';
    ctx.font = '400 12px "IBM Plex Sans Thai", system-ui, sans-serif';
    ctx.fillText(`${subtitle}${metricLabel ? ` · ตัวชี้วัด: ${metricLabel}` : ''}`, padX, 50);

    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padX, headerH - 10);
    ctx.lineTo(outCssW - padX, headerH - 10);
    ctx.stroke();

    // วาดกราฟลงบนพื้นหลังขาว
    ctx.drawImage(srcCanvas, padX, headerH, cssW, cssH);

    // ท้ายภาพ
    const meta = state.data?.meta;
    const periodInfo = meta ? `ช่วงข้อมูล ${meta.start_date} ถึง ${meta.end_date}` : '';
    ctx.fillStyle = '#94a3b8';
    ctx.font = '400 10.5px "IBM Plex Sans Thai", system-ui, sans-serif';
    ctx.fillText(`Fleet Fuel Analytics · Bug Solutions${periodInfo ? ` · ${periodInfo}` : ''}`, padX, outCssH - 11);

    // ตั้งชื่อไฟล์
    let targetSlug = 'top5';
    if (state.trendTarget === '__fleet__') {
      targetSlug = 'fleet';
    } else if (state.trendTarget !== '__top5__') {
      const selVeh = (state.data?.vehicles || []).find((v) => v.plate_key === state.trendTarget);
      targetSlug = (selVeh?.plate || state.trendTarget).replace(/[^\p{L}\p{N}_-]+/gu, '_');
    }
    const datePart = meta ? `${meta.start_date}_${meta.end_date}` : new Date().toISOString().slice(0, 10);
    const filename = `vehicle_trend_${targetSlug}_${state.trendMetric}_${datePart}.png`;

    const triggerDownload = (href, revoke) => {
      const a = document.createElement('a');
      a.href = href;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      if (revoke) setTimeout(() => URL.revokeObjectURL(href), 1000);
    };

    if (out.toBlob) {
      out.toBlob((blob) => {
        if (!blob) return;
        triggerDownload(URL.createObjectURL(blob), true);
      }, 'image/png');
    } else {
      triggerDownload(out.toDataURL('image/png'), false);
    }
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
    populateDropdowns(data);
    renderLimitCompareChart(data);
    renderScatterChart(data);
    renderVehicleTrendLineChart(data);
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
    $('vehKmlGradeFilter')?.addEventListener('change', (e) => {
      state.kmlGradeFilter = e.target.value;
      e.target.classList.toggle('border-brand-600', Boolean(state.kmlGradeFilter));
      e.target.classList.toggle('bg-brand-50', Boolean(state.kmlGradeFilter));
      renderActiveView();
    });
    $('vehBpkGradeFilter')?.addEventListener('change', (e) => {
      state.bpkGradeFilter = e.target.value;
      e.target.classList.toggle('border-brand-600', Boolean(state.bpkGradeFilter));
      e.target.classList.toggle('bg-brand-50', Boolean(state.bpkGradeFilter));
      renderActiveView();
    });
    $('vehSortSelect').addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      renderActiveView();
    });
    $('vehSortDirBtn')?.addEventListener('click', () => {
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
    $('vehTrendTargetSelect')?.addEventListener('change', (e) => {
      state.trendTarget = e.target.value;
      if (state.data) renderVehicleTrendLineChart(state.data);
    });
    document.querySelectorAll('.veh-trend-metric-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.trendMetric = btn.dataset.metric;
        document.querySelectorAll('.veh-trend-metric-tab').forEach((b) => b.classList.toggle('active', b === btn));
        if (state.data) renderVehicleTrendLineChart(state.data);
      });
    });
    $('vehTrendMonthBar')?.addEventListener('click', (e) => {
      const allBtn = e.target.closest('.veh-trend-month-all');
      if (allBtn) {
        state.trendSelectedMonths = null;
        if (state.data) renderVehicleTrendLineChart(state.data);
        return;
      }
      const chip = e.target.closest('.veh-trend-month-chip[data-month]');
      if (!chip) return;
      const mk = chip.dataset.month;
      const avail = state.trendAvailableMonths;
      if (!avail.length) return;
      if (state.trendSelectedMonths === null) {
        const nextSet = new Set(avail);
        if (nextSet.size > 1) nextSet.delete(mk);
        state.trendSelectedMonths = nextSet;
      } else {
        const nextSet = new Set(state.trendSelectedMonths);
        if (nextSet.has(mk)) {
          if (nextSet.size > 1) nextSet.delete(mk);
        } else {
          nextSet.add(mk);
        }
        state.trendSelectedMonths = nextSet.size >= avail.length ? null : nextSet;
      }
      if (state.data) renderVehicleTrendLineChart(state.data);
    });
    $('exportVehTrendPngBtn')?.addEventListener('click', exportVehicleTrendChartPng);
    $('exportVehCsvBtn').addEventListener('click', exportCsv);

    initShell(loadPage);
  });
})();
