<?php
declare(strict_types=1);
date_default_timezone_set('Asia/Bangkok');

require_once dirname(__DIR__) . '/includes/layout.php';

renderLayoutStart([
    'active' => 'unified',
    'title' => 'รวมข้อมูลทุกตาราง (Unified Data)',
    'heading' => 'รวมข้อมูลทุกตาราง (Plans + Morning Talk + Fleet Card)',
    'script' => 'assets/unified.js',
    'hide_period_filter' => true,
]);
?>

<!-- Filter & Control Bar -->
<section class="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 space-y-3" aria-label="ตัวกรองข้อมูลรวมทุกตาราง">
  <div class="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5">
    <div class="flex items-center gap-2 flex-wrap">
      <label class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
        <span>เดือน:</span>
        <select id="uniMonthSelect" aria-label="เลือกเดือน" class="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-800 focus:border-brand-600 outline-none cursor-pointer">
          <option value="">กำลังโหลด...</option>
        </select>
      </label>

      <div class="inline-flex items-center gap-1.5 flex-wrap">
        <input id="uniStartDate" type="date" aria-label="ตั้งแต่วันที่" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none">
        <span class="text-xs text-slate-400">ถึง</span>
        <input id="uniEndDate" type="date" aria-label="ถึงวันที่" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none">
        <button id="uniApplyDateBtn" type="button" class="px-3 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold cursor-pointer">กรองวันที่</button>
        <button id="uniResetDateBtn" type="button" class="hidden px-2.5 py-1.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold cursor-pointer">ดูทั้งเดือน</button>
      </div>
    </div>

    <div class="flex items-center gap-2 flex-wrap">
      <button id="uniRefreshBtn" type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><polyline points="21 3 21 8 16 8"/></svg>
        รีเฟรช
      </button>
      <button id="uniExportCsvBtn" type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-brand-600 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold cursor-pointer">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        ส่งออก CSV
      </button>
    </div>
  </div>

  <!-- Secondary Filters -->
  <div class="pt-2.5 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
    <select id="uniBranchFilter" aria-label="กรองตามสาขา" class="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
      <option value="">ทุกสาขา</option>
    </select>

    <select id="uniVehicleFilter" aria-label="กรองตามทะเบียนรถ" class="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
      <option value="">รถทุกคัน</option>
    </select>

    <select id="uniMatchFilter" aria-label="กรองตามสถานะการเชื่อมตาราง" class="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
      <option value="all">ทุกสถานะตาราง (รวมทั้งหมด)</option>
      <option value="all3">ครบทั้ง 3 ตาราง (Plans + MT + Fleet)</option>
      <option value="has_mt">เฉพาะที่มี Morning Talk</option>
      <option value="has_fc">เฉพาะที่มีเติมน้ำมัน (Fleet Card)</option>
      <option value="has_plan">เฉพาะที่มีแผนงาน (Plans)</option>
      <option value="missing_mt">ขาด Morning Talk (มีงาน/เติมน้ำมันแต่ไม่ลง MT)</option>
      <option value="fc_no_plan">เติมน้ำมันวันที่ไม่มีแผนงาน</option>
    </select>

    <div class="relative">
      <svg class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input id="uniSearchInput" type="search" placeholder="ค้นหาทะเบียน, คนขับ, สาขา, SO, ปั๊ม..." class="w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-brand-600 outline-none text-xs sm:text-sm">
    </div>
  </div>

  <!-- Formula Strip -->
  <div class="rounded-xl bg-emerald-50/70 border border-emerald-200/80 px-3.5 py-2 text-xs text-emerald-950 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
    <div>
      <span class="font-semibold">สูตรรอบเติมน้ำมัน × แผนงาน (ser_plans):</span>
      <span>ลิตรเฉลี่ย/วัน = ลิตรที่เติมวันแรกของรอบ ÷ จำนวนวันที่มีงานใน <code class="font-mono bg-white/80 px-1 rounded">ser_plans</code> ก่อนเติมรอบถัดไป (วันไม่มีงานไม่นำมาคิด) → กม./ลิตร = ระยะทางวันนั้น (<code class="font-mono bg-white/80 px-1 rounded">ser_morning_talk</code>) ÷ ลิตรเฉลี่ย/วัน</span>
    </div>
  </div>
</section>

<!-- 4 KPI Cards (Overview of all 3 tables) -->
<section class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4" aria-label="สรุปข้อมูลทั้ง 3 ตาราง">
  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2">
    <div class="flex items-center justify-between">
      <span class="text-xs sm:text-sm font-medium text-slate-500">รายการรวม (รถ × วัน)</span>
      <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">3 ตาราง</span>
    </div>
    <div class="flex items-baseline gap-2">
      <span id="uniKpiTotalRows" class="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">-</span>
      <span id="uniKpiTotalVeh" class="text-xs text-slate-500">(- คัน)</span>
    </div>
    <div id="uniKpiAll3" class="text-xs text-emerald-700 font-medium">ครบทั้ง 3 ตาราง: - รายการ</div>
  </article>

  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2">
    <div class="flex items-center justify-between">
      <span class="text-xs sm:text-sm font-medium text-slate-500">แผนงานบริการ</span>
      <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">ser_plans</span>
    </div>
    <div class="flex items-baseline gap-2">
      <span id="uniKpiPlans" class="text-2xl sm:text-3xl font-bold text-indigo-700 tabular-nums">-</span>
      <span class="text-xs text-slate-400">งาน</span>
    </div>
    <div id="uniKpiPlansMeta" class="text-xs text-slate-500">เสร็จแล้ว - งาน · - คัน</div>
  </article>

  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2">
    <div class="flex items-center justify-between">
      <span class="text-xs sm:text-sm font-medium text-slate-500">Morning Talk (ระยะทาง)</span>
      <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">ser_morning_talk</span>
    </div>
    <div class="flex items-baseline gap-2">
      <span id="uniKpiMtKm" class="text-2xl sm:text-3xl font-bold text-emerald-700 tabular-nums">-</span>
      <span class="text-xs text-slate-400">กม.</span>
    </div>
    <div id="uniKpiMtMeta" class="text-xs text-slate-500">ลงข้อมูล - เที่ยว · - คัน</div>
  </article>

  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2">
    <div class="flex items-center justify-between">
      <span class="text-xs sm:text-sm font-medium text-slate-500">เติมน้ำมันฟลีทการ์ด</span>
      <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-800">ser_fleet_card</span>
    </div>
    <div class="flex items-baseline gap-2">
      <span id="uniKpiFcAmount" class="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">-</span>
    </div>
    <div id="uniKpiFcMeta" class="text-xs text-slate-500">- ลิตร · - บิล · - คัน</div>
  </article>
</section>

<!-- Main Tabbed Unified Table Section -->
<section class="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden" aria-label="ตารางรวมข้อมูลทุกตาราง">
  <div class="px-5 pt-4 pb-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
    <div class="flex items-center gap-2 overflow-x-auto no-scrollbar" role="tablist">
      <button type="button" class="table-tab uni-view-tab active" data-view="daily">
        <span class="table-tab-dot" style="--tab-color:#059669"></span>
        <span>รวมรายวัน × รายคัน (3 ตาราง)</span>
        <span id="uniTabDailyCnt" class="table-tab-count">0</span>
      </button>
      <button type="button" class="table-tab uni-view-tab" data-view="vehicles">
        <span class="table-tab-dot" style="--tab-color:#0284c7"></span>
        <span>สรุปรวมรายคัน (360°)</span>
        <span id="uniTabVehCnt" class="table-tab-count">0</span>
      </button>
      <button type="button" class="table-tab uni-view-tab" data-view="alerts">
        <span class="table-tab-dot" style="--tab-color:#dc2626"></span>
        <span>แจ้งเตือนข้อมูลไม่ครบ</span>
        <span id="uniTabAlertCnt" class="table-tab-count">0</span>
      </button>
    </div>

    <div class="flex items-center gap-2 text-[11px] text-slate-500 flex-wrap">
      <span class="inline-flex items-center gap-1"><span class="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold">P</span> Plans</span>
      <span class="inline-flex items-center gap-1"><span class="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold">MT</span> Morning Talk</span>
      <span class="inline-flex items-center gap-1"><span class="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 font-semibold">FC</span> Fleet Card</span>
    </div>
  </div>

  <!-- View 1: Daily x Vehicle Unified Table -->
  <div id="uniDailyView">
    <div class="overflow-x-auto">
      <table class="data-table">
        <thead>
          <tr>
            <th>วันที่</th>
            <th>ทะเบียนรถ / สาขา / คนขับ</th>
            <th class="text-center">ตารางที่พบ</th>
            <th class="text-center">แผนงาน (Plans)</th>
            <th class="text-center">ไมล์ Morning Talk</th>
            <th class="text-right">ระยะทาง (กม.)</th>
            <th class="text-right">เติมจริง (ลิตร)</th>
            <th class="text-right">ลิตรเฉลี่ย/วัน (รอบ)</th>
            <th class="text-center">กม./ลิตร (รอบเติม)</th>
          </tr>
        </thead>
        <tbody id="uniDailyBody">
          <tr><td colspan="9" class="empty-state">กำลังรวมข้อมูลจากทั้ง 3 ตาราง...</td></tr>
        </tbody>
      </table>
    </div>
    <div class="px-5 py-3 border-t border-slate-100 flex items-center justify-between gap-3 flex-wrap bg-slate-50/60">
      <div id="uniPageInfo" class="text-xs text-slate-500">แสดง 0 รายการ</div>
      <div class="flex items-center gap-2">
        <button id="uniPrevPageBtn" type="button" class="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold text-slate-700 cursor-pointer">&lsaquo; ก่อนหน้า</button>
        <span id="uniPageIndicator" class="text-xs font-semibold text-slate-700 tabular-nums">หน้า 1 / 1</span>
        <button id="uniNextPageBtn" type="button" class="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold text-slate-700 cursor-pointer">ถัดไป &rsaquo;</button>
      </div>
    </div>
  </div>

  <!-- View 2: Vehicle Master 360 Table -->
  <div id="uniVehiclesView" class="hidden">
    <div class="overflow-x-auto">
      <table class="data-table">
        <thead>
          <tr>
            <th>ทะเบียนรถ / CAR ID</th>
            <th>สาขา / คนขับ</th>
            <th class="text-center">แผนงาน (เสร็จ/รวม)</th>
            <th class="text-center">วันลง Morning Talk</th>
            <th class="text-right">ระยะทาง MT (กม.)</th>
            <th class="text-right">เติมน้ำมัน (ลิตร)</th>
            <th class="text-right">ค่าน้ำมันรวม (฿)</th>
            <th class="text-center">กม./ลิตร (MTD)</th>
            <th class="text-center">บาท/กม.</th>
            <th class="text-right">บาท/งาน</th>
          </tr>
        </thead>
        <tbody id="uniVehiclesBody">
          <tr><td colspan="10" class="empty-state">กำลังโหลดข้อมูล...</td></tr>
        </tbody>
      </table>
    </div>
  </div>

  <!-- View 3: Missing Data Alerts -->
  <div id="uniAlertsView" class="hidden">
    <div class="px-5 py-3 bg-rose-50/50 border-b border-rose-100 flex items-center justify-between gap-2 flex-wrap">
      <div class="flex items-center gap-1.5 flex-wrap text-xs" id="uniAlertTypeFilters">
        <button type="button" class="mini-tab uni-alert-filter active px-2.5 py-1 rounded-md font-medium" data-atype="all">ทั้งหมด</button>
        <button type="button" class="mini-tab uni-alert-filter px-2.5 py-1 rounded-md font-medium" data-atype="missing_mt">ขาด Morning Talk</button>
        <button type="button" class="mini-tab uni-alert-filter px-2.5 py-1 rounded-md font-medium" data-atype="missing_mt_end">รอไมล์สิ้นสุด</button>
        <button type="button" class="mini-tab uni-alert-filter px-2.5 py-1 rounded-md font-medium" data-atype="invalid_mt_odo">ไมล์ผิดปกติ</button>
        <button type="button" class="mini-tab uni-alert-filter px-2.5 py-1 rounded-md font-medium" data-atype="before_first_refuel">ก่อนวันเติมครั้งแรก</button>
        <button type="button" class="mini-tab uni-alert-filter px-2.5 py-1 rounded-md font-medium" data-atype="cycle_no_plans">เติมแต่ไม่มีงาน</button>
        <button type="button" class="mini-tab uni-alert-filter px-2.5 py-1 rounded-md font-medium" data-atype="open_cycle">รอบยังไม่ปิด</button>
      </div>
      <span id="uniAlertSummaryText" class="text-xs font-semibold text-rose-700">0 รายการ</span>
    </div>
    <div class="overflow-x-auto">
      <table class="data-table">
        <thead>
          <tr>
            <th>วันที่</th>
            <th>ทะเบียนรถ / สาขา / คนขับ</th>
            <th>ประเภทข้อมูลไม่ครบ</th>
            <th>รายละเอียดสิ่งที่ขาด / ผลกระทบ</th>
          </tr>
        </thead>
        <tbody id="uniAlertsBody">
          <tr><td colspan="4" class="empty-state">ไม่พบข้อมูลไม่ครบในช่วงที่เลือก</td></tr>
        </tbody>
      </table>
    </div>
  </div>
</section>

<?php renderLayoutEnd(true, 'รายละเอียดข้อมูลรวมทั้ง 3 ตาราง'); ?>
