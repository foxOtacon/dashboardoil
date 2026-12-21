(() => {
  'use strict';

  const {
    $,
    escapeHtml,
    formatNumber,
    formatBaht,
    formatThaiDate,
    debounce,
    openModal,
    closeModal,
  } = window.FuelApp;

  const state = {
    month: '',
    customStart: '',
    customEnd: '',
    branch: '',
    vehicle: '',
    matchFilter: 'all',
    alertType: 'all',
    search: '',
    view: 'daily', // 'daily' | 'vehicles' | 'alerts'
    page: 1,
    pageSize: 30,
    data: null,
    filteredRows: [],
    filteredVehicles: [],
    filteredAlerts: [],
  };

  function setLoading(isLoading) {
    $('loadingBar')?.classList.toggle('show', isLoading);
    document.querySelector('main')?.classList.toggle('is-loading', isLoading);
    const btn = $('uniRefreshBtn');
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

  function initShellControls() {
    const sidebar = $('sidebar');
    const backdrop = $('sidebarBackdrop');
    const closeSidebar = () => {
      sidebar?.classList.remove('open');
      backdrop?.classList.remove('show');
    };
    $('menuToggle')?.addEventListener('click', () => {
      sidebar?.classList.toggle('open');
      backdrop?.classList.toggle('show');
    });
    backdrop?.addEventListener('click', closeSidebar);
    $('modalCloseBtn')?.addEventListener('click', closeModal);
    $('detailModal')?.addEventListener('click', (e) => {
      if (e.target === $('detailModal')) closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });
  }

  function gradeCls(kml) {
    if (kml === null || kml === undefined || Number.isNaN(Number(kml))) {
      return 'bg-slate-100 text-slate-500';
    }
    const v = Number(kml);
    if (v > 13.0) return 'bg-emerald-100 text-emerald-700';
    if (v >= 11.0) return 'bg-sky-100 text-sky-700';
    if (v >= 9.0) return 'bg-amber-100 text-amber-800';
    return 'bg-rose-100 text-rose-700';
  }

  function mtSourceLabel(src) {
    switch (src) {
      case 'direct': return 'ไมล์สิ้นสุด−เริ่ม';
      case 'next_start': return 'Fallback วันถัดไป';
      case 'pending_end': return 'รอไมล์สิ้นสุด';
      case 'invalid_odo': return 'ไมล์ผิดปกติ';
      default: return '-';
    }
  }

  async function fetchData(forceRefresh = false) {
    setLoading(true);
    showError('');
    try {
      const params = new URLSearchParams();
      if (state.customStart && state.customEnd) {
        params.set('start', state.customStart);
        params.set('end', state.customEnd);
      } else if (state.month) {
        params.set('month', state.month);
      }
      if (forceRefresh) params.set('refresh', '1');

      const res = await fetch(`api/unified.php?${params.toString()}`, {
        headers: { Accept: 'application/json' },
      });
      const json = await res.json();
      if (!res.ok || !json || !json.ok) {
        throw new Error((json && json.error) || `HTTP ${res.status}`);
      }

      state.data = json;
      state.month = json.meta.month || state.month;

      // Sync date inputs
      if ($('uniStartDate') && json.meta.start_date) $('uniStartDate').value = json.meta.start_date;
      if ($('uniEndDate') && json.meta.end_date) $('uniEndDate').value = json.meta.end_date;
      $('uniResetDateBtn')?.classList.toggle('hidden', !json.meta.is_custom_range);

      // Update header
      const dateEl = $('dateRangeLabel');
      if (dateEl) {
        const prefix = json.meta.is_custom_range ? 'ช่วงวันที่เลือก' : `ประจำเดือน ${json.meta.month_label}`;
        dateEl.textContent = `${prefix} (${formatThaiDate(json.meta.start_date)} – ${formatThaiDate(json.meta.end_date)})`;
      }
      const updEl = $('updatedAtLabel');
      if (updEl && json.meta.updated_at) {
        updEl.textContent = `อัปเดต ${String(json.meta.updated_at).slice(11, 16)} น.`;
      }
      const sideEl = $('sidebarLatestData');
      if (sideEl && json.meta.latest_data_date) {
        sideEl.textContent = `ข้อมูลล่าสุด: ${formatThaiDate(json.meta.latest_data_date)}`;
      }

      populateFilters(json);
      state.page = 1;
      applyFiltersAndRender();
    } catch (err) {
      showError(`ไม่สามารถโหลดข้อมูลรวมทุกตารางได้: ${err.message || err}`);
    } finally {
      setLoading(false);
    }
  }

  function populateFilters(data) {
    const monthSel = $('uniMonthSelect');
    if (monthSel) {
      const opts = data.meta.month_options || [];
      monthSel.innerHTML = opts.map((m) => (
        `<option value="${escapeHtml(m.ym)}"${m.ym === data.meta.month ? ' selected' : ''}>${escapeHtml(m.label)}</option>`
      )).join('');
    }

    const branchSel = $('uniBranchFilter');
    if (branchSel) {
      const branches = data.meta.branches || [];
      if (state.branch && !branches.includes(state.branch)) state.branch = '';
      branchSel.innerHTML = `<option value="">ทุกสาขา (${branches.length})</option>` +
        branches.map((b) => `<option value="${escapeHtml(b)}"${b === state.branch ? ' selected' : ''}>${escapeHtml(b)}</option>`).join('');
    }

    populateVehicleFilter();
  }

  function populateVehicleFilter() {
    const data = state.data;
    const vehSel = $('uniVehicleFilter');
    if (!data || !vehSel) return;
    const vehicles = (data.vehicles || []).filter((v) => !state.branch || v.branch === state.branch);
    if (state.vehicle && !vehicles.some((v) => v.plate_key === state.vehicle)) state.vehicle = '';
    vehSel.innerHTML = `<option value="">รถทุกคัน (${vehicles.length} คัน)</option>` +
      vehicles.map((v) => (
        `<option value="${escapeHtml(v.plate_key)}"${v.plate_key === state.vehicle ? ' selected' : ''}>${escapeHtml(v.plate)} (${escapeHtml(v.branch)} · ${escapeHtml(v.driver)})</option>`
      )).join('');
  }

  function applyFiltersAndRender() {
    const data = state.data;
    if (!data) return;

    const q = state.search.trim().toLowerCase();

    const filteredRows = (data.rows || []).filter((r) => {
      if (state.branch && r.branch !== state.branch) return false;
      if (state.vehicle && r.plate_key !== state.vehicle) return false;

      if (state.matchFilter === 'all3' && !(r.has_plan && r.has_mt && r.has_fc)) return false;
      if (state.matchFilter === 'has_mt' && !r.has_mt) return false;
      if (state.matchFilter === 'has_fc' && !r.has_fc) return false;
      if (state.matchFilter === 'has_plan' && !r.has_plan) return false;
      if (state.matchFilter === 'missing_mt' && !(!r.has_mt && (r.has_plan || r.has_fc))) return false;
      if (state.matchFilter === 'fc_no_plan' && !(r.has_fc && !r.has_plan)) return false;

      if (q) {
        const hay = [
          r.date,
          r.plate,
          r.car_id,
          r.branch,
          r.driver,
          ...(r.fc_stations || []),
          ...(r.plan_jobs || []).map((j) => `${j.so_no} ${j.customer}`),
        ].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const filteredVehicles = (data.vehicles || []).filter((v) => {
      if (state.branch && v.branch !== state.branch) return false;
      if (state.vehicle && v.plate_key !== state.vehicle) return false;
      if (q) {
        const hay = `${v.plate} ${v.car_id} ${v.branch} ${v.driver}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const filteredAlerts = (data.alerts || []).filter((a) => {
      if (state.branch && a.branch !== state.branch) return false;
      if (state.vehicle && a.plate_key !== state.vehicle) return false;
      if (state.alertType !== 'all' && a.type !== state.alertType) return false;
      if (q) {
        const hay = `${a.date} ${a.plate} ${a.branch} ${a.driver} ${a.title} ${a.detail}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    state.filteredRows = filteredRows;
    state.filteredVehicles = filteredVehicles;
    state.filteredAlerts = filteredAlerts;

    const maxPage = Math.max(1, Math.ceil(filteredRows.length / state.pageSize));
    if (state.page > maxPage) state.page = maxPage;

    renderKpis(filteredRows);
    renderTabCounts();
    renderDailyTable();
    renderVehiclesTable();
    renderAlertsTable();
  }

  function renderKpis(rows) {
    let all3 = 0;
    let planTotal = 0;
    let planComp = 0;
    let mtRows = 0;
    let mtKm = 0;
    let fcTxns = 0;
    let fcLiters = 0;
    let fcAmount = 0;

    const allVeh = new Set();
    const planVeh = new Set();
    const mtVeh = new Set();
    const fcVeh = new Set();

    for (const r of rows) {
      allVeh.add(r.plate_key);
      if (r.has_plan && r.has_mt && r.has_fc) all3++;
      if (r.has_plan) {
        planVeh.add(r.plate_key);
        planTotal += r.plan_count;
        planComp += r.plan_completed;
      }
      if (r.has_mt) {
        mtVeh.add(r.plate_key);
        mtRows++;
        mtKm += r.mt_distance_km;
      }
      if (r.has_fc) {
        fcVeh.add(r.plate_key);
        fcTxns += r.fc_txns;
        fcLiters += r.fc_liters;
        fcAmount += r.fc_amount;
      }
    }

    if ($('uniKpiTotalRows')) $('uniKpiTotalRows').textContent = formatNumber(rows.length);
    if ($('uniKpiTotalVeh')) $('uniKpiTotalVeh').textContent = `(${formatNumber(allVeh.size)} คัน)`;
    if ($('uniKpiAll3')) $('uniKpiAll3').textContent = `ครบทั้ง 3 ตาราง: ${formatNumber(all3)} รายการ`;

    if ($('uniKpiPlans')) $('uniKpiPlans').textContent = formatNumber(planTotal);
    if ($('uniKpiPlansMeta')) $('uniKpiPlansMeta').textContent = `เสร็จแล้ว ${formatNumber(planComp)} งาน · ${formatNumber(planVeh.size)} คัน`;

    if ($('uniKpiMtKm')) $('uniKpiMtKm').textContent = formatNumber(mtKm, 0);
    if ($('uniKpiMtMeta')) $('uniKpiMtMeta').textContent = `ลงข้อมูล ${formatNumber(mtRows)} เที่ยว · ${formatNumber(mtVeh.size)} คัน`;

    if ($('uniKpiFcAmount')) $('uniKpiFcAmount').textContent = formatBaht(fcAmount, 0);
    if ($('uniKpiFcMeta')) $('uniKpiFcMeta').textContent = `${formatNumber(fcLiters, 2)} ลิตร · ${formatNumber(fcTxns)} บิล · ${formatNumber(fcVeh.size)} คัน`;
  }

  function renderTabCounts() {
    if ($('uniTabDailyCnt')) $('uniTabDailyCnt').textContent = formatNumber(state.filteredRows.length);
    if ($('uniTabVehCnt')) $('uniTabVehCnt').textContent = formatNumber(state.filteredVehicles.length);
    if ($('uniTabAlertCnt')) $('uniTabAlertCnt').textContent = formatNumber(state.filteredAlerts.length);
  }

  function cycleStatusBadge(r) {
    if (r.cycle_status === 'calculated' && r.cycle_daily_kml !== null) {
      const tip = `รอบที่ ${r.cycle_no}: ${formatNumber(r.mt_distance_km, 0)} กม. ÷ ${formatNumber(r.allocated_liters, 2)} ล./วัน = ${formatNumber(r.cycle_daily_kml, 2)} กม./ล.`;
      return `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${gradeCls(r.cycle_daily_kml)}" title="${escapeHtml(tip)}">${formatNumber(r.cycle_daily_kml, 2)}</span>`;
    }
    switch (r.cycle_status) {
      case 'excluded_no_plan':
        return '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-500" title="วันนั้นไม่มีแผนงานใน ser_plans จึงไม่นำมาคำนวณ">ไม่นับ (ไม่มีงาน)</span>';
      case 'missing_mt':
        return '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/80" title="มีแผนงานแต่ไม่มีบันทึก Morning Talk">ขาด Morning Talk</span>';
      case 'missing_mt_end':
        return '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/80" title="มี Morning Talk แต่ยังไม่มีเลขไมล์สิ้นสุด">รอไมล์สิ้นสุด</span>';
      case 'invalid_mt_odo':
        return '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/80" title="เลขไมล์ Morning Talk ผิดปกติ">ไมล์ผิดปกติ</span>';
      case 'before_first_refuel':
        return '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-800 border border-amber-200/80" title="อยู่ก่อนวันเติมน้ำมันครั้งแรกในช่วงที่เลือก">ก่อนวันเติมแรก</span>';
      case 'cycle_no_plans':
        return '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/80" title="เติมน้ำมันแต่ไม่มีวันวิ่งงานใน ser_plans ตลอดรอบนี้">ไม่มีงานในรอบ</span>';
      default:
        return '<span class="text-slate-300">-</span>';
    }
  }

  function renderDailyTable() {
    const tbody = $('uniDailyBody');
    if (!tbody) return;

    const total = state.filteredRows.length;
    const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
    const startIdx = (state.page - 1) * state.pageSize;
    const slice = state.filteredRows.slice(startIdx, startIdx + state.pageSize);

    if ($('uniPageInfo')) {
      $('uniPageInfo').textContent = total > 0
        ? `แสดง ${formatNumber(startIdx + 1)}–${formatNumber(Math.min(startIdx + state.pageSize, total))} จาก ${formatNumber(total)} รายการ`
        : 'แสดง 0 รายการ';
    }
    if ($('uniPageIndicator')) $('uniPageIndicator').textContent = `หน้า ${state.page} / ${totalPages}`;
    if ($('uniPrevPageBtn')) $('uniPrevPageBtn').disabled = state.page <= 1;
    if ($('uniNextPageBtn')) $('uniNextPageBtn').disabled = state.page >= totalPages;

    if (slice.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" class="empty-state">ไม่พบข้อมูลตามเงื่อนไขที่กรอง</td></tr>';
      return;
    }

    tbody.innerHTML = slice.map((r) => {
      const pills = [
        `<span class="px-1.5 py-0.5 rounded text-[11px] font-semibold ${r.has_plan ? 'bg-indigo-50 text-indigo-700 border border-indigo-200/70' : 'bg-slate-100 text-slate-300'}">P</span>`,
        `<span class="px-1.5 py-0.5 rounded text-[11px] font-semibold ${r.has_mt ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70' : 'bg-slate-100 text-slate-300'}">MT</span>`,
        `<span class="px-1.5 py-0.5 rounded text-[11px] font-semibold ${r.has_fc ? 'bg-amber-50 text-amber-800 border border-amber-200/70' : 'bg-slate-100 text-slate-300'}">FC</span>`,
      ].join('');

      let mtOdoHtml = '<span class="text-slate-300">-</span>';
      if (r.has_mt && r.mt_start_odo !== null) {
        const endTxt = r.mt_end_odo !== null
          ? formatNumber(r.mt_end_odo, 0)
          : (r.mt_next_start_odo !== null ? `${formatNumber(r.mt_next_start_odo, 0)}*` : '-');
        mtOdoHtml = `<span class="font-mono text-xs text-slate-700">${formatNumber(r.mt_start_odo, 0)} → ${endTxt}</span>`;
      }

      let allocHtml = '<span class="text-slate-300">-</span>';
      if (r.allocated_liters !== null && r.allocated_liters !== undefined) {
        const cycTip = `รอบที่ ${r.cycle_no}: เติม ${formatNumber(r.cycle_liters, 2)} ล. ÷ ${r.cycle_working_days} วันวิ่งงาน (${formatThaiDate(r.cycle_start)} – ${formatThaiDate(r.cycle_end)})`;
        allocHtml = `<span class="font-semibold text-sky-700" title="${escapeHtml(cycTip)}">${formatNumber(r.allocated_liters, 2)}</span><div class="text-[10px] text-slate-400">รอบ ${r.cycle_no} (${r.cycle_working_days} วัน)</div>`;
      }

      return `
        <tr class="cursor-pointer hover:bg-slate-50/80 transition-colors" data-key="${escapeHtml(r.key)}">
          <td class="whitespace-nowrap font-medium text-slate-800">${escapeHtml(formatThaiDate(r.date))}</td>
          <td>
            <div class="font-semibold text-slate-900">${escapeHtml(r.plate)} <span class="text-[11px] font-normal text-slate-400">(${escapeHtml(r.branch)})</span></div>
            <div class="text-[11px] text-slate-400">${escapeHtml(r.driver)}</div>
          </td>
          <td class="text-center whitespace-nowrap"><div class="inline-flex items-center gap-1">${pills}</div></td>
          <td class="text-center tabular-nums">
            ${r.has_plan
              ? `<span class="font-semibold text-indigo-700">${r.plan_completed}/${r.plan_count}</span> <span class="text-[11px] text-slate-400">งาน</span>`
              : '<span class="text-slate-300">-</span>'}
          </td>
          <td class="text-center whitespace-nowrap">${mtOdoHtml}</td>
          <td class="text-right tabular-nums ${r.mt_distance_km > 0 ? 'font-semibold text-emerald-700' : 'text-slate-300'}">${r.mt_distance_km > 0 ? formatNumber(r.mt_distance_km, 0) : '-'}</td>
          <td class="text-right tabular-nums ${r.fc_liters > 0 ? 'font-medium text-slate-800' : 'text-slate-300'}">${r.fc_liters > 0 ? formatNumber(r.fc_liters, 2) : '-'}</td>
          <td class="text-right tabular-nums whitespace-nowrap">${allocHtml}</td>
          <td class="text-center tabular-nums whitespace-nowrap">${cycleStatusBadge(r)}</td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('tr[data-key]').forEach((tr) => {
      tr.addEventListener('click', () => {
        const key = tr.getAttribute('data-key');
        const row = state.filteredRows.find((x) => x.key === key);
        if (row) openUnifiedDetailModal(row);
      });
    });
  }

  function openUnifiedDetailModal(r) {
    const title = `${r.plate} · ${formatThaiDate(r.date)}`;
    const subtitle = `
      <span class="tag-chip">สาขา ${escapeHtml(r.branch)}</span>
      <span class="tag-chip">คนขับ: ${escapeHtml(r.driver)}</span>
      <span class="tag-chip">CAR ID: ${escapeHtml(r.car_id)}</span>
    `;

    // Section 1: ser_morning_talk
    const mtHtml = r.has_mt ? `
      <div class="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5 text-xs space-y-1.5">
        <div class="font-semibold text-emerald-800 flex items-center justify-between">
          <span>1. Morning Talk (ser_morning_talk)</span>
          <span class="px-2 py-0.5 rounded-full bg-white text-emerald-700 border border-emerald-200">${escapeHtml(mtSourceLabel(r.mt_source))}</span>
        </div>
        <div class="grid grid-cols-3 gap-2 pt-1">
          <div><div class="text-slate-400">ไมล์เริ่ม</div><div class="font-mono font-semibold text-slate-800">${r.mt_start_odo !== null ? formatNumber(r.mt_start_odo, 0) : '-'}</div></div>
          <div><div class="text-slate-400">ไมล์สิ้นสุด</div><div class="font-mono font-semibold text-slate-800">${r.mt_end_odo !== null ? formatNumber(r.mt_end_odo, 0) : (r.mt_next_start_odo !== null ? `${formatNumber(r.mt_next_start_odo, 0)}*` : '-')}</div></div>
          <div><div class="text-slate-400">ระยะทางวันนั้น</div><div class="font-bold text-emerald-700">${formatNumber(r.mt_distance_km, 0)} กม.</div></div>
        </div>
      </div>
    ` : `
      <div class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
        <strong>1. Morning Talk (ser_morning_talk):</strong> ไม่มีบันทึกในวันนี้
      </div>
    `;

    // Section 2: ser_fleet_card
    const fcHtml = r.has_fc ? `
      <div class="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3.5 text-xs space-y-2">
        <div class="font-semibold text-amber-900 flex items-center justify-between">
          <span>2. เติมน้ำมัน (ser_fleet_card)</span>
          <span>${r.fc_txns} บิล · ${formatNumber(r.fc_liters, 2)} ลิตร · ${formatBaht(r.fc_amount, 2)}</span>
        </div>
        <div class="space-y-1.5">
          ${(r.fc_bills || []).map((b) => `
            <div class="rounded-lg bg-white border border-amber-100 px-3 py-2 flex items-center justify-between gap-2 flex-wrap">
              <div>
                <div class="font-semibold text-slate-800">${escapeHtml(b.station)} <span class="font-normal text-slate-400">(${escapeHtml(b.fuel_type)})</span></div>
                <div class="text-[11px] text-slate-400">เวลา ${escapeHtml(b.time || '-')} · เลขไมล์ปั๊ม: ${b.odo ? formatNumber(b.odo, 0) : '-'} · ใบกำกับ: ${escapeHtml(b.invoice || '-')}</div>
              </div>
              <div class="text-right tabular-nums">
                <div class="font-bold text-slate-900">${formatBaht(b.amount, 2)}</div>
                <div class="text-[11px] text-slate-500">${formatNumber(b.liters, 2)} ลิตร</div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    ` : `
      <div class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
        <strong>2. เติมน้ำมัน (ser_fleet_card):</strong> ไม่มีการเติมน้ำมันในวันนี้
      </div>
    `;

    // Section 3: ser_plans
    const plHtml = r.has_plan ? `
      <div class="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3.5 text-xs space-y-2">
        <div class="font-semibold text-indigo-900 flex items-center justify-between">
          <span>3. แผนงานบริการ (ser_plans)</span>
          <span>เสร็จ ${r.plan_completed} / ${r.plan_count} งาน</span>
        </div>
        <div class="space-y-1.5 max-h-56 overflow-y-auto">
          ${(r.plan_jobs || []).map((j) => `
            <div class="rounded-lg bg-white border border-indigo-100 px-3 py-2 flex items-center justify-between gap-2">
              <div class="min-w-0">
                <div class="font-semibold text-slate-800 truncate">${escapeHtml(j.customer || '-')}</div>
                <div class="text-[11px] text-slate-400">SO: ${escapeHtml(j.so_no || '-')} · ${escapeHtml(j.job_type || '-')} · ${escapeHtml(j.driver || '-')}</div>
              </div>
              <span class="px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${j.completed ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}">${j.completed ? 'เสร็จแล้ว' : 'ยังไม่ปิด'}</span>
            </div>
          `).join('')}
        </div>
      </div>
    ` : `
      <div class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
        <strong>3. แผนงานบริการ (ser_plans):</strong> ไม่มีแผนงานในวันนี้
      </div>
    `;

    // Section 0: Refuel-Cycle Allocation Formula
    let cycleBoxHtml = '';
    if (r.cycle_no !== null && r.allocated_liters !== null) {
      const kmlLine = r.cycle_daily_kml !== null
        ? `<strong>${formatNumber(r.mt_distance_km, 0)} กม. ÷ ${formatNumber(r.allocated_liters, 2)} ล./วัน = ${formatNumber(r.cycle_daily_kml, 2)} กม./ลิตร</strong>`
        : `<span class="text-rose-700 font-semibold">ยังคำนวณ กม./ลิตร ไม่ได้ (${escapeHtml(r.cycle_status)})</span>`;
      cycleBoxHtml = `
        <div class="rounded-xl border border-sky-200/90 bg-sky-50/60 p-3.5 text-xs space-y-1">
          <div class="font-semibold text-sky-900 flex items-center justify-between gap-2 flex-wrap">
            <span>สูตรรอบเติมน้ำมัน (รอบที่ ${r.cycle_no}: ${escapeHtml(formatThaiDate(r.cycle_start))} – ${escapeHtml(formatThaiDate(r.cycle_end))})</span>
            <span class="px-2 py-0.5 rounded-full bg-white text-sky-700 border border-sky-200">${r.cycle_closed ? 'ปิดรอบแล้ว' : 'รอบยังไม่ปิด'}</span>
          </div>
          <div class="text-sky-950 font-mono text-[11px]">
            ลิตรเฉลี่ย/วัน = ${formatNumber(r.cycle_liters, 2)} ลิตร ÷ ${r.cycle_working_days} วันวิ่งงาน (ser_plans) = <strong>${formatNumber(r.allocated_liters, 2)} ลิตร/วัน</strong>
          </div>
          <div class="text-sky-950 font-mono text-[11px]">
            กม./ลิตร วันนี้ = ${kmlLine}
          </div>
        </div>
      `;
    } else {
      cycleBoxHtml = `
        <div class="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs flex items-center justify-between gap-2">
          <span class="text-slate-600 font-medium">สถานะการคำนวณสูตรรอบเติมน้ำมัน:</span>
          ${cycleStatusBadge(r)}
        </div>
      `;
    }

    openModal(title, subtitle, `<div class="space-y-3">${cycleBoxHtml}${mtHtml}${fcHtml}${plHtml}</div>`);
  }

  function renderVehiclesTable() {
    const tbody = $('uniVehiclesBody');
    if (!tbody) return;

    const list = state.filteredVehicles;
    if (list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="10" class="empty-state">ไม่พบข้อมูลรถตามเงื่อนไขที่กรอง</td></tr>';
      return;
    }

    tbody.innerHTML = list.map((v) => `
      <tr class="cursor-pointer hover:bg-slate-50/80 transition-colors" data-vplate="${escapeHtml(v.plate_key)}">
        <td>
          <div class="font-semibold text-slate-900">${escapeHtml(v.plate)}</div>
          <div class="text-[11px] text-slate-400">CAR ID: ${escapeHtml(v.car_id)}</div>
        </td>
        <td>
          <div class="text-slate-700 font-medium">${escapeHtml(v.branch)}</div>
          <div class="text-[11px] text-slate-400">${escapeHtml(v.driver)}</div>
        </td>
        <td class="text-center tabular-nums">
          ${v.plan_count > 0 ? `<span class="font-semibold text-indigo-700">${formatNumber(v.plan_completed)}/${formatNumber(v.plan_count)}</span>` : '<span class="text-slate-300">-</span>'}
        </td>
        <td class="text-center tabular-nums">${v.mt_days > 0 ? `${formatNumber(v.mt_days)} วัน` : '<span class="text-slate-300">-</span>'}</td>
        <td class="text-right tabular-nums ${v.mt_distance_km > 0 ? 'font-semibold text-emerald-700' : 'text-slate-300'}">${v.mt_distance_km > 0 ? formatNumber(v.mt_distance_km, 0) : '-'}</td>
        <td class="text-right tabular-nums ${v.fc_liters > 0 ? 'text-slate-800' : 'text-slate-300'}">${v.fc_liters > 0 ? formatNumber(v.fc_liters, 2) : '-'}</td>
        <td class="text-right tabular-nums ${v.fc_amount > 0 ? 'font-semibold text-slate-900' : 'text-slate-300'}">${v.fc_amount > 0 ? formatNumber(v.fc_amount, 2) : '-'}</td>
        <td class="text-center tabular-nums">
          ${v.mtd_kml !== null ? `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold ${gradeCls(v.mtd_kml)}">${formatNumber(v.mtd_kml, 2)}</span>` : '<span class="text-slate-300">-</span>'}
        </td>
        <td class="text-center tabular-nums text-slate-700">${v.mtd_bpk !== null ? formatNumber(v.mtd_bpk, 2) : '-'}</td>
        <td class="text-right tabular-nums text-slate-700">${v.cost_per_plan !== null ? formatNumber(v.cost_per_plan, 0) : '-'}</td>
      </tr>
    `).join('');

    tbody.querySelectorAll('tr[data-vplate]').forEach((tr) => {
      tr.addEventListener('click', () => {
        const pk = tr.getAttribute('data-vplate') || '';
        state.vehicle = pk;
        if ($('uniVehicleFilter')) $('uniVehicleFilter').value = pk;
        switchView('daily');
        state.page = 1;
        applyFiltersAndRender();
      });
    });
  }

  function renderAlertsTable() {
    const tbody = $('uniAlertsBody');
    const summaryEl = $('uniAlertSummaryText');
    const list = state.filteredAlerts;
    if (summaryEl) summaryEl.textContent = `${formatNumber(list.length)} รายการแจ้งเตือน`;
    if (!tbody) return;

    if (list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" class="empty-state">ไม่พบข้อมูลไม่ครบตามเงื่อนไขที่กรอง</td></tr>';
      return;
    }

    const sevCls = (sev) => {
      if (sev === 'high') return 'bg-rose-50 text-rose-700 border border-rose-200/80';
      if (sev === 'warn') return 'bg-amber-50 text-amber-800 border border-amber-200/80';
      return 'bg-sky-50 text-sky-700 border border-sky-200/80';
    };

    tbody.innerHTML = list.map((a) => `
      <tr class="cursor-pointer hover:bg-slate-50/80 transition-colors" data-akey="${escapeHtml(a.key)}">
        <td class="whitespace-nowrap font-medium text-slate-800">${escapeHtml(formatThaiDate(a.date))}</td>
        <td>
          <div class="font-semibold text-slate-900">${escapeHtml(a.plate)} <span class="text-[11px] font-normal text-slate-400">(${escapeHtml(a.branch)})</span></div>
          <div class="text-[11px] text-slate-400">${escapeHtml(a.driver)}</div>
        </td>
        <td class="whitespace-nowrap">
          <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${sevCls(a.severity)}">${escapeHtml(a.title)}</span>
        </td>
        <td class="text-xs text-slate-600">${escapeHtml(a.detail)}</td>
      </tr>
    `).join('');

    tbody.querySelectorAll('tr[data-akey]').forEach((tr) => {
      tr.addEventListener('click', () => {
        const key = tr.getAttribute('data-akey');
        const row = (state.data?.rows || []).find((x) => x.key === key);
        if (row) openUnifiedDetailModal(row);
      });
    });
  }

  function switchView(viewName) {
    state.view = viewName;
    document.querySelectorAll('.uni-view-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-view') === viewName);
    });
    $('uniDailyView')?.classList.toggle('hidden', viewName !== 'daily');
    $('uniVehiclesView')?.classList.toggle('hidden', viewName !== 'vehicles');
    $('uniAlertsView')?.classList.toggle('hidden', viewName !== 'alerts');
  }

  function csvCell(val) {
    const s = String(val ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function exportCsv() {
    if (!state.data) return;
    let lines = [];
    let filename = '';
    const periodPart = (state.customStart && state.customEnd)
      ? `${state.customStart}_to_${state.customEnd}`
      : (state.month || 'latest');

    if (state.view === 'alerts') {
      lines.push(['วันที่', 'ทะเบียนรถ', 'สาขา', 'คนขับ', 'ระดับ', 'ประเภทข้อมูลไม่ครบ', 'รายละเอียด'].join(','));
      for (const a of state.filteredAlerts) {
        lines.push([a.date, a.plate, a.branch, a.driver, a.severity, a.title, a.detail].map(csvCell).join(','));
      }
      filename = `unified_alerts_${periodPart}.csv`;
    } else if (state.view === 'vehicles') {
      lines.push(['ทะเบียนรถ', 'CAR ID', 'สาขา', 'คนขับ', 'แผนงานทั้งหมด', 'งานเสร็จแล้ว', 'วันลง Morning Talk', 'ระยะทาง MT (กม.)', 'จำนวนบิลน้ำมัน', 'ลิตรรวม', 'ค่าน้ำมันรวม (บาท)', 'กม./ลิตร (MTD)', 'บาท/กม.', 'บาท/งาน'].join(','));
      for (const v of state.filteredVehicles) {
        lines.push([
          v.plate, v.car_id, v.branch, v.driver, v.plan_count, v.plan_completed,
          v.mt_days, v.mt_distance_km, v.fc_txns, v.fc_liters, v.fc_amount,
          v.mtd_kml ?? '', v.mtd_bpk ?? '', v.cost_per_plan ?? '',
        ].map(csvCell).join(','));
      }
      filename = `unified_vehicles_${periodPart}.csv`;
    } else {
      lines.push(['วันที่', 'ทะเบียนรถ', 'CAR ID', 'สาขา', 'คนขับ', 'มี Plans', 'มี Morning Talk', 'มี Fleet Card', 'งานทั้งหมด', 'งานเสร็จ', 'ไมล์เริ่ม MT', 'ไมล์สิ้นสุด MT', 'ระยะทาง MT (กม.)', 'ที่มาไมล์', 'เติมจริง (ลิตร)', 'รอบเติมที่', 'วันวิ่งงานในรอบ', 'ลิตรเฉลี่ย/วัน', 'กม./ลิตร (รอบเติม)', 'สถานะสูตร'].join(','));
      for (const r of state.filteredRows) {
        lines.push([
          r.date, r.plate, r.car_id, r.branch, r.driver,
          r.has_plan ? 'Y' : 'N', r.has_mt ? 'Y' : 'N', r.has_fc ? 'Y' : 'N',
          r.plan_count, r.plan_completed,
          r.mt_start_odo ?? '', r.mt_end_odo ?? '', r.mt_distance_km, mtSourceLabel(r.mt_source),
          r.fc_liters, r.cycle_no ?? '', r.cycle_working_days || '', r.allocated_liters ?? '',
          r.cycle_daily_kml ?? '', r.cycle_status,
        ].map(csvCell).join(','));
      }
      filename = `unified_daily_${periodPart}.csv`;
    }

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function bindEvents() {
    $('uniMonthSelect')?.addEventListener('change', (e) => {
      state.month = e.target.value;
      state.customStart = '';
      state.customEnd = '';
      state.vehicle = '';
      fetchData(false);
    });

    const applyDateRange = () => {
      const s = ($('uniStartDate')?.value || '').trim();
      const e = ($('uniEndDate')?.value || '').trim();
      if (!s || !e) {
        showError('กรุณาเลือกทั้งวันเริ่มต้นและวันสิ้นสุด');
        return;
      }
      state.customStart = s;
      state.customEnd = e;
      state.vehicle = '';
      fetchData(false);
    };

    $('uniApplyDateBtn')?.addEventListener('click', applyDateRange);
    [$('uniStartDate'), $('uniEndDate')].forEach((inp) => {
      inp?.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          applyDateRange();
        }
      });
    });

    $('uniResetDateBtn')?.addEventListener('click', () => {
      state.customStart = '';
      state.customEnd = '';
      state.vehicle = '';
      fetchData(false);
    });

    $('uniBranchFilter')?.addEventListener('change', (e) => {
      state.branch = e.target.value;
      state.vehicle = '';
      state.page = 1;
      populateVehicleFilter();
      applyFiltersAndRender();
    });

    $('uniVehicleFilter')?.addEventListener('change', (e) => {
      state.vehicle = e.target.value;
      state.page = 1;
      applyFiltersAndRender();
    });

    $('uniMatchFilter')?.addEventListener('change', (e) => {
      state.matchFilter = e.target.value;
      state.page = 1;
      applyFiltersAndRender();
    });

    $('uniSearchInput')?.addEventListener('input', debounce((e) => {
      state.search = e.target.value || '';
      state.page = 1;
      applyFiltersAndRender();
    }, 180));

    $('uniRefreshBtn')?.addEventListener('click', () => fetchData(true));
    $('uniExportCsvBtn')?.addEventListener('click', exportCsv);

    $('uniPrevPageBtn')?.addEventListener('click', () => {
      if (state.page > 1) {
        state.page--;
        renderDailyTable();
      }
    });
    $('uniNextPageBtn')?.addEventListener('click', () => {
      const totalPages = Math.max(1, Math.ceil(state.filteredRows.length / state.pageSize));
      if (state.page < totalPages) {
        state.page++;
        renderDailyTable();
      }
    });

    document.querySelectorAll('.uni-view-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchView(btn.getAttribute('data-view') || 'daily');
      });
    });

    document.querySelectorAll('.uni-alert-filter').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.uni-alert-filter').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.alertType = btn.getAttribute('data-atype') || 'all';
        applyFiltersAndRender();
      });
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initShellControls();
    bindEvents();
    fetchData(false);
  });
})();
