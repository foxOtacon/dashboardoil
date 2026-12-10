<?php
declare(strict_types=1);
date_default_timezone_set('Asia/Bangkok');

require_once dirname(__DIR__) . '/includes/layout.php';

renderLayoutStart([
    'active' => 'vehicles',
    'title' => 'วิเคราะห์รายคัน & อัตราสิ้นเปลือง',
    'heading' => 'วิเคราะห์การใช้น้ำมันรายคัน',
    'script' => 'assets/vehicles.js',
]);
?>

<!-- Vehicle KPI Cards -->
<section class="no-print grid grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4" aria-label="ตัวชี้วัดรายคัน">
  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col gap-2">
    <span class="text-xs sm:text-sm font-medium text-slate-500">จำนวนรถที่ใช้น้ำมัน</span>
    <span id="vKpiCount" class="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">-</span>
    <span id="vKpiNoPlan" class="text-xs text-slate-500">ไม่มีแผนงานบริการ - คัน</span>
  </article>

  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col gap-2">
    <span class="text-xs sm:text-sm font-medium text-slate-500">รถเกิน / ใกล้เต็มวงเงิน (≥85%)</span>
    <span id="vKpiOverLimit" class="text-2xl sm:text-3xl font-bold text-rose-600 tabular-nums">-</span>
    <span id="vKpiLimitDetail" class="text-xs text-slate-500">เกินวงเงิน - คัน · ใกล้เต็ม - คัน</span>
  </article>

  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col gap-2">
    <span class="text-xs sm:text-sm font-medium text-slate-500">อัตราสิ้นเปลืองเฉลี่ย (ฟลีท)</span>
    <span id="vKpiKml" class="text-2xl sm:text-3xl font-bold text-brand-700 tabular-nums">-</span>
    <span id="vKpiBahtKm" class="text-xs text-slate-500">เฉลี่ย - บาท/กม.</span>
  </article>

  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col gap-2">
    <span class="text-xs sm:text-sm font-medium text-slate-500">ค่าเฉลี่ยน้ำมัน / JOB</span>
    <span id="vKpiCostPlan" class="text-2xl sm:text-3xl font-bold text-rose-600 tabular-nums">-</span>
    <span id="vKpiAvgVeh" class="text-xs text-slate-500">เฉลี่ย - บาท/คัน</span>
  </article>
</section>

<!-- Analytical Charts -->
<section class="no-print grid grid-cols-1 lg:grid-cols-2 gap-5">
  <div class="bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col">
    <div class="px-5 pt-5 pb-3">
      <h2 class="text-base font-semibold text-slate-900">เปรียบเทียบยอดใช้จ่ายสูงสุดต่อเดือน vs วงเงินบัตร</h2>
      <p class="text-xs text-slate-500 mt-0.5">12 อันดับรถที่ใช้วงเงินบัตรสูงสุด (จาก วงเงินบัตรต่อเดือน-บา)</p>
    </div>
    <div class="px-5 pb-5 flex-1">
      <div class="relative h-64 w-full">
        <canvas id="limitCompareChart"></canvas>
      </div>
    </div>
  </div>

  <div class="bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col">
    <div class="px-5 pt-5 pb-3">
      <h2 class="text-base font-semibold text-slate-900">ความสัมพันธ์: จำนวนแผนงาน (ser_plans) vs ค่าน้ำมัน</h2>
      <p class="text-xs text-slate-500 mt-0.5">จุดด้านซ้ายบน = งานน้อยแต่ค่าน้ำมันสูง (ควรตรวจสอบ)</p>
    </div>
    <div class="px-5 pb-5 flex-1">
      <div class="relative h-64 w-full">
        <canvas id="efficiencyScatterChart"></canvas>
      </div>
    </div>
  </div>
</section>

<!-- Vehicle Trend Line Chart -->
<section class="no-print bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col" aria-label="กราฟเส้นแนวโน้มการใช้น้ำมันรายคัน">
  <div class="px-5 pt-5 pb-3 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
    <div class="min-w-0">
      <h2 class="text-base font-semibold text-slate-900">กราฟเส้นแนวโน้มการใช้น้ำมัน & อัตราสิ้นเปลืองรายคัน</h2>
      <p id="vehTrendSubtitle" class="text-xs text-slate-500 mt-0.5">ติดตามแนวโน้มรายเดือนของแต่ละคัน เปรียบเทียบ Top 5 หรือเลือกดูรายทะเบียน</p>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <select id="vehTrendTargetSelect" aria-label="เลือกรถสำหรับกราฟเส้น" class="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer max-w-full sm:max-w-[260px]">
        <option value="__top5__">เปรียบเทียบ Top 5 รถใช้น้ำมันสูงสุด</option>
        <option value="__fleet__">ภาพรวมฟลีท (ทุกคัน)</option>
      </select>
      <div class="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200/70 overflow-x-auto no-scrollbar">
        <button type="button" class="mini-tab veh-trend-metric-tab active px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap" data-metric="amount">ค่าน้ำมัน (฿)</button>
        <button type="button" class="mini-tab veh-trend-metric-tab px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap" data-metric="km_per_liter">กม./ลิตร</button>
        <button type="button" class="mini-tab veh-trend-metric-tab px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap" data-metric="baht_per_km">บาท/กม.</button>
        <button type="button" class="mini-tab veh-trend-metric-tab px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap" data-metric="cost_per_plan">บาท/JOB</button>
        <button type="button" class="mini-tab veh-trend-metric-tab px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap" data-metric="distance_km">ระยะทาง (กม.)</button>
      </div>
      <button id="exportVehTrendPngBtn" type="button" title="บันทึกรูปกราฟเป็นไฟล์ PNG" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer whitespace-nowrap">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
        ส่งออกรูป PNG
      </button>
    </div>
  </div>
  <div id="vehTrendMonthBar" class="hidden px-5 pb-3 flex items-center gap-1.5 flex-wrap"></div>
  <div class="px-5 pb-5 flex-1">
    <div class="relative h-72 w-full">
      <canvas id="vehicleTrendLineChart"></canvas>
    </div>
  </div>
</section>

<!-- Multi-View Report Section (Summary / Monthly / Pivot) -->
<section id="vehReportSection" class="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
  <!-- Print-only Report Banner -->
  <div class="print-only px-5 pt-4 pb-2 border-b border-slate-200">
    <div class="text-lg font-bold text-slate-900">รายงานสรุปการใช้น้ำมัน & อัตราสิ้นเปลือง (Fleet Fuel Analytics · Bug Solutions)</div>
    <div id="vehPrintMeta" class="text-xs text-slate-600 mt-0.5"></div>
  </div>
  <div class="no-print px-5 pt-5 pb-4 flex items-center justify-between gap-3 flex-wrap">
    <div>
      <h2 class="text-base font-semibold text-slate-900">รายงานสรุปการใช้น้ำมัน & อัตราสิ้นเปลือง</h2>
      <p class="text-xs text-slate-500 mt-0.5">สลับดูตารางสรุปรายคัน, ตารางรายเดือนแต่ละคัน หรือตาราง Pivot · คลิกที่ช่อง <span class="font-semibold text-brand-700">อายุรถ</span> หรือ <span class="font-semibold text-brand-700">ระยะทาง (กม.)</span> เพื่อแก้ไขกรอกเองได้</p>
    </div>
    <div class="flex items-center gap-2 flex-wrap no-print">
      <span id="vehCountBadge" class="tag-chip">แสดง 0 รายการ</span>
      <button id="exportVehExcelBtn" type="button" title="ส่งออกเป็นไฟล์ Excel (.xls) พร้อมตารางสี Heatmap" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-600 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="16" y2="17"/></svg>
        ส่งออก Excel
      </button>
      <button id="exportVehCsvBtn" type="button" title="ส่งออกเป็นไฟล์ CSV (UTF-8)" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        ส่งออก CSV
      </button>
      <button id="printVehReportBtn" type="button" title="พิมพ์รายงานหรือบันทึกเป็น PDF" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
        พิมพ์ / PDF
      </button>
    </div>
  </div>

  <!-- Report Mode Tabs -->
  <div class="no-print px-4 sm:px-5 pb-4 flex items-center gap-2 overflow-x-auto no-scrollbar" role="tablist">
    <button type="button" class="table-tab veh-view-tab active" data-view="summary">
      <span class="table-tab-dot" style="--tab-color:#0d6b57"></span>
      <span>สรุปรายคัน (Heatmap)</span>
    </button>
    <button type="button" class="table-tab veh-view-tab" data-view="monthly">
      <span class="table-tab-dot" style="--tab-color:#0284c7"></span>
      <span>สรุปรายเดือน (รายคัน)</span>
    </button>
    <button type="button" class="table-tab veh-view-tab" data-view="pivot">
      <span class="table-tab-dot" style="--tab-color:#f59e0b"></span>
      <span>Pivot โซนงาน / จังหวัด × รถ</span>
    </button>
  </div>

  <!-- Filters for Summary & Monthly Views -->
  <div id="vehFilterBar" class="no-print px-4 sm:px-5 pb-4 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5">
    <div class="relative flex-1 min-w-0 sm:min-w-[200px]">
      <svg class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input id="vehSearchInput" type="search" placeholder="ค้นหา CAR ID, ทะเบียนรถ, พนักงานบริการ, เลขบัตร..." class="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-600/15 outline-none text-sm transition-all">
    </div>

    <div class="grid grid-cols-2 sm:flex items-center gap-2 flex-wrap">
      <select id="vehPlateFilter" aria-label="เลือกทะเบียนรถ" class="hidden px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
        <option value="">ทุกทะเบียนรถ</option>
      </select>

      <select id="vehBranchFilter" aria-label="กรองตามสาขา" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
        <option value="">ทุกสาขา</option>
      </select>

      <select id="vehLimitFilter" aria-label="กรองสถานะวงเงิน" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
        <option value="">ทุกสถานะวงเงิน</option>
        <option value="over_limit">เกิน/ใกล้เต็ม (≥85%)</option>
        <option value="exceeded">เกินวงเงิน (≥100%)</option>
        <option value="no_plan">ไม่มีแผนงานบริการ</option>
      </select>

      <select id="vehKmlGradeFilter" aria-label="กรองอัตราสิ้นเปลือง กม./ลิตร" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
        <option value="">กม./ลิตร: ทั้งหมด</option>
        <option value="excellent">กม./ลิตร: ดีมาก (&gt; 13.0)</option>
        <option value="good">กม./ลิตร: ดี (11.0 – 12.9)</option>
        <option value="fair">กม./ลิตร: พอใช้ (9.0 – 10.9)</option>
        <option value="poor">กม./ลิตร: ปรับปรุง (&lt; 9.0)</option>
        <option value="none">กม./ลิตร: ไม่มีข้อมูล (-)</option>
      </select>

      <select id="vehBpkGradeFilter" aria-label="กรองอัตราสิ้นเปลือง บาท/กม." class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
        <option value="">บาท/กม.: ทั้งหมด</option>
        <option value="excellent">บาท/กม.: ดีมาก (&lt; 2.60)</option>
        <option value="good">บาท/กม.: ดี (2.60 – 3.10)</option>
        <option value="fair">บาท/กม.: พอใช้ (3.11 – 3.80)</option>
        <option value="poor">บาท/กม.: ปรับปรุง (&gt; 3.80)</option>
        <option value="none">บาท/กม.: ไม่มีข้อมูล (-)</option>
      </select>

      <select id="vehSortSelect" aria-label="เรียงลำดับ" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
        <option value="total_amount">เรียงตาม: ค่าน้ำมัน</option>
        <option value="km_per_liter">เรียงตาม: อัตราสิ้นเปลือง (กม./ลิตร)</option>
        <option value="baht_per_km">เรียงตาม: อัตราสิ้นเปลือง (บาท/กม.)</option>
        <option value="cost_per_plan">เรียงตาม: ค่าเฉลี่ย/JOB</option>
        <option value="plans">เรียงตาม: จำนวนงาน</option>
        <option value="valid_km">เรียงตาม: ระยะทาง (กม.)</option>
        <option value="vehicle_age_sort">เรียงตาม: อายุรถ</option>
        <option value="limit_pct">เรียงตาม: % วงเงินบัตร</option>
      </select>

      <button id="vehSortDirBtn" type="button" title="สลับลำดับ มาก→น้อย / น้อย→มาก" class="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs sm:text-sm font-medium text-slate-700 transition-colors cursor-pointer whitespace-nowrap">
        <span id="vehSortDirLabel">มาก → น้อย</span>
        <span id="vehSortDirIcon" class="font-bold text-brand-600">↓</span>
      </button>
    </div>
  </div>

  <!-- VIEW 1: Vehicle Summary Table (Screenshot 1) -->
  <div id="viewSummaryWrap" class="overflow-x-auto">
    <table class="data-table">
      <thead>
        <tr>
          <th>CAR ID</th>
          <th>ทะเบียนรถยนต์</th>
          <th class="sortable-th" data-sort="vehicle_age_sort">อายุรถ<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="monthly_limit">วงเงินบัตร/เดือน<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="plans">จำนวนงาน<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="total_amount">ค่าน้ำมันที่เติม<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="total_liters">จำนวนลิตร<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="valid_km">ระยะทาง (กม.)<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="avg_price">เฉลี่ย/ลิตร<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="cost_per_plan">ค่าเฉลี่ย/JOB<span class="sort-ind">⇅</span></th>
          <th class="text-center sortable-th" data-sort="km_per_liter">อัตราสิ้นเปลือง<br>[กม./ลิตร]<span class="sort-ind">⇅</span></th>
          <th class="text-center sortable-th" data-sort="baht_per_km">อัตราสิ้นเปลือง<br>[บาท/กม.]<span class="sort-ind">⇅</span></th>
        </tr>
      </thead>
      <tbody id="vehiclesTableBody">
        <tr><td colspan="12" class="empty-state">กำลังโหลดข้อมูล...</td></tr>
      </tbody>
      <tfoot id="vehiclesTableFoot"></tfoot>
    </table>
  </div>

  <!-- VIEW 2: Monthly Per-Vehicle Table (Screenshot 2) -->
  <div id="viewMonthlyWrap" class="hidden overflow-x-auto">
    <table class="data-table">
      <thead>
        <tr>
          <th>CAR ID</th>
          <th>ทะเบียนรถยนต์</th>
          <th class="sortable-th" data-sort="vehicle_age_sort">อายุรถ<span class="sort-ind">⇅</span></th>
          <th class="sortable-th" data-sort="month">ประจำเดือน<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="monthly_limit">วงเงินบัตร/เดือน<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="plans">จำนวนงาน/เดือน<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="total_amount">ค่าน้ำมัน/เดือน<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="total_liters">จำนวนลิตร/เดือน<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="valid_km">ระยะทาง/เดือน<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="avg_price">เฉลี่ย/ลิตร<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="cost_per_plan">ค่าเฉลี่ย/JOB<span class="sort-ind">⇅</span></th>
          <th class="text-center sortable-th" data-sort="km_per_liter">อัตราสิ้นเปลือง<br>[กม./ลิตร]<span class="sort-ind">⇅</span></th>
          <th class="text-center sortable-th" data-sort="baht_per_km">อัตราสิ้นเปลือง<br>[บาท/กม.]<span class="sort-ind">⇅</span></th>
        </tr>
      </thead>
      <tbody id="monthlyTableBody">
        <tr><td colspan="13" class="empty-state">กำลังโหลดข้อมูล...</td></tr>
      </tbody>
      <tfoot id="monthlyTableFoot"></tfoot>
    </table>
  </div>

  <!-- VIEW 3: Pivot Table (Zone/Branch/Province x Vehicle — Screenshot 1 Bottom) -->
  <div id="viewPivotWrap" class="hidden">
    <div class="no-print px-5 pb-3 flex items-center justify-between gap-3 flex-wrap">
      <div class="text-xs text-slate-500">แสดงจำนวนงานแยกตามสาขา (ser_plans) หรือจำนวนครั้งที่เติมแยกตามจังหวัดสถานีบริการ (ser_fleet_card)</div>
      <div class="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200/70">
        <button type="button" class="mini-tab pivot-mode-tab active px-3 py-1 rounded-md text-xs font-medium" data-mode="by_province">จังหวัดที่เติม (ser_fleet_card)</button>
        <button type="button" class="mini-tab pivot-mode-tab px-3 py-1 rounded-md text-xs font-medium" data-mode="by_branch">สาขาแผนงาน (ser_plans)</button>
      </div>
    </div>
    <div class="overflow-x-auto">
      <table class="w-full border-collapse pivot-table">
        <thead id="pivotTableHead"></thead>
        <tbody id="pivotTableBody">
          <tr><td class="empty-state">กำลังโหลดข้อมูล...</td></tr>
        </tbody>
        <tfoot id="pivotTableFoot"></tfoot>
      </table>
    </div>
  </div>
</section>

<!-- Official Efficiency Benchmark Legend Card (Screenshot 2) -->
<section class="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs" aria-label="เกณฑ์ระดับอัตราสิ้นเปลือง">
  <h3 class="text-sm font-bold text-slate-900 mb-3">เกณฑ์ระดับอัตราสิ้นเปลืองน้ำมัน & คำอธิบายพฤติกรรมการวิ่งงาน</h3>
  <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3 text-xs">
    <div class="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 flex flex-col gap-1.5">
      <div class="flex items-center gap-2 font-bold text-emerald-800">
        <span class="w-3 h-3 rounded-full bg-emerald-500 shrink-0"></span>
        <span>ดีมาก</span>
      </div>
      <div class="font-semibold text-slate-800 tabular-nums">กม./ลิตร: &gt; 13.0 ขึ้นไป · บาท/กม.: &lt; 2.60</div>
      <p class="text-slate-600 leading-relaxed">วิ่งทางไกลข้ามจังหวัด รถไม่ติด ขับขี่ด้วยความเร็วคงที่ ไม่บรรทุกหนักเกินไป</p>
    </div>

    <div class="rounded-xl border border-lime-300 bg-lime-50/60 p-3.5 flex flex-col gap-1.5">
      <div class="flex items-center gap-2 font-bold text-lime-900">
        <span class="w-3 h-3 rounded-full bg-lime-500 shrink-0"></span>
        <span>ดี</span>
      </div>
      <div class="font-semibold text-slate-800 tabular-nums">กม./ลิตร: 11.0 – 12.9 · บาท/กม.: 2.60 – 3.10</div>
      <p class="text-slate-600 leading-relaxed">การวิ่งงานทั่วไป มีการเดินทางผสมผสานทั้งชานเมืองและทางยาว พฤติกรรมการขับขี่ปกติ</p>
    </div>

    <div class="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 flex flex-col gap-1.5">
      <div class="flex items-center gap-2 font-bold text-amber-800">
        <span class="w-3 h-3 rounded-full bg-amber-500 shrink-0"></span>
        <span>พอใช้</span>
      </div>
      <div class="font-semibold text-slate-800 tabular-nums">กม./ลิตร: 9.0 – 10.9 · บาท/กม.: 3.11 – 3.80</div>
      <p class="text-slate-600 leading-relaxed">วิ่งงานในเมืองที่รถติดหนัก บรรทุกอุปกรณ์เต็มพิกัด หรือมีการติดเครื่องยนต์นิ่งรอหน้างานบ่อย</p>
    </div>

    <div class="rounded-xl border border-rose-200 bg-rose-50/60 p-3.5 flex flex-col gap-1.5">
      <div class="flex items-center gap-2 font-bold text-rose-800">
        <span class="w-3 h-3 rounded-full bg-rose-600 shrink-0"></span>
        <span>ปรับปรุง</span>
      </div>
      <div class="font-semibold text-slate-800 tabular-nums">กม./ลิตร: น้อยกว่า 9.0 · บาท/กม.: &gt; 3.80 ขึ้นไป</div>
      <p class="text-slate-600 leading-relaxed">รถมีปัญหาทางเทคนิค (เช่น ลมยางอ่อน เครื่องอืด) หรือพฤติกรรมการขับขี่อันตราย (ออกตัวกระชาก/เหยียบแช่)</p>
    </div>
  </div>
</section>

<?php renderLayoutEnd(true, 'รายละเอียดการใช้น้ำมันรายคัน'); ?>
