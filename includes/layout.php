<?php
declare(strict_types=1);

/**
 * Shared Tailwind UI Layout สำหรับระบบวิเคราะห์การใช้น้ำมันรถ Bug Solutions
 *
 * @param array{
 *   active: string,
 *   title: string,
 *   heading: string,
 *   script: string,
 *   has_modal?: bool,
 *   modal_title?: string
 * } $opts
 */
function renderLayoutStart(array $opts): void
{
    $active = $opts['active'];
    $title = htmlspecialchars($opts['title'], ENT_QUOTES, 'UTF-8');
    $heading = htmlspecialchars($opts['heading'], ENT_QUOTES, 'UTF-8');
    $scriptPath = (string)$opts['script'];
    $hidePeriod = !empty($opts['hide_period_filter']);
    $needsCharts = in_array($active, ['overview', 'vehicles', 'fuel_estimate', 'persons', 'audit', 'mtd'], true);
    $needsSheetJs = ($active === 'import');

    $rootDir = dirname(__DIR__);
    $assetUrl = static function (string $relPath) use ($rootDir): string {
        $full = $rootDir . DIRECTORY_SEPARATOR . str_replace('/', DIRECTORY_SEPARATOR, $relPath);
        $ver = is_file($full) ? (string)@filemtime($full) : '1';
        return htmlspecialchars($relPath . '?v=' . $ver, ENT_QUOTES, 'UTF-8');
    };
    $styleUrl = $assetUrl('assets/style.css');
    $commonJsUrl = $assetUrl('assets/common.js');
    $pageJsUrl = $assetUrl($scriptPath);

    $navItems = [
        [
            'section' => 'วิเคราะห์การใช้น้ำมัน',
            'items' => [
                [
                    'key' => 'overview',
                    'href' => 'index.php',
                    'label' => 'ภาพรวมการใช้น้ำมัน',
                    'desc' => 'สรุป KPI แนวโน้ม & สาขา',
                    'icon' => '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
                ],
                [
                    'key' => 'vehicles',
                    'href' => 'vehicles.php',
                    'label' => 'วิเคราะห์รายคัน',
                    'desc' => 'วงเงินบัตร & คุ้มค่างานบริการ',
                    'icon' => '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
                ],
                [
                    'key' => 'fuel_estimate',
                    'href' => 'fuel_estimate.php',
                    'label' => 'คำนวณค่าเฉลี่ยมาตรฐาน',
                    'desc' => 'กรอก กม./ลิตร เอง & เทียบเติมจริง',
                    'icon' => '<rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="10" x2="10" y2="10"/><line x1="14" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="10" y2="14"/><line x1="14" y1="14" x2="16" y2="14"/><line x1="8" y1="18" x2="16" y2="18"/>',
                ],
                [
                    'key' => 'persons',
                    'href' => 'persons.php',
                    'label' => 'วิเคราะห์รายบุคคล',
                    'desc' => 'ค่าน้ำมัน, งานบริการ & ประสิทธิภาพ',
                    'icon' => '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
                ],
                [
                    'key' => 'transactions',
                    'href' => 'transactions.php',
                    'label' => 'รายการเติมน้ำมัน',
                    'desc' => 'ใบกำกับภาษี & ตรวจความผิดปกติ',
                    'icon' => '<path d="M3 22h12"/><path d="M4 9h10"/><path d="M14 22V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v18"/><path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 2 2a2 2 0 0 0 2-2V9.83a2 2 0 0 0-.59-1.42L18 5"/>',
                ],
                [
                    'key' => 'audit',
                    'href' => 'audit.php',
                    'label' => 'สถิติเช็คน้ำมัน 4 เดือน',
                    'desc' => 'วิเคราะห์เชิงลึก & บิลผิดปกติ',
                    'icon' => '<path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/><circle cx="19" cy="9" r="1.5"/>',
                ],
                [
                    'key' => 'mtd',
                    'href' => 'mtd.php',
                    'label' => 'ค่าเฉลี่ยสะสมรายวัน (MTD)',
                    'desc' => 'Rolling MTD · Morning Talk',
                    'icon' => '<path d="M3 3v18h18"/><path d="M7 15c2-4 4-6 7-6s4-2 6-5"/><circle cx="14" cy="9" r="1.5"/><circle cx="20" cy="4" r="1.5"/>',
                ],
                [
                    'key' => 'unified',
                    'href' => 'unified.php',
                    'label' => 'รวมข้อมูลทุกตาราง',
                    'desc' => 'Plans + Morning Talk + Fleet Card',
                    'icon' => '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.66 4.03 3 9 3s9-1.34 9-3V5"/><path d="M3 12c0 1.66 4.03 3 9 3s9-1.34 9-3"/>',
                ],
            ],
        ],
        [
            'section' => 'จัดการข้อมูล',
            'items' => [
                [
                    'key' => 'import',
                    'href' => 'import.php',
                    'label' => 'นำเข้าข้อมูล CSV / Excel',
                    'desc' => 'อัปโหลด .xls, .xlsx, .csv',
                    'icon' => '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
                ],
                [
                    'key' => 'duplicates',
                    'href' => 'duplicates.php',
                    'label' => 'ตรวจเช็ครายการซ้ำ',
                    'desc' => 'ค้นหา & ลบบิลซ้ำในระบบ',
                    'icon' => '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
                ],
            ],
        ],
    ];
    ?>
<!doctype html>
<html lang="th" class="h-full bg-slate-50">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title><?= $title ?> · Fleet Fuel Analytics · Bug Solutions</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans+Thai:wght@400;500;600;700&display=swap">
  <script src="https://cdn.tailwindcss.com"></script>
  <script>
    tailwind.config = {
      theme: {
        extend: {
          fontFamily: {
            sans: ['"IBM Plex Sans Thai"', 'system-ui', '-apple-system', 'sans-serif'],
            mono: ['"IBM Plex Mono"', 'ui-monospace', 'Consolas', 'monospace'],
          },
          colors: {
            brand: {
              50: '#ecfdf5',
              100: '#d1fae5',
              500: '#10b981',
              600: '#0d6b57',
              700: '#0a5646',
              800: '#064e3b',
            }
          }
        }
      }
    };
  </script>
  <link rel="stylesheet" href="<?= $styleUrl ?>">
  <?php if ($needsCharts): ?>
  <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js" defer></script>
  <?php endif; ?>
  <?php if ($needsSheetJs): ?>
  <script src="https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js" defer></script>
  <?php endif; ?>
  <script src="<?= $commonJsUrl ?>" defer></script>
  <script src="<?= $pageJsUrl ?>" defer></script>
</head>
<body class="h-full font-sans text-slate-900 antialiased selection:bg-brand-100 selection:text-brand-800">
  <div id="loadingBar" class="loading-bar"></div>

  <div class="min-h-full flex">
    <!-- Sidebar -->
    <aside id="sidebar" class="sidebar fixed inset-y-0 left-0 z-30 w-64 bg-white border-r border-slate-200/80 flex flex-col transition-transform duration-200 ease-out -translate-x-full lg:translate-x-0">
      <div class="flex items-center gap-3 px-5 py-5 border-b border-slate-100">
        <div class="w-10 h-10 rounded-xl bg-gradient-to-br from-brand-600 to-teal-500 text-white font-bold text-base grid place-items-center shadow-sm shadow-brand-600/20 shrink-0">
          <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 22h12"/><path d="M4 9h10"/><path d="M14 22V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v18"/><path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 2 2a2 2 0 0 0 2-2V9.83a2 2 0 0 0-.59-1.42L18 5"/></svg>
        </div>
        <div class="min-w-0">
          <div class="font-bold text-slate-900 text-[15px] leading-tight truncate">สรุปการใช้น้ำมันรถ</div>
          <div class="text-xs text-slate-500 mt-0.5">Bug Solutions · Fleet Card</div>
        </div>
      </div>

      <nav class="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="เมนูหลัก">
        <?php foreach ($navItems as $group): ?>
          <div>
            <div class="px-3 mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <?= htmlspecialchars($group['section'], ENT_QUOTES, 'UTF-8') ?>
            </div>
            <div class="space-y-1">
              <?php foreach ($group['items'] as $item):
                $isActive = ($item['key'] === $active);
                $cls = $isActive
                  ? 'bg-brand-50 text-brand-700 ring-1 ring-brand-600/15'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900';
                $iconCls = $isActive ? 'text-brand-600' : 'text-slate-400 group-hover:text-slate-600';
              ?>
                <a href="<?= $item['href'] ?>" class="group flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all <?= $cls ?>">
                  <svg class="w-[18px] h-[18px] shrink-0 transition-colors <?= $iconCls ?>" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><?= $item['icon'] ?></svg>
                  <div class="min-w-0 flex-1">
                    <div class="text-sm <?= $isActive ? 'font-semibold' : 'font-medium' ?> leading-snug truncate"><?= $item['label'] ?></div>
                    <div class="text-[11px] <?= $isActive ? 'text-brand-600/80' : 'text-slate-400' ?> truncate"><?= $item['desc'] ?></div>
                  </div>
                  <?php if ($isActive): ?>
                    <span class="w-1.5 h-1.5 rounded-full bg-brand-600 shrink-0"></span>
                  <?php endif; ?>
                </a>
              <?php endforeach; ?>
            </div>
          </div>
        <?php endforeach; ?>
      </nav>

      <div class="p-4 border-t border-slate-100 bg-slate-50/70">
        <div class="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">แหล่งข้อมูล</div>
        <div class="flex flex-wrap gap-1.5">
          <span class="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-mono text-slate-600">ser_fleet_card</span>
          <span class="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-mono text-slate-600">ser_plans</span>
        </div>
        <div id="sidebarLatestData" class="text-[11px] text-slate-500 mt-2">ข้อมูลล่าสุด: -</div>
      </div>
    </aside>

    <div id="sidebarBackdrop" class="sidebar-backdrop fixed inset-0 z-20 bg-slate-900/40 backdrop-blur-[1px] lg:hidden"></div>

    <!-- Main Content -->
    <div class="flex-1 lg:pl-64 min-w-0 flex flex-col">
      <!-- Sticky Topbar -->
      <header class="sticky top-0 z-20 bg-white/90 backdrop-blur-md border-b border-slate-200/80">
        <div class="max-w-[1440px] mx-auto px-3.5 sm:px-6 lg:px-8 py-3 sm:py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
          <div class="flex items-center justify-between gap-2.5 min-w-0">
            <div class="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <button id="menuToggle" type="button" aria-label="เปิดเมนู" class="lg:hidden w-9 h-9 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 grid place-items-center shrink-0">
                <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
              </button>
              <div class="min-w-0">
                <h1 class="text-base sm:text-xl font-bold text-slate-900 tracking-tight truncate"><?= $heading ?></h1>
                <div class="flex items-center gap-1.5 sm:gap-2 text-[11.5px] sm:text-[13px] text-slate-500 mt-0.5 flex-wrap">
                  <span id="dateRangeLabel" class="font-medium text-slate-600 truncate max-w-[240px] sm:max-w-none">กำลังโหลดช่วงเวลา...</span>
                  <span class="text-slate-300">•</span>
                  <span id="updatedAtLabel">-</span>
                </div>
              </div>
            </div>

            <button id="refreshBtnMobile" type="button" title="รีเฟรชข้อมูลล่าสุด" onclick="document.getElementById('refreshBtn').click()" class="sm:hidden w-9 h-9 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 grid place-items-center shrink-0">
              <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><polyline points="21 3 21 8 16 8"/></svg>
            </button>
          </div>

          <?php if (!$hidePeriod): ?>
          <div class="flex items-center gap-2 sm:gap-2.5 w-full sm:w-auto">
            <!-- Segmented Period Filter -->
            <div class="w-full sm:w-auto grid grid-cols-3 sm:inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/70" role="group" aria-label="เลือกช่วงเวลา">
              <button type="button" class="range-btn active px-2 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all text-center" data-range="latest_month">เดือนล่าสุด</button>
              <button type="button" class="range-btn px-2 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all text-center" data-range="month">เลือกเดือน</button>
              <button type="button" class="range-btn px-2 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all text-center" data-range="3m">3 เดือน</button>
              <button type="button" class="range-btn px-2 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all text-center" data-range="6m">6 เดือน</button>
              <button type="button" class="range-btn px-2 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all text-center" data-range="ytd">ปีนี้</button>
              <button type="button" class="range-btn px-2 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all inline-flex items-center justify-center gap-1" data-range="custom">
                <svg class="w-3.5 h-3.5 hidden sm:inline" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
                <span>กำหนดเอง</span>
              </button>
            </div>

            <button id="refreshBtn" type="button" title="รีเฟรชข้อมูลล่าสุด" class="btn-icon hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-medium shadow-xs transition-all cursor-pointer shrink-0">
              <svg class="w-4 h-4 text-slate-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><polyline points="21 3 21 8 16 8"/></svg>
              <span>รีเฟรช</span>
            </button>
          </div>
          <?php endif; ?>
        </div>

        <!-- Month Picker Bar -->
        <?php
          $curYear = (int)date('Y');
          $thaiFullMonths = [
            1 => 'มกราคม', 2 => 'กุมภาพันธ์', 3 => 'มีนาคม', 4 => 'เมษายน',
            5 => 'พฤษภาคม', 6 => 'มิถุนายน', 7 => 'กรกฎาคม', 8 => 'สิงหาคม',
            9 => 'กันยายน', 10 => 'ตุลาคม', 11 => 'พฤศจิกายน', 12 => 'ธันวาคม',
          ];
        ?>
        <div id="monthPickerBar" class="hidden border-t border-slate-100 bg-slate-50/95">
          <div class="max-w-[1440px] mx-auto px-3.5 sm:px-6 lg:px-8 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2">
            <span class="text-xs font-medium text-slate-500 hidden sm:inline">เลือกประจำเดือน:</span>
            <div class="flex items-center gap-2 w-full sm:w-auto">
              <button id="prevMonthBtn" type="button" title="เดือนก่อนหน้า" class="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 grid place-items-center shrink-0 cursor-pointer">&lsaquo;</button>
              <select id="monthPickerMonth" aria-label="เลือกเดือน" class="flex-1 sm:flex-none px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/15 outline-none cursor-pointer">
                <?php foreach ($thaiFullMonths as $mNum => $mName): ?>
                  <option value="<?= sprintf('%02d', $mNum) ?>" <?= $mNum === (int)date('n') ? 'selected' : '' ?>><?= $mName ?></option>
                <?php endforeach; ?>
              </select>
              <select id="monthPickerYear" aria-label="เลือกปี" class="px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/15 outline-none cursor-pointer">
                <?php for ($y = $curYear; $y >= $curYear - 4; $y--): ?>
                  <option value="<?= $y ?>" <?= $y === $curYear ? 'selected' : '' ?>><?= $y + 543 ?></option>
                <?php endfor; ?>
              </select>
              <button id="nextMonthBtn" type="button" title="เดือนถัดไป" class="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 grid place-items-center shrink-0 cursor-pointer">&rsaquo;</button>
              <button id="applyMonthBtn" type="button" class="px-3.5 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs sm:text-sm font-semibold shadow-xs transition-colors cursor-pointer shrink-0">
                ดูข้อมูล
              </button>
            </div>
          </div>
        </div>

        <!-- Custom Date Range Bar -->
        <div id="customDateBar" class="hidden border-t border-slate-100 bg-slate-50/95">
          <div class="max-w-[1440px] mx-auto px-3.5 sm:px-6 lg:px-8 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2">
            <span class="text-xs font-medium text-slate-500 hidden sm:inline">เลือกช่วงวันที่ทำรายการ:</span>
            <div class="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
              <input id="customStartDate" type="date" value="<?= date('Y-m-01') ?>" aria-label="ตั้งแต่วันที่" class="w-full sm:w-auto px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/15 outline-none">
              <span class="text-xs text-slate-400 hidden sm:inline">ถึง</span>
              <input id="customEndDate" type="date" value="<?= date('Y-m-d') ?>" aria-label="ถึงวันที่" class="w-full sm:w-auto px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 focus:ring-2 focus:ring-brand-600/15 outline-none">
              <button id="applyCustomDateBtn" type="button" class="col-span-2 sm:col-span-1 w-full sm:w-auto px-4 py-2 sm:py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs sm:text-sm font-semibold shadow-xs transition-colors cursor-pointer">
                กรองข้อมูล
              </button>
            </div>
          </div>
        </div>
      </header>

      <!-- Page Body -->
      <main class="flex-1 max-w-[1440px] w-full mx-auto px-3.5 sm:px-6 lg:px-8 py-4 sm:py-6 pb-24 lg:pb-14 space-y-4 sm:space-y-6">
        <div id="errorBanner" class="error-banner rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3.5 text-sm items-center justify-between gap-3" role="alert">
          <div class="flex items-center gap-2.5">
            <svg class="w-5 h-5 text-rose-500 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            <span id="errorText"></span>
          </div>
          <button type="button" class="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-100 shrink-0" onclick="(document.getElementById('refreshBtn') || document.getElementById('auditRefreshBtn'))?.click() || location.reload()">ลองใหม่</button>
        </div>
    <?php
}

function renderLayoutEnd(bool $hasModal = true, string $modalTitle = 'รายละเอียด'): void
{
    $currentScript = basename($_SERVER['SCRIPT_NAME'] ?? 'index.php');
    $pageParam = (string)($_GET['page'] ?? '');
    $bottomItems = [
        [
            'href' => 'index.php',
            'label' => 'ภาพรวม',
            'active' => ($currentScript === 'index.php' || $pageParam === 'index'),
            'icon' => '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/>',
        ],
        [
            'href' => 'vehicles.php',
            'label' => 'รายคัน',
            'active' => ($currentScript === 'vehicles.php' || $pageParam === 'vehicles'),
            'icon' => '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
        ],
        [
            'href' => 'persons.php',
            'label' => 'รายบุคคล',
            'active' => ($currentScript === 'persons.php' || $pageParam === 'persons'),
            'icon' => '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
        ],
        [
            'href' => 'transactions.php',
            'label' => 'รายการเติม',
            'active' => ($currentScript === 'transactions.php' || $pageParam === 'transactions'),
            'icon' => '<path d="M3 22h12"/><path d="M4 9h10"/><path d="M14 22V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v18"/><path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 2 2a2 2 0 0 0 2-2V9.83a2 2 0 0 0-.59-1.42L18 5"/>',
        ],
        [
            'href' => 'import.php',
            'label' => 'นำเข้าไฟล์',
            'active' => ($currentScript === 'import.php' || $pageParam === 'import'),
            'icon' => '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
        ],
    ];
    ?>
      </main>
    </div>
  </div>

  <!-- Mobile Bottom Navigation Bar -->
  <nav class="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200/90 shadow-[0_-4px_16px_rgba(15,23,42,0.06)] mobile-bottom-nav" aria-label="เมนูนำทางมือถือ">
    <div class="grid grid-cols-5 h-16 max-w-lg mx-auto px-1">
      <?php foreach ($bottomItems as $b): ?>
        <a href="<?= $b['href'] ?>" class="flex flex-col items-center justify-center gap-1 rounded-xl transition-colors <?= $b['active'] ? 'text-brand-600 font-semibold' : 'text-slate-500 hover:text-slate-900 font-medium' ?>">
          <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="<?= $b['active'] ? '2.3' : '1.9' ?>" stroke-linecap="round" stroke-linejoin="round"><?= $b['icon'] ?></svg>
          <span class="text-[11px] leading-none"><?= $b['label'] ?></span>
        </a>
      <?php endforeach; ?>
    </div>
  </nav>

  <?php if ($hasModal): ?>
  <!-- Detail Modal -->
  <div id="detailModal" class="modal-overlay fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] sm:p-4 items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
    <div class="bg-white rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[86vh] sm:max-h-[88vh] flex flex-col overflow-hidden">
      <div class="sm:hidden flex justify-center pt-2.5 pb-1 bg-slate-50/70">
        <span class="w-10 h-1 rounded-full bg-slate-300"></span>
      </div>
      <div class="px-5 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 flex items-start justify-between gap-3 bg-slate-50/70">
        <div class="min-w-0">
          <h3 id="modalTitle" class="text-base sm:text-lg font-bold text-slate-900 leading-snug"><?= htmlspecialchars($modalTitle, ENT_QUOTES, 'UTF-8') ?></h3>
          <div id="modalSubtitle" class="mt-1.5 flex items-center flex-wrap gap-2"></div>
        </div>
        <button id="modalCloseBtn" type="button" aria-label="ปิดหน้าต่าง" class="w-8 h-8 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-100 grid place-items-center text-lg leading-none shrink-0 cursor-pointer">&times;</button>
      </div>
      <div id="modalBody" class="p-5 sm:p-6 overflow-y-auto"></div>
    </div>
  </div>
  <?php endif; ?>
</body>
</html>
    <?php
}
