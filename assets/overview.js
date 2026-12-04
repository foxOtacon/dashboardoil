(() => {
  'use strict';

  const {
    $, escapeHtml, formatNumber, formatBaht, formatThaiDate,
    fetchFuelData, openModal, initShell, limitStatusBadge, heatClass,
  } = window.FuelApp;

  const pageState = {
    data: null,
    trendMetric: 'amount',
    topVehMetric: 'total_amount',
    branchTab: 'branch',
    cmp3mView: 'full', // 'full' | 'compact'
    cmp3mMetric: 'amount',
    charts: {
      trend: null,
      fuelType: null,
      topVehicles: null,
      branchStation: null,
    },
  };

  function destroyChart(key) {
    if (pageState.charts[key]) {
      pageState.charts[key].destroy();
      pageState.charts[key] = null;
    }
  }

  function renderKpis(data) {
    const s = data.summary;
    const m = data.meta;
    const a = data.alerts;

    $('kpiTotalAmount').textContent = formatBaht(s.total_amount, 0);
    const deltaEl = $('kpiAmountDelta');
    if (s.amount_change_pct !== null && s.amount_change_pct !== undefined) {
      const sign = s.amount_change_pct > 0 ? '+' : '';
      deltaEl.textContent = `${sign}${formatNumber(s.amount_change_pct, 1)}% เทียบ${m.prev_period_label}`;
      deltaEl.className = s.amount_change_pct > 5
        ? 'text-xs font-semibold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700'
        : s.amount_change_pct < -2
          ? 'text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700'
          : 'text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600';
    } else {
      deltaEl.textContent = 'ไม่มีข้อมูลเปรียบเทียบ';
      deltaEl.className = 'text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600';
    }
    $('kpiVatBreakdown').textContent = `ก่อน VAT ${formatNumber(s.total_before_vat, 0)} ฿ · VAT ${formatNumber(s.total_vat, 0)} ฿`;

    $('kpiTotalLiters').textContent = `${formatNumber(s.total_liters, 1)} ลิตร`;
    $('kpiAvgPrice').textContent = `${formatNumber(s.avg_price_per_liter, 2)} ฿/ลิตร`;
    const kmlText = s.fleet_km_per_liter ? ` · เฉลี่ย ${formatNumber(s.fleet_km_per_liter, 2)} กม./ลิตร` : '';
    $('kpiTxnMeta').textContent = `เติมทั้งหมด ${formatNumber(s.total_txns)} ครั้ง${kmlText}`;

    $('kpiVehicles').textContent = `${formatNumber(s.active_vehicles)} คัน`;
    $('kpiAvgLimitUtil').textContent = `เฉลี่ย ${formatNumber(s.avg_limit_util_pct, 1)}% วงเงิน`;
    $('kpiAvgPerVehicle').textContent = `เฉลี่ย ${formatBaht(s.avg_cost_per_vehicle, 0)}/คัน`;

    $('kpiCostPerPlan').textContent = s.cost_per_plan !== null ? formatBaht(s.cost_per_plan, 0) : '-';
    $('kpiLitersPerPlan').textContent = s.liters_per_plan !== null ? `${formatNumber(s.liters_per_plan, 2)} ลิตร/งาน` : '- ลิตร/งาน';
    $('kpiPlansSummary').textContent = `เชื่อมโยง ser_plans: ${formatNumber(s.total_plans)} แผนงาน (เสร็จ ${formatNumber(s.completed_plans)})`;

    // Alerts strip
    const limitTotal = (a.over_limit_vehicles || 0) + (a.near_limit_vehicles || 0);
    $('alertLimitCount').textContent = `${formatNumber(limitTotal)} คัน`;
    $('alertRepeatCount').textContent = `${formatNumber(a.same_day_repeat_txns)} รายการ`;
    $('alertMissingOdoCount').textContent = `${formatNumber(a.missing_odometer_txns)} รายการ`;
    $('alertNoPlanCount').textContent = `${formatNumber(a.no_plan_txns)} รายการ`;
  }

  function renderTrendChart(data) {
    destroyChart('trend');
    const isDaily = data.charts.trend_mode === 'daily';
    const series = isDaily ? data.charts.trend_daily : data.charts.trend_monthly;
    const metric = pageState.trendMetric;
    const isAmount = metric === 'amount';

    $('trendTitle').textContent = isDaily
      ? 'แนวโน้มการใช้น้ำมันรายวัน vs แผนงานบริการ'
      : 'แนวโน้มการใช้น้ำมันรายเดือน vs แผนงานบริการ';

    const ctx = $('trendChart').getContext('2d');
    pageState.charts.trend = new Chart(ctx, {
      data: {
        labels: series.map((d) => d.label),
        datasets: [
          {
            type: 'bar',
            label: isAmount ? 'ค่าน้ำมัน (บาท)' : 'ปริมาณน้ำมัน (ลิตร)',
            data: series.map((d) => (isAmount ? d.amount : d.liters)),
            backgroundColor: isAmount ? 'rgba(13, 107, 87, 0.82)' : 'rgba(2, 132, 199, 0.82)',
            borderRadius: 6,
            yAxisID: 'y',
            order: 2,
          },
          {
            type: 'line',
            label: 'แผนงานบริการ (ser_plans)',
            data: series.map((d) => d.plans),
            borderColor: '#f59e0b',
            backgroundColor: 'rgba(245, 158, 11, 0.12)',
            borderWidth: 2.5,
            pointRadius: isDaily ? 2.5 : 4,
            tension: 0.3,
            yAxisID: 'y1',
            order: 1,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'top', labels: { usePointStyle: true, boxWidth: 8, font: { family: 'IBM Plex Sans Thai' } } },
          tooltip: {
            callbacks: {
              label: (ctxItem) => {
                const v = ctxItem.parsed.y;
                if (ctxItem.dataset.yAxisID === 'y1') {
                  return `${ctxItem.dataset.label}: ${formatNumber(v)} งาน`;
                }
                return isAmount
                  ? `${ctxItem.dataset.label}: ${formatBaht(v, 0)}`
                  : `${ctxItem.dataset.label}: ${formatNumber(v, 1)} ลิตร`;
              },
            },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { font: { size: 11 } } },
          y: {
            position: 'left',
            beginAtZero: true,
            grid: { color: '#f1f5f9' },
            ticks: {
              callback: (v) => (isAmount ? `${formatNumber(v)} ฿` : `${formatNumber(v)} L`),
              font: { size: 11 },
            },
          },
          y1: {
            position: 'right',
            beginAtZero: true,
            grid: { drawOnChartArea: false },
            ticks: { callback: (v) => `${formatNumber(v)} งาน`, font: { size: 11 } },
          },
        },
      },
    });
  }

  function renderFuelTypeChart(data) {
    destroyChart('fuelType');
    const items = data.charts.by_fuel_type || [];
    const palette = ['#0d6b57', '#0284c7', '#f59e0b', '#10b981', '#6366f1', '#ec4899', '#64748b'];

    const ctx = $('fuelTypeChart').getContext('2d');
    pageState.charts.fuelType = new Chart(ctx, {
      type: 'doughnut',
      data: {
        labels: items.map((i) => i.label),
        datasets: [{
          data: items.map((i) => i.amount),
          backgroundColor: items.map((_, idx) => palette[idx % palette.length]),
          borderWidth: 2,
          borderColor: '#ffffff',
        }],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '62%',
        plugins: {
          legend: { position: 'bottom', labels: { usePointStyle: true, padding: 12, font: { family: 'IBM Plex Sans Thai', size: 12 } } },
          tooltip: {
            callbacks: {
              label: (ctxItem) => {
                const item = items[ctxItem.dataIndex];
                return `${item.label}: ${formatBaht(item.amount, 0)} (${formatNumber(item.liters, 1)} ลิตร · ${formatNumber(item.avg_price, 2)} ฿/ล.)`;
              },
            },
          },
        },
      },
    });
  }

  function renderTopVehiclesChart(data) {
    destroyChart('topVehicles');
    const metric = pageState.topVehMetric;
    let list = [...(data.vehicles || [])];
    if (metric === 'cost_per_plan') {
      list = list.filter((v) => v.cost_per_plan !== null && (v.completed_plans || 0) >= 2);
      list.sort((a, b) => (b.cost_per_plan || 0) - (a.cost_per_plan || 0));
    } else {
      list.sort((a, b) => (b[metric] || 0) - (a[metric] || 0));
    }
    const top = list.slice(0, 10);

    const colorMap = {
      total_amount: '#0d6b57',
      total_liters: '#0284c7',
      cost_per_plan: '#f59e0b',
    };

    const ctx = $('topVehiclesChart').getContext('2d');
    pageState.charts.topVehicles = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: top.map((v) => {
          if (v.branch === 'ไม่ระบุ (ไม่มีแผนงาน)') {
            if (v.driver && v.driver !== '-' && v.plate.includes(`(${v.driver})`)) {
              return v.plate;
            }
            const suffix = v.driver && v.driver !== '-' ? v.driver : 'ไม่มีแผน';
            return `${v.plate} (${suffix})`;
          }
          return `${v.plate} (${v.branch})`;
        }),
        datasets: [{
          label: metric === 'total_amount' ? 'ค่าน้ำมัน (บาท)' : metric === 'total_liters' ? 'ปริมาณ (ลิตร)' : 'ต้นทุนต่อแผนงาน (บาท/งาน)',
          data: top.map((v) => v[metric] || 0),
          backgroundColor: colorMap[metric],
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
              label: (ctxItem) => {
                const v = top[ctxItem.dataIndex];
                if (metric === 'total_liters') return `${formatNumber(v.total_liters, 1)} ลิตร (${formatBaht(v.total_amount, 0)})`;
                if (metric === 'cost_per_plan') return `${formatBaht(v.cost_per_plan, 0)}/งาน (เสร็จ ${formatNumber(v.completed_plans || 0)}/${formatNumber(v.plans)} งาน · รวม ${formatBaht(v.total_amount, 0)})`;
                return `${formatBaht(v.total_amount, 0)} (${formatNumber(v.total_liters, 1)} ลิตร · ${formatNumber(v.plans)} งาน)`;
              },
            },
          },
        },
        scales: {
          x: { beginAtZero: true, grid: { color: '#f1f5f9' } },
          y: { grid: { display: false }, ticks: { font: { family: 'IBM Plex Sans Thai', size: 11.5 } } },
        },
      },
    });
  }

  function renderBranchStationChart(data) {
    destroyChart('branchStation');
    const isBranch = pageState.branchTab === 'branch';
    const items = isBranch
      ? (data.charts.by_branch || []).slice(0, 10)
      : (data.charts.top_stations || []).slice(0, 10);

    const ctx = $('branchStationChart').getContext('2d');
    pageState.charts.branchStation = new Chart(ctx, {
      type: 'bar',
      data: {
        labels: items.map((i) => (i.label.length > 26 ? `${i.label.slice(0, 26)}…` : i.label)),
        datasets: [{
          label: 'ค่าน้ำมันรวม (บาท)',
          data: items.map((i) => i.amount),
          backgroundColor: isBranch ? '#10b981' : '#6366f1',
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
              label: (ctxItem) => {
                const item = items[ctxItem.dataIndex];
                if (isBranch) {
                  const cp = item.cost_per_plan !== null ? ` · ${formatBaht(item.cost_per_plan, 0)}/งานเสร็จ` : '';
                  return `${formatBaht(item.amount, 0)} (${formatNumber(item.vehicles)} คัน · เสร็จ ${formatNumber(item.completed_plans ?? item.plans)}/${formatNumber(item.plans)} งาน${cp})`;
                }
                return `${formatBaht(item.amount, 0)} (${formatNumber(item.txns)} ครั้ง · ${formatNumber(item.liters, 1)} ลิตร)`;
              },
            },
          },
        },
        scales: {
          x: { beginAtZero: true, grid: { color: '#f1f5f9' } },
          y: { grid: { display: false }, ticks: { font: { family: 'IBM Plex Sans Thai', size: 11.5 } } },
        },
      },
    });
  }

  function openVehicleModal(v) {
    const sub = [
      `<span class="tag-chip">สาขา ${escapeHtml(v.branch)}</span>`,
      limitStatusBadge(v.limit_status, v.limit_pct),
    ].join('');

    const recentTxnsHtml = (v.recent_txns || []).slice(0, 6).map((t) => `
      <div class="flex items-center justify-between gap-2 py-2 border-b border-slate-100 last:border-0 text-xs">
        <div class="min-w-0">
          <div class="font-medium text-slate-800">${formatThaiDate(t.txn_date)} ${escapeHtml(t.txn_time)} · ${escapeHtml(t.fuel_type)}</div>
          <div class="text-slate-500 truncate">${escapeHtml(t.station)}</div>
        </div>
        <div class="text-right shrink-0">
          <div class="font-semibold text-slate-900 tabular-nums">${formatBaht(t.amount, 0)}</div>
          <div class="text-slate-500 tabular-nums">${formatNumber(t.liters, 2)} ลิตร</div>
        </div>
      </div>
    `).join('') || '<div class="text-xs text-slate-400 py-2">ไม่มีรายการ</div>';

    const body = `
      <div class="detail-grid">
        <div>
          <div class="detail-label">พนักงานขับ / บริการหลัก (ser_plans)</div>
          <div class="detail-val">${escapeHtml(v.driver)}</div>
        </div>
        <div>
          <div class="detail-label">หมายเลขบัตรฟลีทการ์ด</div>
          <div class="detail-val mono">${escapeHtml(v.card_no || '-')}</div>
        </div>
        <div>
          <div class="detail-label">ค่าน้ำมันรวมในช่วง</div>
          <div class="detail-val font-bold text-brand-700">${formatBaht(v.total_amount, 2)} (${formatNumber(v.total_liters, 2)} ลิตร)</div>
        </div>
        <div>
          <div class="detail-label">วงเงินบัตรต่อเดือน / ยอดสูงสุดต่อเดือน</div>
          <div class="detail-val">${v.monthly_limit > 0 ? formatBaht(v.monthly_limit, 0) : 'ไม่ระบุ'} / ${formatBaht(v.peak_month_spend, 0)}</div>
        </div>
        <div>
          <div class="detail-label">แผนงานบริการ (ser_plans)</div>
          <div class="detail-val">${formatNumber(v.plans)} งาน (เสร็จ ${formatNumber(v.completed_plans)}) · ${v.cost_per_plan !== null ? `${formatBaht(v.cost_per_plan, 0)}/งาน` : '-'}</div>
        </div>
        <div>
          <div class="detail-label">ระยะทางและอัตราสิ้นเปลือง</div>
          <div class="detail-val">${v.valid_km > 0 ? `${formatNumber(v.valid_km)} กม.` : '-'}${v.km_per_plan !== null && v.km_per_plan !== undefined ? ` <span class="text-xs font-normal text-slate-500">(${formatNumber(v.km_per_plan, 2)} กม./งานเสร็จ)</span>` : ''} · ${v.km_per_liter ? `${formatNumber(v.km_per_liter, 2)} กม./ลิตร (${formatNumber(v.baht_per_km, 2)} ฿/กม.)` : 'ข้อมูลเลขไมล์ไม่เพียงพอ'}</div>
        </div>
        <div class="detail-item-full mt-2">
          <div class="detail-label mb-1.5">ประวัติการเติมน้ำมันล่าสุด</div>
          <div class="rounded-xl border border-slate-200/80 px-3.5 py-1 bg-slate-50/50">${recentTxnsHtml}</div>
        </div>
      </div>
    `;
    openModal(`ทะเบียนรถ ${v.plate}`, sub, body);
  }

  function renderTopTable(data) {
    const tbody = $('overviewVehiclesBody');
    const top = (data.vehicles || []).slice(0, 10);
    pageState.topVehicles = top;
    if (top.length === 0) {
      tbody.innerHTML = '<tr><td colspan="7" class="empty-state">ไม่พบข้อมูลการใช้น้ำมันในช่วงเวลานี้</td></tr>';
      return;
    }

    tbody.innerHTML = top.map((v, idx) => `
      <tr data-idx="${idx}">
        <td>
          <div class="cell-primary">${escapeHtml(v.plate)}</div>
          <div class="cell-sub">${escapeHtml(v.driver)} · ${escapeHtml(v.main_fuel)}</div>
        </td>
        <td><span class="tag-chip">${escapeHtml(v.branch)}</span></td>
        <td class="text-right tabular-nums">
          <div class="cell-primary">${formatBaht(v.total_amount, 0)}</div>
          <div class="cell-sub">${formatNumber(v.txns)} ครั้ง</div>
        </td>
        <td class="text-right tabular-nums">
          <div class="cell-primary">${formatNumber(v.total_liters, 1)}</div>
          <div class="cell-sub">${formatNumber(v.avg_price, 2)} ฿/ล.</div>
        </td>
        <td class="text-right tabular-nums">
          <div class="cell-primary">${formatNumber(v.plans)} งาน</div>
          <div class="cell-sub">เสร็จ ${formatNumber(v.completed_plans)}</div>
        </td>
        <td class="text-right tabular-nums font-semibold text-slate-800">
          ${v.cost_per_plan !== null ? formatBaht(v.cost_per_plan, 0) : '<span class="text-slate-400">-</span>'}
        </td>
        <td>
          ${limitStatusBadge(v.limit_status, v.limit_pct)}
          ${v.monthly_limit > 0 ? `<div class="cell-sub">วงเงิน ${formatBaht(v.monthly_limit, 0)}</div>` : ''}
        </td>
      </tr>
    `).join('');
  }

  function softHeatClass(grade) {
    if (grade === 'excellent') return 'r3m-soft-excellent';
    if (grade === 'good') return 'r3m-soft-good';
    if (grade === 'fair') return 'r3m-soft-fair';
    if (grade === 'poor') return 'r3m-soft-poor';
    return 'text-slate-400';
  }

  function renderFull3mReport(cmp) {
    // เรียงเดือนจากล่าสุด -> เก่าสุด ตามรูปแบบรายงาน Excel ของบริษัท (เช่น 2026-10 | 2026-09 | 2026-08)
    const keysDesc = [...cmp.month_keys].reverse();
    const monthsByKey = {};
    cmp.months.forEach((m) => { monthsByKey[m.month] = m; });

    $('cmp3mFullHead').innerHTML = `
      <tr>
        <th rowspan="2" class="r3m-sticky-1 min-w-[82px]">สาขา</th>
        <th rowspan="2" class="r3m-sticky-2 min-w-[160px]">ทะเบียนรถ</th>
        <th rowspan="2" class="r3m-sticky-3 min-w-[105px]">วงเงินบัตร/เดือน</th>
        ${keysDesc.map((mk) => `<th colspan="2" class="bg-slate-600 text-white border-slate-500">${escapeHtml(mk)}</th>`).join('')}
        <th colspan="3" class="bg-blue-700 text-white border-blue-600">ระยะทางที่วิ่งได้ (กม.)</th>
        <th colspan="3" class="bg-amber-500 text-slate-950 border-amber-400">ค่าเฉลี่ยน้ำมันต่อลิตร [บาท/ลิตร]</th>
        <th colspan="3" class="bg-rose-400 text-slate-950 border-rose-300">ค่าเฉลี่ยอัตราสิ้นเปลือง [กม./ลิตร]</th>
        <th colspan="3" class="bg-emerald-400 text-slate-950 border-emerald-300">ค่าเฉลี่ยอัตราสิ้นเปลือง [บาท/กม.]</th>
      </tr>
      <tr>
        ${keysDesc.map(() => '<th class="bg-slate-500 text-white text-[11px]">ค่าน้ำมัน</th><th class="bg-slate-500 text-white text-[11px]">จำนวนลิตร</th>').join('')}
        ${keysDesc.map((mk) => `<th class="bg-blue-600 text-white text-[11px]">${escapeHtml(mk)}</th>`).join('')}
        ${keysDesc.map((mk) => `<th class="bg-amber-400 text-slate-950 text-[11px]">${escapeHtml(mk)}</th>`).join('')}
        ${keysDesc.map((mk) => `<th class="bg-rose-300 text-slate-950 text-[11px]">${escapeHtml(mk)}</th>`).join('')}
        ${keysDesc.map((mk) => `<th class="bg-emerald-300 text-slate-950 text-[11px]">${escapeHtml(mk)}</th>`).join('')}
      </tr>
    `;

    // จัดกลุ่มเรียงตามสาขา แล้วตามค่าน้ำมันรวม
    const vehicles = [...(cmp.by_vehicle || [])].sort((a, b) => {
      const bc = (a.branch || 'ZZZ').localeCompare(b.branch || 'ZZZ', 'th');
      return bc !== 0 ? bc : (b.total_3m_amount - a.total_3m_amount);
    });

    if (vehicles.length === 0) {
      $('cmp3mFullBody').innerHTML = '<tr><td colspan="21" class="empty-state">ไม่พบข้อมูลรายงาน 3 เดือน</td></tr>';
      $('cmp3mFullFoot').innerHTML = '';
      return;
    }

    $('cmp3mFullBody').innerHTML = vehicles.map((v) => {
      const mData = keysDesc.map((mk) => v.months[mk] || {});
      return `
        <tr>
          <td class="r3m-sticky-1 font-semibold text-slate-700">${escapeHtml(v.branch === 'ไม่ระบุ (ไม่มีแผนงาน)' ? 'ไม่ระบุ' : v.branch)}</td>
          <td class="r3m-sticky-2">
            <div class="font-bold text-slate-900">${escapeHtml(v.plate)}</div>
            ${v.driver && v.driver !== '-' && !v.plate.includes(`(${v.driver})`) ? `<div class="text-[10.5px] font-normal text-slate-500 max-w-[148px] truncate" title="${escapeHtml(v.driver)}">${escapeHtml(v.driver)}</div>` : ''}
          </td>
          <td class="r3m-sticky-3 text-right font-semibold text-slate-900">${v.monthly_limit > 0 ? formatNumber(v.monthly_limit, 2) : '-'}</td>
          ${mData.map((m) => `
            <td class="text-right ${m.amount > 0 ? 'text-slate-900 font-medium' : 'text-slate-300'}">${m.amount > 0 ? formatNumber(m.amount, 2) : ''}</td>
            <td class="text-right ${m.liters > 0 ? 'text-slate-700' : 'text-slate-300'}">${m.liters > 0 ? formatNumber(m.liters, 3) : ''}</td>
          `).join('')}
          ${mData.map((m) => `<td class="text-right ${m.distance_km > 0 ? 'text-slate-900' : 'text-slate-300'}">${m.distance_km > 0 ? formatNumber(m.distance_km, 0) : ''}</td>`).join('')}
          ${mData.map((m) => `<td class="text-right ${m.avg_price ? 'text-slate-800' : 'text-slate-300'}">${m.avg_price ? formatNumber(m.avg_price, 2) : ''}</td>`).join('')}
          ${mData.map((m) => `<td class="text-right ${m.km_per_liter !== null && m.km_per_liter !== undefined ? softHeatClass(m.kml_grade) : 'text-slate-300'}">${m.km_per_liter !== null && m.km_per_liter !== undefined ? formatNumber(m.km_per_liter, 2) : ''}</td>`).join('')}
          ${mData.map((m) => `<td class="text-right ${m.baht_per_km !== null && m.baht_per_km !== undefined ? softHeatClass(m.bpk_grade) : 'text-slate-300'}">${m.baht_per_km !== null && m.baht_per_km !== undefined ? formatNumber(m.baht_per_km, 2) : ''}</td>`).join('')}
        </tr>
      `;
    }).join('');

    const footMonths = keysDesc.map((mk) => monthsByKey[mk] || {});
    $('cmp3mFullFoot').innerHTML = `
      <tr>
        <td class="r3m-sticky-1" colspan="2">รวมทั้งหมด (${formatNumber(vehicles.length)} คัน)</td>
        <td class="r3m-sticky-3 text-right">-</td>
        ${footMonths.map((m) => `
          <td class="text-right">${formatNumber(m.amount || 0, 2)}</td>
          <td class="text-right">${formatNumber(m.liters || 0, 2)}</td>
        `).join('')}
        ${footMonths.map((m) => `<td class="text-right">${m.distance_km > 0 ? formatNumber(m.distance_km, 0) : '-'}</td>`).join('')}
        ${footMonths.map((m) => `<td class="text-right">${m.avg_price ? formatNumber(m.avg_price, 2) : '-'}</td>`).join('')}
        ${footMonths.map((m) => `<td class="text-right">${m.km_per_liter !== null && m.km_per_liter !== undefined ? formatNumber(m.km_per_liter, 2) : '-'}</td>`).join('')}
        ${footMonths.map((m) => `<td class="text-right">${m.baht_per_km !== null && m.baht_per_km !== undefined ? formatNumber(m.baht_per_km, 2) : '-'}</td>`).join('')}
      </tr>
    `;
  }

  function export3mReportCsv() {
    const cmp = pageState.data?.comparison_3m;
    if (!cmp || !cmp.by_vehicle?.length) return;
    const keysDesc = [...cmp.month_keys].reverse();
    const header = [
      'สาขา', 'ทะเบียนรถ', 'ชื่อผู้ใช้งาน/พนักงานหลัก', 'วงเงินบัตรต่อเดือน',
      ...keysDesc.flatMap((mk) => [`ค่าน้ำมัน ${mk}`, `จำนวนลิตร ${mk}`]),
      ...keysDesc.map((mk) => `ระยะทาง(กม.) ${mk}`),
      ...keysDesc.map((mk) => `บาท/ลิตร ${mk}`),
      ...keysDesc.map((mk) => `กม./ลิตร ${mk}`),
      ...keysDesc.map((mk) => `บาท/กม. ${mk}`),
    ];
    const vehicles = [...cmp.by_vehicle].sort((a, b) => (a.branch || 'ZZZ').localeCompare(b.branch || 'ZZZ', 'th') || (b.total_3m_amount - a.total_3m_amount));
    const lines = [header.join(',')];
    vehicles.forEach((v) => {
      const ms = keysDesc.map((mk) => v.months[mk] || {});
      const row = [
        v.branch, v.plate, v.driver || '-', v.monthly_limit,
        ...ms.flatMap((m) => [m.amount || '', m.liters || '']),
        ...ms.map((m) => m.distance_km || ''),
        ...ms.map((m) => m.avg_price ?? ''),
        ...ms.map((m) => m.km_per_liter ?? ''),
        ...ms.map((m) => m.baht_per_km ?? ''),
      ].map((x) => `"${String(x).replace(/"/g, '""')}"`);
      lines.push(row.join(','));
    });
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fleet_fuel_3m_report_${keysDesc[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function renderComparison3m(data) {
    const cmp = data.comparison_3m;
    if (!cmp || !cmp.months || cmp.months.length === 0) return;

    const months = cmp.months;
    const keys = cmp.month_keys;
    const metric = pageState.cmp3mMetric;

    $('cmp3mSubtitle').textContent = `เทียบทีละเดือน: ${months.map((m) => m.label).join('  →  ')} (เชื่อมโยง ser_fleet_card + ser_plans)`;

    $('cmp3mFullWrap').classList.toggle('hidden', pageState.cmp3mView !== 'full');
    $('cmp3mCompactWrap').classList.toggle('hidden', pageState.cmp3mView !== 'compact');

    // 1) Render 3 Side-by-Side Month Cards
    $('cmp3mCards').innerHTML = months.map((m, idx) => {
      const isLatest = idx === months.length - 1;
      const momHtml = m.amount_mom_pct !== null
        ? `<span class="text-[11px] font-semibold px-2 py-0.5 rounded-full ${m.amount_mom_pct > 2 ? 'bg-rose-100 text-rose-700' : m.amount_mom_pct < -2 ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}">${m.amount_mom_pct > 0 ? '+' : ''}${formatNumber(m.amount_mom_pct, 1)}% MoM</span>`
        : `<span class="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">เดือนฐาน</span>`;

      return `
        <div class="rounded-xl border ${isLatest ? 'border-brand-600/40 ring-1 ring-brand-600/15 bg-white' : 'border-slate-200/80 bg-white'} p-4 flex flex-col gap-2.5">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="text-sm font-bold text-slate-900">${escapeHtml(m.label)}</span>
              ${isLatest ? '<span class="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-brand-50 text-brand-700">ล่าสุด</span>' : ''}
            </div>
            ${momHtml}
          </div>
          <div class="flex items-baseline justify-between gap-2">
            <span class="text-2xl font-bold text-slate-900 tabular-nums">${formatBaht(m.amount, 0)}</span>
            <span class="text-xs text-slate-500 tabular-nums">${formatNumber(m.liters, 0)} ลิตร · ${formatNumber(m.avg_price, 2)} ฿/ล.</span>
          </div>
          <div class="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-xs">
            <div>
              <div class="text-slate-400 text-[11px]">แผนงาน / JOB</div>
              <div class="font-semibold text-slate-800 tabular-nums">${formatNumber(m.completed_plans ?? m.plans)}/${formatNumber(m.plans)} เสร็จ</div>
              <div class="text-rose-600 font-semibold tabular-nums">${m.cost_per_plan !== null ? `${formatNumber(m.cost_per_plan, 0)} ฿/งาน` : '-'}</div>
            </div>
            <div>
              <div class="text-slate-400 text-[11px]">กม./ลิตร</div>
              <div class="mt-0.5 inline-block px-2 py-0.5 rounded text-xs ${heatClass(m.kml_grade)}">${m.km_per_liter !== null ? formatNumber(m.km_per_liter, 2) : '-'}</div>
            </div>
            <div>
              <div class="text-slate-400 text-[11px]">บาท/กม.</div>
              <div class="mt-0.5 inline-block px-2 py-0.5 rounded text-xs ${heatClass(m.bpk_grade)}">${m.baht_per_km !== null ? formatNumber(m.baht_per_km, 2) : '-'}</div>
            </div>
          </div>
        </div>
      `;
    }).join('');

    if (pageState.cmp3mView === 'full') {
      renderFull3mReport(cmp);
      return;
    }

    // 2) Render Side-by-Side Per-Vehicle 3-Month Table
    const isHeat = metric === 'km_per_liter' || metric === 'baht_per_km';
    $('cmp3mTableHead').innerHTML = `
      <tr>
        <th>CAR ID</th>
        <th>ทะเบียนรถ / สาขา</th>
        ${months.map((m) => `<th class="${isHeat ? 'text-center' : 'text-right'}">${escapeHtml(m.label)}</th>`).join('')}
        <th class="text-right">MoM (${escapeHtml(months[months.length - 1].label)})</th>
        <th class="text-right">รวม 3 เดือน</th>
      </tr>
    `;

    const vehicles = (cmp.by_vehicle || []).slice(0, 15);
    if (vehicles.length === 0) {
      $('cmp3mTableBody').innerHTML = '<tr><td colspan="7" class="empty-state">ไม่พบข้อมูลเปรียบเทียบ 3 เดือน</td></tr>';
      $('cmp3mTableFoot').innerHTML = '';
      return;
    }

    $('cmp3mTableBody').innerHTML = vehicles.map((v) => {
      const cellsHtml = keys.map((mk) => {
        const md = v.months[mk] || {};
        if (metric === 'km_per_liter') {
          return `<td class="${heatClass(md.kml_grade)}">${md.km_per_liter !== null && md.km_per_liter !== undefined ? formatNumber(md.km_per_liter, 2) : '-'}</td>`;
        }
        if (metric === 'baht_per_km') {
          return `<td class="${heatClass(md.bpk_grade)}">${md.baht_per_km !== null && md.baht_per_km !== undefined ? formatNumber(md.baht_per_km, 2) : '-'}</td>`;
        }
        if (metric === 'cost_per_plan') {
          return `<td class="text-right tabular-nums font-semibold ${md.cost_per_plan ? 'text-rose-600' : 'text-slate-300'}">${md.cost_per_plan !== null && md.cost_per_plan !== undefined ? formatNumber(md.cost_per_plan, 2) : '-'}<div class="cell-sub font-normal">เสร็จ ${formatNumber(md.completed_plans || 0)} งาน</div></td>`;
        }
        return `<td class="text-right tabular-nums font-medium ${md.amount > 0 ? 'text-slate-900' : 'text-slate-300'}">${md.amount > 0 ? formatNumber(md.amount, 0) : '-'}<div class="cell-sub">${md.liters > 0 ? `${formatNumber(md.liters, 0)} ล.` : ''}</div></td>`;
      }).join('');

      const mom = v.latest_vs_prev_pct;
      const momCell = mom !== null
        ? `<span class="font-semibold tabular-nums ${mom > 5 ? 'text-rose-600' : mom < -5 ? 'text-emerald-600' : 'text-slate-600'}">${mom > 0 ? '+' : ''}${formatNumber(mom, 1)}%</span>`
        : '<span class="text-slate-400">-</span>';

      return `
        <tr>
          <td class="mono text-slate-600 font-medium">${escapeHtml(v.car_id || '-')}</td>
          <td>
            <div class="cell-primary">${escapeHtml(v.plate)} <span class="tag-chip ml-1">${escapeHtml(v.branch)}</span></div>
            <div class="cell-sub">${escapeHtml(v.driver)}</div>
          </td>
          ${cellsHtml}
          <td class="text-right">${momCell}</td>
          <td class="text-right tabular-nums">
            <div class="cell-primary">${formatBaht(v.total_3m_amount, 0)}</div>
            <div class="cell-sub">${formatNumber(v.total_3m_plans)} งาน</div>
          </td>
        </tr>
      `;
    }).join('');

    const grand3mAmount = months.reduce((acc, m) => acc + (m.amount || 0), 0);
    const grand3mPlans = months.reduce((acc, m) => acc + (m.plans || 0), 0);
    const footCells = months.map((m) => {
      if (metric === 'km_per_liter') return `<td class="text-center">${m.km_per_liter !== null ? formatNumber(m.km_per_liter, 2) : '-'}</td>`;
      if (metric === 'baht_per_km') return `<td class="text-center">${m.baht_per_km !== null ? formatNumber(m.baht_per_km, 2) : '-'}</td>`;
      if (metric === 'cost_per_plan') return `<td class="text-right text-rose-600">${m.cost_per_plan !== null ? formatNumber(m.cost_per_plan, 2) : '-'}</td>`;
      return `<td class="text-right">${formatNumber(m.amount, 0)}</td>`;
    }).join('');

    const latestMomTotal = months[months.length - 1].amount_mom_pct;
    $('cmp3mTableFoot').innerHTML = `
      <tr>
        <td colspan="2" class="text-right">รวมทั้งหมด (ฟลีท)</td>
        ${footCells}
        <td class="text-right">${latestMomTotal !== null ? `${latestMomTotal > 0 ? '+' : ''}${formatNumber(latestMomTotal, 1)}%` : '-'}</td>
        <td class="text-right text-brand-700">${formatBaht(grand3mAmount, 0)} (${formatNumber(grand3mPlans)} งาน)</td>
      </tr>
    `;
  }

  async function loadPage(options) {
    const data = await fetchFuelData(options);
    if (!data) return;
    pageState.data = data;
    renderKpis(data);
    renderComparison3m(data);
    renderTrendChart(data);
    renderFuelTypeChart(data);
    renderTopVehiclesChart(data);
    renderBranchStationChart(data);
    renderTopTable(data);
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('overviewVehiclesBody')?.addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-idx]');
      if (!tr) return;
      const v = (pageState.topVehicles || [])[Number(tr.dataset.idx)];
      if (v) openVehicleModal(v);
    });
    document.querySelectorAll('.cmp3m-view-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        pageState.cmp3mView = btn.dataset.view;
        document.querySelectorAll('.cmp3m-view-tab').forEach((b) => b.classList.toggle('active', b === btn));
        if (pageState.data) renderComparison3m(pageState.data);
      });
    });

    $('export3mCsvBtn')?.addEventListener('click', export3mReportCsv);

    document.querySelectorAll('.cmp3m-metric-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        pageState.cmp3mMetric = btn.dataset.metric;
        document.querySelectorAll('.cmp3m-metric-tab').forEach((b) => b.classList.toggle('active', b === btn));
        if (pageState.data) renderComparison3m(pageState.data);
      });
    });
    document.querySelectorAll('.trend-metric-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        pageState.trendMetric = btn.dataset.metric;
        document.querySelectorAll('.trend-metric-tab').forEach((b) => b.classList.toggle('active', b === btn));
        if (pageState.data) renderTrendChart(pageState.data);
      });
    });

    document.querySelectorAll('.top-veh-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        pageState.topVehMetric = btn.dataset.metric;
        document.querySelectorAll('.top-veh-tab').forEach((b) => b.classList.toggle('active', b === btn));
        if (pageState.data) renderTopVehiclesChart(pageState.data);
      });
    });

    document.querySelectorAll('.branch-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        pageState.branchTab = btn.dataset.tab;
        document.querySelectorAll('.branch-tab').forEach((b) => b.classList.toggle('active', b === btn));
        if (pageState.data) renderBranchStationChart(pageState.data);
      });
    });

    initShell(loadPage);
  });
})();
