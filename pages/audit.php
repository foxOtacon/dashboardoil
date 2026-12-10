<?php
declare(strict_types=1);
date_default_timezone_set('Asia/Bangkok');

require_once dirname(__DIR__) . '/includes/layout.php';

renderLayoutStart([
    'active' => 'audit',
    'title' => 'สถิติเช็คน้ำมันย้อนหลัง 4 เดือนแบบละเอียด',
    'heading' => 'สถิติเช็คน้ำมันย้อนหลัง 4 เดือนแบบละเอียด',
    'script' => 'assets/audit.js',
    'hide_period_filter' => true,
]);

$curYear = (int)date('Y');
$thaiFullMonths = [
    1 => 'มกราคม', 2 => 'กุมภาพันธ์', 3 => 'มีนาคม', 4 => 'เมษายน',
    5 => 'พฤษภาคม', 6 => 'มิถุนายน', 7 => 'กรกฎาคม', 8 => 'สิงหาคม',
    9 => 'กันยายน', 10 => 'ตุลาคม', 11 => 'พฤศจิกายน', 12 => 'ธันวาคม',
];
?>

<!-- Print-Only Header -->
<div class="print-only pb-3 mb-3 border-b border-slate-300">
  <div class="text-lg font-bold text-slate-900">รายงานสถิติเช็คน้ำมันย้อนหลัง 4 เดือนแบบละเอียด (Detailed Fuel Analytics &amp; Audit)</div>
  <div id="auditPrintMeta" class="text-xs text-slate-600 mt-0.5"></div>
</div>

<!-- Sticky Filter & Sort Control Bar -->
<section id="auditFilterBar" class="no-print sticky top-[62px] sm:top-[68px] z-10 bg-white/95 backdrop-blur-md rounded-2xl border border-slate-200/90 shadow-sm p-3.5 sm:p-4 space-y-3" aria-label="ตัวกรองและการเรียงลำดับข้อมูล">
  <!-- Row 1: Quick Presets + Specific Date Mode + Reset/Export -->
  <div class="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
    <div class="flex items-center gap-2 flex-wrap">
      <!-- Quick Presets -->
      <div class="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/70 flex-wrap gap-0.5" role="group" aria-label="ช่วงเวลาด่วน">
        <button type="button" class="audit-preset-btn range-btn active px-2.5 py-1 rounded-lg text-xs font-medium transition-all" data-mode="4m">ย้อนหลัง 4 เดือน</button>
        <button type="button" class="audit-preset-btn range-btn px-2.5 py-1 rounded-lg text-xs font-medium transition-all" data-mode="this_month">เดือนนี้</button>
        <button type="button" class="audit-preset-btn range-btn px-2.5 py-1 rounded-lg text-xs font-medium transition-all" data-mode="3m">3 เดือนล่าสุด</button>
        <button type="button" class="audit-preset-btn range-btn px-2.5 py-1 rounded-lg text-xs font-medium transition-all" data-mode="ytd">ปีนี้</button>
        <button type="button" class="audit-preset-btn range-btn px-2.5 py-1 rounded-lg text-xs font-medium transition-all" data-mode="all">ทั้งหมด</button>
      </div>

      <!-- Specific Date Filter Mode Switcher -->
      <div class="inline-flex items-center bg-sky-50/80 p-1 rounded-xl border border-sky-200/70 gap-0.5" role="group" aria-label="โหมดกรองวันเดือนปีแบบเจาะจง">
        <button type="button" class="audit-date-mode-btn px-2.5 py-1 rounded-lg text-xs font-medium text-sky-800 hover:bg-white transition-all cursor-pointer" data-panel="date_range">กรองตามวัน</button>
        <button type="button" class="audit-date-mode-btn px-2.5 py-1 rounded-lg text-xs font-medium text-sky-800 hover:bg-white transition-all cursor-pointer" data-panel="month_range">กรองตามเดือน</button>
        <button type="button" class="audit-date-mode-btn px-2.5 py-1 rounded-lg text-xs font-medium text-sky-800 hover:bg-white transition-all cursor-pointer" data-panel="year">กรองตามปี</button>
      </div>
    </div>

    <div class="flex items-center gap-2 flex-wrap">
      <button id="auditRefreshBtn" type="button" title="โหลดข้อมูลล่าสุดจากฐานข้อมูล" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><polyline points="21 3 21 8 16 8"/></svg>
        รีเฟรช
      </button>
      <button id="auditResetBtn" type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold cursor-pointer">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
        Reset Filter
      </button>
      <button id="auditExportCsvBtn" type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-brand-600 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold cursor-pointer">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        Export CSV
      </button>
      <button id="auditPrintBtn" type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
        พิมพ์ / PDF
      </button>
    </div>
  </div>

  <!-- Specific Date Mode Panels -->
  <div id="auditPanelDateRange" class="hidden rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 flex items-center gap-2 flex-wrap">
    <span class="text-xs font-semibold text-slate-600">กรองตามช่วงวัน:</span>
    <input id="auditStartDate" type="date" aria-label="ตั้งแต่วันที่" class="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none">
    <span class="text-xs text-slate-400">ถึง</span>
    <input id="auditEndDate" type="date" aria-label="ถึงวันที่" class="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none">
    <button id="auditApplyDateRangeBtn" type="button" class="px-3.5 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold cursor-pointer">แสดงข้อมูล</button>
  </div>

  <div id="auditPanelMonthRange" class="hidden rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 flex items-center gap-2 flex-wrap">
    <span class="text-xs font-semibold text-slate-600">ช่วงเดือน:</span>
    <select id="auditStartMonthSel" aria-label="เดือนเริ่มต้น" class="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 outline-none cursor-pointer">
      <?php foreach ($thaiFullMonths as $mNum => $mName): ?>
        <option value="<?= sprintf('%02d', $mNum) ?>"><?= $mName ?></option>
      <?php endforeach; ?>
    </select>
    <select id="auditStartYearSel" aria-label="ปีเริ่มต้น" class="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 outline-none cursor-pointer">
      <?php for ($y = $curYear; $y >= $curYear - 4; $y--): ?>
        <option value="<?= $y ?>"><?= $y + 543 ?> (<?= $y ?>)</option>
      <?php endfor; ?>
    </select>
    <span class="text-xs text-slate-400">ถึง</span>
    <select id="auditEndMonthSel" aria-label="เดือนสิ้นสุด" class="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 outline-none cursor-pointer">
      <?php foreach ($thaiFullMonths as $mNum => $mName): ?>
        <option value="<?= sprintf('%02d', $mNum) ?>"><?= $mName ?></option>
      <?php endforeach; ?>
    </select>
    <select id="auditEndYearSel" aria-label="ปีสิ้นสุด" class="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-700 outline-none cursor-pointer">
      <?php for ($y = $curYear; $y >= $curYear - 4; $y--): ?>
        <option value="<?= $y ?>"><?= $y + 543 ?> (<?= $y ?>)</option>
      <?php endfor; ?>
    </select>
    <button id="auditApplyMonthRangeBtn" type="button" class="px-3.5 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold cursor-pointer">แสดงข้อมูล</button>
  </div>

  <div id="auditPanelYear" class="hidden rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 flex items-center gap-2 flex-wrap">
    <span class="text-xs font-semibold text-slate-600">เลือกปีข้อมูล:</span>
    <select id="auditYearSel" aria-label="เลือกปี" class="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 outline-none cursor-pointer">
      <?php for ($y = $curYear; $y >= $curYear - 4; $y--): ?>
        <option value="<?= $y ?>">พ.ศ. <?= $y + 543 ?> (<?= $y ?>)</option>
      <?php endfor; ?>
    </select>
    <button id="auditApplyYearBtn" type="button" class="px-3.5 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold cursor-pointer">แสดงทั้งปี</button>
  </div>

  <!-- Row 2: Secondary Filters & Audit Thresholds -->
  <div class="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-2 pt-0.5">
    <select id="auditVehicleFilter" aria-label="กรองตามทะเบียนรถ" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
      <option value="">รถทุกคัน</option>
    </select>

    <select id="auditDriverBranchFilter" aria-label="กรองตามสาขาหรือคนขับ" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
      <option value="">ทุกสาขา / คนขับ</option>
    </select>

    <select id="auditFuelFilter" aria-label="กรองตามชนิดน้ำมัน" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
      <option value="">ทุกชนิดน้ำมัน</option>
    </select>

    <label class="flex items-center justify-between gap-1.5 px-2.5 py-1 rounded-xl border border-slate-200 bg-slate-50/70 text-xs text-slate-600" title="เกณฑ์มาตรฐานอัตราสิ้นเปลือง (ค่าเริ่มต้น 11.0 กม./ลิตร)">
      <span class="truncate">เกณฑ์ (กม./ล.)</span>
      <input id="auditBenchmarkInput" type="number" step="0.5" min="3" max="30" value="11.0" class="w-14 px-1.5 py-0.5 rounded-md border border-slate-300 bg-white text-right font-semibold text-slate-900 tabular-nums outline-none focus:border-brand-600">
    </label>

    <label class="flex items-center justify-between gap-1.5 px-2.5 py-1 rounded-xl border border-slate-200 bg-slate-50/70 text-xs text-slate-600" title="แจ้งเตือนเมื่อบิลมีค่า กม./ลิตร แย่กว่าค่าฐานเกินเปอร์เซ็นต์นี้ (ค่าเริ่มต้น 15%)">
      <span class="truncate">ต่ำกว่าเกณฑ์ (%)</span>
      <input id="auditThresholdInput" type="number" step="1" min="5" max="60" value="15" class="w-14 px-1.5 py-0.5 rounded-md border border-slate-300 bg-white text-right font-semibold text-rose-600 tabular-nums outline-none focus:border-brand-600">
    </label>

    <label class="flex items-center justify-between gap-1.5 px-2.5 py-1 rounded-xl border border-amber-200 bg-amber-50/60 text-xs text-amber-900" title="แจ้งเตือนเมื่อ กม./ลิตร สูงผิดปกติเกินค่านี้ (ตรวจไมล์กระโดด/เติมไม่เต็มถัง) และตัดออกไม่ให้ดึงค่าเฉลี่ย">
      <span class="truncate">สูงผิดปกติ (&gt;)</span>
      <input id="auditMaxKmlInput" type="number" step="0.5" min="5" max="40" value="15" class="w-14 px-1.5 py-0.5 rounded-md border border-amber-300 bg-white text-right font-semibold text-amber-800 tabular-nums outline-none focus:border-brand-600">
    </label>

    <label class="flex items-center justify-between gap-1.5 px-2.5 py-1 rounded-xl border border-slate-200 bg-slate-50/70 text-xs text-slate-600" title="ความจุถังอ้างอิงสำหรับแจ้งเตือนเมื่อเติมใกล้/เกินความจุถัง">
      <span class="truncate">ถังอ้างอิง (ลิตร)</span>
      <input id="auditTankCapInput" type="number" step="5" min="25" max="200" value="65" class="w-14 px-1.5 py-0.5 rounded-md border border-slate-300 bg-white text-right font-semibold text-slate-900 tabular-nums outline-none focus:border-brand-600">
    </label>
  </div>

  <!-- Row 3: Sorting Bar + Live Filtered Summary -->
  <div class="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
    <div class="flex items-center gap-2 flex-wrap">
      <span class="text-xs font-semibold text-slate-500">เรียงลำดับบิล:</span>
      <select id="auditSortSelect" aria-label="เกณฑ์การเรียงลำดับ" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
        <option value="txn_date">วันที่ทำรายการ</option>
        <option value="km_per_liter">อัตราสิ้นเปลือง (กม./ลิตร)</option>
        <option value="baht_per_km">ต้นทุน (บาท/กม.)</option>
        <option value="liters">ปริมาณน้ำมัน (ลิตร)</option>
        <option value="amount">ยอดเงินรวม (บาท)</option>
        <option value="delta_km">ระยะทางวิ่ง (กม.)</option>
        <option value="diff_pct">% ส่วนต่างจากเกณฑ์ / ความผิดปกติ</option>
      </select>
      <button id="auditSortDirBtn" type="button" title="สลับเรียง มาก→น้อย / น้อย→มาก" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
        <span id="auditSortDirLabel">มาก → น้อย (Desc)</span>
        <span id="auditSortDirIcon" class="font-bold text-brand-600">↓</span>
      </button>
    </div>

    <div id="auditLiveScopeBadge" class="text-xs text-slate-500 tabular-nums">กำลังโหลดข้อมูล...</div>
  </div>
</section>

<!-- 4 KPI Summary Cards (Beyond Averages) -->
<section class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4" aria-label="ตัวชี้วัดหลักการตรวจสอบน้ำมัน">
  <!-- KPI 1: True Efficiency -->
  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2.5">
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-1.5">
        <span class="text-xs sm:text-sm font-semibold text-slate-600">อัตราสิ้นเปลืองจริง (กม./ลิตร)</span>
        <span class="audit-tip" tabindex="0" data-tip="ค่าเฉลี่ยถ่วงน้ำหนัก = ระยะทางรวม ÷ ลิตรรวม (เฉพาะรอบที่ไมล์ถูกต้อง) · ค่ากลาง (Median) = ค่าตรงกลางรายบิล ช่วยลดผลจากบิลกระโดด">?</span>
      </div>
      <span id="kpiKmlTrendBadge" class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">-</span>
    </div>
    <div class="flex items-baseline gap-2">
      <span id="kpiKmlAvg" class="text-2xl sm:text-3xl font-bold text-brand-700 tabular-nums">-</span>
      <span class="text-xs text-slate-400">กม./ลิตร</span>
    </div>
    <div class="pt-2 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs tabular-nums">
      <div>
        <div class="text-[11px] text-slate-400">ค่ากลาง (Median)</div>
        <div id="kpiKmlMedian" class="font-semibold text-slate-800">-</div>
      </div>
      <div>
        <div class="text-[11px] text-slate-400">ช่วง Min – Max</div>
        <div id="kpiKmlMinMax" class="font-semibold text-slate-800">-</div>
      </div>
    </div>
  </article>

  <!-- KPI 2: Cost per km + Price vs Usage Diagnosis -->
  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2.5">
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-1.5">
        <span class="text-xs sm:text-sm font-semibold text-slate-600">ต้นทุนต่อระยะทาง (บาท/กม.)</span>
        <span class="audit-tip" tabindex="0" data-tip="เปรียบเทียบช่วงท้ายเทียบช่วงเริ่มต้น โดยแยกดูระหว่างการเปลี่ยนแปลงของ 'ราคาน้ำมัน/ลิตร' กับ 'อัตราการกินน้ำมันของรถ (ลิตร/100กม.)'">?</span>
      </div>
      <span id="kpiBpkDeltaBadge" class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">-</span>
    </div>
    <div class="flex items-baseline gap-2">
      <span id="kpiBpkAvg" class="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">-</span>
      <span class="text-xs text-slate-400">บาท/กม.</span>
    </div>
    <div class="pt-2 border-t border-slate-100 space-y-1 text-xs">
      <div id="kpiBpkCompare" class="text-slate-500 tabular-nums">เทียบช่วงเริ่มต้น: -</div>
      <div id="kpiBpkReason" class="font-semibold text-slate-700 leading-snug">-</div>
    </div>
  </article>

  <!-- KPI 3: Total Usage -->
  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2.5">
    <div class="flex items-center justify-between gap-2">
      <span class="text-xs sm:text-sm font-semibold text-slate-600">การใช้งานรวมในช่วง</span>
      <span id="kpiTotalTxnsBadge" class="tag-chip text-[11px]">0 ครั้ง</span>
    </div>
    <div class="flex items-baseline gap-2">
      <span id="kpiTotalAmount" class="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">-</span>
    </div>
    <div class="pt-2 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs tabular-nums">
      <div>
        <div class="text-[11px] text-slate-400">ระยะทางรวม</div>
        <div id="kpiTotalKm" class="font-semibold text-slate-800">-</div>
      </div>
      <div>
        <div class="text-[11px] text-slate-400">ปริมาณน้ำมันรวม</div>
        <div id="kpiTotalLiters" class="font-semibold text-slate-800">-</div>
      </div>
    </div>
  </article>

  <!-- KPI 4: Outliers / Audit Flags (Clickable) -->
  <button id="kpiOutlierCardBtn" type="button" class="text-left bg-white hover:bg-rose-50/40 rounded-2xl border border-rose-200/90 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2.5 transition-colors cursor-pointer">
    <div class="flex items-center justify-between gap-2 w-full">
      <div class="flex items-center gap-1.5">
        <span class="text-xs sm:text-sm font-semibold text-rose-700">รายการผิดปกติ (Audit Flags)</span>
        <span class="audit-tip" tabindex="0" data-tip="ตรวจจับอัตโนมัติ: (1) กม./ลิตรต่ำกว่าเกณฑ์/ค่ากลางเกิน % ที่ตั้งไว้ (2) เติมซ้ำถี่/ระยะสั้น (3) ลิตรใกล้หรือเกินความจุถัง (4) เลขไมล์ผิดปกติ">?</span>
      </div>
      <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">คลิกกรอง &darr;</span>
    </div>
    <div class="flex items-baseline gap-2">
      <span id="kpiOutlierCount" class="text-2xl sm:text-3xl font-bold text-rose-600 tabular-nums">-</span>
      <span class="text-xs text-slate-500">บิลต้องตรวจสอบ</span>
    </div>
    <div class="pt-2 border-t border-rose-100 flex items-center justify-between gap-2 text-xs w-full">
      <span id="kpiOutlierHigh" class="font-semibold text-rose-700">ผิดปกติสูง 0</span>
      <span id="kpiOutlierWarn" class="font-semibold text-amber-700">เฝ้าระวัง 0</span>
    </div>
  </button>
</section>

<!-- Charts Section (3 Deep Analytics Charts) -->
<section class="grid grid-cols-1 xl:grid-cols-2 gap-5" aria-label="กราฟวิเคราะห์เชิงลึก">
  <!-- Chart 1: Monthly Combo Chart -->
  <div class="bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col">
    <div class="px-5 pt-5 pb-3 flex items-start justify-between gap-2">
      <div>
        <h2 class="text-base font-semibold text-slate-900">1. แนวโน้มรายเดือน: ปริมาณลิตร vs อัตราสิ้นเปลือง (กม./ลิตร)</h2>
        <p class="text-xs text-slate-500 mt-0.5">เปรียบเทียบแท่งปริมาณน้ำมัน กับเส้น กม./ลิตร และเส้นประเกณฑ์มาตรฐาน (Benchmark)</p>
      </div>
    </div>
    <div class="px-5 pb-5 flex-1">
      <div class="relative h-72 w-full">
        <canvas id="auditMonthlyComboChart"></canvas>
      </div>
    </div>
  </div>

  <!-- Chart 2: Price vs Usage Impact -->
  <div class="bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col">
    <div class="px-5 pt-5 pb-3 flex items-start justify-between gap-2">
      <div>
        <h2 class="text-base font-semibold text-slate-900">2. แยกผลกระทบ: ราคาเฉลี่ย/ลิตร vs ต้นทุน บาท/กม.</h2>
        <p class="text-xs text-slate-500 mt-0.5">หากเส้นบาท/กม. พุ่งสูงกว่าราคาน้ำมัน แสดงว่ารถกินน้ำมันมากขึ้นหรือมีบิลผิดปกติ</p>
      </div>
    </div>
    <div class="px-5 pb-5 flex-1">
      <div class="relative h-72 w-full">
        <canvas id="auditPriceUsageChart"></canvas>
      </div>
    </div>
  </div>

  <!-- Chart 3: Per-Bill Scatter / Dispersion -->
  <div class="xl:col-span-2 bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col">
    <div class="px-5 pt-5 pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
      <div>
        <h2 class="text-base font-semibold text-slate-900">3. การกระจายตัวรายบิล (Min–Max / Outlier Scatter)</h2>
        <p class="text-xs text-slate-500 mt-0.5">แสดงค่า กม./ลิตร ของแต่ละบิลตามลำดับเวลา · จุดสีแดงคือบิลที่ต่ำกว่าเกณฑ์ Outlier (คลิกที่จุดเพื่อดูรายละเอียดบิล)</p>
      </div>
      <div class="flex items-center gap-3 text-xs text-slate-600 shrink-0">
        <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>ปกติ</span>
        <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-amber-500"></span>เฝ้าระวัง</span>
        <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-full bg-rose-600"></span>ผิดปกติ (Outlier)</span>
      </div>
    </div>
    <div class="px-5 pb-5 flex-1">
      <div class="relative h-72 w-full">
        <canvas id="auditScatterChart"></canvas>
      </div>
    </div>
  </div>
</section>

<!-- Monthly Breakdown Table (Sortable) -->
<section id="auditMonthlySection" class="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
  <div class="px-5 pt-5 pb-4 flex items-center justify-between gap-3 flex-wrap">
    <div>
      <h2 class="text-base font-semibold text-slate-900">ตารางเปรียบเทียบสรุปรายเดือน (Monthly Breakdown)</h2>
      <p class="text-xs text-slate-500 mt-0.5">คลิกที่หัวคอลัมน์เพื่อเรียงลำดับ มาก → น้อย / น้อย → มาก · คลิกป้ายจำนวนบิลผิดปกติเพื่อกรองดูบิลของเดือนนั้น</p>
    </div>
    <span id="auditMonthlyCountBadge" class="tag-chip">0 เดือน</span>
  </div>
  <div class="overflow-x-auto">
    <table class="data-table">
      <thead>
        <tr>
          <th class="sortable-th monthly-sort-th" data-msort="month">เดือน/ปี<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th monthly-sort-th" data-msort="distance_km">ระยะทางวิ่ง (กม.)<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th monthly-sort-th" data-msort="liters">น้ำมันที่ใช้ (ลิตร)<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th monthly-sort-th" data-msort="km_per_liter">
            กม./ลิตร (เฉลี่ย) + % MoM
            <span class="audit-tip ml-0.5" tabindex="0" data-tip="% MoM = ((กม./ลิตรเดือนนี้ - เดือนก่อนหน้า) ÷ เดือนก่อนหน้า) × 100 · บวกสีเขียว = ประหยัดขึ้น">?</span>
            <span class="sort-ind">⇅</span>
          </th>
          <th class="text-center sortable-th monthly-sort-th" data-msort="min_kml">กม./ลิตร (Min–Max)<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th monthly-sort-th" data-msort="txns">จำนวนครั้ง<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th monthly-sort-th" data-msort="avg_price">ราคาเฉลี่ย/ลิตร<span class="sort-ind">⇅</span></th>
          <th class="text-center sortable-th monthly-sort-th" data-msort="baht_per_km">ต้นทุน (บาท/กม.)<span class="sort-ind">⇅</span></th>
          <th class="text-center sortable-th monthly-sort-th" data-msort="outlier_count">บิลผิดปกติ<span class="sort-ind">⇅</span></th>
        </tr>
      </thead>
      <tbody id="auditMonthlyBody">
        <tr><td colspan="9" class="empty-state">กำลังโหลดข้อมูล...</td></tr>
      </tbody>
      <tfoot id="auditMonthlyFoot"></tfoot>
    </table>
  </div>
</section>

<!-- Audit & Transaction Log Table (Sortable) -->
<section id="auditLogSection" class="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
  <div class="px-5 pt-5 pb-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
    <div>
      <h2 class="text-base font-semibold text-slate-900">ตารางรายการเติมน้ำมันและตรวจสอบบิลผิดปกติ (Audit &amp; Transaction Log)</h2>
      <p class="text-xs text-slate-500 mt-0.5">คลิกที่หัวคอลัมน์เพื่อเรียง มาก → น้อย / น้อย → มาก หรือคลิกที่แถวเพื่อเปิดดูรายละเอียดบิลและการตรวจสอบเชิงลึก</p>
    </div>
    <div class="flex items-center gap-2 flex-wrap">
      <span id="auditLogCountSummary" class="tag-chip">แสดง 0 จาก 0 รายการ</span>
      <span id="auditMonthChipWrap" class="hidden inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 text-xs font-semibold">
        <span id="auditMonthChipText"></span>
        <button id="auditClearMonthChipBtn" type="button" class="text-sky-600 hover:text-sky-900 font-bold cursor-pointer">&times;</button>
      </span>
    </div>
  </div>

  <!-- Tabs + Search -->
  <div class="no-print px-5 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
    <div class="flex items-center gap-2 overflow-x-auto no-scrollbar" role="tablist">
      <button type="button" class="table-tab audit-log-tab active" data-tab="all">
        <span class="table-tab-dot" style="--tab-color:#0d6b57"></span>
        <span>บิลทั้งหมด</span>
        <span id="auditTabAllCnt" class="table-tab-count">0</span>
      </button>
      <button type="button" class="table-tab audit-log-tab" data-tab="outliers">
        <span class="table-tab-dot" style="--tab-color:#dc2626"></span>
        <span>เฉพาะบิลผิดปกติ</span>
        <span id="auditTabOutlierCnt" class="table-tab-count">0</span>
      </button>
      <button type="button" class="table-tab audit-log-tab" data-tab="high_only">
        <span class="table-tab-dot" style="--tab-color:#b91c1c"></span>
        <span>ผิดปกติสูง (แดง)</span>
        <span id="auditTabHighCnt" class="table-tab-count">0</span>
      </button>
    </div>

    <div class="relative w-full sm:w-72">
      <svg class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input id="auditSearchInput" type="search" placeholder="ค้นหาทะเบียนรถ, คนขับ, ปั๊ม, ใบกำกับ..." class="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-600/15 outline-none text-sm transition-all">
    </div>
  </div>

  <div class="overflow-x-auto">
    <table class="data-table">
      <thead>
        <tr>
          <th class="sortable-th log-sort-th" data-sort="txn_date">วันที่<span class="sort-ind">⇅</span></th>
          <th>ทะเบียนรถ / คนขับ</th>
          <th class="text-right sortable-th log-sort-th" data-sort="delta_km">เลขไมล์ &amp; ระยะทาง<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th log-sort-th" data-sort="liters">ลิตร<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th log-sort-th" data-sort="amount">ยอดเงิน<span class="sort-ind">⇅</span></th>
          <th class="text-center sortable-th log-sort-th" data-sort="km_per_liter">กม./ลิตร<span class="sort-ind">⇅</span></th>
          <th class="text-center sortable-th log-sort-th" data-sort="baht_per_km">บาท/กม.<span class="sort-ind">⇅</span></th>
          <th class="sortable-th log-sort-th" data-sort="diff_pct">สถานะ / เหตุผลแจ้งเตือน<span class="sort-ind">⇅</span></th>
          <th class="text-center no-print">รายละเอียด</th>
        </tr>
      </thead>
      <tbody id="auditLogBody">
        <tr><td colspan="9" class="empty-state">กำลังโหลดรายการเติมน้ำมัน...</td></tr>
      </tbody>
    </table>
  </div>

  <!-- Pagination Footer -->
  <div class="no-print px-5 py-3.5 border-t border-slate-100 flex items-center justify-between gap-3 flex-wrap bg-slate-50/60">
    <div id="auditPageInfo" class="text-xs text-slate-500">แสดง 0 รายการ</div>
    <div class="flex items-center gap-2">
      <button id="auditPrevPageBtn" type="button" class="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold text-slate-700 cursor-pointer">&lsaquo; ก่อนหน้า</button>
      <span id="auditPageIndicator" class="text-xs font-semibold text-slate-700 tabular-nums">หน้า 1 / 1</span>
      <button id="auditNextPageBtn" type="button" class="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold text-slate-700 cursor-pointer">ถัดไป &rsaquo;</button>
    </div>
  </div>
</section>

<?php renderLayoutEnd(true, 'รายละเอียดการตรวจสอบบิลน้ำมัน'); ?>
