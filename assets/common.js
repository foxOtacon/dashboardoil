window.FuelApp = (() => {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const sharedState = {
    range: 'latest_month',
    customStart: '',
    customEnd: '',
    data: null,
  };

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatNumber(n, decimals = 0) {
    const val = Number(n) || 0;
    return new Intl.NumberFormat('th-TH', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }).format(val);
  }

  function formatBaht(n, decimals = 0) {
    return `${formatNumber(n, decimals)} ฿`;
  }

  function formatThaiDate(isoDate) {
    if (!isoDate || isoDate.length < 10) return '-';
    const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
    const months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
    return `${d} ${months[(m || 1) - 1]} ${y + 543}`;
  }

  function setLoading(isLoading) {
    const bar = $('loadingBar');
    if (bar) bar.classList.toggle('show', isLoading);
    const btn = $('refreshBtn');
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

  function updateHeader(meta) {
    const periodText = meta.start_date === meta.end_date
      ? formatThaiDate(meta.start_date)
      : `${formatThaiDate(meta.start_date)} – ${formatThaiDate(meta.end_date)}`;

    const dateEl = $('dateRangeLabel');
    if (dateEl) dateEl.textContent = `${meta.range_label} (${periodText})`;

    const updEl = $('updatedAtLabel');
    if (updEl) updEl.textContent = `อัปเดต ${String(meta.updated_at || '').slice(11, 16)} น.`;

    const sideEl = $('sidebarLatestData');
    if (sideEl && meta.latest_data_date) {
      sideEl.textContent = `ข้อมูลล่าสุด: ${formatThaiDate(meta.latest_data_date)}`;
    }
  }

  function buildRangeQuery() {
    if (sharedState.range === 'custom' && sharedState.customStart) {
      const end = sharedState.customEnd || sharedState.customStart;
      return `range=custom&start=${encodeURIComponent(sharedState.customStart)}&end=${encodeURIComponent(end)}`;
    }
    return `range=${encodeURIComponent(sharedState.range)}`;
  }

  function updateRangeButtons() {
    document.querySelectorAll('.range-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.range === sharedState.range);
    });
    const customBar = $('customDateBar');
    if (customBar) {
      customBar.classList.toggle('hidden', sharedState.range !== 'custom');
    }
  }

  async function fetchFuelData() {
    setLoading(true);
    showError('');
    try {
      const res = await fetch(`api/fuel.php?${buildRangeQuery()}`, {
        headers: { Accept: 'application/json' },
      });
      const rawText = await res.text();
      let json = null;
      try {
        json = JSON.parse(rawText);
      } catch (_) {
        throw new Error(`HTTP ${res.status}: ${rawText.replace(/<[^>]+>/g, ' ').trim().slice(0, 240)}`);
      }
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      sharedState.data = json;
      updateHeader(json.meta);
      return json;
    } catch (err) {
      showError(`ไม่สามารถโหลดข้อมูลได้: ${err.message}`);
      return null;
    } finally {
      setLoading(false);
    }
  }

  function openModal(title, subtitleHtml, bodyHtml) {
    const modal = $('detailModal');
    if (!modal) return;
    const titleEl = $('modalTitle');
    const subEl = $('modalSubtitle');
    const bodyEl = $('modalBody');
    if (titleEl) titleEl.textContent = title;
    if (subEl) subEl.innerHTML = subtitleHtml || '';
    if (bodyEl) bodyEl.innerHTML = bodyHtml || '';
    modal.classList.add('show');
    document.body.style.overflow = 'hidden';
  }

  function closeModal() {
    const modal = $('detailModal');
    if (!modal) return;
    modal.classList.remove('show');
    document.body.style.overflow = '';
  }

  function initShell(onReload) {
    // Restore range from URL query or sessionStorage
    const params = new URLSearchParams(window.location.search);
    const savedRange = params.get('range') || sessionStorage.getItem('fuel_range') || 'latest_month';
    const savedStart = params.get('start') || sessionStorage.getItem('fuel_start') || '';
    const savedEnd = params.get('end') || sessionStorage.getItem('fuel_end') || '';

    if (['latest_month', '3m', '6m', 'ytd', 'custom'].includes(savedRange)) {
      sharedState.range = savedRange;
    }
    if (savedStart) {
      sharedState.customStart = savedStart;
      if ($('customStartDate')) $('customStartDate').value = savedStart;
    }
    if (savedEnd) {
      sharedState.customEnd = savedEnd;
      if ($('customEndDate')) $('customEndDate').value = savedEnd;
    }
    updateRangeButtons();

    // Sidebar mobile drawer
    const toggleBtn = $('menuToggle');
    const sidebar = $('sidebar');
    const backdrop = $('sidebarBackdrop');
    const closeSidebar = () => {
      sidebar?.classList.remove('open');
      backdrop?.classList.remove('show');
    };
    toggleBtn?.addEventListener('click', () => {
      sidebar?.classList.toggle('open');
      backdrop?.classList.toggle('show');
    });
    backdrop?.addEventListener('click', closeSidebar);

    // Modal close handlers
    $('modalCloseBtn')?.addEventListener('click', closeModal);
    $('detailModal')?.addEventListener('click', (e) => {
      if (e.target === $('detailModal')) closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });

    // Period filter buttons
    document.querySelectorAll('.range-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextRange = btn.dataset.range;
        sharedState.range = nextRange;
        sessionStorage.setItem('fuel_range', nextRange);
        updateRangeButtons();
        if (nextRange !== 'custom') {
          onReload();
        }
      });
    });

    $('applyCustomDateBtn')?.addEventListener('click', () => {
      const s = $('customStartDate')?.value || '';
      const e = $('customEndDate')?.value || s;
      if (!s) return;
      sharedState.range = 'custom';
      sharedState.customStart = s;
      sharedState.customEnd = e;
      sessionStorage.setItem('fuel_range', 'custom');
      sessionStorage.setItem('fuel_start', s);
      sessionStorage.setItem('fuel_end', e);
      onReload();
    });

    $('refreshBtn')?.addEventListener('click', () => onReload());

    // Initial load
    onReload();
  }

  function limitStatusBadge(status, pct) {
    if (status === 'over_limit') {
      return `<span class="badge danger">เกินวงเงิน (${formatNumber(pct, 1)}%)</span>`;
    }
    if (status === 'near_limit') {
      return `<span class="badge warn">ใกล้เต็ม (${formatNumber(pct, 1)}%)</span>`;
    }
    if (status === 'normal') {
      return `<span class="badge normal">ปกติ (${formatNumber(pct, 1)}%)</span>`;
    }
    return `<span class="badge neutral">ไม่ระบุวงเงิน</span>`;
  }

  function flagBadges(flags) {
    if (!flags || flags.length === 0) {
      return '<span class="badge normal">ปกติ</span>';
    }
    const map = {
      same_day_repeat: '<span class="badge warn">เติมซ้ำวันเดียว</span>',
      missing_odometer: '<span class="badge neutral">ไม่กรอกเลขไมล์</span>',
      no_plan_on_day: '<span class="badge info">ไม่มีแผนงานวันนั้น</span>',
    };
    return flags.map((f) => map[f] || `<span class="badge neutral">${escapeHtml(f)}</span>`).join(' ');
  }

  function heatClass(grade) {
    if (grade === 'excellent') return 'heat-cell heat-excellent';
    if (grade === 'good') return 'heat-cell heat-good';
    if (grade === 'fair') return 'heat-cell heat-fair';
    if (grade === 'poor') return 'heat-cell heat-poor';
    return 'heat-cell heat-none';
  }

  function gradeKmlClient(val) {
    if (val === null || val === undefined || isNaN(val)) return 'none';
    if (val > 13.0) return 'excellent';
    if (val >= 11.0) return 'good';
    if (val >= 9.0) return 'fair';
    return 'poor';
  }

  function gradeBpkClient(val) {
    if (val === null || val === undefined || isNaN(val)) return 'none';
    if (val < 2.60) return 'excellent';
    if (val <= 3.10) return 'good';
    if (val <= 3.80) return 'fair';
    return 'poor';
  }

  return {
    $,
    state: sharedState,
    escapeHtml,
    formatNumber,
    formatBaht,
    formatThaiDate,
    fetchFuelData,
    openModal,
    closeModal,
    initShell,
    limitStatusBadge,
    flagBadges,
    heatClass,
    gradeKmlClient,
    gradeBpkClient,
  };
})();
