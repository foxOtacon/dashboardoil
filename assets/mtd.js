(() => {
  'use strict';

  const {
    $,
    escapeHtml,
    formatNumber,
    formatBaht,
    formatThaiDate,
    openModal,
    closeModal,
  } = window.FuelApp;

  function setLoading(isLoading) {
    $('loadingBar')?.classList.toggle('show', isLoading);
    document.querySelector('main')?.classList.toggle('is-loading', isLoading);
    const btn = $('mtdRefreshBtn');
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

  const state = {
    month: '',
    customStart: '',
    customEnd: '',
    branch: '',
    vehicle: '',
    benchmark: 11.0,
    dayMode: 'active', // 'active' | 'all'
    data: null,
    computedDaily: [],
    filteredVehicles: [],
  };

  let kmlChart = null;
  let cumChart = null;

  function gradeInfo(kml) {
    if (kml === null || kml === undefined || Number.isNaN(Number(kml))) {
      return { label: 'รอข้อมูล', cls: 'bg-slate-100 text-slate-500' };
    }
    const v = Number(kml);
    if (v > 13.0) return { label: 'ดีมาก', cls: 'bg-emerald-100 text-emerald-700' };
    if (v >= 11.0) return { label: 'ดี', cls: 'bg-sky-100 text-sky-700' };
    if (v >= 9.0) return { label: 'พอใช้', cls: 'bg-amber-100 text-amber-800' };
    return { label: 'ปรับปรุง', cls: 'bg-rose-100 text-rose-700' };
  }

  function sourceBadge(source) {
    switch (source) {
      case 'direct':
        return '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80">ไมล์สิ้นสุด−เริ่ม</span>';
      case 'next_start':
        return '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200/80">Fallback วันถัดไป</span>';
      case 'pending_end':
        return '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/80">รอไมล์สิ้นสุด</span>';
      case 'invalid_odo':
        return '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/80">ไมล์ผิดปกติ</span>';
      case 'fuel_only':
        return '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-600">เติมน้ำมัน (ไม่ลง MT)</span>';
      default:
        return '<span class="text-slate-400">-</span>';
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
      const res = await fetch(`api/mtd.php?${params.toString()}`, {
        headers: { Accept: 'application/json' },
      });
      const json = await res.json();
      if (!res.ok || !json || !json.ok) {
        throw new Error((json && json.error) || `HTTP ${res.status}`);
      }
      state.data = json;
      state.month = json.meta.month || state.month;

      // Sync date inputs & reset button
      const startInput = $('mtdStartDate');
      const endInput = $('mtdEndDate');
      const resetBtn = $('mtdResetDateBtn');
      if (startInput && json.meta.start_date) startInput.value = json.meta.start_date;
      if (endInput && json.meta.end_date) endInput.value = json.meta.end_date;
      if (resetBtn) {
        resetBtn.classList.toggle('hidden', !json.meta.is_custom_range);
      }

      // Update header metadata
      const dateEl = $('dateRangeLabel');
      if (dateEl) {
        const rangePrefix = json.meta.is_custom_range
          ? 'ช่วงวันที่เลือก'
          : `ประจำเดือน ${json.meta.month_label}`;
        dateEl.textContent = `${rangePrefix} (${formatThaiDate(json.meta.start_date)} – ${formatThaiDate(json.meta.end_date)})`;
      }
      const updEl = $('updatedAtLabel');
      if (updEl && json.meta.updated_at) {
        updEl.textContent = `อัปเดต ${String(json.meta.updated_at).slice(11, 16)} น.`;
      }
      const sideEl = $('sidebarLatestData');
      if (sideEl && json.meta.latest_mt_date) {
        sideEl.textContent = `Morning Talk ล่าสุด: ${formatThaiDate(json.meta.latest_mt_date)}`;
      }

      populateFilters(json);
      recomputeAndRender();
    } catch (err) {
      showError(`ไม่สามารถโหลดข้อมูล Rolling MTD ได้: ${err.message || err}`);
    } finally {
      setLoading(false);
    }
  }

  function populateFilters(data) {
    const monthSel = $('mtdMonthSelect');
    if (monthSel) {
      const months = data.meta.available_months || [];
      if (months.length === 0) {
        monthSel.innerHTML = `<option value="${escapeHtml(data.meta.month)}">${escapeHtml(data.meta.month_label)}</option>`;
      } else {
        monthSel.innerHTML = months.map((m) => (
          `<option value="${escapeHtml(m.ym)}"${m.ym === data.meta.month ? ' selected' : ''}>${escapeHtml(m.label)} (${formatNumber(m.rows)} แถว)</option>`
        )).join('');
      }
    }

    const branchSel = $('mtdBranchFilter');
    if (branchSel) {
      const branches = data.meta.branches || [];
      if (state.branch && !branches.includes(state.branch)) {
        state.branch = '';
      }
      branchSel.innerHTML = `<option value="">ทุกสาขา (${branches.length})</option>` +
        branches.map((b) => `<option value="${escapeHtml(b)}"${b === state.branch ? ' selected' : ''}>${escapeHtml(b)}</option>`).join('');
    }

    populateVehicleSelect();
  }

  function populateVehicleSelect() {
    const data = state.data;
    const vehSel = $('mtdVehicleFilter');
    if (!data || !vehSel) return;

    const vehicles = (data.vehicles || []).filter((v) => !state.branch || v.branch === state.branch);
    if (state.vehicle && !vehicles.some((v) => v.plate_key === state.vehicle)) {
      state.vehicle = '';
    }

    vehSel.innerHTML = `<option value="">รถทุกคันในกลุ่ม (${vehicles.length} คัน)</option>` +
      vehicles.map((v) => {
        const kmlTxt = v.mtd_kml !== null ? `${formatNumber(v.mtd_kml, 2)} กม./ล.` : 'รอเติมน้ำมัน';
        const drvTxt = v.driver && v.driver !== '-' ? ` · ${v.driver}` : '';
        return `<option value="${escapeHtml(v.plate_key)}"${v.plate_key === state.vehicle ? ' selected' : ''}>${escapeHtml(v.plate)}${escapeHtml(drvTxt)} (${kmlTxt})</option>`;
      }).join('');
  }

  function recomputeAndRender() {
    const data = state.data;
    if (!data) return;

    const allVehicles = data.vehicles || [];
    const vehiclesInBranch = allVehicles.filter((v) => !state.branch || v.branch === state.branch);
    state.filteredVehicles = vehiclesInBranch;

    // ระดับฟลีท/สาขา: นับรวมเฉพาะรถที่มีทั้งระยะทาง (Morning Talk) และบิลเติมน้ำมัน (Fleet Card) ครบคู่
    // เพื่อไม่ให้ระยะทางของรถที่ยังไม่มีบิลน้ำมันมาดึงค่าเฉลี่ยรวมฟลีทสูงผิดปกติ และให้ตรงกับตารางสรุปรายคัน 100%
    const pairedInBranch = vehiclesInBranch.filter((v) => v.total_km > 0 && v.total_liters > 0);
    const noFuelInBranch = vehiclesInBranch.filter((v) => v.total_km > 0 && v.total_liters <= 0);
    const allowedKeys = new Set(
      state.vehicle
        ? [state.vehicle]
        : pairedInBranch.map((v) => v.plate_key)
    );

    const startDate = data.meta.start_date;
    const endDate = data.meta.end_date;

    // Build day map from startDate..endDate (works for single month, partial month, or multi-month range)
    const dayMap = new Map();
    const [sy, sm, sd] = startDate.split('-').map(Number);
    const [ey, em, ed] = endDate.split('-').map(Number);
    const curDt = new Date(Date.UTC(sy, (sm || 1) - 1, sd || 1));
    const endDt = new Date(Date.UTC(ey, (em || 1) - 1, ed || 1));
    let seqDay = 1;
    while (curDt <= endDt && seqDay <= 366) {
      const yyyy = curDt.getUTCFullYear();
      const mm = String(curDt.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(curDt.getUTCDate()).padStart(2, '0');
      const iso = `${yyyy}-${mm}-${dd}`;
      dayMap.set(iso, {
        date: iso,
        day: seqDay,
        label: `${dd}/${mm}`,
        daily_km: 0,
        daily_liters: 0,
        daily_amount: 0,
        daily_txns: 0,
        active_vehicles: 0,
        direct_count: 0,
        fallback_count: 0,
        pending_count: 0,
        invalid_count: 0,
        records: [],
      });
      curDt.setUTCDate(curDt.getUTCDate() + 1);
      seqDay++;
    }

    for (const rec of (data.vehicle_daily || [])) {
      if (!allowedKeys.has(rec.plate_key)) continue;
      const slot = dayMap.get(rec.date);
      if (!slot) continue;
      slot.daily_km += Number(rec.distance_km || 0);
      slot.daily_liters += Number(rec.liters || 0);
      slot.daily_amount += Number(rec.amount || 0);
      slot.daily_txns += Number(rec.txns || 0);
      if (rec.mt_id !== null && rec.mt_id !== undefined) {
        slot.active_vehicles++;
      }
      if (rec.source === 'direct') slot.direct_count++;
      else if (rec.source === 'next_start') slot.fallback_count++;
      else if (rec.source === 'pending_end') slot.pending_count++;
      else if (rec.source === 'invalid_odo') slot.invalid_count++;
      slot.records.push(rec);
    }

    // Compute Rolling / Cumulative MTD day by day
    let cumKm = 0;
    let cumLiters = 0;
    let cumAmount = 0;
    let cumTxns = 0;
    let totalDirect = 0;
    let totalFallback = 0;
    let totalPending = 0;
    let totalInvalid = 0;

    const computedDaily = [];
    for (const slot of dayMap.values()) {
      cumKm += slot.daily_km;
      cumLiters += slot.daily_liters;
      cumAmount += slot.daily_amount;
      cumTxns += slot.daily_txns;
      totalDirect += slot.direct_count;
      totalFallback += slot.fallback_count;
      totalPending += slot.pending_count;
      totalInvalid += slot.invalid_count;

      const mtdKml = (cumKm > 0 && cumLiters > 0) ? Math.round((cumKm / cumLiters) * 100) / 100 : null;
      const mtdBpk = (cumKm > 0 && cumAmount > 0) ? Math.round((cumAmount / cumKm) * 100) / 100 : null;

      computedDaily.push({
        ...slot,
        daily_km: Math.round(slot.daily_km * 100) / 100,
        daily_liters: Math.round(slot.daily_liters * 1000) / 1000,
        daily_amount: Math.round(slot.daily_amount * 100) / 100,
        cum_km: Math.round(cumKm * 100) / 100,
        cum_liters: Math.round(cumLiters * 1000) / 1000,
        cum_amount: Math.round(cumAmount * 100) / 100,
        cum_txns: cumTxns,
        mtd_kml: mtdKml,
        mtd_bpk: mtdBpk,
      });
    }

    state.computedDaily = computedDaily;

    const finalDay = computedDaily[computedDaily.length - 1] || {
      cum_km: 0, cum_liters: 0, cum_amount: 0, cum_txns: 0, mtd_kml: null, mtd_bpk: null,
    };

    renderKpis(finalDay, { totalDirect, totalFallback, totalPending, totalInvalid }, allowedKeys.size, noFuelInBranch.length);
    renderCharts(computedDaily);
    renderDailyTable(computedDaily);
    renderVehiclesTable(vehiclesInBranch, pairedInBranch);
    renderUnmatchedNotice(data.meta, noFuelInBranch);
  }

  function renderKpis(finalDay, quality, vehicleCount, noFuelCount = 0) {
    const data = state.data;
    const g = gradeInfo(finalDay.mtd_kml);

    const kmlEl = $('mtdKpiKml');
    if (kmlEl) kmlEl.textContent = finalDay.mtd_kml !== null ? formatNumber(finalDay.mtd_kml, 2) : '-';

    const gradeEl = $('mtdKpiGradeBadge');
    if (gradeEl) {
      gradeEl.textContent = g.label;
      gradeEl.className = `text-[11px] font-semibold px-2 py-0.5 rounded-full ${g.cls}`;
    }

    const kmlNote = $('mtdKpiKmlNote');
    if (kmlNote) {
      if (finalDay.mtd_kml !== null) {
        const diff = finalDay.mtd_kml - state.benchmark;
        const sign = diff >= 0 ? '+' : '';
        kmlNote.textContent = `เทียบเกณฑ์ ${formatNumber(state.benchmark, 1)}: ${sign}${formatNumber(diff, 2)} กม./ลิตร`;
      } else {
        kmlNote.textContent = 'ยังไม่มีข้อมูลระยะทางและลิตรครบคู่ในกลุ่มนี้';
      }
    }

    const kmEl = $('mtdKpiKm');
    if (kmEl) kmEl.textContent = formatNumber(finalDay.cum_km, 0);

    const kmBreak = $('mtdKpiKmBreakdown');
    if (kmBreak) {
      const parts = [`ตรง ${quality.totalDirect} เที่ยว`];
      if (quality.totalFallback > 0) parts.push(`Fallback ${quality.totalFallback}`);
      if (quality.totalPending > 0) parts.push(`รอไมล์จบ ${quality.totalPending}`);
      if (quality.totalInvalid > 0) parts.push(`ผิดปกติ ${quality.totalInvalid}`);
      kmBreak.textContent = parts.join(' · ');
    }

    const litersEl = $('mtdKpiLiters');
    if (litersEl) litersEl.textContent = formatNumber(finalDay.cum_liters, 2);

    const litersMeta = $('mtdKpiLitersMeta');
    if (litersMeta) {
      const avgPrice = finalDay.cum_liters > 0 ? finalDay.cum_amount / finalDay.cum_liters : 0;
      litersMeta.textContent = `เติม ${formatNumber(finalDay.cum_txns)} ครั้ง · เฉลี่ย ${avgPrice > 0 ? formatNumber(avgPrice, 2) : '-'} ฿/ลิตร`;
    }

    const bpkEl = $('mtdKpiBpk');
    if (bpkEl) bpkEl.textContent = finalDay.mtd_bpk !== null ? formatNumber(finalDay.mtd_bpk, 2) : '-';

    const amtMeta = $('mtdKpiAmountMeta');
    if (amtMeta) amtMeta.textContent = `ยอดค่าน้ำมันสะสม ${formatBaht(finalDay.cum_amount, 2)}`;

    const matchBadge = $('mtdMatchBadge');
    if (matchBadge && data) {
      if (state.vehicle) {
        matchBadge.textContent = 'แสดงผลเฉพาะรถที่เลือก (1 คัน)';
      } else {
        const extra = noFuelCount > 0 ? ` · ไม่นับรวม ${formatNumber(noFuelCount)} คันที่ยังไม่พบบิลน้ำมัน` : '';
        matchBadge.textContent = `จับคู่ครบ (มีไมล์+น้ำมัน): ${formatNumber(vehicleCount)} คัน${extra}`;
      }
    }

    const scopeChip = $('mtdScopeChip');
    if (scopeChip) {
      if (state.vehicle) {
        const vObj = (data.vehicles || []).find((v) => v.plate_key === state.vehicle);
        scopeChip.textContent = vObj ? `รถ ${vObj.plate} (${vObj.driver})` : state.vehicle;
      } else if (state.branch) {
        scopeChip.textContent = `สาขา ${state.branch} (${vehicleCount} คัน)`;
      } else {
        scopeChip.textContent = `รวมฟลีท (${vehicleCount} คัน)`;
      }
    }
  }

  function renderCharts(daily) {
    if (typeof Chart === 'undefined') return;

    // Show days up to the last day that has any data (or all days if none)
    let lastActiveIdx = -1;
    for (let i = daily.length - 1; i >= 0; i--) {
      if (daily[i].daily_km > 0 || daily[i].daily_liters > 0 || daily[i].active_vehicles > 0) {
        lastActiveIdx = i;
        break;
      }
    }
    const slice = lastActiveIdx >= 0 ? daily.slice(0, lastActiveIdx + 1) : daily;
    const labels = slice.map((d) => d.label);
    const mtdKmlSeries = slice.map((d) => d.mtd_kml);
    const dailyKmSeries = slice.map((d) => d.daily_km);
    const benchmarkSeries = slice.map(() => state.benchmark);

    // Chart 1: Rolling MTD km/L + Daily KM
    const ctx1 = $('mtdKmlChart');
    if (ctx1) {
      if (kmlChart) kmlChart.destroy();
      kmlChart = new Chart(ctx1, {
        type: 'bar',
        data: {
          labels,
          datasets: [
            {
              type: 'line',
              label: 'กม./ลิตร สะสม (MTD)',
              data: mtdKmlSeries,
              yAxisID: 'yKml',
              borderColor: '#059669',
              backgroundColor: 'rgba(16, 185, 129, 0.14)',
              borderWidth: 2.5,
              pointRadius: 3.5,
              pointHoverRadius: 6,
              pointBackgroundColor: '#059669',
              tension: 0.25,
              spanGaps: true,
              fill: true,
              order: 1,
            },
            {
              type: 'line',
              label: `เกณฑ์มาตรฐาน (${formatNumber(state.benchmark, 1)} กม./ล.)`,
              data: benchmarkSeries,
              yAxisID: 'yKml',
              borderColor: '#f59e0b',
              borderWidth: 1.5,
              borderDash: [6, 4],
              pointRadius: 0,
              fill: false,
              order: 2,
            },
            {
              type: 'bar',
              label: 'ระยะทางรายวัน (กม.)',
              data: dailyKmSeries,
              yAxisID: 'yKm',
              backgroundColor: 'rgba(14, 165, 233, 0.24)',
              borderColor: 'rgba(14, 165, 233, 0.6)',
              borderWidth: 1,
              borderRadius: 4,
              order: 3,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { position: 'top', labels: { usePointStyle: true, boxWidth: 8, font: { size: 11 } } },
            tooltip: {
              callbacks: {
                afterBody(items) {
                  const idx = items[0]?.dataIndex;
                  if (idx === undefined || !slice[idx]) return '';
                  const d = slice[idx];
                  return [
                    `ระยะทางสะสม: ${formatNumber(d.cum_km, 1)} กม.`,
                    `ลิตรสะสม: ${formatNumber(d.cum_liters, 2)} ลิตร`,
                    d.mtd_kml !== null ? `สูตร: ${formatNumber(d.cum_km, 1)} ÷ ${formatNumber(d.cum_liters, 2)} = ${formatNumber(d.mtd_kml, 2)}` : '',
                  ].filter(Boolean);
                },
              },
            },
          },
          scales: {
            yKml: {
              type: 'linear',
              position: 'left',
              beginAtZero: false,
              suggestedMin: 6,
              suggestedMax: 16,
              title: { display: true, text: 'กม./ลิตร (สะสม MTD)', font: { size: 11 } },
              grid: { color: 'rgba(148, 163, 184, 0.15)' },
            },
            yKm: {
              type: 'linear',
              position: 'right',
              beginAtZero: true,
              title: { display: true, text: 'ระยะทางรายวัน (กม.)', font: { size: 11 } },
              grid: { drawOnChartArea: false },
            },
            x: {
              grid: { display: false },
            },
          },
        },
      });
    }

    // Chart 2: Cumulative KM vs Cumulative Liters
    const ctx2 = $('mtdCumChart');
    if (ctx2) {
      if (cumChart) cumChart.destroy();
      cumChart = new Chart(ctx2, {
        type: 'line',
        data: {
          labels,
          datasets: [
            {
              label: 'ระยะทางสะสม (กม.)',
              data: slice.map((d) => d.cum_km),
              yAxisID: 'yKm',
              borderColor: '#0284c7',
              backgroundColor: 'rgba(2, 132, 199, 0.1)',
              borderWidth: 2,
              pointRadius: 2,
              tension: 0.2,
              fill: true,
            },
            {
              label: 'ลิตรสะสม (ลิตร)',
              data: slice.map((d) => d.cum_liters),
              yAxisID: 'yLit',
              borderColor: '#f97316',
              backgroundColor: 'rgba(249, 115, 22, 0.08)',
              borderWidth: 2,
              pointRadius: 2,
              tension: 0.2,
              fill: false,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { position: 'top', labels: { usePointStyle: true, boxWidth: 8, font: { size: 11 } } },
          },
          scales: {
            yKm: {
              type: 'linear',
              position: 'left',
              beginAtZero: true,
              title: { display: true, text: 'กม. สะสม', font: { size: 11 } },
              grid: { color: 'rgba(148, 163, 184, 0.15)' },
            },
            yLit: {
              type: 'linear',
              position: 'right',
              beginAtZero: true,
              title: { display: true, text: 'ลิตร สะสม', font: { size: 11 } },
              grid: { drawOnChartArea: false },
            },
            x: { grid: { display: false } },
          },
        },
      });
    }
  }

  function renderDailyTable(daily) {
    const tbody = $('mtdDailyBody');
    const tfoot = $('mtdDailyFoot');
    const colHdr = $('mtdColVehicleOrOdo');
    if (!tbody || !tfoot) return;

    const isSingleVehicle = Boolean(state.vehicle);
    if (colHdr) {
      colHdr.textContent = isSingleVehicle ? 'เลขไมล์ (เริ่ม → สิ้นสุด)' : 'รถลงข้อมูล';
    }

    const rows = state.dayMode === 'all'
      ? daily
      : daily.filter((d) => d.daily_km > 0 || d.daily_liters > 0 || d.active_vehicles > 0);

    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" class="empty-state">ไม่พบข้อมูลในเดือนหรือเงื่อนไขที่เลือก</td></tr>';
      tfoot.innerHTML = '';
      return;
    }

    tbody.innerHTML = rows.map((d) => {
      const g = gradeInfo(d.mtd_kml);
      let midCell = '';
      let srcCell = '';

      if (isSingleVehicle) {
        const rec = d.records[0];
        if (rec && rec.start_odo !== null) {
          const endTxt = rec.end_odo !== null
            ? formatNumber(rec.end_odo, 0)
            : (rec.next_start_odo !== null ? `${formatNumber(rec.next_start_odo, 0)}*` : '-');
          midCell = `<span class="font-mono text-xs text-slate-700">${formatNumber(rec.start_odo, 0)} → ${endTxt}</span>`;
        } else {
          midCell = '<span class="text-slate-400">-</span>';
        }
        srcCell = rec ? sourceBadge(rec.source) : '<span class="text-slate-400">-</span>';
      } else {
        midCell = d.active_vehicles > 0
          ? `<span class="font-semibold text-slate-700">${d.active_vehicles} คัน</span>`
          : '<span class="text-slate-400">-</span>';
        const badges = [];
        if (d.direct_count > 0) badges.push(`<span class="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/70 text-[11px] font-medium" title="มีเลขไมล์เริ่มและสิ้นสุดครบ">ไมล์ครบ ${d.direct_count}</span>`);
        if (d.fallback_count > 0) badges.push(`<span class="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200/70 text-[11px] font-medium" title="ใช้ไมล์เริ่มวันถัดไปคำนวณแทน (Fallback)">วันถัดไป ${d.fallback_count}</span>`);
        if (d.pending_count > 0) badges.push(`<span class="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200/70 text-[11px] font-medium" title="กรอกแค่ไมล์เริ่ม ยังไม่มีไมล์สิ้นสุด">รอสิ้นสุด ${d.pending_count}</span>`);
        if (d.invalid_count > 0) badges.push(`<span class="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200/70 text-[11px] font-medium" title="เลขไมล์ติดลบ เป็น 0 หรือกระโดดเกิน 1,500 กม./วัน">ผิดปกติ ${d.invalid_count}</span>`);
        srcCell = badges.length ? `<div class="flex items-center justify-center gap-1 flex-wrap">${badges.join('')}</div>` : '<span class="text-slate-400">-</span>';
      }

      const kmlTitle = d.mtd_kml !== null
        ? `สูตรวันที่ ${d.day}: ${formatNumber(d.cum_km, 1)} กม. ÷ ${formatNumber(d.cum_liters, 2)} ลิตร = ${formatNumber(d.mtd_kml, 2)} กม./ลิตร`
        : 'ยังไม่มีการเติมน้ำมันสะสม';

      return `
        <tr class="cursor-pointer hover:bg-slate-50/80 transition-colors" data-date="${escapeHtml(d.date)}">
          <td class="whitespace-nowrap font-medium text-slate-800">${escapeHtml(formatThaiDate(d.date))}</td>
          <td class="text-center whitespace-nowrap">${midCell}</td>
          <td class="text-right tabular-nums ${d.daily_km > 0 ? 'font-medium text-slate-800' : 'text-slate-400'}">${d.daily_km > 0 ? formatNumber(d.daily_km, 0) : '-'}</td>
          <td class="text-right tabular-nums font-semibold text-sky-700">${formatNumber(d.cum_km, 0)}</td>
          <td class="text-right tabular-nums ${d.daily_liters > 0 ? 'font-medium text-slate-800' : 'text-slate-400'}">${d.daily_liters > 0 ? formatNumber(d.daily_liters, 2) : '-'}</td>
          <td class="text-right tabular-nums font-semibold text-slate-800">${formatNumber(d.cum_liters, 2)}</td>
          <td class="text-center tabular-nums" title="${escapeHtml(kmlTitle)}">
            ${d.mtd_kml !== null
              ? `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold ${g.cls}">${formatNumber(d.mtd_kml, 2)}</span>`
              : '<span class="text-slate-400">-</span>'}
          </td>
          <td class="text-center tabular-nums text-slate-700">${d.mtd_bpk !== null ? formatNumber(d.mtd_bpk, 2) : '-'}</td>
          <td class="text-center">${srcCell}</td>
        </tr>
      `;
    }).join('');

    const last = daily[daily.length - 1];
    const gLast = gradeInfo(last.mtd_kml);
    tfoot.innerHTML = `
      <tr class="bg-slate-50/90 font-semibold border-t-2 border-slate-200">
        <td colspan="2" class="text-slate-700">สรุปสะสมสิ้นเดือน (${rows.length} วันแสดงผล)</td>
        <td class="text-right tabular-nums text-slate-500">-</td>
        <td class="text-right tabular-nums text-sky-800">${formatNumber(last.cum_km, 0)} กม.</td>
        <td class="text-right tabular-nums text-slate-500">-</td>
        <td class="text-right tabular-nums text-slate-900">${formatNumber(last.cum_liters, 2)} ล.</td>
        <td class="text-center tabular-nums">
          ${last.mtd_kml !== null
            ? `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${gLast.cls}">${formatNumber(last.mtd_kml, 2)} กม./ล.</span>`
            : '-'}
        </td>
        <td class="text-center tabular-nums text-slate-800">${last.mtd_bpk !== null ? `${formatNumber(last.mtd_bpk, 2)} ฿` : '-'}</td>
        <td class="text-center text-xs text-slate-500">${formatNumber(last.cum_txns)} บิล</td>
      </tr>
    `;

    // Bind row click for modal drill-down
    tbody.querySelectorAll('tr[data-date]').forEach((tr) => {
      tr.addEventListener('click', () => {
        const iso = tr.getAttribute('data-date');
        const dayObj = state.computedDaily.find((x) => x.date === iso);
        if (dayObj) openDayDetailModal(dayObj);
      });
    });
  }

  function openDayDetailModal(dayObj) {
    const title = `รายละเอียดวันที่ ${formatThaiDate(dayObj.date)}`;
    const subtitle = `
      <span class="tag-chip">ระยะทางวันนั้น ${formatNumber(dayObj.daily_km, 0)} กม.</span>
      <span class="tag-chip">สะสม MTD ${formatNumber(dayObj.cum_km, 0)} กม.</span>
      <span class="tag-chip">ลิตรสะสม ${formatNumber(dayObj.cum_liters, 2)} ล.</span>
      <span class="tag-chip">กม./ลิตร MTD: ${dayObj.mtd_kml !== null ? formatNumber(dayObj.mtd_kml, 2) : '-'}</span>
    `;

    const recs = dayObj.records || [];
    const formulaBox = `
      <div class="mb-4 rounded-xl bg-emerald-50/80 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-950">
        <div class="font-semibold mb-1">สูตรคำนวณค่าเฉลี่ยสะสม ณ วันที่ ${dayObj.day}:</div>
        <div class="font-mono text-[12px]">
          ${formatNumber(dayObj.cum_km, 1)} กม. (สะสมวันที่ 1–${dayObj.day}) ÷ ${formatNumber(dayObj.cum_liters, 2)} ลิตร (สะสมวันที่ 1–${dayObj.day})
          = <strong>${dayObj.mtd_kml !== null ? formatNumber(dayObj.mtd_kml, 2) + ' กม./ลิตร' : 'รอข้อมูลลิตร/ระยะทาง'}</strong>
        </div>
      </div>
    `;

    let tableHtml = '';
    if (recs.length === 0) {
      tableHtml = '<div class="text-center py-6 text-sm text-slate-400">ไม่มีรายการ Morning Talk หรือการเติมน้ำมันในวันนี้</div>';
    } else {
      tableHtml = `
        <div class="overflow-x-auto border border-slate-200/80 rounded-xl">
          <table class="data-table text-xs">
            <thead>
              <tr>
                <th>ทะเบียนรถ</th>
                <th class="text-right">ไมล์เริ่ม</th>
                <th class="text-right">ไมล์สิ้นสุด</th>
                <th class="text-right">ระยะทาง (กม.)</th>
                <th class="text-right">เติม (ลิตร)</th>
                <th class="text-center">ที่มา</th>
              </tr>
            </thead>
            <tbody>
              ${recs.map((r) => {
                const endDisplay = r.end_odo !== null
                  ? formatNumber(r.end_odo, 0)
                  : (r.next_start_odo !== null
                    ? `<span class="text-sky-700" title="ใช้ไมล์เริ่มวันที่ ${escapeHtml(r.next_start_date || '')}">${formatNumber(r.next_start_odo, 0)}*</span>`
                    : '<span class="text-slate-400">-</span>');
                return `
                  <tr>
                    <td>
                      <div class="font-semibold text-slate-800">${escapeHtml(r.plate)}</div>
                      <div class="text-[11px] text-slate-400">${escapeHtml(r.driver || '-')}</div>
                    </td>
                    <td class="text-right font-mono tabular-nums">${r.start_odo !== null ? formatNumber(r.start_odo, 0) : '-'}</td>
                    <td class="text-right font-mono tabular-nums">${endDisplay}</td>
                    <td class="text-right font-semibold tabular-nums">${r.distance_km > 0 ? formatNumber(r.distance_km, 0) : '-'}</td>
                    <td class="text-right tabular-nums">${r.liters > 0 ? formatNumber(r.liters, 2) : '-'}</td>
                    <td class="text-center">${sourceBadge(r.source)}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    openModal(title, subtitle, formulaBox + tableHtml);
  }

  function renderVehiclesTable(vehicles, pairedVehicles = []) {
    const tbody = $('mtdVehiclesBody');
    const tfoot = $('mtdVehiclesFoot');
    const badge = $('mtdVehicleCountBadge');
    if (badge) {
      const pCnt = pairedVehicles.length;
      badge.textContent = pCnt < vehicles.length
        ? `ครบคู่ ${pCnt} / ${vehicles.length} คัน`
        : `${vehicles.length} คัน`;
    }
    if (!tbody) return;

    if (vehicles.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" class="empty-state">ไม่พบข้อมูลรถใน ser_morning_talk สำหรับเดือนนี้</td></tr>';
      if (tfoot) tfoot.innerHTML = '';
      return;
    }

    tbody.innerHTML = vehicles.map((v) => {
      const g = gradeInfo(v.mtd_kml);
      const isSelected = state.vehicle === v.plate_key;
      const isNoFuel = v.total_km > 0 && v.total_liters <= 0;
      const qBadges = [];
      if (v.direct_days > 0) {
        qBadges.push(`<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80" title="มีเลขไมล์เริ่มและสิ้นสุดครบถ้วน ${v.direct_days} วัน">ไมล์ครบ ${v.direct_days}</span>`);
      }
      if (v.fallback_days > 0) {
        qBadges.push(`<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200/80" title="ไม่ได้กรอกไมล์สิ้นสุด ระบบใช้ไมล์เริ่มวันถัดไปคำนวณแทน ${v.fallback_days} วัน">ใช้วันถัดไป ${v.fallback_days}</span>`);
      }
      if (v.pending_days > 0) {
        qBadges.push(`<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/80" title="กรอกเฉพาะไมล์เริ่ม ยังไม่มีไมล์สิ้นสุดหรือข้อมูลวันถัดไป ${v.pending_days} วัน">รอไมล์สิ้นสุด ${v.pending_days}</span>`);
      }
      if (v.invalid_days > 0) {
        qBadges.push(`<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/80" title="เลขไมล์ติดลบ เป็น 0 หรือกระโดดเกิน 1,500 กม./วัน (ตัดออกไม่นับระยะทาง) ${v.invalid_days} วัน">ไมล์ผิดปกติ ${v.invalid_days}</span>`);
      }
      const usableDays = Number(v.direct_days || 0) + Number(v.fallback_days || 0);
      const totalLogged = Number(v.days_logged || 0);
      const qualityPct = totalLogged > 0 ? Math.round((usableDays / totalLogged) * 100) : 0;
      const qualityHtml = qBadges.length > 0
        ? `<div class="flex items-center justify-center gap-1 flex-wrap">${qBadges.join('')}</div><div class="text-[10px] text-slate-400 mt-0.5">คำนวณได้ ${usableDays}/${totalLogged} วัน (${qualityPct}%)</div>`
        : '<span class="text-slate-400">-</span>';

      return `
        <tr class="cursor-pointer transition-colors ${isSelected ? 'bg-emerald-50/70' : (isNoFuel ? 'bg-slate-50/50 text-slate-500 hover:bg-slate-100/60' : 'hover:bg-slate-50/80')}" data-plate="${escapeHtml(v.plate_key)}">
          <td>
            <div class="font-semibold ${isNoFuel ? 'text-slate-600' : 'text-slate-900'}">${escapeHtml(v.plate)}</div>
            <div class="text-[11px] text-slate-400">CAR ID: ${escapeHtml(v.car_id)}</div>
          </td>
          <td>
            <div class="text-slate-700 font-medium">${escapeHtml(v.branch)}</div>
            <div class="text-[11px] text-slate-400">${escapeHtml(v.driver)}</div>
          </td>
          <td class="text-center tabular-nums font-medium text-slate-700">${formatNumber(v.days_logged)} วัน</td>
          <td class="text-right tabular-nums font-semibold ${isNoFuel ? 'text-slate-500' : 'text-sky-700'}">${formatNumber(v.total_km, 0)}</td>
          <td class="text-right tabular-nums text-slate-800">${v.total_liters > 0 ? formatNumber(v.total_liters, 2) : '-'}</td>
          <td class="text-right tabular-nums text-slate-700">${v.total_amount > 0 ? formatNumber(v.total_amount, 2) : '-'}</td>
          <td class="text-center tabular-nums">
            ${v.mtd_kml !== null
              ? `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${g.cls}">${formatNumber(v.mtd_kml, 2)}</span>`
              : (isNoFuel
                ? '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 text-amber-700 border border-amber-200/80" title="ยังไม่พบบิลเติมน้ำมันใน Fleet Card จึงยังไม่นับรวมในค่าเฉลี่ยฟลีท">รอบิลน้ำมัน</span>'
                : '<span class="text-xs text-slate-400">-</span>')}
          </td>
          <td class="text-center tabular-nums text-slate-700">${v.mtd_bpk !== null ? formatNumber(v.mtd_bpk, 2) : '-'}</td>
          <td class="text-center">${qualityHtml}</td>
        </tr>
      `;
    }).join('');

    // Footer summary matching the exact paired-vehicle fleet calculation in the Daily MTD table
    if (tfoot) {
      const sumDays = pairedVehicles.reduce((s, v) => s + Number(v.days_logged || 0), 0);
      const sumKm = pairedVehicles.reduce((s, v) => s + Number(v.total_km || 0), 0);
      const sumLit = pairedVehicles.reduce((s, v) => s + Number(v.total_liters || 0), 0);
      const sumAmt = pairedVehicles.reduce((s, v) => s + Number(v.total_amount || 0), 0);
      const totKml = (sumKm > 0 && sumLit > 0) ? Math.round((sumKm / sumLit) * 100) / 100 : null;
      const totBpk = (sumKm > 0 && sumAmt > 0) ? Math.round((sumAmt / sumKm) * 100) / 100 : null;
      const gTot = gradeInfo(totKml);
      const excludedCnt = vehicles.length - pairedVehicles.length;

      tfoot.innerHTML = `
        <tr class="bg-slate-50/90 font-semibold border-t-2 border-slate-200">
          <td colspan="2" class="text-slate-700">
            รวมรถที่ครบคู่ไมล์+น้ำมัน (${pairedVehicles.length} คัน)${excludedCnt > 0 ? ` <span class="text-[11px] font-normal text-amber-700">(แยกออก ${excludedCnt} คันที่ไม่มีบิลน้ำมัน)</span>` : ''}
          </td>
          <td class="text-center tabular-nums text-slate-600">${formatNumber(sumDays)} เที่ยว</td>
          <td class="text-right tabular-nums text-sky-800">${formatNumber(sumKm, 0)} กม.</td>
          <td class="text-right tabular-nums text-slate-900">${formatNumber(sumLit, 2)} ล.</td>
          <td class="text-right tabular-nums text-slate-900">${formatNumber(sumAmt, 2)} ฿</td>
          <td class="text-center tabular-nums">
            ${totKml !== null
              ? `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${gTot.cls}">${formatNumber(totKml, 2)} กม./ล.</span>`
              : '-'}
          </td>
          <td class="text-center tabular-nums text-slate-800">${totBpk !== null ? `${formatNumber(totBpk, 2)} ฿` : '-'}</td>
          <td class="text-center text-[11px] text-slate-500">ตรงกับตารางบน 100%</td>
        </tr>
      `;
    }

    tbody.querySelectorAll('tr[data-plate]').forEach((tr) => {
      tr.addEventListener('click', () => {
        const pk = tr.getAttribute('data-plate') || '';
        state.vehicle = (state.vehicle === pk) ? '' : pk;
        const vehSel = $('mtdVehicleFilter');
        if (vehSel) vehSel.value = state.vehicle;
        recomputeAndRender();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
  }

  function renderUnmatchedNotice(meta, noFuelVehicles = []) {
    const box = $('mtdUnmatchedNotice');
    if (!box) return;
    const notes = [];

    if (noFuelVehicles.length > 0) {
      const nfKm = noFuelVehicles.reduce((s, v) => s + Number(v.total_km || 0), 0);
      const nfPlates = noFuelVehicles.map((v) => v.plate).slice(0, 12).join(', ');
      notes.push(`
        <div>
          <span class="font-semibold">รถที่ลง Morning Talk แต่ยังไม่พบบิลเติมน้ำมัน (${noFuelVehicles.length} คัน · ${formatNumber(nfKm, 0)} กม.):</span>
          ถูกแยกออกจากค่าเฉลี่ยรวมฟลีทเพื่อไม่ให้ดึง กม./ลิตร สูงผิดปกติ
          <span class="text-amber-700/90">(${escapeHtml(nfPlates)})</span>
        </div>
      `);
    }

    const cnt = Number(meta.unmatched_fleet_vehicle_count || 0);
    if (cnt > 0) {
      const plates = (meta.unmatched_fleet_plates || []).slice(0, 12).join(', ');
      const more = (meta.unmatched_fleet_plates || []).length > 12 ? ` และอีก ${(meta.unmatched_fleet_plates || []).length - 12} คัน` : '';
      notes.push(`
        <div>
          <span class="font-semibold">รถใน Fleet Card ที่ยังไม่ได้ลง Morning Talk (${cnt} คัน · ${formatNumber(meta.unmatched_fleet_liters, 2)} ลิตร / ${formatBaht(meta.unmatched_fleet_amount, 0)}):</span>
          ถูกแยกออกไม่ให้นำมาฉุดค่าเฉลี่ย MTD
          <span class="text-amber-700/90">(${escapeHtml(plates)}${escapeHtml(more)})</span>
        </div>
      `);
    }

    if (notes.length === 0) {
      box.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    box.classList.remove('hidden');
    box.innerHTML = `<div class="space-y-1.5">${notes.join('')}</div>`;
  }

  function exportCsv() {
    if (!state.computedDaily.length || !state.data) return;
    const headers = [
      'วันที่',
      'ระยะทางวันนั้น (กม.)',
      'ระยะทางสะสม MTD (กม.)',
      'ลิตรวันนั้น',
      'ลิตรสะสม MTD',
      'กม./ลิตร สะสม (MTD)',
      'บาท/กม. สะสม',
      'ค่าน้ำมันวันนั้น (บาท)',
      'ค่าน้ำมันสะสม (บาท)',
      'จำนวนรถลง Morning Talk',
    ];
    const lines = [headers.join(',')];
    for (const d of state.computedDaily) {
      lines.push([
        d.date,
        d.daily_km,
        d.cum_km,
        d.daily_liters,
        d.cum_liters,
        d.mtd_kml !== null ? d.mtd_kml : '',
        d.mtd_bpk !== null ? d.mtd_bpk : '',
        d.daily_amount,
        d.cum_amount,
        d.active_vehicles,
      ].join(','));
    }
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const periodPart = (state.customStart && state.customEnd)
      ? `${state.customStart}_to_${state.customEnd}`
      : (state.month || 'latest');
    const suffix = state.vehicle ? `_${state.vehicle}` : (state.branch ? `_${state.branch}` : '_all');
    a.href = url;
    a.download = `rolling_mtd_${periodPart}${suffix}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function bindEvents() {
    const monthSel = $('mtdMonthSelect');
    if (monthSel) {
      monthSel.addEventListener('change', () => {
        state.month = monthSel.value;
        state.customStart = '';
        state.customEnd = '';
        state.vehicle = '';
        fetchData(false);
      });
    }

    const applyDateRange = () => {
      const s = ($('mtdStartDate')?.value || '').trim();
      const e = ($('mtdEndDate')?.value || '').trim();
      if (!s || !e) {
        showError('กรุณาเลือกทั้งวันเริ่มต้นและวันสิ้นสุด');
        return;
      }
      state.customStart = s;
      state.customEnd = e;
      state.vehicle = '';
      fetchData(false);
    };

    const applyDateBtn = $('mtdApplyDateBtn');
    if (applyDateBtn) {
      applyDateBtn.addEventListener('click', applyDateRange);
    }

    [$('mtdStartDate'), $('mtdEndDate')].forEach((inp) => {
      if (!inp) return;
      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          applyDateRange();
        }
      });
    });

    const resetDateBtn = $('mtdResetDateBtn');
    if (resetDateBtn) {
      resetDateBtn.addEventListener('click', () => {
        state.customStart = '';
        state.customEnd = '';
        state.vehicle = '';
        fetchData(false);
      });
    }

    const branchSel = $('mtdBranchFilter');
    if (branchSel) {
      branchSel.addEventListener('change', () => {
        state.branch = branchSel.value;
        state.vehicle = '';
        populateVehicleSelect();
        recomputeAndRender();
      });
    }

    const vehSel = $('mtdVehicleFilter');
    if (vehSel) {
      vehSel.addEventListener('change', () => {
        state.vehicle = vehSel.value;
        recomputeAndRender();
      });
    }

    const bmInput = $('mtdBenchmarkInput');
    if (bmInput) {
      bmInput.addEventListener('input', () => {
        const val = parseFloat(bmInput.value);
        if (!Number.isNaN(val) && val >= 1 && val <= 40) {
          state.benchmark = val;
          recomputeAndRender();
        }
      });
    }

    const refreshBtn = $('mtdRefreshBtn');
    if (refreshBtn) {
      refreshBtn.addEventListener('click', () => fetchData(true));
    }

    const exportBtn = $('mtdExportCsvBtn');
    if (exportBtn) {
      exportBtn.addEventListener('click', exportCsv);
    }

    document.querySelectorAll('.mtd-day-mode-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.mtd-day-mode-tab').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.dayMode = btn.getAttribute('data-mode') || 'active';
        renderDailyTable(state.computedDaily);
      });
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initShellControls();
    bindEvents();
    fetchData(false);
  });
})();
