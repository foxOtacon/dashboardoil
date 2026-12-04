<?php
declare(strict_types=1);
date_default_timezone_set('Asia/Bangkok');

require_once dirname(__DIR__) . '/includes/layout.php';

renderLayoutStart([
    'active' => 'persons',
    'title' => 'วิเคราะห์รายบุคคล & ประสิทธิภาพการใช้งาน',
    'heading' => 'วิเคราะห์การใช้น้ำมันรายบุคคล',
    'script' => 'assets/persons.js',
]);
?>

<!-- Person KPI Cards -->
<section class="grid grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4" aria-label="ตัวชี้วัดรายบุคคล">
  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col gap-2">
    <span class="text-xs sm:text-sm font-medium text-slate-500">จำนวนบุคคลที่ใช้น้ำมัน</span>
    <span id="pKpiCount" class="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">-</span>
    <span id="pKpiMultiVeh" class="text-xs text-slate-500">ใช้รถ &gt; 1 คัน - คน · ไม่มีแผนงาน - คน</span>
  </article>

  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col gap-2">
    <span class="text-xs sm:text-sm font-medium text-slate-500">ค่าน้ำมันเฉลี่ยต่อบุคคล</span>
    <span id="pKpiAvgPerson" class="text-2xl sm:text-3xl font-bold text-brand-700 tabular-nums">-</span>
    <span id="pKpiTopPerson" class="text-xs text-slate-500 truncate">สูงสุด: -</span>
  </article>

  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col gap-2">
    <span class="text-xs sm:text-sm font-medium text-slate-500">ค่าเฉลี่ยน้ำมัน / JOB</span>
    <span id="pKpiCostPlan" class="text-2xl sm:text-3xl font-bold text-rose-600 tabular-nums">-</span>
    <span id="pKpiPlansTotal" class="text-xs text-slate-500">งานเสร็จรวม - / - แผนงาน</span>
  </article>

  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col gap-2">
    <span class="text-xs sm:text-sm font-medium text-slate-500">อัตราสิ้นเปลืองเฉลี่ย (รายบุคคล)</span>
    <span id="pKpiKml" class="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums">-</span>
    <span id="pKpiFlags" class="text-xs text-slate-500">ปรับปรุง - คน · มีจุดควรตรวจ - คน</span>
  </article>
</section>

<!-- Analytical Charts -->
<section class="grid grid-cols-1 lg:grid-cols-2 gap-5">
  <div class="bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col">
    <div class="px-5 pt-5 pb-3 flex items-center justify-between gap-3 flex-wrap">
      <div>
        <h2 id="personTopTitle" class="text-base font-semibold text-slate-900">อันดับการใช้น้ำมันรายบุคคล (Top 12)</h2>
        <p class="text-xs text-slate-500 mt-0.5">เปรียบเทียบค่าน้ำมัน ต้นทุนต่องาน และอัตราสิ้นเปลืองของแต่ละบุคคล</p>
      </div>
      <div class="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200/70">
        <button type="button" class="mini-tab person-top-tab active px-2.5 py-1 rounded-md text-xs font-medium" data-metric="total_amount">บาท</button>
        <button type="button" class="mini-tab person-top-tab px-2.5 py-1 rounded-md text-xs font-medium" data-metric="cost_per_plan">บาท/JOB</button>
        <button type="button" class="mini-tab person-top-tab px-2.5 py-1 rounded-md text-xs font-medium" data-metric="km_per_liter">กม./ลิตร</button>
      </div>
    </div>
    <div class="px-5 pb-5 flex-1">
      <div class="relative h-72 w-full">
        <canvas id="personTopChart"></canvas>
      </div>
    </div>
  </div>

  <div class="bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col">
    <div class="px-5 pt-5 pb-3">
      <h2 class="text-base font-semibold text-slate-900">ความสัมพันธ์: จำนวนงานที่เสร็จ vs ค่าน้ำมันรายบุคคล</h2>
      <p class="text-xs text-slate-500 mt-0.5">จุดด้านซ้ายบน = งานน้อยแต่ค่าน้ำมันสูง (ควรตรวจสอบ) · สีจุดแสดงระดับ กม./ลิตร</p>
    </div>
    <div class="px-5 pb-5 flex-1">
      <div class="relative h-72 w-full">
        <canvas id="personScatterChart"></canvas>
      </div>
    </div>
  </div>
</section>

<!-- Multi-View Report Section (Summary / Monthly / Person x Vehicle) -->
<section class="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
  <div class="px-5 pt-5 pb-4 flex items-center justify-between gap-3 flex-wrap">
    <div>
      <h2 class="text-base font-semibold text-slate-900">รายงานสรุปการใช้น้ำมันรายบุคคล</h2>
      <p class="text-xs text-slate-500 mt-0.5">จับคู่ผู้ใช้งานจริงตามวันที่เติมน้ำมัน → รายเดือน → พนักงานหลักของรถ · คลิกที่แถวเพื่อดูรายละเอียด</p>
    </div>
    <div class="flex items-center gap-2">
      <span id="personCountBadge" class="tag-chip">แสดง 0 รายการ</span>
      <button id="exportPersonCsvBtn" type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        ส่งออก CSV
      </button>
    </div>
  </div>

  <!-- Report Mode Tabs -->
  <div class="px-4 sm:px-5 pb-4 flex items-center gap-2 overflow-x-auto no-scrollbar" role="tablist">
    <button type="button" class="table-tab person-view-tab active" data-view="summary">
      <span class="table-tab-dot" style="--tab-color:#0d6b57"></span>
      <span>สรุปรายบุคคล (Heatmap)</span>
    </button>
    <button type="button" class="table-tab person-view-tab" data-view="monthly">
      <span class="table-tab-dot" style="--tab-color:#0284c7"></span>
      <span>สรุปรายเดือน (รายบุคคล)</span>
    </button>
    <button type="button" class="table-tab person-view-tab" data-view="vehicles">
      <span class="table-tab-dot" style="--tab-color:#f59e0b"></span>
      <span>พนักงาน × รถยนต์ที่ใช้</span>
    </button>
  </div>

  <!-- Filter Bar -->
  <div id="personFilterBar" class="px-4 sm:px-5 pb-4 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5">
    <div class="relative flex-1 min-w-0 sm:min-w-[200px]">
      <svg class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input id="personSearchInput" type="search" placeholder="ค้นหาชื่อพนักงาน, ทะเบียนรถ, สาขา..." class="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-600/15 outline-none text-sm transition-all">
    </div>

    <div class="grid grid-cols-2 sm:flex items-center gap-2 flex-wrap">
      <select id="personNameFilter" aria-label="เลือกบุคคล" class="hidden px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
        <option value="">ทุกคน</option>
      </select>

      <select id="personBranchFilter" aria-label="กรองตามสาขา" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
        <option value="">ทุกสาขา</option>
      </select>

      <select id="personStatusFilter" aria-label="กรองสถานะ" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
        <option value="">ทุกสถานะ</option>
        <option value="flagged">มีจุดควรตรวจสอบ</option>
        <option value="multi_vehicle">ใช้รถมากกว่า 1 คัน</option>
        <option value="no_plan">ไม่มีแผนงานบริการ</option>
      </select>

      <select id="personKmlGradeFilter" aria-label="กรองอัตราสิ้นเปลือง กม./ลิตร" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
        <option value="">กม./ลิตร: ทั้งหมด</option>
        <option value="excellent">กม./ลิตร: ดีมาก (&gt; 13.0)</option>
        <option value="good">กม./ลิตร: ดี (11.0 – 12.9)</option>
        <option value="fair">กม./ลิตร: พอใช้ (9.0 – 10.9)</option>
        <option value="poor">กม./ลิตร: ปรับปรุง (&lt; 9.0)</option>
        <option value="none">กม./ลิตร: ไม่มีข้อมูล (-)</option>
      </select>

      <select id="personBpkGradeFilter" aria-label="กรองอัตราสิ้นเปลือง บาท/กม." class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
        <option value="">บาท/กม.: ทั้งหมด</option>
        <option value="excellent">บาท/กม.: ดีมาก (&lt; 2.60)</option>
        <option value="good">บาท/กม.: ดี (2.60 – 3.10)</option>
        <option value="fair">บาท/กม.: พอใช้ (3.11 – 3.80)</option>
        <option value="poor">บาท/กม.: ปรับปรุง (&gt; 3.80)</option>
        <option value="none">บาท/กม.: ไม่มีข้อมูล (-)</option>
      </select>

      <select id="personSortSelect" aria-label="เรียงลำดับ" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
        <option value="total_amount">เรียงตาม: ค่าน้ำมัน</option>
        <option value="km_per_liter">เรียงตาม: อัตราสิ้นเปลือง (กม./ลิตร)</option>
        <option value="baht_per_km">เรียงตาม: อัตราสิ้นเปลือง (บาท/กม.)</option>
        <option value="cost_per_plan">เรียงตาม: ค่าเฉลี่ย/JOB</option>
        <option value="completed_plans">เรียงตาม: จำนวนงานเสร็จ</option>
        <option value="valid_km">เรียงตาม: ระยะทาง (กม.)</option>
        <option value="flagged_txns_count">เรียงตาม: จุดควรตรวจ</option>
      </select>

      <button id="personSortDirBtn" type="button" title="สลับลำดับ มาก→น้อย / น้อย→มาก" class="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs sm:text-sm font-medium text-slate-700 transition-colors cursor-pointer whitespace-nowrap">
        <span id="personSortDirLabel">มาก → น้อย</span>
        <span id="personSortDirIcon" class="font-bold text-brand-600">↓</span>
      </button>
    </div>
  </div>

  <!-- VIEW 1: Per-Person Summary Table -->
  <div id="viewPersonSummaryWrap" class="overflow-x-auto">
    <table class="data-table">
      <thead>
        <tr>
          <th>พนักงาน / ผู้ใช้งาน</th>
          <th>รถที่ใช้</th>
          <th class="text-right sortable-th" data-sort="completed_plans">จำนวนงาน<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="total_amount">ค่าน้ำมันที่เติม<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="total_liters">จำนวนลิตร<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="valid_km">ระยะทาง (กม.)<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="cost_per_plan">ค่าเฉลี่ย/JOB<span class="sort-ind">⇅</span></th>
          <th class="text-center sortable-th" data-sort="km_per_liter">อัตราสิ้นเปลือง<br>[กม./ลิตร]<span class="sort-ind">⇅</span></th>
          <th class="text-center sortable-th" data-sort="baht_per_km">อัตราสิ้นเปลือง<br>[บาท/กม.]<span class="sort-ind">⇅</span></th>
          <th class="text-center sortable-th" data-sort="flagged_txns_count">จุดควรตรวจ<span class="sort-ind">⇅</span></th>
        </tr>
      </thead>
      <tbody id="personsTableBody">
        <tr><td colspan="10" class="empty-state">กำลังโหลดข้อมูล...</td></tr>
      </tbody>
      <tfoot id="personsTableFoot"></tfoot>
    </table>
  </div>

  <!-- VIEW 2: Monthly Per-Person Table -->
  <div id="viewPersonMonthlyWrap" class="hidden overflow-x-auto">
    <table class="data-table">
      <thead>
        <tr>
          <th>พนักงาน / สาขา</th>
          <th class="sortable-th" data-sort="month">ประจำเดือน<span class="sort-ind">⇅</span></th>
          <th>รถที่ใช้ในเดือนนี้</th>
          <th class="text-right sortable-th" data-sort="completed_plans">จำนวนงาน/เดือน<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="total_amount">ค่าน้ำมัน/เดือน<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="total_liters">จำนวนลิตร/เดือน<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="valid_km">ระยะทาง/เดือน<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="avg_price">เฉลี่ย/ลิตร<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="cost_per_plan">ค่าเฉลี่ย/JOB<span class="sort-ind">⇅</span></th>
          <th class="text-center sortable-th" data-sort="km_per_liter">อัตราสิ้นเปลือง<br>[กม./ลิตร]<span class="sort-ind">⇅</span></th>
          <th class="text-center sortable-th" data-sort="baht_per_km">อัตราสิ้นเปลือง<br>[บาท/กม.]<span class="sort-ind">⇅</span></th>
        </tr>
      </thead>
      <tbody id="personMonthlyTableBody">
        <tr><td colspan="11" class="empty-state">กำลังโหลดข้อมูล...</td></tr>
      </tbody>
      <tfoot id="personMonthlyTableFoot"></tfoot>
    </table>
  </div>

  <!-- VIEW 3: Person x Vehicle Breakdown Table -->
  <div id="viewPersonVehiclesWrap" class="hidden overflow-x-auto">
    <table class="data-table">
      <thead>
        <tr>
          <th>พนักงาน / สาขา</th>
          <th>CAR ID / ทะเบียนรถยนต์</th>
          <th class="text-right sortable-th" data-sort="completed_plans">จำนวนงาน<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="total_amount">ค่าน้ำมันรวม<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="total_liters">จำนวนลิตร<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="valid_km">ระยะทาง (กม.)<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="avg_price">เฉลี่ย/ลิตร<span class="sort-ind">⇅</span></th>
          <th class="text-right sortable-th" data-sort="cost_per_plan">ค่าเฉลี่ย/JOB<span class="sort-ind">⇅</span></th>
          <th class="text-center sortable-th" data-sort="km_per_liter">อัตราสิ้นเปลือง<br>[กม./ลิตร]<span class="sort-ind">⇅</span></th>
          <th class="text-center sortable-th" data-sort="baht_per_km">อัตราสิ้นเปลือง<br>[บาท/กม.]<span class="sort-ind">⇅</span></th>
        </tr>
      </thead>
      <tbody id="personVehiclesTableBody">
        <tr><td colspan="10" class="empty-state">กำลังโหลดข้อมูล...</td></tr>
      </tbody>
      <tfoot id="personVehiclesTableFoot"></tfoot>
    </table>
  </div>
</section>

<!-- Official Efficiency Benchmark Legend Card -->
<section class="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs" aria-label="เกณฑ์ระดับอัตราสิ้นเปลือง">
  <h3 class="text-sm font-bold text-slate-900 mb-3">เกณฑ์ระดับอัตราสิ้นเปลืองน้ำมัน & คำอธิบายพฤติกรรมการขับขี่</h3>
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

<?php renderLayoutEnd(true, 'รายละเอียดการใช้น้ำมันรายบุคคล'); ?>
