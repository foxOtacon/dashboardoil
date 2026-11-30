<?php
declare(strict_types=1);
date_default_timezone_set('Asia/Bangkok');

require_once dirname(__DIR__) . '/includes/layout.php';

renderLayoutStart([
    'active' => 'overview',
    'title' => 'ภาพรวมการใช้น้ำมัน',
    'heading' => 'ภาพรวมการใช้น้ำมันรถ',
    'script' => 'assets/overview.js',
]);
?>

<!-- KPI Summary Cards -->
<section class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4" aria-label="สรุปตัวชี้วัดหลัก">
  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col gap-2.5">
    <div class="flex items-center justify-between">
      <span class="text-sm font-medium text-slate-500">ยอดค่าน้ำมันรวม (รวม VAT)</span>
      <span class="w-9 h-9 rounded-xl bg-brand-50 text-brand-600 grid place-items-center">
        <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
      </span>
    </div>
    <div class="flex items-baseline gap-2 flex-wrap">
      <span id="kpiTotalAmount" class="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums tracking-tight">-</span>
      <span id="kpiAmountDelta" class="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">-</span>
    </div>
    <div id="kpiVatBreakdown" class="text-xs text-slate-500">ก่อน VAT - · VAT -</div>
  </article>

  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col gap-2.5">
    <div class="flex items-center justify-between">
      <span class="text-sm font-medium text-slate-500">ปริมาณน้ำมันรวม</span>
      <span class="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 grid place-items-center">
        <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>
      </span>
    </div>
    <div class="flex items-baseline gap-2 flex-wrap">
      <span id="kpiTotalLiters" class="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums tracking-tight">-</span>
      <span id="kpiAvgPrice" class="text-xs font-semibold px-2 py-0.5 rounded-full bg-sky-100 text-sky-700">- ฿/ลิตร</span>
    </div>
    <div id="kpiTxnMeta" class="text-xs text-slate-500">เติมทั้งหมด - ครั้ง</div>
  </article>

  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col gap-2.5">
    <div class="flex items-center justify-between">
      <span class="text-sm font-medium text-slate-500">รถที่ใช้น้ำมัน & วงเงินบัตร</span>
      <span class="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 grid place-items-center">
        <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/></svg>
      </span>
    </div>
    <div class="flex items-baseline gap-2 flex-wrap">
      <span id="kpiVehicles" class="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums tracking-tight">-</span>
      <span id="kpiAvgLimitUtil" class="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">เฉลี่ย 0% วงเงิน</span>
    </div>
    <div id="kpiAvgPerVehicle" class="text-xs text-slate-500">เฉลี่ย - บาท/คัน</div>
  </article>

  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col gap-2.5">
    <div class="flex items-center justify-between">
      <span class="text-sm font-medium text-slate-500">ต้นทุนน้ำมันต่อแผนงาน</span>
      <span class="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 grid place-items-center">
        <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/><path d="m9 16 2 2 4-4"/></svg>
      </span>
    </div>
    <div class="flex items-baseline gap-2 flex-wrap">
      <span id="kpiCostPerPlan" class="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums tracking-tight">-</span>
      <span id="kpiLitersPerPlan" class="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">- ลิตร/งาน</span>
    </div>
    <div id="kpiPlansSummary" class="text-xs text-slate-500">เชื่อมโยง ser_plans: - แผนงาน</div>
  </article>
</section>

<!-- Smart Audit Alerts Strip -->
<section class="grid grid-cols-2 lg:grid-cols-4 gap-3" aria-label="จุดควรตรวจสอบอัตโนมัติ">
  <a href="vehicles.php?filter=over_limit" class="bg-white hover:bg-rose-50/40 rounded-2xl border border-slate-200/80 hover:border-rose-200 px-4 py-3.5 transition-all flex items-center justify-between gap-3">
    <div class="min-w-0">
      <div class="text-xs font-medium text-slate-500 truncate">รถเกิน / ใกล้เต็มวงเงิน</div>
      <div id="alertLimitCount" class="text-xl font-bold text-rose-600 tabular-nums mt-0.5">-</div>
      <div class="text-[11px] text-slate-400">≥ 85% ของวงเงินบัตร/เดือน</div>
    </div>
    <span class="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 grid place-items-center shrink-0">
      <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
    </span>
  </a>

  <a href="transactions.php?tab=same_day_repeat" class="bg-white hover:bg-amber-50/40 rounded-2xl border border-slate-200/80 hover:border-amber-200 px-4 py-3.5 transition-all flex items-center justify-between gap-3">
    <div class="min-w-0">
      <div class="text-xs font-medium text-slate-500 truncate">เติมซ้ำในวันเดียวกัน</div>
      <div id="alertRepeatCount" class="text-xl font-bold text-amber-600 tabular-nums mt-0.5">-</div>
      <div class="text-[11px] text-slate-400">รายการที่รถเติม ≥ 2 ครั้ง/วัน</div>
    </div>
    <span class="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 grid place-items-center shrink-0">
      <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>
    </span>
  </a>

  <a href="transactions.php?tab=missing_odometer" class="bg-white hover:bg-slate-50 rounded-2xl border border-slate-200/80 hover:border-slate-300 px-4 py-3.5 transition-all flex items-center justify-between gap-3">
    <div class="min-w-0">
      <div class="text-xs font-medium text-slate-500 truncate">ไม่บันทึกเลขกิโลเมตร</div>
      <div id="alertMissingOdoCount" class="text-xl font-bold text-slate-700 tabular-nums mt-0.5">-</div>
      <div class="text-[11px] text-slate-400">รายการที่เลขไมล์เป็น 0</div>
    </div>
    <span class="w-8 h-8 rounded-xl bg-slate-100 text-slate-600 grid place-items-center shrink-0">
      <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>
    </span>
  </a>

  <a href="transactions.php?tab=no_plan_on_day" class="bg-white hover:bg-sky-50/40 rounded-2xl border border-slate-200/80 hover:border-sky-200 px-4 py-3.5 transition-all flex items-center justify-between gap-3">
    <div class="min-w-0">
      <div class="text-xs font-medium text-slate-500 truncate">เติมวันที่ไม่มีแผนงาน</div>
      <div id="alertNoPlanCount" class="text-xl font-bold text-sky-700 tabular-nums mt-0.5">-</div>
      <div class="text-[11px] text-slate-400">ไม่พบงานใน ser_plans วันนั้น</div>
    </div>
    <span class="w-8 h-8 rounded-xl bg-sky-50 text-sky-600 grid place-items-center shrink-0">
      <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
    </span>
  </a>
</section>

<!-- 3-Month Month-by-Month Comparison Section -->
<section class="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden" aria-label="รายงานค่าน้ำมันฟลีทการ์ด 3 เดือนย้อนหลัง">
  <div class="px-5 pt-5 pb-4 flex items-center justify-between gap-3 flex-wrap border-b border-slate-100">
    <div>
      <h2 class="text-base font-semibold text-slate-900">รายงานค่าน้ำมันฟลีทการ์ด 3 เดือนย้อนหลัง</h2>
      <p id="cmp3mSubtitle" class="text-xs text-slate-500 mt-0.5">เทียบทีละเดือนครบทุกมิติ: ค่าน้ำมัน, จำนวนลิตร, ระยะทาง, ราคา/ลิตร, กม./ลิตร และ บาท/กม.</p>
    </div>
    <div class="flex items-center gap-2 flex-wrap">
      <div class="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200/70">
        <button type="button" class="mini-tab cmp3m-view-tab active px-2.5 sm:px-3 py-1 rounded-md text-xs font-medium" data-view="full">ตารางรายงานเต็ม (3 เดือน)</button>
        <button type="button" class="mini-tab cmp3m-view-tab px-2.5 sm:px-3 py-1 rounded-md text-xs font-medium" data-view="compact">ตารางสรุปย่อ</button>
      </div>
      <button id="export3mCsvBtn" type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        ส่งออก CSV 3 เดือน
      </button>
    </div>
  </div>

  <!-- 3 Side-by-Side Month Cards -->
  <div id="cmp3mCards" class="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-3 gap-3.5 bg-slate-50/50 border-b border-slate-100">
    <div class="rounded-xl border border-slate-200/80 bg-white p-4 text-xs text-slate-400">กำลังโหลดข้อมูล 3 เดือน...</div>
  </div>

  <!-- Full 3-Month Matrix Report (Excel-style layout) -->
  <div id="cmp3mFullWrap" class="overflow-x-auto">
    <table class="report-3m">
      <thead id="cmp3mFullHead"></thead>
      <tbody id="cmp3mFullBody">
        <tr><td class="empty-state">กำลังโหลดรายงาน 3 เดือนย้อนหลัง...</td></tr>
      </tbody>
      <tfoot id="cmp3mFullFoot"></tfoot>
    </table>
  </div>

  <!-- Compact Side-by-Side Table -->
  <div id="cmp3mCompactWrap" class="hidden">
    <div class="px-5 py-2.5 bg-slate-50/70 border-b border-slate-100 flex items-center justify-end">
      <div class="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200/70">
        <button type="button" class="mini-tab cmp3m-metric-tab active px-2.5 py-1 rounded-md text-xs font-medium" data-metric="amount">ค่าน้ำมัน (฿)</button>
        <button type="button" class="mini-tab cmp3m-metric-tab px-2.5 py-1 rounded-md text-xs font-medium" data-metric="cost_per_plan">บาท/JOB</button>
        <button type="button" class="mini-tab cmp3m-metric-tab px-2.5 py-1 rounded-md text-xs font-medium" data-metric="km_per_liter">กม./ลิตร</button>
        <button type="button" class="mini-tab cmp3m-metric-tab px-2.5 py-1 rounded-md text-xs font-medium" data-metric="baht_per_km">บาท/กม.</button>
      </div>
    </div>
    <div class="overflow-x-auto">
      <table class="data-table">
        <thead id="cmp3mTableHead"></thead>
        <tbody id="cmp3mTableBody"></tbody>
        <tfoot id="cmp3mTableFoot"></tfoot>
      </table>
    </div>
  </div>
</section>

<!-- Primary Charts -->
<section class="grid grid-cols-1 lg:grid-cols-3 gap-5">
  <div class="lg:col-span-2 bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col">
    <div class="px-5 pt-5 pb-3 flex items-center justify-between gap-3 flex-wrap">
      <div>
        <h2 id="trendTitle" class="text-base font-semibold text-slate-900">แนวโน้มการใช้น้ำมัน vs แผนงานบริการ</h2>
        <p id="trendSubtitle" class="text-xs text-slate-500 mt-0.5">เปรียบเทียบยอดเติมน้ำมันกับจำนวนแผนงานจาก ser_plans</p>
      </div>
      <div class="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200/70">
        <button type="button" class="mini-tab trend-metric-tab active px-3 py-1 rounded-md text-xs font-medium" data-metric="amount">บาท</button>
        <button type="button" class="mini-tab trend-metric-tab px-3 py-1 rounded-md text-xs font-medium" data-metric="liters">ลิตร</button>
      </div>
    </div>
    <div class="px-5 pb-5 flex-1">
      <div class="relative h-72 w-full">
        <canvas id="trendChart"></canvas>
      </div>
    </div>
  </div>

  <div class="bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col">
    <div class="px-5 pt-5 pb-3">
      <h2 class="text-base font-semibold text-slate-900">สัดส่วนตามประเภทน้ำมัน</h2>
      <p class="text-xs text-slate-500 mt-0.5">จำแนกตามยอดค่าน้ำมัน (บาท)</p>
    </div>
    <div class="px-5 pb-5 flex-1">
      <div class="relative h-72 w-full">
        <canvas id="fuelTypeChart"></canvas>
      </div>
    </div>
  </div>
</section>

<!-- Secondary Charts -->
<section class="grid grid-cols-1 lg:grid-cols-2 gap-5">
  <div class="bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col">
    <div class="px-5 pt-5 pb-3 flex items-center justify-between gap-3 flex-wrap">
      <div>
        <h2 class="text-base font-semibold text-slate-900">Top 10 รถที่ใช้น้ำมันสูงสุด</h2>
        <p class="text-xs text-slate-500 mt-0.5">เรียงลำดับตามยอดใช้จ่ายหรือปริมาณน้ำมัน</p>
      </div>
      <div class="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200/70">
        <button type="button" class="mini-tab top-veh-tab active px-3 py-1 rounded-md text-xs font-medium" data-metric="total_amount">บาท</button>
        <button type="button" class="mini-tab top-veh-tab px-3 py-1 rounded-md text-xs font-medium" data-metric="total_liters">ลิตร</button>
        <button type="button" class="mini-tab top-veh-tab px-3 py-1 rounded-md text-xs font-medium" data-metric="cost_per_plan">บาท/งาน</button>
      </div>
    </div>
    <div class="px-5 pb-5 flex-1">
      <div class="relative h-72 w-full">
        <canvas id="topVehiclesChart"></canvas>
      </div>
    </div>
  </div>

  <div class="bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col">
    <div class="px-5 pt-5 pb-3 flex items-center justify-between gap-3 flex-wrap">
      <div>
        <h2 class="text-base font-semibold text-slate-900">การใช้น้ำมันแยกตามสาขา</h2>
        <p class="text-xs text-slate-500 mt-0.5">เชื่อมโยงสาขาของรถจากตาราง ser_plans</p>
      </div>
      <div class="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200/70">
        <button type="button" class="mini-tab branch-tab active px-3 py-1 rounded-md text-xs font-medium" data-tab="branch">แยกสาขา</button>
        <button type="button" class="mini-tab branch-tab px-3 py-1 rounded-md text-xs font-medium" data-tab="station">Top สถานี</button>
      </div>
    </div>
    <div class="px-5 pb-5 flex-1">
      <div class="relative h-72 w-full">
        <canvas id="branchStationChart"></canvas>
      </div>
    </div>
  </div>
</section>

<!-- Quick Vehicle Summary Table -->
<section class="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
  <div class="px-5 pt-5 pb-4 flex items-center justify-between gap-3 flex-wrap">
    <div>
      <h2 class="text-base font-semibold text-slate-900">สรุปการใช้น้ำมันรายคัน (10 อันดับสูงสุด)</h2>
      <p class="text-xs text-slate-500 mt-0.5">คลิกที่แถวเพื่อดูรายละเอียดบัตรฟลีทการ์ดและแผนงานบริการ</p>
    </div>
    <a href="vehicles.php" class="link-btn">ดูทั้งหมดรายคัน &rarr;</a>
  </div>
  <div class="overflow-x-auto">
    <table class="data-table">
      <thead>
        <tr>
          <th>ทะเบียนรถ / พนักงานหลัก</th>
          <th>สาขา</th>
          <th class="text-right">ค่าน้ำมันรวม</th>
          <th class="text-right">ปริมาณ (ลิตร)</th>
          <th class="text-right">แผนงาน (ser_plans)</th>
          <th class="text-right">ต้นทุน/งาน</th>
          <th>วงเงินบัตร/เดือน</th>
        </tr>
      </thead>
      <tbody id="overviewVehiclesBody">
        <tr><td colspan="7" class="empty-state">กำลังโหลดข้อมูล...</td></tr>
      </tbody>
    </table>
  </div>
</section>

<?php renderLayoutEnd(true, 'รายละเอียดรถ'); ?>
