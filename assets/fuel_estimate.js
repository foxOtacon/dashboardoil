(() => {
  'use strict';

  const {
    $, escapeHtml, formatNumber, debounce,
    clearFuelCache, fetchFuelData, initShell, compareNullable,
  } = window.FuelApp;

  const LOCAL_STD_KML_KEY = 'fuel_std_kml_v1';

  const state = {
    vehicles: [],
    stdKmlMap: {}, // plate_key -> number
    storageMode: '',
    search: '',
    branch: '',
    statusFilter: '',
    sortBy: 'valid_km_desc',
    chartMode: 'distance', // 'distance' | 'diff'
    chart: null,
    savingKeys: new Set(),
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
    }, 3000);
  }

  function readLocalStdKml() {
    try {
      const raw = localStorage.getItem(LOCAL_STD_KML_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function writeLocalStdKml(map) {
    try {
      localStorage.setItem(LOCAL_STD_KML_KEY, JSON.stringify(map));
    } catch (_) {
      // ignore storage errors
    }
  }

  function formatKm(val) {
    const num = Number(val) || 0;
    if (num <= 0) return '-';
    return Math.abs(num - Math.round(num)) < 0.005
      ? formatNumber(Math.round(num), 0)
      : formatNumber(num, 2);
  }

  function updateStorageBadge(mode) {
    const el = $('feStorageBadge');
    if (!el) return;
    if (mode === 'database') {
      el.innerHTML = '<span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span><span>บันทึกบนฐานข้อมูล (แชร์ทุกเครื่อง)</span>';
    } else if (mode === 'file') {
      el.innerHTML = '<span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span><span>บันทึกไฟล์ data/vehicle_meta.json</span>';
    } else if (mode === 'ephemeral') {
      el.innerHTML = '<span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span><span>บันทึกในเบราว์เซอร์ (โหมดชั่วคราว)</span>';
    } else {
      el.innerHTML = '<span class="w-1.5 h-1.5 rounded-full bg-slate-400"></span><span>พร้อมบันทึกข้อมูล</span>';
    }
  }

  async function fetchStdKmlMeta() {
    const localMap = readLocalStdKml();
    const merged = {};
    Object.entries(localMap).forEach(([pk, val]) => {
      const n = Number(val);
      if (Number.isFinite(n) && n > 0 && n <= 100) {
        merged[pk] = Math.round(n * 100) / 100;
      }
    });

    try {
      const res = await fetch('api/vehicle_meta.php', { cache: 'no-store' });
      const json = await res.json();
      if (res.ok && json && json.ok) {
        state.storageMode = String(json.storage || '');
        updateStorageBadge(state.storageMode);
        const items = json.items || {};
        if (state.storageMode === 'database' || state.storageMode === 'file') {
          // Server is authoritative for persistent modes
          const serverMap = {};
          Object.values(items).forEach((item) => {
            if (!item || !item.plate_key) return;
            const n = Number(item.std_km_per_liter);
            if (Number.isFinite(n) && n > 0 && n <= 100) {
              serverMap[item.plate_key] = Math.round(n * 100) / 100;
            }
          });
          writeLocalStdKml(serverMap);
          return serverMap;
        }
        // Ephemeral mode: merge server + localStorage
        Object.values(items).forEach((item) => {
          if (!item || !item.plate_key) return;
          const n = Number(item.std_km_per_liter);
          if (Number.isFinite(n) && n > 0 && n <= 100) {
            merged[item.plate_key] = Math.round(n * 100) / 100;
          }
        });
      }
    } catch (_) {
      updateStorageBadge('ephemeral');
    }

    return merged;
  }

  async function saveSingleStdKml(plateKey, plate, rawValue) {
    const trimmed = String(rawValue ?? '').trim();
    let parsed = null;
    if (trimmed !== '') {
      const num = Number(trimmed.replace(/,/g, ''));
      if (!Number.isFinite(num) || num <= 0 || num > 100) {
        showToast('กรุณากรอกค่า กม./ลิตร ระหว่าง 0.1 – 100', 'error');
        return false;
      }
      parsed = Math.round(num * 100) / 100;
    }

    // Update local state immediately
    if (parsed === null) {
      delete state.stdKmlMap[plateKey];
    } else {
      state.stdKmlMap[plateKey] = parsed;
    }
    writeLocalStdKml(state.stdKmlMap);
    state.savingKeys.add(plateKey);

    try {
      const res = await fetch('api/vehicle_meta.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: parsed === null ? 'clear_std_kml' : 'set_std_kml',
          plate_key: plateKey,
          plate,
          std_km_per_liter: parsed,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json || !json.ok) {
        throw new Error(json?.error || 'บันทึกไม่สำเร็จ');
      }
      if (json.storage) {
        state.storageMode = String(json.storage);
        updateStorageBadge(state.storageMode);
      }
      clearFuelCache();
      showToast(
        parsed === null
          ? `ล้างค่ามาตรฐานทะเบียน ${plate} แล้ว`
          : `บันทึก ${plate}: ${formatNumber(parsed, 2)} กม./ลิตร`,
        'success'
      );
      return true;
    } catch (err) {
      showToast(err.message || 'บันทึกค่ามาตรฐานไม่สำเร็จ', 'error');
      return false;
    } finally {
      state.savingKeys.delete(plateKey);
    }
  }

  async function bulkApplyDefaultStdKml() {
    const inputEl = $('feBulkDefaultInput');
    const raw = String(inputEl?.value ?? '').trim();
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0 || num > 100) {
      showToast('กรุณากรอกค่าเริ่มต้นระหว่าง 0.1 – 100 กม./ลิตร', 'error');
      inputEl?.focus();
      return;
    }
    const rounded = Math.round(num * 100) / 100;
    const rows = getComputedRows();
    const targets = rows.filter((r) => r.stdKml === null);
    if (targets.length === 0) {
      showToast('ไม่มีคันที่ยังว่างอยู่ในรายการที่กรอง', 'info');
      return;
    }

    const btn = $('feBulkApplyBtn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'กำลังบันทึก...';
    }

    const entries = targets.map((r) => ({
      plate_key: r.plate_key,
      plate: r.plate,
      std_km_per_liter: rounded,
    }));

    entries.forEach((e) => {
      state.stdKmlMap[e.plate_key] = rounded;
    });
    writeLocalStdKml(state.stdKmlMap);

    try {
      const res = await fetch('api/vehicle_meta.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'bulk_set_std_kml',
          entries,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json || !json.ok) {
        throw new Error(json?.error || 'บันทึกไม่สำเร็จ');
      }
      if (json.storage) {
        state.storageMode = String(json.storage);
        updateStorageBadge(state.storageMode);
      }
      clearFuelCache();
      renderAll();
      showToast(`ตั้งค่าเริ่มต้น ${formatNumber(rounded, 2)} กม./ลิตร ให้ ${targets.length} คันแล้ว`, 'success');
    } catch (err) {
      renderAll();
      showToast(err.message || 'บันทึกแบบกลุ่มไม่สำเร็จ', 'error');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'ใส่ทั้งหมด';
      }
    }
  }

  function populateBranchFilter(vehicles) {
    const sel = $('feBranchFilter');
    if (!sel) return;
    const prev = sel.value;
    const branches = Array.from(
      new Set(vehicles.map((v) => String(v.branch || '').trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b, 'th'));

    sel.innerHTML = '<option value="">ทุกสาขา</option>' +
      branches.map((b) => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join('');
    if (branches.includes(prev)) {
      sel.value = prev;
    }
  }

  function computeVehicleRow(v) {
    const validKm = Number(v.valid_km) || 0;
    const actualLiters = Number(v.total_liters) || 0;
    const stdKml = state.stdKmlMap[v.plate_key] ?? null;
    const estLiters = (validKm > 0 && stdKml !== null && stdKml > 0)
      ? (validKm / stdKml)
      : null;
    const diffLiters = estLiters !== null ? (actualLiters - estLiters) : null;
    const actualKml = (v.km_per_liter !== null && v.km_per_liter !== undefined && Number(v.km_per_liter) > 0)
      ? Number(v.km_per_liter)
      : (validKm > 0 && actualLiters > 0 ? Number((validKm / actualLiters).toFixed(2)) : null);

    return {
      plate_key: v.plate_key,
      plate: v.plate || v.plate_key,
      branch: v.branch || '-',
      driver: v.driver || '-',
      validKm,
      stdKml,
      estLiters,
      actualLiters,
      diffLiters,
      actualKml,
    };
  }

  function getComputedRows() {
    const q = state.search.trim().toLowerCase();
    const branch = state.branch;
    const status = state.statusFilter;

    let rows = state.vehicles.map(computeVehicleRow);

    if (q) {
      rows = rows.filter((r) =>
        r.plate.toLowerCase().includes(q) ||
        r.branch.toLowerCase().includes(q) ||
        r.driver.toLowerCase().includes(q)
      );
    }
    if (branch) {
      rows = rows.filter((r) => r.branch === branch);
    }
    if (status === 'has_std') {
      rows = rows.filter((r) => r.stdKml !== null);
    } else if (status === 'missing_std') {
      rows = rows.filter((r) => r.stdKml === null);
    } else if (status === 'has_km') {
      rows = rows.filter((r) => r.validKm > 0);
    }

    rows.sort((a, b) => {
      switch (state.sortBy) {
        case 'est_liters_desc':
          return compareNullable(a.estLiters, b.estLiters, 'desc');
        case 'diff_liters_desc':
          return compareNullable(a.diffLiters, b.diffLiters, 'desc');
        case 'std_kml_desc':
          return compareNullable(a.stdKml, b.stdKml, 'desc');
        case 'actual_liters_desc':
          return compareNullable(a.actualLiters, b.actualLiters, 'desc');
        case 'plate_asc':
          return a.plate.localeCompare(b.plate, 'th');
        case 'valid_km_desc':
        default:
          return compareNullable(a.validKm, b.validKm, 'desc');
      }
    });

    return rows;
  }

  function computeSummary(rows) {
    let totalKmAll = 0;
    let totalActualLitersAll = 0;
    let countedVeh = 0;
    let totalKmCounted = 0;
    let totalEstLiters = 0;
    let totalActualLitersCounted = 0;

    rows.forEach((r) => {
      totalKmAll += r.validKm;
      totalActualLitersAll += r.actualLiters;
      if (r.estLiters !== null && r.validKm > 0) {
        countedVeh += 1;
        totalKmCounted += r.validKm;
        totalEstLiters += r.estLiters;
        totalActualLitersCounted += r.actualLiters;
      }
    });

    const weightedKml = totalEstLiters > 0 ? (totalKmCounted / totalEstLiters) : null;
    const actualKmlCounted = totalActualLitersCounted > 0 ? (totalKmCounted / totalActualLitersCounted) : null;
    const diffLitersCounted = countedVeh > 0 ? (totalActualLitersCounted - totalEstLiters) : null;
    const diffPct = (totalEstLiters > 0 && diffLitersCounted !== null)
      ? ((diffLitersCounted / totalEstLiters) * 100)
      : null;

    return {
      totalVeh: rows.length,
      countedVeh,
      totalKmAll,
      totalActualLitersAll,
      totalKmCounted,
      totalEstLiters,
      totalActualLitersCounted,
      weightedKml,
      actualKmlCounted,
      diffLitersCounted,
      diffPct,
    };
  }

  function renderKpis(summary) {
    const kmlEl = $('feKpiWeightedKml');
    const countedEl = $('feKpiCounted');
    const actualKmlEl = $('feKpiActualKml');
    const totalKmEl = $('feKpiTotalKm');
    const allKmEl = $('feKpiAllKm');
    const estEl = $('feKpiEstLiters');
    const avgEstEl = $('feKpiAvgEstPerVeh');
    const actLitEl = $('feKpiActualLiters');
    const diffEl = $('feKpiDiffLiters');
    const diffPctEl = $('feKpiDiffPct');

    if (kmlEl) {
      kmlEl.textContent = summary.weightedKml !== null
        ? `${formatNumber(summary.weightedKml, 2)} กม./ลิตร`
        : '-';
    }
    if (countedEl) {
      countedEl.textContent = `คำนวณจาก ${formatNumber(summary.countedVeh)} / ${formatNumber(summary.totalVeh)} คัน`;
    }
    if (actualKmlEl) {
      actualKmlEl.textContent = summary.actualKmlCounted !== null
        ? `บิลจริง ${formatNumber(summary.actualKmlCounted, 2)}`
        : 'บิลจริง -';
    }

    if (totalKmEl) {
      totalKmEl.textContent = summary.totalKmCounted > 0
        ? `${formatKm(summary.totalKmCounted)} กม.`
        : '-';
    }
    if (allKmEl) {
      allKmEl.textContent = `ระยะทางรวมทุกคัน ${formatKm(summary.totalKmAll)} กม.`;
    }

    if (estEl) {
      estEl.textContent = summary.totalEstLiters > 0
        ? `${formatNumber(summary.totalEstLiters, 2)} ลิตร`
        : '-';
    }
    if (avgEstEl) {
      avgEstEl.textContent = summary.countedVeh > 0
        ? `เฉลี่ย ${formatNumber(summary.totalEstLiters / summary.countedVeh, 1)} ลิตร/คัน`
        : 'กรอก กม./ลิตร เพื่อคำนวณ';
    }

    if (actLitEl) {
      actLitEl.textContent = summary.countedVeh > 0
        ? `${formatNumber(summary.totalActualLitersCounted, 2)} ลิตร`
        : `${formatNumber(summary.totalActualLitersAll, 2)} ลิตร`;
    }
    if (diffEl && diffPctEl) {
      if (summary.diffLitersCounted === null) {
        diffEl.textContent = 'ส่วนต่าง -';
        diffEl.className = 'font-semibold text-slate-500';
        diffPctEl.textContent = '-';
      } else {
        const sign = summary.diffLitersCounted > 0 ? '+' : '';
        const isOver = summary.diffLitersCounted > 0.5;
        const isUnder = summary.diffLitersCounted < -0.5;
        diffEl.textContent = `${sign}${formatNumber(summary.diffLitersCounted, 1)} ลิตร ${isOver ? '(เติมเกิน)' : isUnder ? '(ประหยัด)' : '(ใกล้เคียง)'}`;
        diffEl.className = `font-semibold ${isOver ? 'text-rose-600' : isUnder ? 'text-emerald-600' : 'text-slate-600'}`;
        diffPctEl.textContent = summary.diffPct !== null
          ? `${sign}${formatNumber(summary.diffPct, 1)}%`
          : '-';
      }
    }
  }

  function renderChart(rows) {
    const wrap = $('feChartWrap');
    const empty = $('feChartEmpty');
    const canvas = $('feCompareChart');
    if (!canvas || typeof Chart === 'undefined') return;

    const valid = rows.filter((r) => r.estLiters !== null && r.validKm > 0);
    if (valid.length === 0) {
      wrap?.classList.add('hidden');
      empty?.classList.remove('hidden');
      if (state.chart) {
        state.chart.destroy();
        state.chart = null;
      }
      return;
    }

    wrap?.classList.remove('hidden');
    empty?.classList.add('hidden');

    const sorted = [...valid].sort((a, b) => {
      if (state.chartMode === 'diff') {
        return Math.abs(b.diffLiters || 0) - Math.abs(a.diffLiters || 0);
      }
      return b.validKm - a.validKm;
    }).slice(0, 15);

    const labels = sorted.map((r) => r.plate);
    const estData = sorted.map((r) => Number(r.estLiters.toFixed(2)));
    const actualData = sorted.map((r) => Number(r.actualLiters.toFixed(2)));

    if (state.chart) {
      state.chart.destroy();
    }

    state.chart = new Chart(canvas.getContext('2d'), {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: 'น้ำมันที่คาดว่าใช้ (สูตร)',
            data: estData,
            backgroundColor: 'rgba(13, 107, 87, 0.85)',
            borderRadius: 6,
            maxBarThickness: 28,
          },
          {
            label: 'น้ำมันที่เติมจริง (บิล)',
            data: actualData,
            backgroundColor: 'rgba(245, 158, 11, 0.85)',
            borderRadius: 6,
            maxBarThickness: 28,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'top',
            align: 'end',
            labels: {
              usePointStyle: true,
              boxWidth: 8,
              font: { family: '"IBM Plex Sans Thai", sans-serif', size: 12 },
            },
          },
          tooltip: {
            callbacks: {
              label: (ctx) => `${ctx.dataset.label}: ${formatNumber(ctx.parsed.y, 2)} ลิตร`,
              afterBody: (items) => {
                const idx = items[0]?.dataIndex;
                const row = sorted[idx];
                if (!row) return '';
                const sign = row.diffLiters > 0 ? '+' : '';
                return [
                  `ระยะทาง: ${formatKm(row.validKm)} กม.`,
                  `ค่ามาตรฐาน: ${formatNumber(row.stdKml, 2)} กม./ลิตร`,
                  `ส่วนต่าง: ${sign}${formatNumber(row.diffLiters, 2)} ลิตร`,
                ];
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              font: { family: '"IBM Plex Sans Thai", sans-serif', size: 11 },
              maxRotation: 40,
              minRotation: 0,
            },
          },
          y: {
            beginAtZero: true,
            title: {
              display: true,
              text: 'ปริมาณน้ำมัน (ลิตร)',
              font: { family: '"IBM Plex Sans Thai", sans-serif', size: 11 },
            },
            ticks: {
              callback: (v) => formatNumber(v, 0),
            },
          },
        },
      },
    });
  }

  function renderDiffCell(diffLiters) {
    if (diffLiters === null) {
      return '<span class="text-slate-300">-</span>';
    }
    const sign = diffLiters > 0 ? '+' : '';
    const isOver = diffLiters > 0.5;
    const isUnder = diffLiters < -0.5;
    const cls = isOver
      ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200'
      : isUnder
        ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
        : 'bg-slate-100 text-slate-600';
    return `<span class="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold tabular-nums ${cls}">${sign}${formatNumber(diffLiters, 2)}</span>`;
  }

  function renderFooter(summary) {
    const tfoot = $('feTableFoot');
    if (!tfoot) return;

    const weightedText = summary.weightedKml !== null
      ? `${formatNumber(summary.weightedKml, 2)} กม./ลิตร`
      : '-';
    const actualKmlText = summary.actualKmlCounted !== null
      ? formatNumber(summary.actualKmlCounted, 2)
      : '-';

    tfoot.innerHTML = `
      <tr>
        <td colspan="3" class="px-4 py-3 text-xs sm:text-sm text-slate-800">
          <div class="font-bold text-brand-800">รวม / ค่าเฉลี่ยถ่วงน้ำหนัก (${formatNumber(summary.countedVeh)} คันที่กรอกค่าและมีระยะทาง)</div>
          <div class="text-[11px] font-normal text-slate-500 mt-0.5">สูตรเฉลี่ยรวม = ผลรวมระยะทาง (${formatKm(summary.totalKmCounted)}) ÷ ผลรวมน้ำมันที่คาดว่าใช้ (${formatNumber(summary.totalEstLiters, 2)})</div>
        </td>
        <td class="px-4 py-3 text-right tabular-nums font-bold text-slate-900">${formatKm(summary.totalKmCounted)}</td>
        <td class="px-4 py-3 text-center">
          <span class="inline-flex items-center px-2.5 py-1 rounded-lg bg-brand-600 text-white text-xs font-bold tabular-nums shadow-xs">${weightedText}</span>
        </td>
        <td class="px-4 py-3 text-right tabular-nums font-bold text-brand-700">${summary.totalEstLiters > 0 ? formatNumber(summary.totalEstLiters, 2) : '-'}</td>
        <td class="px-4 py-3 text-right tabular-nums font-bold text-slate-900">${formatNumber(summary.totalActualLitersCounted, 2)}</td>
        <td class="px-4 py-3 text-right">${renderDiffCell(summary.diffLitersCounted)}</td>
        <td class="px-4 py-3 text-right tabular-nums font-bold text-slate-700">${actualKmlText}</td>
      </tr>
    `;
  }

  function renderTable(rows, summary) {
    const tbody = $('feTableBody');
    if (!tbody) return;

    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" class="py-12 text-center text-slate-400">ไม่พบข้อมูลรถตามตัวกรองที่เลือก</td></tr>';
      renderFooter(summary);
      return;
    }

    tbody.innerHTML = rows.map((r, idx) => {
      const inputVal = r.stdKml !== null ? String(r.stdKml) : '';
      const hasEst = r.estLiters !== null;
      const estHtml = hasEst
        ? `<span class="font-semibold text-brand-700 tabular-nums">${formatNumber(r.estLiters, 2)}</span>`
        : '<span class="text-slate-300">-</span>';
      const clearBtnClass = r.stdKml !== null ? '' : 'invisible';

      return `
        <tr class="hover:bg-slate-50/70 transition-colors" data-row-plate="${escapeHtml(r.plate_key)}">
          <td class="px-3 py-2.5 text-center text-xs text-slate-400 tabular-nums">${idx + 1}</td>
          <td class="px-3 py-2.5">
            <div class="font-semibold text-slate-900 leading-tight">${escapeHtml(r.plate)}</div>
            <div class="text-[11.5px] text-slate-500 truncate max-w-[200px]">${escapeHtml(r.driver)}</div>
          </td>
          <td class="px-3 py-2.5 text-xs text-slate-600">${escapeHtml(r.branch)}</td>
          <td class="px-3 py-2.5 text-right tabular-nums font-medium ${r.validKm > 0 ? 'text-slate-800' : 'text-slate-300'}">${formatKm(r.validKm)}</td>
          <td class="px-3 py-2.5 text-center">
            <div class="inline-flex items-center gap-1">
              <input
                type="number"
                step="0.1"
                min="0.1"
                max="100"
                placeholder="กรอก กม./ลิตร"
                value="${escapeHtml(inputVal)}"
                data-plate-key="${escapeHtml(r.plate_key)}"
                data-plate="${escapeHtml(r.plate)}"
                data-saved-val="${escapeHtml(inputVal)}"
                class="fe-kml-input w-28 px-2.5 py-1.5 rounded-lg border ${r.stdKml !== null ? 'border-brand-600/40 bg-brand-50/40 font-semibold text-brand-800' : 'border-slate-200 bg-white text-slate-700'} text-xs sm:text-sm text-right font-mono tabular-nums focus:border-brand-600 focus:ring-2 focus:ring-brand-600/15 outline-none transition-colors"
              >
              <button
                type="button"
                title="ล้างค่า"
                data-clear-key="${escapeHtml(r.plate_key)}"
                data-clear-plate="${escapeHtml(r.plate)}"
                class="fe-clear-btn ${clearBtnClass} w-6 h-6 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 grid place-items-center transition-colors cursor-pointer"
              >&times;</button>
            </div>
          </td>
          <td class="px-3 py-2.5 text-right" data-cell-est>${estHtml}</td>
          <td class="px-3 py-2.5 text-right tabular-nums text-slate-700">${formatNumber(r.actualLiters, 2)}</td>
          <td class="px-3 py-2.5 text-right" data-cell-diff>${renderDiffCell(r.diffLiters)}</td>
          <td class="px-3 py-2.5 text-right tabular-nums text-xs text-slate-600">${r.actualKml !== null ? formatNumber(r.actualKml, 2) : '-'}</td>
        </tr>
      `;
    }).join('');

    renderFooter(summary);
  }

  function renderAll() {
    const rows = getComputedRows();
    const summary = computeSummary(rows);
    renderKpis(summary);
    renderTable(rows, summary);
    renderChart(rows);
  }

  /**
   * อัปเดตเฉพาะตัวเลขคำนวณของแถวที่กำลังพิมพ์ + KPI + Footer โดยไม่ render ตารางใหม่ทั้งหมด (ป้องกัน input เสียโฟกัส)
   */
  function liveRecalculateRow(inputEl) {
    const pk = inputEl.dataset.plateKey;
    if (!pk) return;
    const raw = inputEl.value.trim();
    const num = raw === '' ? null : Number(raw);
    if (num !== null && (!Number.isFinite(num) || num <= 0 || num > 100)) {
      return;
    }

    if (num === null) {
      delete state.stdKmlMap[pk];
    } else {
      state.stdKmlMap[pk] = Math.round(num * 100) / 100;
    }

    const veh = state.vehicles.find((v) => v.plate_key === pk);
    if (veh) {
      const row = computeVehicleRow(veh);
      const tr = inputEl.closest('tr');
      if (tr) {
        const estCell = tr.querySelector('[data-cell-est]');
        const diffCell = tr.querySelector('[data-cell-diff]');
        const clearBtn = tr.querySelector('.fe-clear-btn');
        if (estCell) {
          estCell.innerHTML = row.estLiters !== null
            ? `<span class="font-semibold text-brand-700 tabular-nums">${formatNumber(row.estLiters, 2)}</span>`
            : '<span class="text-slate-300">-</span>';
        }
        if (diffCell) {
          diffCell.innerHTML = renderDiffCell(row.diffLiters);
        }
        if (clearBtn) {
          clearBtn.classList.toggle('invisible', row.stdKml === null);
        }
      }
    }

    const rows = getComputedRows();
    const summary = computeSummary(rows);
    renderKpis(summary);
    renderFooter(summary);
  }

  function exportCsv() {
    const rows = getComputedRows();
    const summary = computeSummary(rows);
    const headers = [
      'ทะเบียนรถ',
      'คนขับ',
      'สาขา',
      'ระยะทางที่วิ่ง (กม.)',
      'อัตราสิ้นเปลืองมาตรฐาน (กม./ลิตร)',
      'น้ำมันที่คาดว่าใช้ (ลิตร)',
      'น้ำมันที่เติมจริง (ลิตร)',
      'ส่วนต่างลิตร (จริง-คาดว่าใช้)',
      'กม./ลิตร จริง (บิล)',
    ];

    const escCsv = (val) => {
      const s = String(val ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const lines = [headers.map(escCsv).join(',')];
    rows.forEach((r) => {
      lines.push([
        r.plate,
        r.driver,
        r.branch,
        r.validKm > 0 ? r.validKm : '',
        r.stdKml !== null ? r.stdKml : '',
        r.estLiters !== null ? r.estLiters.toFixed(2) : '',
        r.actualLiters.toFixed(2),
        r.diffLiters !== null ? r.diffLiters.toFixed(2) : '',
        r.actualKml !== null ? r.actualKml.toFixed(2) : '',
      ].map(escCsv).join(','));
    });

    lines.push([
      `รวม/ค่าเฉลี่ยถ่วงน้ำหนัก (${summary.countedVeh} คัน)`,
      '',
      '',
      summary.totalKmCounted.toFixed(2),
      summary.weightedKml !== null ? summary.weightedKml.toFixed(2) : '',
      summary.totalEstLiters.toFixed(2),
      summary.totalActualLitersCounted.toFixed(2),
      summary.diffLitersCounted !== null ? summary.diffLitersCounted.toFixed(2) : '',
      summary.actualKmlCounted !== null ? summary.actualKmlCounted.toFixed(2) : '',
    ].map(escCsv).join(','));

    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `fuel_estimate_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function loadPage(options) {
    const [data, stdMap] = await Promise.all([
      fetchFuelData(options),
      fetchStdKmlMeta(),
    ]);
    if (!data) return;

    state.vehicles = Array.isArray(data.vehicles) ? data.vehicles : [];
    state.stdKmlMap = stdMap || {};
    populateBranchFilter(state.vehicles);
    renderAll();
  }

  document.addEventListener('DOMContentLoaded', () => {
    $('feSearchInput')?.addEventListener('input', debounce((e) => {
      state.search = e.target.value || '';
      renderAll();
    }, 150));

    $('feBranchFilter')?.addEventListener('change', (e) => {
      state.branch = e.target.value || '';
      renderAll();
    });

    $('feStatusFilter')?.addEventListener('change', (e) => {
      state.statusFilter = e.target.value || '';
      renderAll();
    });

    $('feSortSelect')?.addEventListener('change', (e) => {
      state.sortBy = e.target.value || 'valid_km_desc';
      renderAll();
    });

    $('feBulkApplyBtn')?.addEventListener('click', bulkApplyDefaultStdKml);
    $('feBulkDefaultInput')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        bulkApplyDefaultStdKml();
      }
    });

    $('feExportCsvBtn')?.addEventListener('click', exportCsv);

    document.querySelectorAll('.fe-chart-mode').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.chartMode = btn.dataset.mode || 'distance';
        document.querySelectorAll('.fe-chart-mode').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
        renderChart(getComputedRows());
      });
    });

    // Event delegation for inline standard km/L inputs
    const tbody = $('feTableBody');
    tbody?.addEventListener('input', (e) => {
      const target = e.target;
      if (target && target.classList.contains('fe-kml-input')) {
        liveRecalculateRow(target);
      }
    });

    tbody?.addEventListener('keydown', (e) => {
      const target = e.target;
      if (target && target.classList.contains('fe-kml-input') && e.key === 'Enter') {
        e.preventDefault();
        target.blur();
      }
    });

    tbody?.addEventListener('focusout', async (e) => {
      const target = e.target;
      if (!target || !target.classList.contains('fe-kml-input')) return;
      const pk = target.dataset.plateKey || '';
      const plate = target.dataset.plate || pk;
      const prevSaved = target.dataset.savedVal ?? '';
      const currentVal = target.value.trim();
      if (currentVal === prevSaved) return;

      const ok = await saveSingleStdKml(pk, plate, currentVal);
      if (ok) {
        const newVal = state.stdKmlMap[pk] !== undefined ? String(state.stdKmlMap[pk]) : '';
        target.dataset.savedVal = newVal;
        target.value = newVal;
        renderChart(getComputedRows());
      } else {
        target.value = prevSaved;
        liveRecalculateRow(target);
      }
    });

    tbody?.addEventListener('click', async (e) => {
      const btn = e.target.closest('.fe-clear-btn');
      if (!btn) return;
      const pk = btn.dataset.clearKey || '';
      const plate = btn.dataset.clearPlate || pk;
      const ok = await saveSingleStdKml(pk, plate, '');
      if (ok) {
        renderAll();
      }
    });

    initShell(loadPage);
  });
})();
