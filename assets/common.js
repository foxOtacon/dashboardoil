window.FuelApp = (() => {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const sharedState = {
    range: 'latest_month',
    customStart: '',
    customEnd: '',
    data: null,
  };

  const CACHE_PREFIX = 'fuel_api_cache_v7:';
  const CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutes
  const numberFormatters = new Map();
  const thaiDateCache = new Map();
  const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  let activeAbortController = null;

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
    let fmt = numberFormatters.get(decimals);
    if (!fmt) {
      fmt = new Intl.NumberFormat('th-TH', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
      numberFormatters.set(decimals, fmt);
    }
    return fmt.format(val);
  }

  function formatBaht(n, decimals = 0) {
    return `${formatNumber(n, decimals)} ฿`;
  }

  function formatThaiDate(isoDate) {
    if (!isoDate || isoDate.length < 10) return '-';
    const key = isoDate.slice(0, 10);
    const cached = thaiDateCache.get(key);
    if (cached !== undefined) return cached;
    const [y, m, d] = key.split('-').map(Number);
    const formatted = `${d} ${THAI_MONTHS[(m || 1) - 1]} ${y + 543}`;
    if (thaiDateCache.size > 500) thaiDateCache.clear();
    thaiDateCache.set(key, formatted);
    return formatted;
  }

  function debounce(fn, delay = 180) {
    let timer = null;
    return function debounced(...args) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        fn.apply(this, args);
      }, delay);
    };
  }

  function clearFuelCache() {
    try {
      const toRemove = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(CACHE_PREFIX)) toRemove.push(k);
      }
      toRemove.forEach((k) => sessionStorage.removeItem(k));
    } catch (_) {
      // ignore storage quota/privacy errors
    }
  }

  function readClientCache(queryKey) {
    try {
      const raw = sessionStorage.getItem(CACHE_PREFIX + queryKey);
      if (!raw) return null;
      const entry = JSON.parse(raw);
      if (!entry || !entry.ts || !entry.data || (Date.now() - entry.ts) > CACHE_TTL_MS) {
        sessionStorage.removeItem(CACHE_PREFIX + queryKey);
        return null;
      }
      return entry.data;
    } catch (_) {
      return null;
    }
  }

  function writeClientCache(queryKey, data) {
    try {
      sessionStorage.setItem(CACHE_PREFIX + queryKey, JSON.stringify({ ts: Date.now(), data }));
    } catch (_) {
      // If sessionStorage is full (e.g. very large ytd payload), clear old entries and retry once
      clearFuelCache();
      try {
        sessionStorage.setItem(CACHE_PREFIX + queryKey, JSON.stringify({ ts: Date.now(), data }));
      } catch (__) {
        // skip client cache for oversized payload
      }
    }
  }

  function setLoading(isLoading) {
    const bar = $('loadingBar');
    if (bar) bar.classList.toggle('show', isLoading);
    const mainEl = document.querySelector('main');
    if (mainEl) mainEl.classList.toggle('is-loading', isLoading);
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

  async function fetchFuelData(options = {}) {
    const forceRefresh = Boolean(options && options.forceRefresh);
    const queryStr = buildRangeQuery();

    if (!forceRefresh) {
      const cached = readClientCache(queryStr);
      if (cached) {
        showError('');
        sharedState.data = cached;
        updateHeader(cached.meta);
        return cached;
      }
    } else {
      clearFuelCache();
    }

    if (activeAbortController) {
      activeAbortController.abort();
    }
    const controller = new AbortController();
    activeAbortController = controller;

    setLoading(true);
    showError('');
    try {
      const url = `api/fuel.php?${queryStr}${forceRefresh ? '&refresh=1' : ''}`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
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
      writeClientCache(queryStr, json);
      updateHeader(json.meta);
      return json;
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return null;
      }
      showError(`ไม่สามารถโหลดข้อมูลได้: ${err.message}`);
      return null;
    } finally {
      if (activeAbortController === controller) {
        activeAbortController = null;
        setLoading(false);
      }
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

    $('refreshBtn')?.addEventListener('click', () => onReload({ forceRefresh: true }));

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
    debounce,
    clearFuelCache,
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
