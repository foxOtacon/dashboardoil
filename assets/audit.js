(() => {
  'use strict';

  const {
    $, escapeHtml, formatNumber, formatBaht, formatThaiDate, debounce,
    openModal, closeModal, heatClass, gradeKmlClient, gradeBpkClient, compareNullable,
  } = window.FuelApp;

  const DEFAULTS = {
    mode: '4m',
    benchmark: 11.0,
    thresholdPct: 15,
    maxKml: 15.0,
    tankCap: 65,
  };

  const state = {
    rawData: null,
    mode: DEFAULTS.mode, // '4m' | 'this_month' | '3m' | 'ytd' | 'all' | 'date_range' | 'month_range' | 'year'
    activeDatePanel: '', // '' | 'date_range' | 'month_range' | 'year'
    startDate: '',
    endDate: '',
    startMonth: '',
    endMonth: '',
    selectedYear: '',

    vehicle: '',
    driverBranch: '', // '' | 'branch:...' | 'driver:...'
    fuelType: '',
    benchmark: DEFAULTS.benchmark,
    thresholdPct: DEFAULTS.thresholdPct,
    maxKml: DEFAULTS.maxKml,
    tankCap: DEFAULTS.tankCap,

    logTab: 'all', // 'all' | 'outliers' | 'high_only'
    logMonthFilter: '', // '' or 'YYYY-MM' (from clicking monthly table badge)
    search: '',
    sortBy: 'txn_date',
    sortDir: 'desc',
    page: 1,
    pageSize: 25,

    monthlySortBy: 'month',
    monthlySortDir: 'desc',

    evaluatedRows: [],
    monthlyRows: [],
    filteredLogRows: [],

    charts: {
      combo: null,
      priceUsage: null,
      scatter: null,
    },
    abortController: null,
  };

  function setLoading(isLoading) {
    $('loadingBar')?.classList.toggle('show', isLoading);
    document.querySelector('main')?.classList.toggle('is-loading', isLoading);
    const rBtn = $('auditRefreshBtn');
    if (rBtn) rBtn.disabled = isLoading;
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

  function destroyChart(key) {
    if (state.charts[key]) {
      state.charts[key].destroy();
      state.charts[key] = null;
    }
  }

  function median(nums) {
    if (!nums || nums.length === 0) return null;
    const sorted = [...nums].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 === 1
      ? sorted[mid]
      : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function formatMonthShort(ym) {
    if (!ym || ym.length < 7) return ym || '-';
    const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    const y = Number(ym.slice(0, 4));
    const m = Number(ym.slice(5, 7));
    return `${THAI_MONTHS[Math.max(1, Math.min(12, m)) - 1]} ${String(y + 543).slice(-2)}`;
  }

  function buildApiUrl(forceRefresh = false) {
    const params = new URLSearchParams();
    params.set('mode', state.mode);
    if (state.mode === 'date_range' && state.startDate) {
      params.set('start', state.startDate);
      params.set('end', state.endDate || state.startDate);
    } else if (state.mode === 'month_range' && state.startMonth) {
      params.set('start_month', state.startMonth);
      params.set('end_month', state.endMonth || state.startMonth);
    } else if (state.mode === 'year' && state.selectedYear) {
      params.set('year', state.selectedYear);
    }
    if (forceRefresh) params.set('refresh', '1');
    return `api/audit_4m.php?${params.toString()}`;
  }

  function syncHeaderMeta(meta) {
    if (!meta) return;
    const periodText = meta.start_date && meta.end_date
      ? `${formatThaiDate(meta.start_date)} – ${formatThaiDate(meta.end_date)}`
      : '-';
    if ($('dateRangeLabel')) {
      $('dateRangeLabel').textContent = `${meta.range_label} (${periodText})`;
    }
    if ($('updatedAtLabel')) {
      $('updatedAtLabel').textContent = `อัปเดต ${String(meta.updated_at || '').slice(11, 16)} น.`;
    }
    if ($('sidebarLatestData') && meta.latest_data_date) {
      $('sidebarLatestData').textContent = `ข้อมูลล่าสุด: ${formatThaiDate(meta.latest_data_date)}`;
    }

    // เติมค่าเริ่มต้นให้ช่องวันที่/เดือน/ปี ตามช่วงข้อมูลจริงหากยังว่าง
    if ($('auditStartDate') && !state.startDate && meta.start_date) {
      $('auditStartDate').value = meta.start_date;
    }
    if ($('auditEndDate') && !state.endDate && meta.end_date) {
      $('auditEndDate').value = meta.end_date;
    }
    if (meta.available_years && meta.available_years.length > 0) {
      const populateYearSel = (selId, currentVal) => {
        const sel = $(selId);
        if (!sel) return;
        const prev = currentVal || sel.value;
        sel.innerHTML = meta.available_years.map((y) => `<option value="${y}">${y + 543} (${y})</option>`).join('');
        if (meta.available_years.map(String).includes(String(prev))) {
          sel.value = String(prev);
        }
      };
      populateYearSel('auditStartYearSel', state.startMonth ? state.startMonth.slice(0, 4) : (meta.start_date || '').slice(0, 4));
      populateYearSel('auditEndYearSel', state.endMonth ? state.endMonth.slice(0, 4) : (meta.end_date || '').slice(0, 4));
      populateYearSel('auditYearSel', state.selectedYear || (meta.end_date || '').slice(0, 4));
    }
    if (!state.startMonth && meta.start_date && meta.start_date.length >= 7) {
      if ($('auditStartMonthSel')) $('auditStartMonthSel').value = meta.start_date.slice(5, 7);
    }
    if (!state.endMonth && meta.end_date && meta.end_date.length >= 7) {
      if ($('auditEndMonthSel')) $('auditEndMonthSel').value = meta.end_date.slice(5, 7);
    }
  }

  function populateSecondaryFilters(filters) {
    const vSel = $('auditVehicleFilter');
    if (vSel) {
      const prev = state.vehicle;
      vSel.innerHTML = '<option value="">รถทุกคัน</option>';
      (filters.vehicles || []).forEach((v) => {
        const opt = document.createElement('option');
        opt.value = v.plate_key;
        opt.textContent = `${v.car_id && v.car_id !== '-' ? `[${v.car_id}] ` : ''}${v.plate} (${v.branch})`;
        vSel.appendChild(opt);
      });
      vSel.value = (filters.vehicles || []).some((v) => v.plate_key === prev) ? prev : '';
      state.vehicle = vSel.value;
    }

    const dbSel = $('auditDriverBranchFilter');
    if (dbSel) {
      const prev = state.driverBranch;
      let html = '<option value="">ทุกสาขา / คนขับ</option>';
      const branches = filters.branches || [];
      const drivers = filters.drivers || [];
      if (branches.length > 0) {
        html += `<optgroup label="สาขา / โซนวิ่งงาน">${branches.map((b) => `<option value="branch:${escapeHtml(b)}">สาขา: ${escapeHtml(b)}</option>`).join('')}</optgroup>`;
      }
      if (drivers.length > 0) {
        html += `<optgroup label="พนักงานขับ / บริการ">${drivers.map((d) => `<option value="driver:${escapeHtml(d)}">คนขับ: ${escapeHtml(d)}</option>`).join('')}</optgroup>`;
      }
      dbSel.innerHTML = html;
      const valid = Array.from(dbSel.options).some((o) => o.value === prev);
      dbSel.value = valid ? prev : '';
      state.driverBranch = dbSel.value;
    }

    const fSel = $('auditFuelFilter');
    if (fSel) {
      const prev = state.fuelType;
      fSel.innerHTML = '<option value="">ทุกชนิดน้ำมัน</option>';
      (filters.fuel_types || []).forEach((f) => {
        const opt = document.createElement('option');
        opt.value = f;
        opt.textContent = f;
        fSel.appendChild(opt);
      });
      fSel.value = (filters.fuel_types || []).includes(prev) ? prev : '';
      state.fuelType = fSel.value;
    }
  }

  function syncPresetAndPanelUi() {
    document.querySelectorAll('.audit-preset-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === state.mode);
    });
    document.querySelectorAll('.audit-date-mode-btn').forEach((btn) => {
      const active = btn.dataset.panel === state.activeDatePanel || btn.dataset.panel === state.mode;
      btn.classList.toggle('bg-sky-600', active);
      btn.classList.toggle('text-white', active);
      btn.classList.toggle('font-semibold', active);
      btn.classList.toggle('text-sky-800', !active);
    });
    $('auditPanelDateRange')?.classList.toggle('hidden', state.activeDatePanel !== 'date_range');
    $('auditPanelMonthRange')?.classList.toggle('hidden', state.activeDatePanel !== 'month_range');
    $('auditPanelYear')?.classList.toggle('hidden', state.activeDatePanel !== 'year');
  }

  async function fetchAuditData(forceRefresh = false) {
    if (state.abortController) state.abortController.abort();
    const controller = new AbortController();
    state.abortController = controller;

    setLoading(true);
    showError('');
    try {
      const res = await fetch(buildApiUrl(forceRefresh), {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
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

      state.rawData = json;
      state.logMonthFilter = '';
      syncHeaderMeta(json.meta);
      populateSecondaryFilters(json.filters || {});
      recomputeAndRender();
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      showError(`ไม่สามารถโหลดข้อมูลวิเคราะห์ได้: ${err.message}`);
    } finally {
      if (state.abortController === controller) {
        state.abortController = null;
        setLoading(false);
      }
    }
  }

  // ประเมิน Outlier รายบิล + สรุป KPI + สร้างตารางรายเดือนแบบเรียลไทม์
  function recomputeAndRender() {
    if (!state.rawData) return;

    const benchmark = Math.max(1, Number(state.benchmark) || DEFAULTS.benchmark);
    const thresholdPct = Math.max(1, Number(state.thresholdPct) || DEFAULTS.thresholdPct);
    const maxKml = Math.max(2, Number(state.maxKml) || DEFAULTS.maxKml);
    const tankCap = Math.max(10, Number(state.tankCap) || DEFAULTS.tankCap);
    const benchCutoff = benchmark * (1 - thresholdPct / 100);

    // 1) กรองตามตัวกรองรอง (รถ, สาขา/คนขับ, ชนิดน้ำมัน)
    const scoped = (state.rawData.rows || []).filter((r) => {
      if (state.vehicle && r.plate_key !== state.vehicle) return false;
      if (state.driverBranch) {
        if (state.driverBranch.startsWith('branch:') && r.branch !== state.driverBranch.slice(7)) return false;
        if (state.driverBranch.startsWith('driver:') && r.driver !== state.driverBranch.slice(7)) return false;
      }
      if (state.fuelType && (r.fuel_category || r.fuel_type) !== state.fuelType) return false;
      return true;
    });

    // 2) คำนวณค่ากลาง (Median) กม./ลิตร ของแต่ละคันในชุดที่กรอง (ตัดค่าที่สูงกว่าเพดาน maxKml ออกก่อนไม่ให้ดึงค่ากลาง)
    const kmlByVeh = new Map();
    scoped.forEach((r) => {
      if (r.km_per_liter !== null && r.km_per_liter > 0 && r.km_per_liter <= maxKml) {
        if (!kmlByVeh.has(r.plate_key)) kmlByVeh.set(r.plate_key, []);
        kmlByVeh.get(r.plate_key).push(r.km_per_liter);
      }
    });
    const vehMedianMap = new Map();
    kmlByVeh.forEach((arr, pk) => {
      if (arr.length >= 2) vehMedianMap.set(pk, median(arr));
    });

    // 3) ประเมินสถานะ Audit Flag ของแต่ละบิล
    const evaluated = scoped.map((r) => {
      const flags = [];
      let severity = 'normal'; // 'normal' | 'warn' | 'high'
      const promote = (lvl) => {
        if (lvl === 'high') severity = 'high';
        else if (lvl === 'warn' && severity === 'normal') severity = 'warn';
      };

      const vehMed = vehMedianMap.get(r.plate_key) ?? null;
      const diffBenchPct = (r.km_per_liter !== null && r.km_per_liter > 0)
        ? Number((((r.km_per_liter - benchmark) / benchmark) * 100).toFixed(1))
        : null;
      const diffMedPct = (r.km_per_liter !== null && r.km_per_liter > 0 && vehMed)
        ? Number((((r.km_per_liter - vehMed) / vehMed) * 100).toFixed(1))
        : null;

      let isHighKmlOutlier = false;

      // เงื่อนไข 1: กม./ลิตร ต่ำกว่าเกณฑ์ หรือสูงผิดปกติเกินเพดาน maxKml (ตรวจไมล์กระโดด / เติมไม่เต็มถัง)
      if (r.km_per_liter !== null && r.km_per_liter > 0) {
        if (r.km_per_liter > maxKml) {
          isHighKmlOutlier = true;
          promote('high');
          flags.push({
            code: 'high_kml_outlier',
            level: 'high',
            label: `กม./ล. สูงผิดปกติ (>${formatNumber(maxKml, 1)} · ตรวจไมล์/เติมไม่เต็ม)`,
          });
        } else if (r.km_per_liter < benchCutoff) {
          promote('high');
          flags.push({
            code: 'low_kml_bench',
            level: 'high',
            label: `กม./ล. ต่ำกว่าเกณฑ์ ${Math.abs(diffBenchPct).toFixed(0)}%`,
          });
        } else if (vehMed && r.km_per_liter < vehMed * (1 - thresholdPct / 100)) {
          promote('high');
          flags.push({
            code: 'low_kml_median',
            level: 'high',
            label: `ต่ำกว่าค่ากลางรถ ${Math.abs(diffMedPct).toFixed(0)}%`,
          });
        }
      }

      // เงื่อนไข 2: เติมซ้ำภายในระยะเวลาใกล้กัน หรือระยะทางระหว่างรอบน้อยเกินไป
      if (r.same_day_count >= 2) {
        promote('warn');
        flags.push({
          code: 'same_day',
          level: 'warn',
          label: `เติมซ้ำวันเดียว (${r.same_day_count} ครั้ง)`,
        });
      } else if (r.hours_since_prev !== null && r.hours_since_prev > 0 && r.hours_since_prev < 18) {
        promote('warn');
        flags.push({
          code: 'short_interval',
          level: 'warn',
          label: `ห่างรอบก่อน ${formatNumber(r.hours_since_prev, 1)} ชม.`,
        });
      }

      if (r.delta_km !== null && r.delta_km > 0 && r.delta_km < 60 && r.liters >= 15) {
        promote('high');
        flags.push({
          code: 'short_distance',
          level: 'high',
          label: `ระยะสั้นผิดปกติ (${formatNumber(r.delta_km)} กม.)`,
        });
      }

      // เงื่อนไข 3: ปริมาณลิตรใกล้เคียงหรือเกินความจุถัง
      if (r.liters > tankCap) {
        promote('high');
        flags.push({
          code: 'over_tank',
          level: 'high',
          label: `เกินความจุถัง (${formatNumber(r.liters, 1)}/${tankCap} ล.)`,
        });
      } else if (r.liters >= tankCap * 0.92) {
        promote('warn');
        flags.push({
          code: 'near_tank',
          level: 'warn',
          label: `ใกล้เต็มถัง (${formatNumber(r.liters, 1)}/${tankCap} ล.)`,
        });
      }

      // เงื่อนไข 4: เลขไมล์ผิดปกติ/ว่าง
      if (r.odo_anomaly === 'rollback_odo') {
        promote('high');
        flags.push({ code: 'rollback_odo', level: 'high', label: 'เลขไมล์ถอยหลัง' });
      } else if (r.odo_anomaly === 'typo_odo') {
        promote('warn');
        flags.push({ code: 'typo_odo', level: 'warn', label: 'เลขไมล์กระโดด/คีย์ผิด' });
      } else if (r.odo_anomaly === 'missing_odo') {
        promote('warn');
        flags.push({ code: 'missing_odo', level: 'warn', label: 'ไม่กรอกเลขไมล์' });
      } else if (r.odo_anomaly === 'zero_delta') {
        promote('warn');
        flags.push({ code: 'zero_delta', level: 'warn', label: 'เลขไมล์ไม่ขยับ (0 กม.)' });
      }

      const isOutlier = flags.length > 0;
      const severityScore = (severity === 'high' ? 1000 : severity === 'warn' ? 500 : 0)
        + (diffBenchPct !== null ? Math.abs(diffBenchPct) : 0)
        + flags.length * 10;

      return {
        ...r,
        veh_median_kml: vehMed ? Number(vehMed.toFixed(2)) : null,
        diff_bench_pct: diffBenchPct,
        diff_med_pct: diffMedPct,
        is_high_kml_outlier: isHighKmlOutlier,
        flags,
        severity,
        is_outlier: isOutlier,
        severity_score: Number(severityScore.toFixed(2)),
        kml_grade: isHighKmlOutlier ? 'poor' : gradeKmlClient(r.km_per_liter),
        bpk_grade: isHighKmlOutlier ? 'fair' : gradeBpkClient(r.baht_per_km),
        _searchText: `${r.id} ${r.txn_date} ${r.plate} ${r.car_id} ${r.driver} ${r.branch} ${r.station} ${r.tax_invoice} ${r.fuel_type} ${r.fuel_category || ''} ${flags.map((f) => f.label).join(' ')}`.toLowerCase(),
      };
    });

    state.evaluatedRows = evaluated;

    // 4) รวมข้อมูลรายเดือน (Monthly Breakdown)
    const monthMap = new Map();
    evaluated.forEach((r) => {
      if (!r.month) return;
      if (!monthMap.has(r.month)) {
        monthMap.set(r.month, {
          month: r.month,
          label: r.month_label || formatMonthShort(r.month),
          txns: 0,
          amount: 0,
          liters: 0,
          distance_km: 0,
          valid_liters: 0,
          valid_cost: 0,
          kmls: [],
          outlier_count: 0,
          high_count: 0,
          vehicles_set: new Set(),
        });
      }
      const m = monthMap.get(r.month);
      m.txns += 1;
      m.amount += Number(r.amount) || 0;
      m.liters += Number(r.liters) || 0;
      m.vehicles_set.add(r.plate_key);
      if (r.is_outlier) m.outlier_count += 1;
      if (r.severity === 'high') m.high_count += 1;
      // ตัดบิลที่ กม./ลิตร สูงผิดปกติ (> maxKml) ออกจากการคำนวณค่าเฉลี่ยเพื่อไม่ให้ค่าผิดเพี้ยนดึงค่าเฉลี่ยสูงเกินจริง
      if (r.delta_km !== null && r.delta_km > 0 && r.km_per_liter !== null && !r.is_high_kml_outlier) {
        m.distance_km += r.delta_km;
        m.valid_liters += Number(r.eff_liters ?? r.liters) || 0;
        m.valid_cost += Number(r.eff_amount ?? r.amount) || 0;
        m.kmls.push(r.km_per_liter);
      }
    });

    const monthlyChron = Array.from(monthMap.values()).sort((a, b) => a.month.localeCompare(b.month));
    let prevKml = null;
    monthlyChron.forEach((m) => {
      m.avg_price = m.liters > 0 ? Number((m.amount / m.liters).toFixed(2)) : 0;
      m.km_per_liter = (m.distance_km > 0 && m.valid_liters > 0)
        ? Number((m.distance_km / m.valid_liters).toFixed(2))
        : null;
      m.baht_per_km = (m.distance_km > 0 && m.valid_cost > 0)
        ? Number((m.valid_cost / m.distance_km).toFixed(2))
        : null;
      m.min_kml = m.kmls.length > 0 ? Number(Math.min(...m.kmls).toFixed(2)) : null;
      m.max_kml = m.kmls.length > 0 ? Number(Math.max(...m.kmls).toFixed(2)) : null;
      m.median_kml = m.kmls.length > 0 ? Number(median(m.kmls).toFixed(2)) : null;
      m.kml_mom_pct = (m.km_per_liter !== null && prevKml !== null && prevKml > 0)
        ? Number((((m.km_per_liter - prevKml) / prevKml) * 100).toFixed(1))
        : null;
      m.kml_grade = gradeKmlClient(m.km_per_liter);
      m.bpk_grade = gradeBpkClient(m.baht_per_km);
      if (m.km_per_liter !== null) prevKml = m.km_per_liter;
    });

    state.monthlyRows = monthlyChron;
    state.page = 1;

    renderKpis(evaluated, monthlyChron);
    renderMonthlyComboChart(monthlyChron, benchmark);
    renderPriceUsageChart(monthlyChron);
    renderScatterChart(evaluated, benchmark, benchCutoff, maxKml);
    renderMonthlyTable();
    renderAuditLogTable();

    const uniqueVeh = new Set(evaluated.map((r) => r.plate_key)).size;
    const outlierCnt = evaluated.filter((r) => r.is_outlier).length;
    const highKmlExcluded = evaluated.filter((r) => r.is_high_kml_outlier).length;
    if ($('auditLiveScopeBadge')) {
      $('auditLiveScopeBadge').textContent = `กรองได้ ${formatNumber(evaluated.length)} บิล · ${formatNumber(uniqueVeh)} คัน · แจ้งเตือน ${formatNumber(outlierCnt)} บิล (ช่วงปกติ ${formatNumber(benchCutoff, 2)}–${formatNumber(maxKml, 1)} กม./ล.${highKmlExcluded > 0 ? ` · ตัดบิลสูงเกินเพดานออกจากค่าเฉลี่ย ${highKmlExcluded} บิล` : ''})`;
    }
  }

  function renderKpis(rows, monthlyChron) {
    let totalKm = 0;
    let totalLiters = 0;
    let totalAmount = 0;
    let validLiters = 0;
    let validCost = 0;
    const allKmls = [];
    let outlierCount = 0;
    let highCount = 0;
    let warnCount = 0;
    const vehSet = new Set();

    rows.forEach((r) => {
      totalLiters += Number(r.liters) || 0;
      totalAmount += Number(r.amount) || 0;
      vehSet.add(r.plate_key);
      if (r.is_outlier) outlierCount++;
      if (r.severity === 'high') highCount++;
      else if (r.severity === 'warn') warnCount++;
      if (r.delta_km !== null && r.delta_km > 0 && r.km_per_liter !== null && !r.is_high_kml_outlier) {
        totalKm += r.delta_km;
        validLiters += Number(r.eff_liters ?? r.liters) || 0;
        validCost += Number(r.eff_amount ?? r.amount) || 0;
        allKmls.push(r.km_per_liter);
      }
    });

    const avgKml = (totalKm > 0 && validLiters > 0) ? totalKm / validLiters : null;
    const avgBpk = (totalKm > 0 && validCost > 0) ? validCost / totalKm : null;
    const medKml = median(allKmls);
    const minKml = allKmls.length > 0 ? Math.min(...allKmls) : null;
    const maxKml = allKmls.length > 0 ? Math.max(...allKmls) : null;

    // หาช่วงเริ่มต้น vs ช่วงล่าสุด (รายเดือน หรือแบ่งครึ่งบิลหากมีเดือนเดียว)
    const validMonths = monthlyChron.filter((m) => m.km_per_liter !== null && m.baht_per_km !== null);
    let startSlice = null;
    let endSlice = null;
    let startLabel = '';
    let endLabel = '';

    if (validMonths.length >= 2) {
      startSlice = validMonths[0];
      endSlice = validMonths[validMonths.length - 1];
      startLabel = startSlice.label;
      endLabel = endSlice.label;
    } else {
      const validBillsChron = rows
        .filter((r) => r.km_per_liter !== null && r.delta_km > 0 && !r.is_high_kml_outlier)
        .slice()
        .sort((a, b) => `${a.txn_date} ${a.txn_time}`.localeCompare(`${b.txn_date} ${b.txn_time}`));
      if (validBillsChron.length >= 4) {
        const half = Math.floor(validBillsChron.length / 2);
        const calcHalf = (arr) => {
          const km = arr.reduce((a, r) => a + r.delta_km, 0);
          const lit = arr.reduce((a, r) => a + (Number(r.eff_liters ?? r.liters) || 0), 0);
          const amt = arr.reduce((a, r) => a + (Number(r.eff_amount ?? r.amount) || 0), 0);
          return {
            km_per_liter: lit > 0 ? km / lit : null,
            baht_per_km: km > 0 ? amt / km : null,
            avg_price: lit > 0 ? amt / lit : null,
          };
        };
        startSlice = calcHalf(validBillsChron.slice(0, half));
        endSlice = calcHalf(validBillsChron.slice(half));
        startLabel = 'ครึ่งแรก';
        endLabel = 'ครึ่งหลัง';
      }
    }

    // KPI 1: Efficiency
    $('kpiKmlAvg').textContent = avgKml !== null ? formatNumber(avgKml, 2) : 'N/A';
    $('kpiKmlMedian').textContent = medKml !== null ? `${formatNumber(medKml, 2)} กม./ล.` : '-';
    $('kpiKmlMinMax').textContent = (minKml !== null && maxKml !== null)
      ? `${formatNumber(minKml, 1)} – ${formatNumber(maxKml, 1)}`
      : '-';

    const kmlBadge = $('kpiKmlTrendBadge');
    if (startSlice?.km_per_liter && endSlice?.km_per_liter) {
      const pct = ((endSlice.km_per_liter - startSlice.km_per_liter) / startSlice.km_per_liter) * 100;
      const sign = pct > 0 ? '+' : '';
      kmlBadge.textContent = `${sign}${formatNumber(pct, 1)}% (${endLabel} vs ${startLabel})`;
      kmlBadge.className = pct >= 2
        ? 'text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700'
        : pct <= -2
          ? 'text-[11px] font-semibold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700'
          : 'text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600';
    } else {
      kmlBadge.textContent = 'ข้อมูลเทียบไม่พอ';
      kmlBadge.className = 'text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500';
    }

    // KPI 2: Baht/km + Price vs Usage Diagnosis
    $('kpiBpkAvg').textContent = avgBpk !== null ? formatNumber(avgBpk, 2) : 'N/A';
    const bpkBadge = $('kpiBpkDeltaBadge');
    if (startSlice?.baht_per_km && endSlice?.baht_per_km) {
      const bpkDeltaPct = ((endSlice.baht_per_km - startSlice.baht_per_km) / startSlice.baht_per_km) * 100;
      const priceDeltaPct = (startSlice.avg_price && endSlice.avg_price)
        ? ((endSlice.avg_price - startSlice.avg_price) / startSlice.avg_price) * 100
        : 0;
      // usageDeltaPct > 0 หมายถึง กินน้ำมันมากขึ้น (กม./ลิตร ลดลง)
      const usageDeltaPct = (startSlice.km_per_liter && endSlice.km_per_liter)
        ? ((startSlice.km_per_liter - endSlice.km_per_liter) / startSlice.km_per_liter) * 100
        : 0;

      const sign = bpkDeltaPct > 0 ? '+' : '';
      bpkBadge.textContent = `${sign}${formatNumber(bpkDeltaPct, 1)}%`;
      bpkBadge.className = bpkDeltaPct >= 3
        ? 'text-[11px] font-semibold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700'
        : bpkDeltaPct <= -3
          ? 'text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700'
          : 'text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600';

      $('kpiBpkCompare').textContent = `${startLabel}: ${formatNumber(startSlice.baht_per_km, 2)} → ${endLabel}: ${formatNumber(endSlice.baht_per_km, 2)} ฿/กม.`;

      const reasonEl = $('kpiBpkReason');
      if (bpkDeltaPct > 3) {
        if (usageDeltaPct > 3 && priceDeltaPct <= 2) {
          reasonEl.textContent = `แพงขึ้นเพราะรถกินน้ำมันมากขึ้น (กม./ล. ลด ${formatNumber(Math.abs(usageDeltaPct), 1)}%)`;
          reasonEl.className = 'font-semibold text-rose-700 leading-snug';
        } else if (priceDeltaPct > 2 && usageDeltaPct <= 3) {
          reasonEl.textContent = `แพงขึ้นเพราะราคาน้ำมันปรับสูงขึ้น (+${formatNumber(priceDeltaPct, 1)}%)`;
          reasonEl.className = 'font-semibold text-amber-700 leading-snug';
        } else if (usageDeltaPct > priceDeltaPct * 1.3) {
          reasonEl.textContent = `แพงขึ้นจากทั้งคู่ แต่น้ำหนักหลักมาจาก "รถกินน้ำมันมากขึ้น"`;
          reasonEl.className = 'font-semibold text-rose-700 leading-snug';
        } else if (priceDeltaPct > usageDeltaPct * 1.3) {
          reasonEl.textContent = `แพงขึ้นจากทั้งคู่ แต่น้ำหนักหลักมาจาก "ราคาน้ำมันแพงขึ้น"`;
          reasonEl.className = 'font-semibold text-amber-700 leading-snug';
        } else {
          reasonEl.textContent = `แพงขึ้นจากทั้ง "ราคาน้ำมัน" และ "รถกินน้ำมันมากขึ้น"`;
          reasonEl.className = 'font-semibold text-rose-700 leading-snug';
        }
      } else if (bpkDeltaPct < -3) {
        if (usageDeltaPct < -3 && priceDeltaPct >= -2) {
          reasonEl.textContent = `ต้นทุนลดลงเพราะรถวิ่งประหยัดขึ้น (+${formatNumber(Math.abs(usageDeltaPct), 1)}%)`;
        } else if (priceDeltaPct < -2 && usageDeltaPct >= -3) {
          reasonEl.textContent = `ต้นทุนลดลงเพราะราคาน้ำมันลดลง (${formatNumber(priceDeltaPct, 1)}%)`;
        } else {
          reasonEl.textContent = `ต้นทุนลดลงทั้งจากราคาน้ำมันและการขับขี่ที่ประหยัดขึ้น`;
        }
        reasonEl.className = 'font-semibold text-emerald-700 leading-snug';
      } else {
        reasonEl.textContent = `ต้นทุนคงที่ (ราคาน้ำมัน ${priceDeltaPct >= 0 ? '+' : ''}${formatNumber(priceDeltaPct, 1)}%)`;
        reasonEl.className = 'font-semibold text-slate-600 leading-snug';
      }
    } else {
      bpkBadge.textContent = '-';
      bpkBadge.className = 'text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500';
      $('kpiBpkCompare').textContent = 'ข้อมูลเปรียบเทียบยังไม่เพียงพอ';
      $('kpiBpkReason').textContent = '-';
      $('kpiBpkReason').className = 'font-semibold text-slate-500';
    }

    // KPI 3: Total Usage
    $('kpiTotalAmount').textContent = formatBaht(totalAmount, 0);
    $('kpiTotalTxnsBadge').textContent = `${formatNumber(rows.length)} ครั้ง · ${formatNumber(vehSet.size)} คัน`;
    $('kpiTotalKm').textContent = totalKm > 0 ? `${formatNumber(totalKm, 0)} กม.` : '-';
    $('kpiTotalLiters').textContent = `${formatNumber(totalLiters, 1)} ลิตร`;

    // KPI 4: Outliers
    $('kpiOutlierCount').textContent = formatNumber(outlierCount);
    $('kpiOutlierHigh').textContent = `ผิดปกติสูง ${formatNumber(highCount)} บิล`;
    $('kpiOutlierWarn').textContent = `เฝ้าระวัง ${formatNumber(warnCount)} บิล`;
  }

  function renderMonthlyComboChart(monthlyChron, benchmark) {
    destroyChart('combo');
    const canvas = $('auditMonthlyComboChart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const labels = monthlyChron.map((m) => m.label);
    state.charts.combo = new Chart(ctx, {
      data: {
        labels,
        datasets: [
          {
            type: 'bar',
            label: 'ปริมาณน้ำมัน (ลิตร)',
            data: monthlyChron.map((m) => Number(m.liters.toFixed(1))),
            backgroundColor: 'rgba(14, 165, 233, 0.25)',
            borderColor: 'rgba(2, 132, 199, 0.75)',
            borderWidth: 1.5,
            borderRadius: 6,
            yAxisID: 'y',
            order: 3,
          },
          {
            type: 'line',
            label: 'อัตราสิ้นเปลืองจริง (กม./ลิตร)',
            data: monthlyChron.map((m) => m.km_per_liter),
            borderColor: '#0d6b57',
            backgroundColor: '#0d6b57',
            borderWidth: 2.8,
            pointRadius: 5,
            pointHoverRadius: 7,
            tension: 0.28,
            spanGaps: true,
            yAxisID: 'y1',
            order: 1,
          },
          {
            type: 'line',
            label: `เกณฑ์มาตรฐาน (${formatNumber(benchmark, 1)} กม./ลิตร)`,
            data: labels.map(() => benchmark),
            borderColor: '#f59e0b',
            borderWidth: 1.8,
            borderDash: [6, 4],
            pointRadius: 0,
            fill: false,
            yAxisID: 'y1',
            order: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'top', labels: { usePointStyle: true, boxWidth: 8, font: { family: 'IBM Plex Sans Thai', size: 11.5 } } },
          tooltip: {
            callbacks: {
              label: (c) => {
                const v = c.parsed.y;
                if (v === null || v === undefined) return `${c.dataset.label}: ไม่มีข้อมูล`;
                return c.dataset.yAxisID === 'y'
                  ? `${c.dataset.label}: ${formatNumber(v, 1)} ลิตร`
                  : `${c.dataset.label}: ${formatNumber(v, 2)} กม./ลิตร`;
              },
            },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { font: { family: 'IBM Plex Sans Thai', size: 11.5 } } },
          y: {
            position: 'left',
            beginAtZero: true,
            grid: { color: '#f1f5f9' },
            ticks: { callback: (v) => `${formatNumber(v)} ล.`, font: { size: 11 } },
          },
          y1: {
            position: 'right',
            beginAtZero: false,
            grid: { drawOnChartArea: false },
            ticks: { callback: (v) => `${formatNumber(v, 1)}`, font: { size: 11 } },
          },
        },
      },
    });
  }

  function renderPriceUsageChart(monthlyChron) {
    destroyChart('priceUsage');
    const canvas = $('auditPriceUsageChart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const labels = monthlyChron.map((m) => m.label);
    state.charts.priceUsage = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: 'ราคาเฉลี่ย/ลิตร (บาท/ลิตร)',
            data: monthlyChron.map((m) => (m.avg_price > 0 ? m.avg_price : null)),
            borderColor: '#0284c7',
            backgroundColor: 'rgba(2, 132, 199, 0.1)',
            borderWidth: 2.5,
            pointRadius: 4.5,
            tension: 0.28,
            spanGaps: true,
            yAxisID: 'y',
          },
          {
            label: 'ต้นทุนต่อระยะทาง (บาท/กม.)',
            data: monthlyChron.map((m) => m.baht_per_km),
            borderColor: '#e11d48',
            backgroundColor: 'rgba(225, 29, 72, 0.1)',
            borderWidth: 2.8,
            pointRadius: 5,
            tension: 0.28,
            spanGaps: true,
            yAxisID: 'y1',
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'top', labels: { usePointStyle: true, boxWidth: 8, font: { family: 'IBM Plex Sans Thai', size: 11.5 } } },
          tooltip: {
            callbacks: {
              label: (c) => {
                const v = c.parsed.y;
                if (v === null || v === undefined) return `${c.dataset.label}: ไม่มีข้อมูล`;
                return c.dataset.yAxisID === 'y'
                  ? `${c.dataset.label}: ${formatNumber(v, 2)} ฿/ลิตร`
                  : `${c.dataset.label}: ${formatNumber(v, 2)} ฿/กม.`;
              },
            },
          },
        },
        scales: {
          x: { grid: { display: false }, ticks: { font: { family: 'IBM Plex Sans Thai', size: 11.5 } } },
          y: {
            position: 'left',
            grid: { color: '#f1f5f9' },
            ticks: { callback: (v) => `${formatNumber(v, 1)} ฿/ล.`, font: { size: 11 } },
          },
          y1: {
            position: 'right',
            grid: { drawOnChartArea: false },
            ticks: { callback: (v) => `${formatNumber(v, 2)} ฿/กม.`, font: { size: 11 } },
          },
        },
      },
    });
  }

  function renderScatterChart(evaluated, benchmark, benchCutoff, maxKml) {
    destroyChart('scatter');
    const canvas = $('auditScatterChart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const validBills = evaluated
      .filter((r) => r.km_per_liter !== null && r.km_per_liter > 0)
      .slice()
      .sort((a, b) => `${a.txn_date} ${a.txn_time}`.localeCompare(`${b.txn_date} ${b.txn_time}`));

    const normalPts = [];
    const warnPts = [];
    const highPts = [];

    validBills.forEach((r, idx) => {
      const pt = { x: idx + 1, y: r.km_per_liter, row: r };
      if (r.severity === 'high') highPts.push(pt);
      else if (r.severity === 'warn') warnPts.push(pt);
      else normalPts.push(pt);
    });

    const maxX = Math.max(2, validBills.length);
    const refBenchLine = [{ x: 1, y: benchmark }, { x: maxX, y: benchmark }];
    const refCutoffLine = [{ x: 1, y: Number(benchCutoff.toFixed(2)) }, { x: maxX, y: Number(benchCutoff.toFixed(2)) }];
    const refMaxKmlLine = [{ x: 1, y: maxKml }, { x: maxX, y: maxKml }];

    const datasets = [
      {
        label: `ปกติ (${normalPts.length})`,
        data: normalPts,
        backgroundColor: 'rgba(16, 185, 129, 0.72)',
        borderColor: '#059669',
        borderWidth: 1,
        pointRadius: 5,
        pointHoverRadius: 7.5,
      },
      {
        label: `เฝ้าระวัง (${warnPts.length})`,
        data: warnPts,
        backgroundColor: 'rgba(245, 158, 11, 0.85)',
        borderColor: '#d97706',
        borderWidth: 1,
        pointRadius: 5.5,
        pointHoverRadius: 8,
      },
      {
        label: `ผิดปกติ / Outlier (${highPts.length})`,
        data: highPts,
        backgroundColor: 'rgba(220, 38, 38, 0.9)',
        borderColor: '#991b1b',
        borderWidth: 1.5,
        pointRadius: 6.5,
        pointHoverRadius: 9,
      },
      {
        type: 'line',
        label: `Benchmark (${formatNumber(benchmark, 1)} กม./ล.)`,
        data: refBenchLine,
        borderColor: '#0d6b57',
        borderWidth: 1.6,
        borderDash: [6, 4],
        pointRadius: 0,
        fill: false,
      },
      {
        type: 'line',
        label: `ต่ำกว่าเกณฑ์ (< ${formatNumber(benchCutoff, 2)} กม./ล.)`,
        data: refCutoffLine,
        borderColor: '#dc2626',
        borderWidth: 1.5,
        borderDash: [4, 4],
        pointRadius: 0,
        fill: false,
      },
    ];
    if (Math.abs(maxKml - benchmark) >= 0.05) {
      datasets.push({
        type: 'line',
        label: `เพดานสูงผิดปกติ (> ${formatNumber(maxKml, 1)} กม./ล.)`,
        data: refMaxKmlLine,
        borderColor: '#d97706',
        borderWidth: 1.5,
        borderDash: [4, 4],
        pointRadius: 0,
        fill: false,
      });
    }

    state.charts.scatter = new Chart(ctx, {
      type: 'scatter',
      data: { datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: (_evt, elements) => {
          if (!elements || elements.length === 0) return;
          const el = elements[0];
          const ds = state.charts.scatter.data.datasets[el.datasetIndex];
          const pt = ds?.data?.[el.index];
          if (pt && pt.row) openBillDetailModal(pt.row);
        },
        plugins: {
          legend: { position: 'top', labels: { usePointStyle: true, boxWidth: 8, font: { family: 'IBM Plex Sans Thai', size: 11.5 } } },
          tooltip: {
            callbacks: {
              label: (c) => {
                const pt = c.raw;
                if (!pt || !pt.row) return `${c.dataset.label}`;
                const r = pt.row;
                const reasonTxt = r.flags.length ? ` · [${r.flags.map((f) => f.label).join(', ')}]` : ' · ปกติ';
                return `${formatThaiDate(r.txn_date)} · ${r.plate}: ${formatNumber(r.km_per_liter, 2)} กม./ล. (${formatNumber(r.delta_km)} กม. / ${formatNumber(r.eff_liters ?? r.liters, 1)} ล.)${reasonTxt}`;
              },
            },
          },
        },
        scales: {
          x: {
            type: 'linear',
            min: 1,
            max: maxX,
            grid: { color: '#f8fafc' },
            ticks: {
              maxTicksLimit: 10,
              callback: (v) => {
                const idx = Math.round(v) - 1;
                const bill = validBills[idx];
                return bill ? formatThaiDate(bill.txn_date).replace(/ \d{4}$/, '') : '';
              },
              font: { family: 'IBM Plex Sans Thai', size: 10.5 },
            },
          },
          y: {
            title: { display: true, text: 'อัตราสิ้นเปลือง (กม./ลิตร)', font: { family: 'IBM Plex Sans Thai', size: 12 } },
            beginAtZero: true,
            grid: { color: '#f1f5f9' },
            ticks: { callback: (v) => `${formatNumber(v, 1)}`, font: { size: 11 } },
          },
        },
      },
    });
  }

  function syncMonthlySortHeaders() {
    document.querySelectorAll('th.monthly-sort-th[data-msort]').forEach((th) => {
      const active = th.dataset.msort === state.monthlySortBy;
      th.classList.toggle('sort-active', active);
      const ind = th.querySelector('.sort-ind');
      if (ind) ind.textContent = active ? (state.monthlySortDir === 'asc' ? '↑' : '↓') : '⇅';
    });
  }

  function renderMonthlyTable() {
    syncMonthlySortHeaders();
    const tbody = $('auditMonthlyBody');
    const tfoot = $('auditMonthlyFoot');
    const rows = [...state.monthlyRows];
    rows.sort((a, b) => compareNullable(a[state.monthlySortBy], b[state.monthlySortBy], state.monthlySortDir));

    $('auditMonthlyCountBadge').textContent = `${formatNumber(rows.length)} เดือน`;

    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" class="empty-state">ไม่พบข้อมูลรายเดือนตามเงื่อนไขที่เลือก</td></tr>';
      tfoot.innerHTML = '';
      return;
    }

    let sumKm = 0;
    let sumLiters = 0;
    let sumAmt = 0;
    let sumTxns = 0;
    let sumValidLit = 0;
    let sumValidCost = 0;
    let sumOutliers = 0;
    let allMins = [];
    let allMaxs = [];

    tbody.innerHTML = rows.map((m) => {
      sumKm += m.distance_km;
      sumLiters += m.liters;
      sumAmt += m.amount;
      sumTxns += m.txns;
      sumValidLit += m.valid_liters;
      sumValidCost += m.valid_cost;
      sumOutliers += m.outlier_count;
      if (m.min_kml !== null) allMins.push(m.min_kml);
      if (m.max_kml !== null) allMaxs.push(m.max_kml);

      const momHtml = m.kml_mom_pct !== null
        ? `<span class="ml-1.5 text-[11px] font-semibold px-1.5 py-0.5 rounded-full ${m.kml_mom_pct >= 2 ? 'bg-emerald-100 text-emerald-700' : m.kml_mom_pct <= -2 ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-600'}">${m.kml_mom_pct > 0 ? '+' : ''}${formatNumber(m.kml_mom_pct, 1)}%</span>`
        : '';
      const minMaxText = (m.min_kml !== null && m.max_kml !== null)
        ? `${formatNumber(m.min_kml, 1)} – ${formatNumber(m.max_kml, 1)}`
        : '-';
      const outBadge = m.outlier_count > 0
        ? `<button type="button" class="audit-month-outlier-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-full ${m.high_count > 0 ? 'bg-rose-100 hover:bg-rose-200 text-rose-700' : 'bg-amber-100 hover:bg-amber-200 text-amber-800'} text-xs font-bold cursor-pointer transition-colors" data-month="${escapeHtml(m.month)}" title="คลิกเพื่อดูบิลผิดปกติของเดือนนี้">${formatNumber(m.outlier_count)} บิล</button>`
        : '<span class="badge normal">ปกติ</span>';

      return `
        <tr>
          <td class="whitespace-nowrap">
            <div class="cell-primary">${escapeHtml(m.label)}</div>
            <div class="cell-sub mono">${escapeHtml(m.month)}</div>
          </td>
          <td class="text-right tabular-nums font-medium">${m.distance_km > 0 ? formatNumber(m.distance_km, 0) : '<span class="text-slate-400">-</span>'}</td>
          <td class="text-right tabular-nums">${formatNumber(m.liters, 2)}</td>
          <td class="text-right tabular-nums whitespace-nowrap">
            <span class="font-bold text-slate-900">${m.km_per_liter !== null ? formatNumber(m.km_per_liter, 2) : '-'}</span>
            ${momHtml}
          </td>
          <td class="text-center tabular-nums text-xs font-medium text-slate-700">${minMaxText}</td>
          <td class="text-right tabular-nums">${formatNumber(m.txns)}</td>
          <td class="text-right tabular-nums">${formatNumber(m.avg_price, 2)}</td>
          <td class="${heatClass(m.bpk_grade)}">${m.baht_per_km !== null ? formatNumber(m.baht_per_km, 2) : '-'}</td>
          <td class="text-center">${outBadge}</td>
        </tr>
      `;
    }).join('');

    const totAvgPrice = sumLiters > 0 ? sumAmt / sumLiters : 0;
    const totKml = (sumKm > 0 && sumValidLit > 0) ? sumKm / sumValidLit : null;
    const totBpk = (sumKm > 0 && sumValidCost > 0) ? sumValidCost / sumKm : null;
    const totMinMax = (allMins.length && allMaxs.length)
      ? `${formatNumber(Math.min(...allMins), 1)} – ${formatNumber(Math.max(...allMaxs), 1)}`
      : '-';

    tfoot.innerHTML = `
      <tr>
        <td>รวม / เฉลี่ยทั้งช่วง (${formatNumber(rows.length)} เดือน)</td>
        <td class="text-right">${sumKm > 0 ? formatNumber(sumKm, 0) : '-'}</td>
        <td class="text-right">${formatNumber(sumLiters, 2)}</td>
        <td class="text-right text-brand-700">${totKml !== null ? formatNumber(totKml, 2) : '-'}</td>
        <td class="text-center text-xs">${totMinMax}</td>
        <td class="text-right">${formatNumber(sumTxns)}</td>
        <td class="text-right">${formatNumber(totAvgPrice, 2)}</td>
        <td class="text-center">${totBpk !== null ? formatNumber(totBpk, 2) : '-'}</td>
        <td class="text-center text-rose-600">${formatNumber(sumOutliers)} บิล</td>
      </tr>
    `;
  }

  function syncLogSortUi() {
    const sel = $('auditSortSelect');
    if (sel) sel.value = state.sortBy;
    if ($('auditSortDirLabel')) {
      $('auditSortDirLabel').textContent = state.sortDir === 'asc' ? 'น้อย → มาก (Asc)' : 'มาก → น้อย (Desc)';
    }
    if ($('auditSortDirIcon')) {
      $('auditSortDirIcon').textContent = state.sortDir === 'asc' ? '↑' : '↓';
    }
    document.querySelectorAll('th.log-sort-th[data-sort]').forEach((th) => {
      const active = th.dataset.sort === state.sortBy;
      th.classList.toggle('sort-active', active);
      const ind = th.querySelector('.sort-ind');
      if (ind) ind.textContent = active ? (state.sortDir === 'asc' ? '↑' : '↓') : '⇅';
    });
  }

  function renderAuditLogTable() {
    syncLogSortUi();
    const allRows = state.evaluatedRows;
    const outlierRows = allRows.filter((r) => r.is_outlier);
    const highRows = allRows.filter((r) => r.severity === 'high');

    $('auditTabAllCnt').textContent = formatNumber(allRows.length);
    $('auditTabOutlierCnt').textContent = formatNumber(outlierRows.length);
    $('auditTabHighCnt').textContent = formatNumber(highRows.length);

    document.querySelectorAll('.audit-log-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === state.logTab);
    });

    const chipWrap = $('auditMonthChipWrap');
    if (chipWrap) {
      chipWrap.classList.toggle('hidden', !state.logMonthFilter);
      if (state.logMonthFilter && $('auditMonthChipText')) {
        $('auditMonthChipText').textContent = `เฉพาะเดือน ${formatMonthShort(state.logMonthFilter)}`;
      }
    }

    const q = state.search.trim().toLowerCase();
    let rows = allRows.filter((r) => {
      if (state.logTab === 'outliers' && !r.is_outlier) return false;
      if (state.logTab === 'high_only' && r.severity !== 'high') return false;
      if (state.logMonthFilter && r.month !== state.logMonthFilter) return false;
      if (q && !r._searchText.includes(q)) return false;
      return true;
    });

    const sortKey = state.sortBy;
    rows.sort((a, b) => {
      if (sortKey === 'txn_date') {
        const av = `${a.txn_date} ${a.txn_time}`;
        const bv = `${b.txn_date} ${b.txn_time}`;
        return compareNullable(av, bv, state.sortDir);
      }
      if (sortKey === 'diff_pct') {
        return compareNullable(a.severity_score, b.severity_score, state.sortDir);
      }
      return compareNullable(a[sortKey], b[sortKey], state.sortDir);
    });

    state.filteredLogRows = rows;
    $('auditLogCountSummary').textContent = `แสดง ${formatNumber(rows.length)} จาก ${formatNumber(allRows.length)} รายการ`;

    const total = rows.length;
    const totalPages = Math.max(1, Math.ceil(total / state.pageSize));
    if (state.page > totalPages) state.page = totalPages;

    const startIdx = (state.page - 1) * state.pageSize;
    const pageRows = rows.slice(startIdx, startIdx + state.pageSize);
    const tbody = $('auditLogBody');

    if (pageRows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" class="empty-state">ไม่พบรายการเติมน้ำมันที่ตรงกับเงื่อนไข</td></tr>';
    } else {
      tbody.innerHTML = pageRows.map((r, i) => {
        const statusBadge = r.severity === 'high'
          ? '<span class="badge danger">ผิดปกติ</span>'
          : r.severity === 'warn'
            ? '<span class="badge warn">เฝ้าระวัง</span>'
            : '<span class="badge normal">ปกติ</span>';
        const flagTags = r.flags.map((f) => (
          `<span class="inline-block px-1.5 py-0.5 rounded-md text-[11px] font-medium ${f.level === 'high' ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-amber-50 text-amber-800 border border-amber-200'}">${escapeHtml(f.label)}</span>`
        )).join(' ');
        const diffSub = r.diff_bench_pct !== null
          ? `<div class="text-[10.5px] font-semibold ${r.diff_bench_pct >= 0 ? 'opacity-90' : 'opacity-95'}">${r.diff_bench_pct > 0 ? '+' : ''}${formatNumber(r.diff_bench_pct, 0)}%</div>`
          : '';
        const rowBg = r.severity === 'high'
          ? 'bg-rose-50/35'
          : r.severity === 'warn'
            ? 'bg-amber-50/25'
            : '';

        const mergedBadge = (r.merged_count || 1) > 1
          ? `<span class="inline-block px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold bg-sky-50 text-sky-700 border border-sky-200" title="รวมบิลบัตรเดียวกันที่ห่างกัน ${formatNumber(r.merged_span_minutes, 1)} นาที (${escapeHtml(r.merged_time_range || '')})">รวม ${formatNumber(r.merged_count)} บิล (≤10น.)</span>`
          : '';
        const timeText = (r.merged_count || 1) > 1 && r.merged_time_range
          ? `${escapeHtml(r.merged_time_range)} น.`
          : `${escapeHtml(r.txn_time || '-')} น.`;

        return `
          <tr data-log-idx="${startIdx + i}" class="${rowBg}">
            <td class="whitespace-nowrap">
              <div class="cell-primary">${formatThaiDate(r.txn_date)}</div>
              <div class="cell-sub mono">${timeText}</div>
            </td>
            <td>
              <div class="cell-primary">${escapeHtml(r.plate)} <span class="tag-chip ml-1">${escapeHtml(r.branch)}</span> ${mergedBadge}</div>
              <div class="cell-sub">${escapeHtml(r.driver)} · ${escapeHtml(r.station)}</div>
            </td>
            <td class="text-right tabular-nums whitespace-nowrap">
              <div class="font-semibold text-slate-800">${r.delta_km !== null ? `+${formatNumber(r.delta_km)} กม.` : '<span class="text-slate-400">-</span>'}</div>
              <div class="cell-sub">ไมล์ ${r.odometer > 0 ? formatNumber(r.odometer) : '0'}</div>
            </td>
            <td class="text-right tabular-nums whitespace-nowrap">
              <div class="font-medium">${formatNumber(r.liters, 2)}</div>
              <div class="cell-sub">${formatNumber(r.unit_price, 2)} ฿/ล.</div>
            </td>
            <td class="text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">${formatNumber(r.amount, 0)}</td>
            <td class="${heatClass(r.kml_grade)}">
              <div>${r.km_per_liter !== null ? formatNumber(r.km_per_liter, 2) : '-'}</div>
              ${diffSub}
            </td>
            <td class="${heatClass(r.bpk_grade)}">${r.baht_per_km !== null ? formatNumber(r.baht_per_km, 2) : '-'}</td>
            <td>
              <div class="flex items-center flex-wrap gap-1">${statusBadge} ${flagTags}</div>
            </td>
            <td class="text-center no-print">
              <button type="button" class="audit-detail-btn px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-brand-50 hover:border-brand-600/40 hover:text-brand-700 text-xs font-semibold text-slate-600 cursor-pointer">ดูรายละเอียด</button>
            </td>
          </tr>
        `;
      }).join('');
    }

    const from = total === 0 ? 0 : startIdx + 1;
    const to = Math.min(total, startIdx + state.pageSize);
    $('auditPageInfo').textContent = `แสดง ${formatNumber(from)}–${formatNumber(to)} จาก ${formatNumber(total)} รายการ`;
    $('auditPageIndicator').textContent = `หน้า ${formatNumber(state.page)} / ${formatNumber(totalPages)}`;
    $('auditPrevPageBtn').disabled = state.page <= 1;
    $('auditNextPageBtn').disabled = state.page >= totalPages;
  }

  function openBillDetailModal(r) {
    const statusBadge = r.severity === 'high'
      ? '<span class="badge danger">ผิดปกติสูง</span>'
      : r.severity === 'warn'
        ? '<span class="badge warn">เฝ้าระวัง</span>'
        : '<span class="badge normal">ปกติ</span>';

    const sub = [
      `<span class="tag-chip">${escapeHtml(r.plate)}</span>`,
      `<span class="tag-chip">สาขา ${escapeHtml(r.branch)}</span>`,
      statusBadge,
    ].join('');

    const flagsHtml = r.flags.length
      ? r.flags.map((f) => `<div class="px-3 py-2 rounded-xl text-xs font-semibold ${f.level === 'high' ? 'bg-rose-50 border border-rose-200 text-rose-800' : 'bg-amber-50 border border-amber-200 text-amber-900'}">• ${escapeHtml(f.label)}</div>`).join('')
      : '<div class="px-3 py-2 rounded-xl text-xs bg-emerald-50 border border-emerald-200 text-emerald-800">ไม่พบความผิดปกติตามเกณฑ์ที่ตั้งไว้</div>';

    const receiptHtml = r.receipt_url
      ? `<a href="${escapeHtml(r.receipt_url)}" target="_blank" rel="noopener noreferrer" class="link-btn mt-1">เปิดดูหลักฐานใบเสร็จ &nearr;</a>`
      : '<span class="text-xs text-slate-400">ไม่มีลิงก์ใบเสร็จ</span>';

    const mergedSectionHtml = (r.merged_count || 1) > 1 && Array.isArray(r.merged_bills) && r.merged_bills.length > 1
      ? `
        <div class="detail-item-full">
          <div class="detail-label mb-1.5">รายละเอียดการรวมบิลอัตโนมัติ (รูดบัตรเดียวกันห่างไม่เกิน 10 นาที · รวม ${formatNumber(r.merged_count)} บิล · ช่วง ${escapeHtml(r.merged_time_range || '-')} น.)</div>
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
          <div class="text-xs text-slate-500">แผนงานบริการในวันนั้น: ${formatNumber(r.day_jobs_count)} งาน</div>
        </div>
        <div>
          <div class="detail-label">พนักงานขับ / สาขา</div>
          <div class="detail-val">${escapeHtml(r.driver)}</div>
          <div class="text-xs text-slate-500">CAR ID ${escapeHtml(r.car_id)} · สาขา ${escapeHtml(r.branch)}</div>
        </div>
        <div>
          <div class="detail-label">ยอดเงินรวม VAT &amp; ปริมาณน้ำมัน</div>
          <div class="detail-val font-bold text-brand-700">${formatBaht(r.amount, 2)} (${formatNumber(r.liters, 2)} ลิตร)</div>
          <div class="text-xs text-slate-500">ราคา ${formatNumber(r.unit_price, 2)} ฿/ลิตร · ${escapeHtml(r.fuel_type)}</div>
        </div>
        <div>
          <div class="detail-label">เลขไมล์ &amp; ระยะทางรอบนี้</div>
          <div class="detail-val tabular-nums">ไมล์ ${r.odometer > 0 ? formatNumber(r.odometer) : '0'} ${r.delta_km !== null ? `<span class="text-brand-700 font-bold">(+${formatNumber(r.delta_km)} กม.)</span>` : ''}</div>
          <div class="text-xs text-slate-500">${r.prev_odometer ? `รอบก่อน: ไมล์ ${formatNumber(r.prev_odometer)} (${formatThaiDate(r.prev_date)} ${escapeHtml(r.prev_time)})` : 'ไม่มีเลขไมล์รอบก่อนหน้า'}${r.hours_since_prev !== null ? ` · ห่าง ${formatNumber(r.hours_since_prev, 1)} ชม.` : ''}</div>
        </div>
        <div>
          <div class="detail-label">อัตราสิ้นเปลืองรอบนี้เทียบเกณฑ์</div>
          <div class="detail-val tabular-nums">
            ${r.km_per_liter !== null ? `${formatNumber(r.km_per_liter, 2)} กม./ลิตร (${formatNumber(r.baht_per_km, 2)} ฿/กม.)` : 'ไม่สามารถคำนวณได้'}
          </div>
          <div class="text-xs text-slate-500">
            เกณฑ์ตั้งไว้: ${formatNumber(state.benchmark, 1)} กม./ล.${r.diff_bench_pct !== null ? ` (${r.diff_bench_pct > 0 ? '+' : ''}${formatNumber(r.diff_bench_pct, 1)}%)` : ''}${r.veh_median_kml ? ` · ค่ากลางรถคันนี้: ${formatNumber(r.veh_median_kml, 2)} กม./ล.` : ''}
          </div>
          ${r.merged_missing_bills > 0 ? `<div class="text-xs text-sky-700 font-medium mt-0.5">รวมบิลคั่นกลางที่ไม่มีเลขไมล์ ${formatNumber(r.merged_missing_bills)} ใบ (ฐานหารรวม ${formatNumber(r.eff_liters, 2)} ล. / ${formatBaht(r.eff_amount, 0)})</div>` : ''}
          ${r.is_high_kml_outlier ? `<div class="text-xs text-rose-700 font-medium mt-0.5">ถูกตัดออกจากค่าเฉลี่ย เนื่องจากเกินเพดาน ${formatNumber(state.maxKml, 1)} กม./ลิตร</div>` : ''}
        </div>
        <div>
          <div class="detail-label">ใบกำกับภาษี / หมายเลขบัตร</div>
          <div class="detail-val mono">${escapeHtml(r.tax_invoice || '-')}</div>
          <div class="text-xs text-slate-500 mono">บัตร: ${escapeHtml(r.card_no || '-')}</div>
        </div>
        <div class="detail-item-full">
          <div class="detail-label">สถานีบริการน้ำมัน</div>
          <div class="detail-val">${escapeHtml(r.station)} ${r.station_branch ? `(${escapeHtml(r.station_branch)})` : ''}</div>
        </div>
        ${mergedSectionHtml}
        <div class="detail-item-full">
          <div class="detail-label mb-1.5">ผลการตรวจสอบอัตโนมัติ (Audit Findings)</div>
          <div class="space-y-1.5">${flagsHtml}</div>
        </div>
        <div class="detail-item-full">
          <div class="detail-label">หลักฐานใบเสร็จ</div>
          <div>${receiptHtml}</div>
        </div>
      </div>
    `;
    openModal(`ตรวจสอบบิลน้ำมัน #${r.id}`, sub, body);
  }

  function exportCsv() {
    if (!state.filteredLogRows.length) return;
    const q = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
    const headers = [
      'ID', 'วันที่', 'เวลา', 'CAR ID', 'ทะเบียนรถ', 'สาขา', 'คนขับ',
      'สถานีบริการ', 'ชนิดน้ำมัน', 'เลขใบกำกับภาษี', 'เลขไมล์', 'ระยะทางรอบนี้(กม.)',
      'ลิตร', 'ราคา/ลิตร', 'ยอดเงิน(บาท)', 'กม./ลิตร', '% เทียบเกณฑ์', 'บาท/กม.',
      'สถานะ', 'เหตุผลแจ้งเตือน',
    ];
    const lines = [headers.map(q).join(',')];
    state.filteredLogRows.forEach((r) => {
      const st = r.severity === 'high' ? 'ผิดปกติ' : r.severity === 'warn' ? 'เฝ้าระวัง' : 'ปกติ';
      lines.push([
        r.id, r.txn_date, r.txn_time, r.car_id, r.plate, r.branch, r.driver,
        r.station, r.fuel_type, `'${r.tax_invoice || ''}`, r.odometer, r.delta_km ?? '',
        r.liters, r.unit_price, r.amount, r.km_per_liter ?? '', r.diff_bench_pct ?? '', r.baht_per_km ?? '',
        st, r.flags.map((f) => f.label).join(' | '),
      ].map(q).join(','));
    });

    const meta = state.rawData?.meta || {};
    const filename = `fuel_audit_${meta.start_date || 'all'}_${meta.end_date || 'all'}.csv`;
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function printAuditReport() {
    const meta = state.rawData?.meta || {};
    const periodText = meta.start_date && meta.end_date
      ? `${meta.range_label} (${formatThaiDate(meta.start_date)} – ${formatThaiDate(meta.end_date)})`
      : '';
    if ($('auditPrintMeta')) {
      $('auditPrintMeta').textContent = `ช่วงข้อมูล: ${periodText} · เกณฑ์มาตรฐาน: ${state.benchmark} กม./ลิตร · แจ้งเตือน Outlier: >${state.thresholdPct}% · พิมพ์เมื่อ ${new Date().toLocaleString('th-TH')}`;
    }
    window.print();
  }

  function resetAllFilters() {
    state.mode = DEFAULTS.mode;
    state.activeDatePanel = '';
    state.startDate = '';
    state.endDate = '';
    state.startMonth = '';
    state.endMonth = '';
    state.selectedYear = '';
    state.vehicle = '';
    state.driverBranch = '';
    state.fuelType = '';
    state.benchmark = DEFAULTS.benchmark;
    state.thresholdPct = DEFAULTS.thresholdPct;
    state.maxKml = DEFAULTS.maxKml;
    state.tankCap = DEFAULTS.tankCap;
    state.logTab = 'all';
    state.logMonthFilter = '';
    state.search = '';
    state.sortBy = 'txn_date';
    state.sortDir = 'desc';
    state.monthlySortBy = 'month';
    state.monthlySortDir = 'desc';
    state.page = 1;

    if ($('auditBenchmarkInput')) $('auditBenchmarkInput').value = String(DEFAULTS.benchmark);
    if ($('auditThresholdInput')) $('auditThresholdInput').value = String(DEFAULTS.thresholdPct);
    if ($('auditMaxKmlInput')) $('auditMaxKmlInput').value = String(DEFAULTS.maxKml);
    if ($('auditTankCapInput')) $('auditTankCapInput').value = String(DEFAULTS.tankCap);
    if ($('auditSearchInput')) $('auditSearchInput').value = '';
    if ($('auditVehicleFilter')) $('auditVehicleFilter').value = '';
    if ($('auditDriverBranchFilter')) $('auditDriverBranchFilter').value = '';
    if ($('auditFuelFilter')) $('auditFuelFilter').value = '';

    syncPresetAndPanelUi();
    fetchAuditData(false);
  }

  function initFloatingTooltips() {
    let tipEl = $('auditFloatingTip');
    if (!tipEl) {
      tipEl = document.createElement('div');
      tipEl.id = 'auditFloatingTip';
      tipEl.className = 'audit-floating-tip';
      tipEl.setAttribute('role', 'tooltip');
      document.body.appendChild(tipEl);
    }

    const hideTip = () => {
      tipEl.classList.remove('show');
    };

    const showTip = (target) => {
      const text = target?.getAttribute('data-tip');
      if (!text) return;
      tipEl.textContent = text;
      tipEl.style.left = '-9999px';
      tipEl.style.top = '-9999px';
      tipEl.classList.add('show');

      const rect = target.getBoundingClientRect();
      const tipRect = tipEl.getBoundingClientRect();
      const margin = 10;

      let left = rect.left + (rect.width / 2) - (tipRect.width / 2);
      left = Math.max(margin, Math.min(window.innerWidth - tipRect.width - margin, left));

      let top = rect.top - tipRect.height - 8;
      if (top < margin) {
        top = rect.bottom + 8;
      }

      tipEl.style.left = `${Math.round(left)}px`;
      tipEl.style.top = `${Math.round(top)}px`;
    };

    document.addEventListener('mouseover', (e) => {
      const t = e.target.closest?.('.audit-tip[data-tip]');
      if (t) showTip(t);
    });
    document.addEventListener('mouseout', (e) => {
      const t = e.target.closest?.('.audit-tip[data-tip]');
      if (t) hideTip();
    });
    document.addEventListener('focusin', (e) => {
      const t = e.target.closest?.('.audit-tip[data-tip]');
      if (t) showTip(t);
    });
    document.addEventListener('focusout', (e) => {
      const t = e.target.closest?.('.audit-tip[data-tip]');
      if (t) hideTip();
    });
    window.addEventListener('scroll', hideTip, true);
  }

  document.addEventListener('DOMContentLoaded', () => {
    initFloatingTooltips();
    // Sidebar mobile drawer & Modal close handlers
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
    $('modalCloseBtn')?.addEventListener('click', closeModal);
    $('detailModal')?.addEventListener('click', (e) => {
      if (e.target === $('detailModal')) closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });

    // Quick Presets
    document.querySelectorAll('.audit-preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mode = btn.dataset.mode;
        state.activeDatePanel = '';
        syncPresetAndPanelUi();
        fetchAuditData(false);
      });
    });

    // Specific Date Mode Panels
    document.querySelectorAll('.audit-date-mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const panel = btn.dataset.panel;
        state.activeDatePanel = state.activeDatePanel === panel ? '' : panel;
        syncPresetAndPanelUi();
      });
    });

    $('auditApplyDateRangeBtn')?.addEventListener('click', () => {
      const s = $('auditStartDate')?.value || '';
      const e = $('auditEndDate')?.value || s;
      if (!s) return;
      state.mode = 'date_range';
      state.startDate = s;
      state.endDate = e;
      syncPresetAndPanelUi();
      fetchAuditData(false);
    });

    $('auditApplyMonthRangeBtn')?.addEventListener('click', () => {
      const sm = `${$('auditStartYearSel')?.value}-${$('auditStartMonthSel')?.value}`;
      const em = `${$('auditEndYearSel')?.value}-${$('auditEndMonthSel')?.value}`;
      state.mode = 'month_range';
      state.startMonth = sm;
      state.endMonth = em;
      syncPresetAndPanelUi();
      fetchAuditData(false);
    });

    $('auditApplyYearBtn')?.addEventListener('click', () => {
      const yr = $('auditYearSel')?.value || '';
      if (!yr) return;
      state.mode = 'year';
      state.selectedYear = yr;
      syncPresetAndPanelUi();
      fetchAuditData(false);
    });

    // Secondary filters (real-time update!)
    $('auditVehicleFilter')?.addEventListener('change', (e) => {
      state.vehicle = e.target.value;
      recomputeAndRender();
    });
    $('auditDriverBranchFilter')?.addEventListener('change', (e) => {
      state.driverBranch = e.target.value;
      recomputeAndRender();
    });
    $('auditFuelFilter')?.addEventListener('change', (e) => {
      state.fuelType = e.target.value;
      recomputeAndRender();
    });

    const debouncedRecompute = debounce(() => recomputeAndRender(), 180);
    $('auditBenchmarkInput')?.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      if (v > 0) {
        state.benchmark = v;
        debouncedRecompute();
      }
    });
    $('auditThresholdInput')?.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      if (v > 0) {
        state.thresholdPct = v;
        debouncedRecompute();
      }
    });
    $('auditMaxKmlInput')?.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      if (v > 0) {
        state.maxKml = v;
        debouncedRecompute();
      }
    });
    $('auditTankCapInput')?.addEventListener('input', (e) => {
      const v = Number(e.target.value);
      if (v > 0) {
        state.tankCap = v;
        debouncedRecompute();
      }
    });

    // Sorting controls (Audit Log)
    $('auditSortSelect')?.addEventListener('change', (e) => {
      state.sortBy = e.target.value;
      state.page = 1;
      renderAuditLogTable();
    });
    $('auditSortDirBtn')?.addEventListener('click', () => {
      state.sortDir = state.sortDir === 'desc' ? 'asc' : 'desc';
      state.page = 1;
      renderAuditLogTable();
    });
    document.querySelectorAll('th.log-sort-th[data-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.dataset.sort;
        if (state.sortBy === key) {
          state.sortDir = state.sortDir === 'desc' ? 'asc' : 'desc';
        } else {
          state.sortBy = key;
          state.sortDir = 'desc';
        }
        state.page = 1;
        renderAuditLogTable();
      });
    });

    // Sorting controls (Monthly Breakdown)
    document.querySelectorAll('th.monthly-sort-th[data-msort]').forEach((th) => {
      th.addEventListener('click', (e) => {
        if (e.target.closest('.audit-tip')) return;
        const key = th.dataset.msort;
        if (state.monthlySortBy === key) {
          state.monthlySortDir = state.monthlySortDir === 'desc' ? 'asc' : 'desc';
        } else {
          state.monthlySortBy = key;
          state.monthlySortDir = 'desc';
        }
        renderMonthlyTable();
      });
    });

    // Click monthly outlier badge -> filter log to that month + outliers
    $('auditMonthlyBody')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.audit-month-outlier-btn[data-month]');
      if (!btn) return;
      state.logMonthFilter = btn.dataset.month;
      state.logTab = 'outliers';
      state.page = 1;
      renderAuditLogTable();
      $('auditLogSection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    $('auditClearMonthChipBtn')?.addEventListener('click', () => {
      state.logMonthFilter = '';
      state.page = 1;
      renderAuditLogTable();
    });

    // KPI Outlier card shortcut
    $('kpiOutlierCardBtn')?.addEventListener('click', (e) => {
      if (e.target.closest('.audit-tip')) return;
      state.logTab = 'outliers';
      state.logMonthFilter = '';
      state.sortBy = 'diff_pct';
      state.sortDir = 'desc';
      state.page = 1;
      renderAuditLogTable();
      $('auditLogSection')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });

    // Log tabs & search & pagination
    document.querySelectorAll('.audit-log-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.logTab = btn.dataset.tab;
        state.page = 1;
        renderAuditLogTable();
      });
    });

    const debouncedLogSearch = debounce(() => {
      state.page = 1;
      renderAuditLogTable();
    }, 180);
    $('auditSearchInput')?.addEventListener('input', (e) => {
      state.search = e.target.value;
      debouncedLogSearch();
    });

    $('auditPrevPageBtn')?.addEventListener('click', () => {
      if (state.page > 1) {
        state.page--;
        renderAuditLogTable();
      }
    });
    $('auditNextPageBtn')?.addEventListener('click', () => {
      const totalPages = Math.max(1, Math.ceil(state.filteredLogRows.length / state.pageSize));
      if (state.page < totalPages) {
        state.page++;
        renderAuditLogTable();
      }
    });

    // Open bill detail modal
    $('auditLogBody')?.addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-log-idx]');
      if (!tr) return;
      const r = state.filteredLogRows[Number(tr.dataset.logIdx)];
      if (r) openBillDetailModal(r);
    });

    // Toolbar buttons
    $('auditRefreshBtn')?.addEventListener('click', () => fetchAuditData(true));
    $('auditResetBtn')?.addEventListener('click', resetAllFilters);
    $('auditExportCsvBtn')?.addEventListener('click', exportCsv);
    $('auditPrintBtn')?.addEventListener('click', printAuditReport);

    // Initial load (Default: ย้อนหลัง 4 เดือน)
    syncPresetAndPanelUi();
    fetchAuditData(false);
  });
})();
