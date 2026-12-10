(() => {
  'use strict';

  const {
    $, escapeHtml, formatNumber, formatBaht, formatThaiDate, debounce,
    clearFuelCache, fetchFuelData, openModal, closeModal, initShell, limitStatusBadge, flagBadges,
    heatClass, gradeKmlClient, gradeBpkClient, compareNullable,
  } = window.FuelApp;

  const LOCAL_DIST_STORAGE_KEY = 'fuel_distance_overrides_v1';
  const LOCAL_AGE_STORAGE_KEY = 'fuel_vehicle_meta_v1';

  const EDIT_PENCIL_SVG = '<svg class="dist-edit-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>';
  const CHECK_SVG = '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
  const CLOSE_SVG = '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
  const RESET_SVG = '<svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>';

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
    editingCell: null, // { view: 'summary'|'monthly', plateKey, plate, periodKey, periodLabel, isManual, autoKm, value }
    isSavingDistance: false,
    editingAgeCell: null, // { view: 'summary'|'monthly', plateKey, plate, monthKey, currentAge }
    isSavingAge: false,
    charts: {
      limitCompare: null,
      scatter: null,
      trendLine: null,
    },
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
    }, 3200);
  }

  function formatKm(val) {
    const num = Number(val) || 0;
    if (num <= 0) return '-';
    return Math.abs(num - Math.round(num)) < 0.005
      ? formatNumber(Math.round(num), 0)
      : formatNumber(num, 2);
  }

  function roundKm(val) {
    const r = Math.round(Number(val) * 100) / 100;
    return Math.abs(r - Math.round(r)) < 0.005 ? Math.round(r) : r;
  }

  function computeEffMetrics(km, liters, cost, isManual) {
    let km_per_liter = null;
    let baht_per_km = null;
    if (isManual) {
      if (km > 0) {
        if (liters > 0) km_per_liter = Number((km / liters).toFixed(2));
        if (cost > 0) baht_per_km = Number((cost / km).toFixed(2));
      }
    } else if (km >= 50 && liters > 0) {
      const raw = km / liters;
      if (raw >= 2.0 && raw <= 35.0) {
        km_per_liter = Number(raw.toFixed(2));
        baht_per_km = Number((cost / km).toFixed(2));
      }
    }
    return {
      km_per_liter,
      baht_per_km,
      kml_grade: gradeKmlClient(km_per_liter),
      bpk_grade: gradeBpkClient(baht_per_km),
    };
  }

  function readLocalOverrides() {
    try {
      const raw = localStorage.getItem(LOCAL_DIST_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function writeLocalOverrides(changes) {
    try {
      const map = readLocalOverrides();
      changes.forEach((ch) => {
        const key = `${ch.plate_key}|${ch.period_key}`;
        if (ch.distance_km === null || ch.distance_km === '') {
          delete map[key];
        } else {
          map[key] = {
            plate_key: ch.plate_key,
            plate: ch.plate || ch.plate_key,
            period_key: ch.period_key,
            distance_km: roundKm(ch.distance_km),
          };
        }
      });
      localStorage.setItem(LOCAL_DIST_STORAGE_KEY, JSON.stringify(map));
    } catch (_) {
      // ignore storage quota errors
    }
  }

  function readLocalAges() {
    try {
      const raw = localStorage.getItem(LOCAL_AGE_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function writeLocalAge(plateKey, plate, age, ageSort) {
    try {
      const map = readLocalAges();
      if (!age) {
        delete map[plateKey];
      } else {
        map[plateKey] = {
          plate_key: plateKey,
          plate: plate || plateKey,
          vehicle_age: age,
          vehicle_age_sort: ageSort,
        };
      }
      localStorage.setItem(LOCAL_AGE_STORAGE_KEY, JSON.stringify(map));
    } catch (_) {
      // ignore storage quota errors
    }
  }

  function applyVehicleAgeToLocalData(plateKey, age, ageSort, targetData = state.data) {
    if (!targetData) return;
    (targetData.vehicles || []).forEach((v) => {
      if (v.plate_key === plateKey) {
        v.vehicle_age = age || '';
        v.vehicle_age_sort = ageSort ?? null;
      }
    });
    (targetData.vehicle_monthly || []).forEach((r) => {
      if (r.plate_key === plateKey) {
        r.vehicle_age = age || '';
        r.vehicle_age_sort = ageSort ?? null;
      }
    });
  }

  function renderAgeCellHtml({ view, plateKey, plate, monthKey = '', age = '' }) {
    const isEditing = Boolean(
      state.editingAgeCell &&
      state.editingAgeCell.view === view &&
      state.editingAgeCell.plateKey === plateKey &&
      (state.editingAgeCell.monthKey || '') === (monthKey || '')
    );

    if (isEditing) {
      return `
        <td class="whitespace-nowrap dist-edit-cell">
          <div class="dist-inline-editor">
            <input
              type="text"
              maxlength="40"
              class="dist-inline-input age-inline-input"
              value="${escapeHtml(age)}"
              placeholder="เช่น 5 ปี"
              aria-label="กรอกอายุรถของ ${escapeHtml(plate)}"
            >
            <button type="button" class="dist-inline-btn save" data-age-action="save" title="บันทึก (Enter)">${CHECK_SVG}</button>
            ${age ? `<button type="button" class="dist-inline-btn reset" data-age-action="clear" title="ล้างอายุรถ">${RESET_SVG}</button>` : ''}
            <button type="button" class="dist-inline-btn cancel" data-age-action="cancel" title="ยกเลิก (Esc)">${CLOSE_SVG}</button>
          </div>
        </td>
      `;
    }

    const hasAge = Boolean(age && age !== '-');
    return `
      <td class="whitespace-nowrap dist-edit-cell">
        <button
          type="button"
          class="dist-display-btn age-display-btn ${hasAge ? 'is-manual' : ''}"
          data-age-edit="${view}"
          data-plate-key="${escapeHtml(plateKey)}"
          ${monthKey ? `data-month-key="${escapeHtml(monthKey)}"` : ''}
          title="${hasAge ? `อายุรถ: ${escapeHtml(age)} · คลิกเพื่อแก้ไข` : 'คลิกเพื่อกรอกอายุรถ'}"
        >
          <span>${hasAge ? escapeHtml(age) : '<span class="text-slate-400">-</span>'}</span>
          ${EDIT_PENCIL_SVG}
        </button>
      </td>
    `;
  }

  function startAgeInlineEdit(cellInfo) {
    state.editingCell = null;
    state.editingAgeCell = { ...cellInfo };
    renderActiveView();
    const inp = document.querySelector('.age-inline-input');
    if (inp) {
      inp.focus();
      inp.select();
    }
  }

  function cancelAgeInlineEdit() {
    if (!state.editingAgeCell) return;
    state.editingAgeCell = null;
    renderActiveView();
  }

  async function saveVehicleAgeRequest(plateKey, plate, rawAge) {
    if (state.isSavingAge) return false;
    state.isSavingAge = true;
    const trimmed = String(rawAge ?? '').trim();
    const isClear = trimmed === '' || trimmed === '-';

    try {
      const res = await fetch('api/vehicle_meta.php', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          action: isClear ? 'delete' : 'set',
          plate_key: plateKey,
          plate,
          vehicle_age: isClear ? '' : trimmed,
        }),
      });
      const rawText = await res.text();
      let json = null;
      try {
        json = JSON.parse(rawText);
      } catch (_) {
        throw new Error(`HTTP ${res.status}: ${rawText.replace(/<[^>]+>/g, ' ').trim().slice(0, 180)}`);
      }
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }

      const savedAge = json.vehicle_age || '';
      const savedSort = json.vehicle_age_sort ?? null;
      if (json.storage === 'ephemeral') {
        writeLocalAge(plateKey, plate, savedAge, savedSort);
      }
      applyVehicleAgeToLocalData(plateKey, savedAge, savedSort);
      clearFuelCache();
      state.editingAgeCell = null;
      renderActiveView();
      showToast(
        savedAge ? `บันทึกอายุรถ ${plate} เป็น ${savedAge} แล้ว` : `ล้างข้อมูลอายุรถของ ${plate} แล้ว`,
        'success'
      );
      return true;
    } catch (err) {
      showToast(`บันทึกอายุรถไม่สำเร็จ: ${err.message}`, 'error');
      return false;
    } finally {
      state.isSavingAge = false;
    }
  }

  async function commitAgeInlineEdit() {
    const ec = state.editingAgeCell;
    if (!ec || state.isSavingAge) return;
    const inp = document.querySelector('.age-inline-input');
    if (!inp) return;

    const raw = inp.value.trim();
    if (raw === '' && !ec.currentAge) {
      cancelAgeInlineEdit();
      return;
    }

    const controls = document.querySelectorAll('.dist-inline-editor input, .dist-inline-editor button');
    controls.forEach((el) => { el.disabled = true; });
    const ok = await saveVehicleAgeRequest(ec.plateKey, ec.plate, raw);
    if (!ok) {
      controls.forEach((el) => { el.disabled = false; });
      inp.focus();
    }
  }

  async function clearAgeInlineEdit() {
    const ec = state.editingAgeCell;
    if (!ec || state.isSavingAge) return;
    const controls = document.querySelectorAll('.dist-inline-editor input, .dist-inline-editor button');
    controls.forEach((el) => { el.disabled = true; });
    const ok = await saveVehicleAgeRequest(ec.plateKey, ec.plate, '');
    if (!ok) {
      controls.forEach((el) => { el.disabled = false; });
    }
  }

  function resolveSummaryEditContext(v) {
    const meta = state.data?.meta || {};
    const vMonths = (state.data?.vehicle_monthly || [])
      .filter((r) => r.plate_key === v.plate_key)
      .slice()
      .sort((a, b) => a.month.localeCompare(b.month));

    if (meta.single_month_key) {
      return {
        mode: 'inline',
        periodKey: meta.single_month_key,
        periodLabel: formatMonthShort(meta.single_month_key),
        months: vMonths,
      };
    }
    if (meta.range === 'custom' && meta.custom_period_key) {
      return {
        mode: 'inline',
        periodKey: meta.custom_period_key,
        periodLabel: `${formatThaiDate(meta.start_date)} – ${formatThaiDate(meta.end_date)}`,
        months: vMonths,
      };
    }
    if (vMonths.length === 1) {
      return {
        mode: 'inline',
        periodKey: vMonths[0].month,
        periodLabel: formatMonthShort(vMonths[0].month),
        months: vMonths,
      };
    }
    if (vMonths.length > 1) {
      return {
        mode: 'modal_monthly',
        months: vMonths,
      };
    }
    if (meta.custom_period_key) {
      return {
        mode: 'inline',
        periodKey: meta.custom_period_key,
        periodLabel: `${formatThaiDate(meta.start_date)} – ${formatThaiDate(meta.end_date)}`,
        months: vMonths,
      };
    }
    return null;
  }

  function applyOverrideChangesToLocalData(changes, targetData = state.data) {
    if (!targetData || !Array.isArray(changes) || changes.length === 0) return;

    const vehicles = targetData.vehicles || [];
    const vehMonthly = targetData.vehicle_monthly || [];
    const vehByKey = new Map(vehicles.map((v) => [v.plate_key, v]));
    const touchedPlates = new Set();
    const touchedMonths = new Set();

    changes.forEach((ch) => {
      const pk = ch.plate_key;
      const periodKey = ch.period_key;
      const isReset = ch.distance_km === null || ch.distance_km === '' || ch.distance_km === undefined;
      const newKm = isReset ? null : roundKm(ch.distance_km);

      touchedPlates.add(pk);

      if (periodKey.startsWith('range:')) {
        const v = vehByKey.get(pk);
        if (!v) return;
        if (isReset) {
          v.is_range_manual_distance = false;
        } else {
          v.valid_km = newKm;
          v.valid_km_liters = v.total_liters || 0;
          v.valid_km_cost = v.total_amount || 0;
          v.is_manual_distance = true;
          v.is_range_manual_distance = true;
          v.km_per_plan = v.completed_plans > 0 ? Number((newKm / v.completed_plans).toFixed(2)) : null;
          Object.assign(v, computeEffMetrics(v.valid_km, v.valid_km_liters, v.valid_km_cost, true));
        }
        return;
      }

      // รายเดือน (YYYY-MM)
      touchedMonths.add(periodKey);
      const vm = vehMonthly.find((r) => r.plate_key === pk && r.month === periodKey);
      if (vm) {
        if (isReset) {
          vm.distance_km = Number(vm.auto_km) || 0;
          vm.valid_km_liters = Number(vm.auto_km_liters) || 0;
          vm.valid_km_cost = Number(vm.auto_km_cost) || 0;
          vm.is_manual_distance = false;
          vm.distance_mode = vm.distance_km > 0 ? 'auto' : 'none';
        } else {
          vm.distance_km = newKm;
          vm.valid_km_liters = Number(vm.liters) || 0;
          vm.valid_km_cost = Number(vm.amount) || 0;
          vm.is_manual_distance = true;
          vm.distance_mode = 'manual';
        }
        vm.km_per_plan = (vm.distance_km > 0 && vm.completed_plans > 0)
          ? Number((vm.distance_km / vm.completed_plans).toFixed(2))
          : null;
        Object.assign(vm, computeEffMetrics(vm.distance_km, vm.valid_km_liters, vm.valid_km_cost, vm.is_manual_distance));
      }

      // ซิงก์ comparison_3m ถ้าเดือนอยู่ใน 3 เดือนล่าสุด
      const cmp = targetData.comparison_3m;
      const vObj = vehByKey.get(pk);
      if (cmp && vObj && Array.isArray(cmp.by_vehicle)) {
        const cmpVeh = cmp.by_vehicle.find((cv) => cv.plate === vObj.plate);
        if (cmpVeh && cmpVeh.months && cmpVeh.months[periodKey]) {
          const md = cmpVeh.months[periodKey];
          if (isReset) {
            const autoKm = vm ? (Number(vm.auto_km) || 0) : 0;
            const autoLit = vm ? (Number(vm.auto_km_liters) || 0) : 0;
            const autoCost = vm ? (Number(vm.auto_km_cost) || 0) : 0;
            md.distance_km = autoKm;
            md.is_manual_distance = false;
            Object.assign(md, computeEffMetrics(autoKm, autoLit, autoCost, false));
          } else {
            md.distance_km = newKm;
            md.is_manual_distance = true;
            Object.assign(md, computeEffMetrics(newKm, Number(md.liters) || 0, Number(md.amount) || 0, true));
          }
        }
      }
    });

    // รวมค่าจากรายเดือนกลับเข้า vehicles (สำหรับรถที่ไม่ได้ใช้ range override)
    touchedPlates.forEach((pk) => {
      const v = vehByKey.get(pk);
      if (!v || v.is_range_manual_distance) return;
      const vms = vehMonthly.filter((r) => r.plate_key === pk);
      if (vms.length > 0) {
        let sumKm = 0;
        let sumLiters = 0;
        let sumCost = 0;
        const manualMonths = [];
        vms.forEach((r) => {
          if (r.distance_km > 0) {
            sumKm += Number(r.distance_km) || 0;
            sumLiters += Number(r.valid_km_liters) || 0;
            sumCost += Number(r.valid_km_cost) || 0;
          }
          if (r.is_manual_distance) manualMonths.push(r.month);
        });
        v.valid_km = roundKm(sumKm);
        v.valid_km_liters = Number(sumLiters.toFixed(3));
        v.valid_km_cost = Number(sumCost.toFixed(2));
        v.is_manual_distance = manualMonths.length > 0;
        v.manual_months = manualMonths;
      } else {
        v.valid_km = Number(v.auto_km) || 0;
        v.valid_km_liters = Number(v.auto_km_liters) || 0;
        v.valid_km_cost = Number(v.auto_km_cost) || 0;
        v.is_manual_distance = false;
        v.manual_months = [];
      }
      v.km_per_plan = (v.valid_km > 0 && v.completed_plans > 0)
        ? Number((v.valid_km / v.completed_plans).toFixed(2))
        : null;
      Object.assign(v, computeEffMetrics(v.valid_km, v.valid_km_liters, v.valid_km_cost, v.is_manual_distance));
    });

    // คำนวณรวมระดับฟลีทของ comparison_3m เดือนที่ถูกแก้ไข
    if (touchedMonths.size > 0 && targetData.comparison_3m?.months) {
      const cmp = targetData.comparison_3m;
      touchedMonths.forEach((mk) => {
        const mSummary = cmp.months.find((m) => m.month === mk);
        if (!mSummary) return;
        let mKm = 0;
        let mLit = 0;
        let mCost = 0;
        let hasManual = false;
        (cmp.by_vehicle || []).forEach((cv) => {
          const md = cv.months?.[mk];
          if (!md || !(md.distance_km > 0)) return;
          mKm += Number(md.distance_km) || 0;
          if (md.is_manual_distance) hasManual = true;
          if (md.km_per_liter > 0) {
            mLit += md.distance_km / md.km_per_liter;
          } else if (md.is_manual_distance && md.liters > 0) {
            mLit += Number(md.liters) || 0;
          }
          if (md.baht_per_km > 0) {
            mCost += md.distance_km * md.baht_per_km;
          } else if (md.is_manual_distance && md.amount > 0) {
            mCost += Number(md.amount) || 0;
          }
        });
        mSummary.distance_km = roundKm(mKm);
        const mEff = computeEffMetrics(mKm, mLit, mCost, hasManual);
        mSummary.km_per_liter = mEff.km_per_liter;
        mSummary.baht_per_km = mEff.baht_per_km;
        mSummary.kml_grade = mEff.kml_grade;
        mSummary.bpk_grade = mEff.bpk_grade;
      });
    }

    // คำนวณ KPI ฟลีทใหม่ใน summary
    let fleetKm = 0;
    let fleetLiters = 0;
    let fleetCost = 0;
    let fleetHasManual = false;
    vehicles.forEach((v) => {
      if (v.is_manual_distance) fleetHasManual = true;
      if (v.valid_km > 0 && (v.km_per_liter !== null || v.is_manual_distance)) {
        fleetKm += Number(v.valid_km) || 0;
        fleetLiters += Number(v.valid_km_liters) || 0;
        fleetCost += Number(v.valid_km_cost) || 0;
      }
    });
    if (targetData.summary) {
      targetData.summary.fleet_valid_km = roundKm(fleetKm);
      targetData.summary.km_per_plan = (fleetKm > 0 && targetData.summary.completed_plans > 0)
        ? Number((fleetKm / targetData.summary.completed_plans).toFixed(2))
        : null;
      const fEff = computeEffMetrics(fleetKm, fleetLiters, fleetCost, fleetHasManual);
      targetData.summary.fleet_km_per_liter = fEff.km_per_liter;
      targetData.summary.fleet_baht_per_km = fEff.baht_per_km;
      targetData.summary.fleet_kml_grade = fEff.kml_grade;
      targetData.summary.fleet_bpk_grade = fEff.bpk_grade;
    }
  }

  async function saveDistanceChanges(changes, successMsg) {
    if (state.isSavingDistance) return false;
    state.isSavingDistance = true;
    try {
      const res = await fetch('api/distance_override.php', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          action: 'batch',
          items: changes,
        }),
      });
      const rawText = await res.text();
      let json = null;
      try {
        json = JSON.parse(rawText);
      } catch (_) {
        throw new Error(`HTTP ${res.status}: ${rawText.replace(/<[^>]+>/g, ' ').trim().slice(0, 180)}`);
      }
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }

      if (json.storage === 'ephemeral') {
        writeLocalOverrides(changes);
      }
      applyOverrideChangesToLocalData(changes);
      clearFuelCache();
      state.editingCell = null;

      renderKpis(state.data);
      renderVehicleTrendLineChart(state.data);
      renderActiveView();
      if (successMsg) showToast(successMsg, 'success');
      return true;
    } catch (err) {
      showToast(`บันทึกระยะทางไม่สำเร็จ: ${err.message}`, 'error');
      return false;
    } finally {
      state.isSavingDistance = false;
    }
  }

  function renderDistanceCellHtml(opts) {
    const {
      view, plateKey, plate, periodKey, periodLabel,
      km, autoKm, isManual, kmPerPlan,
    } = opts;

    const isEditing = Boolean(
      state.editingCell &&
      state.editingCell.view === view &&
      state.editingCell.plateKey === plateKey &&
      state.editingCell.periodKey === periodKey
    );

    if (isEditing) {
      const initVal = state.editingCell.draftValue !== undefined
        ? state.editingCell.draftValue
        : (km > 0 ? String(km) : '');
      return `
        <td class="text-right tabular-nums dist-edit-cell">
          <div class="dist-inline-editor">
            <input
              type="text"
              inputmode="decimal"
              class="dist-inline-input"
              value="${escapeHtml(initVal)}"
              placeholder="กม."
              aria-label="กรอกระยะทาง (กม.) ของ ${escapeHtml(plate)}"
            >
            <button type="button" class="dist-inline-btn save" data-dist-action="save" title="บันทึก (Enter)">${CHECK_SVG}</button>
            ${isManual ? `<button type="button" class="dist-inline-btn reset" data-dist-action="reset" title="คืนค่าอัตโนมัติจากเลขไมล์${autoKm > 0 ? ` (${formatKm(autoKm)} กม.)` : ''}">${RESET_SVG}</button>` : ''}
            <button type="button" class="dist-inline-btn cancel" data-dist-action="cancel" title="ยกเลิก (Esc)">${CLOSE_SVG}</button>
          </div>
          <div class="cell-sub text-[11px]">${periodLabel ? `${escapeHtml(periodLabel)} · ` : ''}Enter บันทึก</div>
        </td>
      `;
    }

    const tooltip = isManual
      ? `แก้ไขระยะทางเอง · คลิกเพื่อแก้ไข (ค่าเดิมจากเลขไมล์: ${autoKm > 0 ? `${formatKm(autoKm)} กม.` : 'ไม่มีข้อมูล'})`
      : 'คลิกเพื่อแก้ไขกรอกระยะทางเอง';

    return `
      <td class="text-right tabular-nums dist-edit-cell">
        <div>
          <button
            type="button"
            class="dist-display-btn ${isManual ? 'is-manual' : ''}"
            data-dist-edit="${view}"
            data-plate-key="${escapeHtml(plateKey)}"
            ${periodKey ? `data-period-key="${escapeHtml(periodKey)}"` : ''}
            title="${escapeHtml(tooltip)}"
          >
            <span>${km > 0 ? formatKm(km) : '<span class="text-slate-400">-</span>'}</span>
            ${EDIT_PENCIL_SVG}
          </button>
        </div>
        ${(isManual || (kmPerPlan !== null && kmPerPlan !== undefined)) ? `
          <div class="cell-sub flex items-center justify-end gap-1.5 flex-wrap">
            ${isManual ? '<span class="dist-manual-tag">แก้ไขเอง</span>' : ''}
            ${kmPerPlan !== null && kmPerPlan !== undefined ? `<span>${formatNumber(kmPerPlan, 1)} กม./งาน</span>` : ''}
          </div>
        ` : ''}
      </td>
    `;
  }

  function focusActiveInlineInput() {
    const inp = document.querySelector('.dist-inline-input');
    if (inp) {
      inp.focus();
      inp.select();
    }
  }

  function startInlineEdit(cellInfo) {
    state.editingAgeCell = null;
    state.editingCell = { ...cellInfo };
    renderActiveView();
    focusActiveInlineInput();
  }

  function cancelInlineEdit() {
    if (!state.editingCell) return;
    state.editingCell = null;
    renderActiveView();
  }

  async function commitInlineEdit() {
    const ec = state.editingCell;
    if (!ec || state.isSavingDistance) return;
    const inp = document.querySelector('.dist-inline-input');
    if (!inp) return;

    const raw = inp.value.replace(/,/g, '').trim();
    if (raw === '') {
      if (ec.isManual) {
        await resetInlineEdit();
      } else {
        cancelInlineEdit();
      }
      return;
    }

    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 500000) {
      showToast('กรุณากรอกระยะทางเป็นตัวเลขมากกว่า 0 (ไม่เกิน 500,000 กม.)', 'error');
      inp.focus();
      inp.select();
      return;
    }

    const kmVal = roundKm(parsed);
    const inputs = document.querySelectorAll('.dist-inline-editor input, .dist-inline-editor button');
    inputs.forEach((el) => { el.disabled = true; });

    const ok = await saveDistanceChanges(
      [{
        plate_key: ec.plateKey,
        plate: ec.plate,
        period_key: ec.periodKey,
        distance_km: kmVal,
      }],
      `บันทึกระยะทาง ${ec.plate} (${ec.periodLabel || ec.periodKey}) เป็น ${formatKm(kmVal)} กม. แล้ว`
    );

    if (!ok) {
      inputs.forEach((el) => { el.disabled = false; });
      inp.focus();
    }
  }

  async function resetInlineEdit() {
    const ec = state.editingCell;
    if (!ec || state.isSavingDistance) return;

    const inputs = document.querySelectorAll('.dist-inline-editor input, .dist-inline-editor button');
    inputs.forEach((el) => { el.disabled = true; });

    const ok = await saveDistanceChanges(
      [{
        plate_key: ec.plateKey,
        plate: ec.plate,
        period_key: ec.periodKey,
        distance_km: null,
      }],
      `คืนค่าระยะทางอัตโนมัติของ ${ec.plate} (${ec.periodLabel || ec.periodKey}) แล้ว`
    );

    if (!ok) {
      inputs.forEach((el) => { el.disabled = false; });
    }
  }

  function openDistanceEditorModal(v, monthsList, singlePeriodCtx = null) {
    const isSingleCustom = Boolean(
      singlePeriodCtx && (
        String(singlePeriodCtx.periodKey || '').startsWith('range:') || monthsList.length === 0
      )
    );
    const items = isSingleCustom
      ? [{
          period_key: singlePeriodCtx.periodKey,
          label: singlePeriodCtx.periodLabel,
          liters: v.total_liters || 0,
          amount: v.total_amount || 0,
          distance_km: v.valid_km || 0,
          auto_km: v.auto_km || 0,
          auto_km_liters: v.auto_km_liters || 0,
          auto_km_cost: v.auto_km_cost || 0,
          is_manual_distance: Boolean(v.is_manual_distance),
        }]
      : monthsList.map((m) => ({
          period_key: m.month,
          label: `${formatMonthShort(m.month)} (${m.month})`,
          liters: m.liters || 0,
          amount: m.amount || 0,
          distance_km: m.distance_km || 0,
          auto_km: m.auto_km || 0,
          auto_km_liters: m.auto_km_liters || 0,
          auto_km_cost: m.auto_km_cost || 0,
          is_manual_distance: Boolean(m.is_manual_distance),
        }));

    const sub = [
      v.car_id && v.car_id !== '-' ? `<span class="tag-chip mono">CAR ID ${escapeHtml(v.car_id)}</span>` : '',
      `<span class="tag-chip">สาขา ${escapeHtml(v.branch)}</span>`,
      `<span class="tag-chip">${items.length > 1 ? `แก้ไขรายเดือน (${items.length} เดือน)` : 'กำหนดระยะทางเอง'}</span>`,
    ].join('');

    const rowsHtml = items.map((it, idx) => `
      <div class="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3" data-modal-dist-row="${idx}">
        <div class="min-w-0">
          <div class="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <span>${escapeHtml(it.label)}</span>
            <span class="dist-modal-badge ${it.is_manual_distance ? '' : 'hidden'} dist-manual-tag">แก้ไขเอง</span>
          </div>
          <div class="text-xs text-slate-500 mt-0.5 tabular-nums">
            เติม ${formatBaht(it.amount, 0)} · ${formatNumber(it.liters, 2)} ลิตร · ค่าจากไมล์: <span class="font-medium text-slate-700">${it.auto_km > 0 ? `${formatKm(it.auto_km)} กม.` : 'ไม่มีข้อมูล'}</span>
          </div>
          <div class="text-xs text-slate-600 mt-1 tabular-nums dist-modal-preview" data-preview-idx="${idx}">-</div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <div class="relative">
            <input
              type="text"
              inputmode="decimal"
              class="dist-modal-input w-28 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-right text-sm font-semibold text-slate-900 tabular-nums focus:border-brand-600 focus:ring-2 focus:ring-brand-600/15 outline-none"
              data-idx="${idx}"
              data-period-key="${escapeHtml(it.period_key)}"
              data-was-manual="${it.is_manual_distance ? '1' : '0'}"
              data-auto-km="${it.auto_km}"
              value="${it.distance_km > 0 ? escapeHtml(String(it.distance_km)) : ''}"
              placeholder="กรอก กม."
            >
          </div>
          <button
            type="button"
            class="dist-modal-reset px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-amber-50 hover:border-amber-300 text-xs font-medium text-slate-600 hover:text-amber-700 cursor-pointer whitespace-nowrap"
            data-reset-idx="${idx}"
            title="คืนค่าอัตโนมัติจากเลขไมล์"
          >คืนค่าไมล์</button>
        </div>
      </div>
    `).join('');

    const body = `
      <form id="distModalForm" class="space-y-4">
        <p class="text-xs text-slate-500">กรอกระยะทาง (กม.) ที่ต้องการ ระบบจะคำนวณอัตราสิ้นเปลือง [กม./ลิตร], [บาท/กม.] และ [กม./งาน] ให้อัตโนมัติ หากเว้นว่างหรือกด "คืนค่าไมล์" จะกลับไปใช้ค่าที่คำนวณจากเลขกิโลเมตรเดิม</p>
        <div class="space-y-2.5 max-h-[46vh] overflow-y-auto pr-0.5">${rowsHtml}</div>
        <div class="rounded-xl bg-brand-50/70 border border-brand-600/20 px-4 py-3 flex items-center justify-between gap-3 flex-wrap text-xs">
          <div class="font-semibold text-brand-800">รวมทั้งหมดในช่วงที่เลือก</div>
          <div id="distModalSummary" class="font-bold text-brand-800 tabular-nums">-</div>
        </div>
        <div class="flex items-center justify-end gap-2 pt-1">
          <button type="button" id="distModalCancelBtn" class="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 cursor-pointer">ยกเลิก</button>
          <button type="submit" id="distModalSaveBtn" class="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold shadow-xs cursor-pointer">บันทึกระยะทาง</button>
        </div>
      </form>
    `;

    openModal(`แก้ไขระยะทาง · ทะเบียน ${v.plate}`, sub, body);

    const form = $('distModalForm');
    if (!form) return;

    const updatePreviews = () => {
      let sumKm = 0;
      let sumLit = 0;
      let sumCost = 0;
      let anyManual = false;

      items.forEach((it, idx) => {
        const inp = form.querySelector(`.dist-modal-input[data-idx="${idx}"]`);
        const prevEl = form.querySelector(`.dist-modal-preview[data-preview-idx="${idx}"]`);
        const badgeEl = form.querySelector(`[data-modal-dist-row="${idx}"] .dist-modal-badge`);
        const raw = (inp?.value || '').replace(/,/g, '').trim();
        const dirty = inp?.dataset.manualDirty || '';
        const isManualState = dirty === 'reset'
          ? false
          : dirty === '1'
            ? raw !== ''
            : Boolean(it.is_manual_distance);

        if (badgeEl) badgeEl.classList.toggle('hidden', !isManualState);

        let km = 0;
        let lit = 0;
        let cost = 0;
        if (isManualState) {
          const parsed = Number(raw);
          if (Number.isFinite(parsed) && parsed > 0) {
            km = roundKm(parsed);
            lit = it.liters;
            cost = it.amount;
            anyManual = true;
          }
        } else {
          km = it.auto_km;
          lit = it.auto_km_liters;
          cost = it.auto_km_cost;
        }

        const eff = computeEffMetrics(km, lit, cost, isManualState);
        if (prevEl) {
          if (km > 0 && eff.km_per_liter !== null) {
            prevEl.innerHTML = `ผลลัพธ์: <span class="font-semibold text-brand-700">${formatNumber(eff.km_per_liter, 2)} กม./ลิตร</span> · <span class="font-semibold text-slate-800">${formatNumber(eff.baht_per_km, 2)} ฿/กม.</span>`;
          } else if (km > 0) {
            prevEl.textContent = `ระยะทาง ${formatKm(km)} กม.`;
          } else {
            prevEl.textContent = 'ยังไม่มีข้อมูลระยะทาง';
          }
        }

        if (km > 0) {
          sumKm += km;
          sumLit += lit;
          sumCost += cost;
        }
      });

      const sumEl = $('distModalSummary');
      if (sumEl) {
        const sumEff = computeEffMetrics(sumKm, sumLit, sumCost, anyManual);
        sumEl.textContent = sumKm > 0
          ? `${formatKm(sumKm)} กม.${sumEff.km_per_liter !== null ? ` · ${formatNumber(sumEff.km_per_liter, 2)} กม./ลิตร · ${formatNumber(sumEff.baht_per_km, 2)} ฿/กม.` : ''}`
          : '-';
      }
    };

    form.querySelectorAll('.dist-modal-input').forEach((inp) => {
      inp.addEventListener('input', () => {
        inp.dataset.manualDirty = '1';
        updatePreviews();
      });
    });

    form.querySelectorAll('.dist-modal-reset').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.resetIdx);
        const inp = form.querySelector(`.dist-modal-input[data-idx="${idx}"]`);
        if (!inp) return;
        const autoKm = Number(inp.dataset.autoKm) || 0;
        inp.value = autoKm > 0 ? String(autoKm) : '';
        inp.dataset.manualDirty = 'reset';
        updatePreviews();
      });
    });

    $('distModalCancelBtn')?.addEventListener('click', closeModal);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const changes = [];
      for (let idx = 0; idx < items.length; idx++) {
        const it = items[idx];
        const inp = form.querySelector(`.dist-modal-input[data-idx="${idx}"]`);
        if (!inp) continue;
        const raw = inp.value.replace(/,/g, '').trim();
        const dirty = inp.dataset.manualDirty || '';

        if (dirty === 'reset' || (raw === '' && it.is_manual_distance)) {
          changes.push({
            plate_key: v.plate_key,
            plate: v.plate,
            period_key: it.period_key,
            distance_km: null,
          });
          continue;
        }
        if (dirty !== '1') continue;

        if (raw === '') {
          changes.push({
            plate_key: v.plate_key,
            plate: v.plate,
            period_key: it.period_key,
            distance_km: null,
          });
          continue;
        }

        const parsed = Number(raw);
        if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 500000) {
          showToast(`กรุณากรอกระยะทางเดือน ${it.label} ให้ถูกต้อง (มากกว่า 0 และไม่เกิน 500,000 กม.)`, 'error');
          inp.focus();
          inp.select();
          return;
        }
        changes.push({
          plate_key: v.plate_key,
          plate: v.plate,
          period_key: it.period_key,
          distance_km: roundKm(parsed),
        });
      }

      if (changes.length === 0) {
        closeModal();
        return;
      }

      const saveBtn = $('distModalSaveBtn');
      if (saveBtn) {
        saveBtn.disabled = true;
        saveBtn.textContent = 'กำลังบันทึก...';
      }

      const ok = await saveDistanceChanges(changes, `บันทึกระยะทางทะเบียน ${v.plate} เรียบร้อยแล้ว`);
      if (ok) {
        closeModal();
      } else if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'บันทึกระยะทาง';
      }
    });

    updatePreviews();
    const firstInput = form.querySelector('.dist-modal-input');
    if (firstInput) firstInput.focus();
  }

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
      v.vehicle_age ? `<span class="tag-chip">อายุรถ ${escapeHtml(v.vehicle_age)}</span>` : '',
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
          <div class="detail-label flex items-center justify-between gap-2">
            <span>ระยะทางและอัตราสิ้นเปลือง ${v.is_manual_distance ? '<span class="dist-manual-tag ml-1">แก้ไขเอง</span>' : ''}</span>
            <button type="button" id="detailEditDistBtn" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-brand-600/30 bg-brand-50 hover:bg-brand-100 text-brand-700 text-[11px] font-semibold cursor-pointer">แก้ไขระยะทาง</button>
          </div>
          <div class="detail-val">${v.valid_km > 0 ? `${formatKm(v.valid_km)} กม.` : '-'}${v.km_per_plan !== null && v.km_per_plan !== undefined ? ` <span class="text-xs font-normal text-slate-500">(${formatNumber(v.km_per_plan, 2)} กม./งานเสร็จ)</span>` : ''} · ${v.km_per_liter ? `${formatNumber(v.km_per_liter, 2)} กม./ลิตร (${formatNumber(v.baht_per_km, 2)} ฿/กม.)` : 'ข้อมูลเลขไมล์ไม่เพียงพอ'}</div>
          ${v.is_manual_distance ? `<div class="text-xs text-slate-500 mt-0.5">ค่าจากเลขไมล์เดิม: ${v.auto_km > 0 ? `${formatKm(v.auto_km)} กม.` : 'ไม่มีข้อมูล'}</div>` : ''}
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
    $('detailEditDistBtn')?.addEventListener('click', () => {
      const ctx = resolveSummaryEditContext(v);
      if (!ctx) return;
      openDistanceEditorModal(v, ctx.months || [], ctx.mode === 'inline' ? ctx : null);
    });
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
      tbody.innerHTML = '<tr><td colspan="12" class="empty-state">ไม่พบข้อมูลรถที่ตรงกับเงื่อนไข</td></tr>';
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

      const editCtx = resolveSummaryEditContext(v);
      const distCellHtml = renderDistanceCellHtml({
        view: 'summary',
        plateKey: v.plate_key,
        plate: v.plate,
        periodKey: editCtx?.mode === 'inline' ? editCtx.periodKey : '',
        periodLabel: editCtx?.mode === 'inline' ? editCtx.periodLabel : '',
        km: v.valid_km,
        autoKm: v.auto_km || 0,
        isManual: Boolean(v.is_manual_distance),
        kmPerPlan: v.km_per_plan,
      });

      const ageCellHtml = renderAgeCellHtml({
        view: 'summary',
        plateKey: v.plate_key,
        plate: v.plate,
        age: v.vehicle_age || '',
      });

      return `
        <tr data-idx="${idx}">
          <td class="mono text-slate-600 font-medium">${escapeHtml(v.car_id || '-')}</td>
          <td>
            <div class="cell-primary">${escapeHtml(v.plate)} <span class="tag-chip ml-1">${escapeHtml(v.branch)}</span></div>
          </td>
          ${ageCellHtml}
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
          ${distCellHtml}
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
        <td colspan="4" class="text-right">รวมทั้งหมด</td>
        <td class="text-right">
          <div>${formatNumber(sumPlans)}</div>
          <div class="text-[11px] font-normal text-slate-500">เสร็จ ${formatNumber(sumCompletedPlans)}</div>
        </td>
        <td class="text-right">${formatNumber(sumAmount, 0)}</td>
        <td class="text-right">${formatNumber(sumLiters, 2)}</td>
        <td class="text-right">
          <div>${sumKm > 0 ? formatKm(sumKm) : '-'}</div>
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
      tbody.innerHTML = '<tr><td colspan="13" class="empty-state">ไม่พบข้อมูลรายเดือนที่ตรงกับเงื่อนไข (ลองเลือกช่วงเวลา 3 เดือน, 6 เดือน หรือ ปีนี้)</td></tr>';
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
      const monthlyDistCellHtml = renderDistanceCellHtml({
        view: 'monthly',
        plateKey: r.plate_key,
        plate: r.plate,
        periodKey: r.month,
        periodLabel: formatMonthShort(r.month),
        km: r.distance_km,
        autoKm: r.auto_km || 0,
        isManual: Boolean(r.is_manual_distance),
        kmPerPlan: r.km_per_plan,
      });

      const monthlyAgeCellHtml = renderAgeCellHtml({
        view: 'monthly',
        plateKey: r.plate_key,
        plate: r.plate,
        monthKey: r.month,
        age: r.vehicle_age || '',
      });

      return `
        <tr>
          <td class="mono text-slate-600 font-medium">${escapeHtml(r.car_id || '-')}</td>
          <td>
            <div class="cell-primary">${escapeHtml(r.plate)}</div>
          </td>
          ${monthlyAgeCellHtml}
          <td class="mono font-semibold text-slate-700">${escapeHtml(r.month)}</td>
          <td class="text-right tabular-nums">${r.monthly_limit > 0 ? formatNumber(r.monthly_limit, 0) : '-'}</td>
          <td class="text-right tabular-nums">
            <div class="font-medium">${formatNumber(r.plans)}</div>
            <div class="cell-sub">เสร็จ ${formatNumber(r.completed_plans || 0)}</div>
          </td>
          <td class="text-right tabular-nums font-semibold text-slate-900">${formatNumber(r.amount, 0)}</td>
          <td class="text-right tabular-nums">${formatNumber(r.liters, 2)}</td>
          ${monthlyDistCellHtml}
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
        <td colspan="5" class="text-right">รวมทั้งหมด</td>
        <td class="text-right">
          <div>${formatNumber(sumPlans)}</div>
          <div class="text-[11px] font-normal text-slate-500">เสร็จ ${formatNumber(sumCompletedPlans)}</div>
        </td>
        <td class="text-right">${formatNumber(sumAmount, 0)}</td>
        <td class="text-right">${formatNumber(sumLiters, 2)}</td>
        <td class="text-right">
          <div>${sumKm > 0 ? formatKm(sumKm) : '-'}</div>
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
          <th class="text-center pt-0.5 text-slate-800">
            <div>${escapeHtml(c.plate)}</div>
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

  function downloadBlobFile(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function gradeLabelThai(grade) {
    if (grade === 'excellent') return 'ดีมาก';
    if (grade === 'good') return 'ดี';
    if (grade === 'fair') return 'พอใช้';
    if (grade === 'poor') return 'ปรับปรุง';
    return '-';
  }

  function excelHeatStyle(grade) {
    if (grade === 'excellent') return 'background:#22c55e;color:#ffffff;font-weight:bold;text-align:center;';
    if (grade === 'good') return 'background:#84cc16;color:#1a2e05;font-weight:bold;text-align:center;';
    if (grade === 'fair') return 'background:#f59e0b;color:#ffffff;font-weight:bold;text-align:center;';
    if (grade === 'poor') return 'background:#dc2626;color:#ffffff;font-weight:bold;text-align:center;';
    return 'background:#f8fafc;color:#94a3b8;text-align:center;';
  }

  function computeSummaryTotals(rows) {
    let sumPlans = 0;
    let sumCompletedPlans = 0;
    let sumAmount = 0;
    let sumLiters = 0;
    let sumKm = 0;
    let wKm = 0;
    let wLiters = 0;
    let wCost = 0;

    rows.forEach((v) => {
      const plans = Number(v.plans) || 0;
      const completed = Number(v.completed_plans) || 0;
      const amt = Number(v.total_amount ?? v.amount) || 0;
      const lit = Number(v.total_liters ?? v.liters) || 0;
      const km = Number(v.valid_km ?? v.distance_km) || 0;
      sumPlans += plans;
      sumCompletedPlans += completed;
      sumAmount += amt;
      sumLiters += lit;
      sumKm += km;
      if (v.km_per_liter && km > 0) {
        wKm += km;
        wLiters += (v.valid_km_liters > 0 ? v.valid_km_liters : km / v.km_per_liter);
        wCost += (v.valid_km_cost > 0 ? v.valid_km_cost : km * v.baht_per_km);
      }
    });

    const totalAvgPrice = sumLiters > 0 ? sumAmount / sumLiters : 0;
    const totalCostPerJob = sumCompletedPlans > 0 ? sumAmount / sumCompletedPlans : null;
    const totalKmPerJob = sumKm > 0 && sumCompletedPlans > 0 ? sumKm / sumCompletedPlans : null;
    const totalKml = wLiters > 0 ? wKm / wLiters : null;
    const totalBpk = wKm > 0 ? wCost / wKm : null;

    return {
      sumPlans, sumCompletedPlans, sumAmount, sumLiters, sumKm,
      totalAvgPrice, totalCostPerJob, totalKmPerJob, totalKml, totalBpk,
    };
  }

  function exportExcel() {
    if (!state.data) return;
    const meta = state.data.meta || {};
    const dateSlug = `${meta.start_date || 'all'}_${meta.end_date || 'all'}`;
    const periodText = meta.start_date && meta.end_date
      ? `${meta.range_label || ''} (${formatThaiDate(meta.start_date)} – ${formatThaiDate(meta.end_date)})`
      : (meta.range_label || '');

    let reportTitle = '';
    let tableHtml = '';
    let filename = '';
    let includeLegend = false;

    const thStyle = 'background:#0d6b57;color:#ffffff;font-weight:bold;padding:8px 10px;border:1px solid #cbd5e1;white-space:nowrap;';
    const tdBase = 'padding:6px 10px;border:1px solid #e2e8f0;vertical-align:middle;';
    const tdNum0 = `${tdBase}text-align:right;mso-number-format:"#,##0";`;
    const tdNum2 = `${tdBase}text-align:right;mso-number-format:"#,##0.00";`;
    const tdText = `${tdBase}mso-number-format:"\\@";`;
    const tfBase = 'background:#f1f5f9;font-weight:bold;padding:8px 10px;border:1px solid #94a3b8;';

    if (state.view === 'pivot') {
      const pivot = state.data.pivots?.[state.pivotMode];
      if (!pivot || !pivot.rows?.length) {
        showToast('ไม่มีข้อมูล Pivot สำหรับส่งออก', 'error');
        return;
      }
      const cols = pivot.columns || [];
      const labelHeading = state.pivotMode === 'by_province' ? 'โซนจังหวัดที่เติมน้ำมัน' : 'สาขาแผนงาน (ser_plans)';
      reportTitle = `รายงาน Pivot: ${labelHeading} × รถยนต์`;
      filename = `fuel_pivot_${state.pivotMode}_${dateSlug}.xls`;

      tableHtml = `
        <table>
          <thead>
            <tr>
              <th rowspan="2" style="${thStyle}text-align:left;">${escapeHtml(labelHeading)}</th>
              ${cols.map((c) => `<th style="background:#334155;color:#e2e8f0;font-weight:bold;padding:5px 8px;border:1px solid #cbd5e1;text-align:center;mso-number-format:'\\@';">${escapeHtml(c.car_id || '-')}</th>`).join('')}
              <th rowspan="2" style="${thStyle}text-align:right;">รวมทั้งหมด</th>
            </tr>
            <tr>
              ${cols.map((c) => `<th style="${thStyle}text-align:center;">${escapeHtml(c.plate)}</th>`).join('')}
            </tr>
          </thead>
          <tbody>
            ${pivot.rows.map((r) => `
              <tr>
                <td style="${tdText}font-weight:bold;">${escapeHtml(r.label)}</td>
                ${cols.map((c) => {
                  const val = r.cells[c.plate_key] || 0;
                  return `<td style="${tdBase}text-align:center;${val > 0 ? 'mso-number-format:"#,##0";' : 'color:#94a3b8;'}">${val > 0 ? val : '-'}</td>`;
                }).join('')}
                <td style="${tdNum0}font-weight:bold;">${r.total}</td>
              </tr>
            `).join('')}
          </tbody>
          <tfoot>
            <tr>
              <td style="${tfBase}">รวมทั้งหมด</td>
              ${cols.map((c) => `<td style="${tfBase}text-align:center;mso-number-format:'#,##0';">${pivot.col_totals[c.plate_key] || 0}</td>`).join('')}
              <td style="${tfBase}text-align:right;color:#0d6b57;mso-number-format:'#,##0';">${pivot.grand_total}</td>
            </tr>
          </tfoot>
        </table>
      `;
    } else if (state.view === 'monthly') {
      const rows = state.filteredMonthly;
      if (!rows.length) {
        showToast('ไม่มีข้อมูลรายเดือนสำหรับส่งออก', 'error');
        return;
      }
      reportTitle = 'รายงานสรุปการใช้น้ำมัน & อัตราสิ้นเปลืองรายเดือน (รายคัน)';
      filename = `fuel_monthly_${dateSlug}.xls`;
      includeLegend = true;
      const tot = computeSummaryTotals(rows);

      tableHtml = `
        <table>
          <thead>
            <tr>
              <th style="${thStyle}">CAR ID</th>
              <th style="${thStyle}">ทะเบียนรถยนต์</th>
              <th style="${thStyle}">สาขา</th>
              <th style="${thStyle}">อายุรถ</th>
              <th style="${thStyle}">ประจำเดือน</th>
              <th style="${thStyle}text-align:right;">วงเงินบัตร/เดือน</th>
              <th style="${thStyle}text-align:right;">จำนวนงาน</th>
              <th style="${thStyle}text-align:right;">งานที่เสร็จ</th>
              <th style="${thStyle}text-align:right;">ค่าน้ำมัน/เดือน (฿)</th>
              <th style="${thStyle}text-align:right;">จำนวนลิตร</th>
              <th style="${thStyle}text-align:right;">ระยะทาง (กม.)</th>
              <th style="${thStyle}text-align:right;">กม./งาน</th>
              <th style="${thStyle}text-align:right;">เฉลี่ย/ลิตร</th>
              <th style="${thStyle}text-align:right;">ค่าเฉลี่ย/JOB</th>
              <th style="${thStyle}text-align:center;">กม./ลิตร</th>
              <th style="${thStyle}text-align:center;">บาท/กม.</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((r) => `
              <tr>
                <td style="${tdText}text-align:center;">${escapeHtml(r.car_id || '-')}</td>
                <td style="${tdText}font-weight:bold;">${escapeHtml(r.plate)}</td>
                <td style="${tdText}text-align:center;">${escapeHtml(r.branch || '-')}</td>
                <td style="${tdText}text-align:center;">${escapeHtml(r.vehicle_age || '-')}</td>
                <td style="${tdText}text-align:center;">${escapeHtml(r.month)}</td>
                <td style="${tdNum0}">${r.monthly_limit > 0 ? r.monthly_limit : ''}</td>
                <td style="${tdNum0}">${r.plans}</td>
                <td style="${tdNum0}">${r.completed_plans || 0}</td>
                <td style="${tdNum2}font-weight:bold;">${r.amount}</td>
                <td style="${tdNum2}">${r.liters}</td>
                <td style="${tdNum0}">${r.distance_km > 0 ? r.distance_km : ''}</td>
                <td style="${tdNum2}">${r.km_per_plan ?? ''}</td>
                <td style="${tdNum2}">${r.avg_price}</td>
                <td style="${tdNum2}color:#e11d48;font-weight:bold;">${r.cost_per_plan ?? ''}</td>
                <td style="${tdBase}${excelHeatStyle(r.kml_grade)}mso-number-format:'#,##0.00';">${r.km_per_liter ?? '-'}</td>
                <td style="${tdBase}${excelHeatStyle(r.bpk_grade)}mso-number-format:'#,##0.00';">${r.baht_per_km ?? '-'}</td>
              </tr>
            `).join('')}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="6" style="${tfBase}text-align:right;">รวมทั้งหมด (${formatNumber(rows.length)} แถว)</td>
              <td style="${tfBase}text-align:right;mso-number-format:'#,##0';">${tot.sumPlans}</td>
              <td style="${tfBase}text-align:right;mso-number-format:'#,##0';">${tot.sumCompletedPlans}</td>
              <td style="${tfBase}text-align:right;mso-number-format:'#,##0.00';">${tot.sumAmount.toFixed(2)}</td>
              <td style="${tfBase}text-align:right;mso-number-format:'#,##0.00';">${tot.sumLiters.toFixed(2)}</td>
              <td style="${tfBase}text-align:right;mso-number-format:'#,##0';">${tot.sumKm > 0 ? roundKm(tot.sumKm) : ''}</td>
              <td style="${tfBase}text-align:right;mso-number-format:'#,##0.00';">${tot.totalKmPerJob !== null ? tot.totalKmPerJob.toFixed(2) : ''}</td>
              <td style="${tfBase}text-align:right;mso-number-format:'#,##0.00';">${tot.totalAvgPrice.toFixed(2)}</td>
              <td style="${tfBase}text-align:right;color:#e11d48;mso-number-format:'#,##0.00';">${tot.totalCostPerJob !== null ? tot.totalCostPerJob.toFixed(2) : ''}</td>
              <td style="${tfBase}text-align:center;mso-number-format:'#,##0.00';">${tot.totalKml !== null ? tot.totalKml.toFixed(2) : '-'}</td>
              <td style="${tfBase}text-align:center;mso-number-format:'#,##0.00';">${tot.totalBpk !== null ? tot.totalBpk.toFixed(2) : '-'}</td>
            </tr>
          </tfoot>
        </table>
      `;
    } else {
      const rows = state.filteredVehicles;
      if (!rows.length) {
        showToast('ไม่มีข้อมูลสรุปรายคันสำหรับส่งออก', 'error');
        return;
      }
      reportTitle = 'รายงานสรุปการใช้น้ำมัน & อัตราสิ้นเปลืองรายคัน (Heatmap)';
      filename = `fuel_vehicles_report_${dateSlug}.xls`;
      includeLegend = true;
      const tot = computeSummaryTotals(rows);

      tableHtml = `
        <table>
          <thead>
            <tr>
              <th style="${thStyle}">CAR ID</th>
              <th style="${thStyle}">ทะเบียนรถยนต์</th>
              <th style="${thStyle}">สาขา</th>
              <th style="${thStyle}">อายุรถ</th>
              <th style="${thStyle}text-align:right;">วงเงินบัตร/เดือน</th>
              <th style="${thStyle}text-align:right;">% วงเงิน</th>
              <th style="${thStyle}text-align:right;">จำนวนงาน</th>
              <th style="${thStyle}text-align:right;">งานที่เสร็จ</th>
              <th style="${thStyle}text-align:right;">ค่าน้ำมันที่เติม (฿)</th>
              <th style="${thStyle}text-align:right;">จำนวนลิตร</th>
              <th style="${thStyle}text-align:right;">ระยะทาง (กม.)</th>
              <th style="${thStyle}text-align:right;">กม./งาน</th>
              <th style="${thStyle}text-align:right;">เฉลี่ย/ลิตร</th>
              <th style="${thStyle}text-align:right;">ค่าเฉลี่ย/JOB</th>
              <th style="${thStyle}text-align:center;">กม./ลิตร</th>
              <th style="${thStyle}text-align:center;">บาท/กม.</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((v) => `
              <tr>
                <td style="${tdText}text-align:center;">${escapeHtml(v.car_id || '-')}</td>
                <td style="${tdText}font-weight:bold;">${escapeHtml(v.plate)}</td>
                <td style="${tdText}text-align:center;">${escapeHtml(v.branch || '-')}</td>
                <td style="${tdText}text-align:center;">${escapeHtml(v.vehicle_age || '-')}</td>
                <td style="${tdNum0}">${v.monthly_limit > 0 ? v.monthly_limit : ''}</td>
                <td style="${tdNum2}">${v.limit_pct !== null && v.limit_pct !== undefined ? v.limit_pct : ''}</td>
                <td style="${tdNum0}">${v.plans}</td>
                <td style="${tdNum0}">${v.completed_plans || 0}</td>
                <td style="${tdNum2}font-weight:bold;">${v.total_amount}</td>
                <td style="${tdNum2}">${v.total_liters}</td>
                <td style="${tdNum0}">${v.valid_km > 0 ? v.valid_km : ''}</td>
                <td style="${tdNum2}">${v.km_per_plan ?? ''}</td>
                <td style="${tdNum2}">${v.avg_price}</td>
                <td style="${tdNum2}color:#e11d48;font-weight:bold;">${v.cost_per_plan ?? ''}</td>
                <td style="${tdBase}${excelHeatStyle(v.kml_grade)}mso-number-format:'#,##0.00';">${v.km_per_liter ?? '-'}</td>
                <td style="${tdBase}${excelHeatStyle(v.bpk_grade)}mso-number-format:'#,##0.00';">${v.baht_per_km ?? '-'}</td>
              </tr>
            `).join('')}
          </tbody>
          <tfoot>
            <tr>
              <td colspan="6" style="${tfBase}text-align:right;">รวมทั้งหมด (${formatNumber(rows.length)} คัน)</td>
              <td style="${tfBase}text-align:right;mso-number-format:'#,##0';">${tot.sumPlans}</td>
              <td style="${tfBase}text-align:right;mso-number-format:'#,##0';">${tot.sumCompletedPlans}</td>
              <td style="${tfBase}text-align:right;mso-number-format:'#,##0.00';">${tot.sumAmount.toFixed(2)}</td>
              <td style="${tfBase}text-align:right;mso-number-format:'#,##0.00';">${tot.sumLiters.toFixed(2)}</td>
              <td style="${tfBase}text-align:right;mso-number-format:'#,##0';">${tot.sumKm > 0 ? roundKm(tot.sumKm) : ''}</td>
              <td style="${tfBase}text-align:right;mso-number-format:'#,##0.00';">${tot.totalKmPerJob !== null ? tot.totalKmPerJob.toFixed(2) : ''}</td>
              <td style="${tfBase}text-align:right;mso-number-format:'#,##0.00';">${tot.totalAvgPrice.toFixed(2)}</td>
              <td style="${tfBase}text-align:right;color:#e11d48;mso-number-format:'#,##0.00';">${tot.totalCostPerJob !== null ? tot.totalCostPerJob.toFixed(2) : ''}</td>
              <td style="${tfBase}text-align:center;mso-number-format:'#,##0.00';">${tot.totalKml !== null ? tot.totalKml.toFixed(2) : '-'}</td>
              <td style="${tfBase}text-align:center;mso-number-format:'#,##0.00';">${tot.totalBpk !== null ? tot.totalBpk.toFixed(2) : '-'}</td>
            </tr>
          </tfoot>
        </table>
      `;
    }

    const legendHtml = includeLegend ? `
      <br>
      <table>
        <tr>
          <td colspan="4" style="font-weight:bold;padding:6px 8px;background:#f8fafc;border:1px solid #cbd5e1;">เกณฑ์ระดับอัตราสิ้นเปลืองน้ำมัน (Bug Solutions)</td>
        </tr>
        <tr>
          <td style="background:#22c55e;color:#ffffff;font-weight:bold;padding:5px 10px;border:1px solid #cbd5e1;">ดีมาก: &gt; 13.0 กม./ลิตร | &lt; 2.60 ฿/กม.</td>
          <td style="background:#84cc16;color:#1a2e05;font-weight:bold;padding:5px 10px;border:1px solid #cbd5e1;">ดี: 11.0 – 12.9 กม./ลิตร | 2.60 – 3.10 ฿/กม.</td>
          <td style="background:#f59e0b;color:#ffffff;font-weight:bold;padding:5px 10px;border:1px solid #cbd5e1;">พอใช้: 9.0 – 10.9 กม./ลิตร | 3.11 – 3.80 ฿/กม.</td>
          <td style="background:#dc2626;color:#ffffff;font-weight:bold;padding:5px 10px;border:1px solid #cbd5e1;">ปรับปรุง: &lt; 9.0 กม./ลิตร | &gt; 3.80 ฿/กม.</td>
        </tr>
      </table>
    ` : '';

    const docHtml = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: "Tahoma", "IBM Plex Sans Thai", sans-serif; font-size: 11pt; }
          table { border-collapse: collapse; }
        </style>
      </head>
      <body>
        <div style="font-size:14pt;font-weight:bold;color:#0f172a;margin-bottom:4px;">${escapeHtml(reportTitle)}</div>
        <div style="font-size:10pt;color:#475569;margin-bottom:10px;">ช่วงข้อมูล: ${escapeHtml(periodText)} · ส่งออกเมื่อ ${escapeHtml(new Date().toLocaleString('th-TH'))}</div>
        ${tableHtml}
        ${legendHtml}
      </body>
      </html>
    `;

    const blob = new Blob(['\uFEFF' + docHtml], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    downloadBlobFile(blob, filename);
    showToast(`ส่งออกไฟล์ Excel (${filename}) เรียบร้อยแล้ว`, 'success');
  }

  function exportCsv() {
    if (!state.data) return;
    const meta = state.data.meta || {};
    const dateSlug = `${meta.start_date || 'all'}_${meta.end_date || 'all'}`;
    const q = (x) => `"${String(x ?? '').replace(/"/g, '""')}"`;
    const lines = [];
    let filename = '';

    if (state.view === 'pivot') {
      const pivot = state.data.pivots?.[state.pivotMode];
      if (!pivot || !pivot.rows?.length) {
        showToast('ไม่มีข้อมูล Pivot สำหรับส่งออก', 'error');
        return;
      }
      const cols = pivot.columns || [];
      const labelHeading = state.pivotMode === 'by_province' ? 'โซนจังหวัดที่เติมน้ำมัน' : 'สาขาแผนงาน (ser_plans)';
      lines.push([labelHeading, ...cols.map((c) => `${c.car_id && c.car_id !== '-' ? `[${c.car_id}] ` : ''}${c.plate}`), 'รวมทั้งหมด'].map(q).join(','));
      pivot.rows.forEach((r) => {
        lines.push([r.label, ...cols.map((c) => r.cells[c.plate_key] || 0), r.total].map(q).join(','));
      });
      lines.push(['รวมทั้งหมด', ...cols.map((c) => pivot.col_totals[c.plate_key] || 0), pivot.grand_total].map(q).join(','));
      filename = `fuel_pivot_${state.pivotMode}_${dateSlug}.csv`;
    } else if (state.view === 'monthly') {
      if (!state.filteredMonthly.length) {
        showToast('ไม่มีข้อมูลรายเดือนสำหรับส่งออก', 'error');
        return;
      }
      const tot = computeSummaryTotals(state.filteredMonthly);
      lines.push(['CAR ID', 'ทะเบียนรถยนต์', 'สาขา', 'อายุรถ', 'ประจำเดือน', 'วงเงินบัตร/เดือน', 'จำนวนงาน/เดือน', 'งานที่เสร็จ/เดือน', 'ค่าน้ำมัน/เดือน', 'จำนวนลิตร/เดือน', 'ระยะทาง/เดือน', 'กม./งาน', 'เฉลี่ย/ลิตร', 'ค่าเฉลี่ย/JOB (งานเสร็จ)', 'กม./ลิตร', 'เกรด กม./ลิตร', 'บาท/กม.', 'เกรด บาท/กม.'].map(q).join(','));
      state.filteredMonthly.forEach((r) => {
        lines.push([
          r.car_id, r.plate, r.branch || '-', r.vehicle_age || '', r.month, r.monthly_limit, r.plans, r.completed_plans || 0, r.amount,
          r.liters, r.distance_km, r.km_per_plan ?? '', r.avg_price, r.cost_per_plan ?? '',
          r.km_per_liter ?? '', gradeLabelThai(r.kml_grade), r.baht_per_km ?? '', gradeLabelThai(r.bpk_grade),
        ].map(q).join(','));
      });
      lines.push([
        '', 'รวมทั้งหมด', '', '', '', '', tot.sumPlans, tot.sumCompletedPlans, tot.sumAmount.toFixed(2),
        tot.sumLiters.toFixed(2), tot.sumKm > 0 ? roundKm(tot.sumKm) : '', tot.totalKmPerJob !== null ? tot.totalKmPerJob.toFixed(2) : '',
        tot.totalAvgPrice.toFixed(2), tot.totalCostPerJob !== null ? tot.totalCostPerJob.toFixed(2) : '',
        tot.totalKml !== null ? tot.totalKml.toFixed(2) : '', '', tot.totalBpk !== null ? tot.totalBpk.toFixed(2) : '', '',
      ].map(q).join(','));
      filename = `fuel_monthly_${dateSlug}.csv`;
    } else {
      if (!state.filteredVehicles.length) {
        showToast('ไม่มีข้อมูลสรุปรายคันสำหรับส่งออก', 'error');
        return;
      }
      const tot = computeSummaryTotals(state.filteredVehicles);
      lines.push(['CAR ID', 'ทะเบียนรถ', 'สาขา', 'อายุรถ', 'วงเงินบัตร/เดือน', '% วงเงิน', 'จำนวนงาน', 'งานที่เสร็จ', 'ค่าน้ำมันรวม', 'จำนวนลิตร', 'ระยะทาง(กม.)', 'กม./งาน', 'เฉลี่ย/ลิตร', 'ค่าเฉลี่ย/JOB (งานเสร็จ)', 'กม./ลิตร', 'เกรด กม./ลิตร', 'บาท/กม.', 'เกรด บาท/กม.'].map(q).join(','));
      state.filteredVehicles.forEach((v) => {
        lines.push([
          v.car_id, v.plate, v.branch, v.vehicle_age || '', v.monthly_limit, v.limit_pct ?? '', v.plans, v.completed_plans || 0,
          v.total_amount, v.total_liters, v.valid_km, v.km_per_plan ?? '', v.avg_price,
          v.cost_per_plan ?? '', v.km_per_liter ?? '', gradeLabelThai(v.kml_grade), v.baht_per_km ?? '', gradeLabelThai(v.bpk_grade),
        ].map(q).join(','));
      });
      lines.push([
        '', 'รวมทั้งหมด', '', '', '', '', tot.sumPlans, tot.sumCompletedPlans, tot.sumAmount.toFixed(2),
        tot.sumLiters.toFixed(2), tot.sumKm > 0 ? roundKm(tot.sumKm) : '', tot.totalKmPerJob !== null ? tot.totalKmPerJob.toFixed(2) : '',
        tot.totalAvgPrice.toFixed(2), tot.totalCostPerJob !== null ? tot.totalCostPerJob.toFixed(2) : '',
        tot.totalKml !== null ? tot.totalKml.toFixed(2) : '', '', tot.totalBpk !== null ? tot.totalBpk.toFixed(2) : '', '',
      ].map(q).join(','));
      filename = `fuel_vehicles_${dateSlug}.csv`;
    }

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    downloadBlobFile(blob, filename);
    showToast(`ส่งออกไฟล์ CSV (${filename}) เรียบร้อยแล้ว`, 'success');
  }

  function printReport() {
    if (!state.data) return;
    if (state.editingCell || state.editingAgeCell) {
      state.editingCell = null;
      state.editingAgeCell = null;
      renderActiveView();
    }
    const meta = state.data.meta || {};
    const viewLabels = {
      summary: 'สรุปรายคัน (Heatmap)',
      monthly: 'สรุปรายเดือน (รายคัน)',
      pivot: state.pivotMode === 'by_province' ? 'Pivot จังหวัดที่เติมน้ำมัน × รถ' : 'Pivot สาขาแผนงาน × รถ',
    };
    const periodText = meta.start_date && meta.end_date
      ? `${meta.range_label || ''} (${formatThaiDate(meta.start_date)} – ${formatThaiDate(meta.end_date)})`
      : (meta.range_label || '');
    const printMetaEl = $('vehPrintMeta');
    if (printMetaEl) {
      printMetaEl.textContent = `มุมมอง: ${viewLabels[state.view] || ''} · ช่วงข้อมูล: ${periodText} · พิมพ์เมื่อ ${new Date().toLocaleString('th-TH')}`;
    }
    window.print();
  }

  async function loadPage(options) {
    const data = await fetchFuelData(options);
    if (!data) return;
    (data.vehicles || []).forEach((v) => {
      if (v._searchText === undefined) {
        v._searchText = `${v.car_id} ${v.plate} ${v.driver} ${v.branch} ${v.card_no}`.toLowerCase();
      }
    });
    state.editingCell = null;
    state.editingAgeCell = null;
    state.data = data;

    // กรณีรันบนเซิร์ฟเวอร์แบบ read-only (เช่น Vercel ที่ยังไม่ได้สร้างตาราง DB) ให้นำค่าที่เก็บใน localStorage มาประยุกต์ใช้ด้วย
    if (data.meta?.distance_storage === 'ephemeral') {
      const localMap = readLocalOverrides();
      const localList = Object.values(localMap);
      if (localList.length > 0) {
        applyOverrideChangesToLocalData(localList, data);
      }
    }
    if (data.meta?.vehicle_meta_storage === 'ephemeral') {
      const localAges = readLocalAges();
      Object.values(localAges).forEach((item) => {
        if (item && item.plate_key) {
          applyVehicleAgeToLocalData(item.plate_key, item.vehicle_age || '', item.vehicle_age_sort ?? null, data);
        }
      });
    }

    renderKpis(data);
    populateDropdowns(data);
    renderLimitCompareChart(data);
    renderScatterChart(data);
    renderVehicleTrendLineChart(data);
    renderActiveView();
  }

  function handleDistanceTableClick(e, view) {
    const ageActionBtn = e.target.closest('[data-age-action]');
    if (ageActionBtn) {
      e.stopPropagation();
      const act = ageActionBtn.dataset.ageAction;
      if (act === 'save') commitAgeInlineEdit();
      else if (act === 'clear') clearAgeInlineEdit();
      else if (act === 'cancel') cancelAgeInlineEdit();
      return true;
    }

    const ageEditBtn = e.target.closest('[data-age-edit]');
    if (ageEditBtn) {
      e.stopPropagation();
      const pk = ageEditBtn.dataset.plateKey;
      const monthKey = ageEditBtn.dataset.monthKey || '';
      const v = (state.data?.vehicles || []).find((item) => item.plate_key === pk)
        || (state.data?.vehicle_monthly || []).find((item) => item.plate_key === pk);
      if (!v) return true;
      startAgeInlineEdit({
        view,
        plateKey: v.plate_key,
        plate: v.plate,
        monthKey,
        currentAge: v.vehicle_age || '',
      });
      return true;
    }

    const actionBtn = e.target.closest('[data-dist-action]');
    if (actionBtn) {
      e.stopPropagation();
      const act = actionBtn.dataset.distAction;
      if (act === 'save') commitInlineEdit();
      else if (act === 'reset') resetInlineEdit();
      else if (act === 'cancel') cancelInlineEdit();
      return true;
    }

    if (e.target.closest('.dist-inline-editor')) {
      e.stopPropagation();
      return true;
    }

    const editBtn = e.target.closest('[data-dist-edit]');
    if (editBtn) {
      e.stopPropagation();
      const pk = editBtn.dataset.plateKey;
      if (view === 'summary') {
        const v = (state.data?.vehicles || []).find((item) => item.plate_key === pk);
        if (!v) return true;
        const ctx = resolveSummaryEditContext(v);
        if (!ctx) return true;
        if (ctx.mode === 'modal_monthly') {
          state.editingCell = null;
          renderActiveView();
          openDistanceEditorModal(v, ctx.months);
        } else {
          startInlineEdit({
            view: 'summary',
            plateKey: v.plate_key,
            plate: v.plate,
            periodKey: ctx.periodKey,
            periodLabel: ctx.periodLabel,
            isManual: Boolean(v.is_manual_distance),
            autoKm: v.auto_km || 0,
          });
        }
      } else if (view === 'monthly') {
        const periodKey = editBtn.dataset.periodKey;
        const r = (state.data?.vehicle_monthly || []).find((item) => item.plate_key === pk && item.month === periodKey);
        if (!r) return true;
        startInlineEdit({
          view: 'monthly',
          plateKey: r.plate_key,
          plate: r.plate,
          periodKey: r.month,
          periodLabel: formatMonthShort(r.month),
          isManual: Boolean(r.is_manual_distance),
          autoKm: r.auto_km || 0,
        });
      }
      return true;
    }

    if (e.target.closest('.dist-edit-cell')) {
      e.stopPropagation();
      return true;
    }
    return false;
  }

  function handleDistanceTableKeydown(e) {
    if (e.target.classList?.contains('age-inline-input')) {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        commitAgeInlineEdit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cancelAgeInlineEdit();
      }
      return;
    }
    if (!e.target.classList?.contains('dist-inline-input')) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      commitInlineEdit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancelInlineEdit();
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('vehiclesTableBody')?.addEventListener('click', (e) => {
      if (handleDistanceTableClick(e, 'summary')) return;
      const tr = e.target.closest('tr[data-idx]');
      if (!tr) return;
      const v = state.filteredVehicles[Number(tr.dataset.idx)];
      if (v) openVehicleDetail(v);
    });
    $('vehiclesTableBody')?.addEventListener('keydown', handleDistanceTableKeydown);

    $('monthlyTableBody')?.addEventListener('click', (e) => {
      handleDistanceTableClick(e, 'monthly');
    });
    $('monthlyTableBody')?.addEventListener('keydown', handleDistanceTableKeydown);

    const params = new URLSearchParams(window.location.search);
    const initFilter = params.get('filter');
    if (initFilter && ['over_limit', 'exceeded', 'poor_eff', 'no_plan'].includes(initFilter)) {
      state.limitFilter = initFilter;
      $('vehLimitFilter').value = initFilter;
    }

    document.querySelectorAll('.veh-view-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.view = btn.dataset.view;
        state.editingCell = null;
        state.editingAgeCell = null;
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
    $('exportVehExcelBtn')?.addEventListener('click', exportExcel);
    $('exportVehCsvBtn')?.addEventListener('click', exportCsv);
    $('printVehReportBtn')?.addEventListener('click', printReport);

    initShell(loadPage);
  });
})();
