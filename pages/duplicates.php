<?php
declare(strict_types=1);
date_default_timezone_set('Asia/Bangkok');

require_once dirname(__DIR__) . '/includes/layout.php';

renderLayoutStart([
    'active' => 'duplicates',
    'title' => 'ตรวจเช็ครายการซ้ำ (ser_fleet_card)',
    'heading' => 'ตรวจเช็คและจัดการรายการซ้ำ',
    'script' => 'assets/duplicates.js',
]);
?>

<!-- Success Banner -->
<div id="dupSuccessBanner" class="hidden rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 px-5 py-4 flex items-center justify-between gap-4 flex-wrap">
  <div class="flex items-start gap-3">
    <span class="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 grid place-items-center shrink-0">
      <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
    </span>
    <div>
      <div id="dupSuccessTitle" class="font-bold text-sm sm:text-base">ลบรายการซ้ำสำเร็จ</div>
      <div id="dupSuccessDetail" class="text-xs sm:text-sm text-emerald-800/90 mt-0.5"></div>
    </div>
  </div>
  <div class="flex items-center gap-2">
    <a href="vehicles.php" class="px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs sm:text-sm font-semibold transition-colors">กลับไปดูวิเคราะห์รายคัน &rarr;</a>
  </div>
</div>

<!-- KPI Summary Strip -->
<section class="grid grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4" aria-label="สรุปผลการตรวจรายการซ้ำ">
  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col gap-1.5">
    <span class="text-xs sm:text-sm font-medium text-slate-500">กลุ่มรายการซ้ำที่พบ</span>
    <span id="dupKpiGroups" class="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">-</span>
    <span id="dupKpiScanned" class="text-xs text-slate-500">สแกนทั้งหมด - รายการ</span>
  </article>

  <article class="bg-white rounded-2xl border border-rose-200/90 p-4 sm:p-5 shadow-xs flex flex-col gap-1.5">
    <span class="text-xs sm:text-sm font-medium text-rose-700">แถวซ้ำที่แนะนำให้ลบ</span>
    <span id="dupKpiRecRows" class="text-2xl sm:text-3xl font-bold text-rose-600 tabular-nums">-</span>
    <span id="dupKpiRecDetail" class="text-xs text-slate-500">ซ้ำแน่นอน - · น่าสงสัยสูง - กลุ่ม</span>
  </article>

  <article class="bg-white rounded-2xl border border-amber-200/90 p-4 sm:p-5 shadow-xs flex flex-col gap-1.5">
    <span class="text-xs sm:text-sm font-medium text-amber-800">ยอดเงินที่เบิ้ลเกินมา</span>
    <span id="dupKpiExcessAmt" class="text-2xl sm:text-3xl font-bold text-amber-600 tabular-nums">-</span>
    <span id="dupKpiExcessLiters" class="text-xs text-slate-500">ปริมาณเกินมา - ลิตร</span>
  </article>

  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col gap-1.5">
    <span class="text-xs sm:text-sm font-medium text-slate-500">รถที่พบรายการซ้ำ</span>
    <span id="dupKpiVehicles" class="text-2xl sm:text-3xl font-bold text-brand-700 tabular-nums">-</span>
    <span id="dupKpiSameDay" class="text-xs text-slate-500">เติมซ้ำวันเดียว/ยอดเท่ากัน - กลุ่ม</span>
  </article>
</section>

<!-- Controls & Bulk Action Bar -->
<section class="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 sm:p-5 space-y-4">
  <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
    <div>
      <h2 class="text-base font-semibold text-slate-900">รายการซ้ำในตาราง <span class="font-mono text-brand-700">ser_fleet_card</span></h2>
      <p class="text-xs text-slate-500 mt-0.5">จัดกลุ่มเทียบแถวต่อแถว (รวมถึงกรณีทะเบียนมีเครื่องหมาย <span class="font-mono">_</span> นำหน้า เช่น <span class="font-mono">_ถอ999</span> กับ <span class="font-mono">ถอ999</span>) พร้อมเก็บแถวต้นฉบับไว้ให้อัตโนมัติ</p>
    </div>
    <div class="flex items-center gap-2 flex-wrap">
      <button id="dupScanAllToggleBtn" type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>
        <span id="dupScanAllLabel">สแกนทั้งฐานข้อมูล (ทุกเดือน)</span>
      </button>
      <button id="dupExportCsvBtn" type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        ส่งออก CSV
      </button>
    </div>
  </div>

  <!-- Filter Tabs -->
  <div class="flex items-center gap-2 overflow-x-auto no-scrollbar" role="tablist">
    <button type="button" class="table-tab dup-filter-tab active" data-tab="all">
      <span class="table-tab-dot" style="--tab-color:#0d6b57"></span>
      <span>ทั้งหมด</span>
      <span id="dupTabAllCnt" class="table-tab-count">0</span>
    </button>
    <button type="button" class="table-tab dup-filter-tab" data-tab="confirmed">
      <span class="table-tab-dot" style="--tab-color:#dc2626"></span>
      <span>ซ้ำแน่นอน / เลขใบกำกับซ้ำ</span>
      <span id="dupTabConfirmedCnt" class="table-tab-count">0</span>
    </button>
    <button type="button" class="table-tab dup-filter-tab" data-tab="same_liters">
      <span class="table-tab-dot" style="--tab-color:#f59e0b"></span>
      <span>น่าสงสัยสูง (ยอด+ลิตรเท่ากัน)</span>
      <span id="dupTabSuspectCnt" class="table-tab-count">0</span>
    </button>
    <button type="button" class="table-tab dup-filter-tab" data-tab="same_day_amount">
      <span class="table-tab-dot" style="--tab-color:#0284c7"></span>
      <span>วัน/ยอดเท่ากัน (ตรวจเอง)</span>
      <span id="dupTabSameDayCnt" class="table-tab-count">0</span>
    </button>
  </div>

  <!-- Search + Bulk Action Bar -->
  <div class="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
    <div class="relative flex-1 min-w-0 md:max-w-sm">
      <svg class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input id="dupSearchInput" type="search" placeholder="ค้นหาทะเบียนรถ, เลขใบกำกับ, สถานี, ID..." class="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-600/15 outline-none text-sm transition-all">
    </div>

    <div class="flex items-center gap-2 flex-wrap">
      <button id="dupSelectRecBtn" type="button" class="px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold transition-colors cursor-pointer">
        เลือกแถวซ้ำที่แนะนำทั้งหมด
      </button>
      <button id="dupClearSelBtn" type="button" class="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-medium transition-colors cursor-pointer">
        ล้างการเลือก
      </button>
      <button id="dupCopySqlBtn" type="button" disabled class="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed text-slate-700 text-xs font-semibold transition-colors cursor-pointer">
        คัดลอก SQL ลบ
      </button>
      <button id="dupDeleteSelectedBtn" type="button" disabled class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold shadow-xs transition-colors cursor-pointer">
        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
        <span id="dupDeleteBtnLabel">ลบที่เลือก (0)</span>
      </button>
    </div>
  </div>
</section>

<!-- Duplicate Groups Container -->
<section id="dupGroupsContainer" class="space-y-4" aria-label="รายการกลุ่มข้อมูลซ้ำ">
  <div class="bg-white rounded-2xl border border-slate-200/80 p-10 text-center text-slate-400 text-sm">กำลังสแกนหารายการซ้ำในฐานข้อมูล...</div>
</section>

<?php renderLayoutEnd(true, 'ยืนยันการลบรายการซ้ำ'); ?>
