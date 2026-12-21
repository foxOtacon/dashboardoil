<?php
declare(strict_types=1);
require_once dirname(__DIR__) . '/includes/layout.php';

renderLayoutStart([
    'active' => 'fuel_estimate',
    'title' => 'คำนวณค่าเฉลี่ยมาตรฐาน',
    'heading' => 'คำนวณอัตราสิ้นเปลืองเฉลี่ย (กรอกค่ามาตรฐานรายคัน)',
    'script' => 'assets/fuel_estimate.js',
]);
?>

<!-- Formula Info Banner -->
<section class="bg-gradient-to-r from-brand-50 via-emerald-50/60 to-white rounded-2xl border border-brand-600/15 px-4 sm:px-5 py-3.5 shadow-xs">
  <div class="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
    <div class="flex items-start gap-3">
      <div class="w-9 h-9 rounded-xl bg-brand-600 text-white grid place-items-center shrink-0 mt-0.5 shadow-xs">
        <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="2" width="16" height="20" rx="2"/><line x1="8" y1="6" x2="16" y2="6"/><line x1="8" y1="10" x2="10" y2="10"/><line x1="14" y1="10" x2="16" y2="10"/><line x1="8" y1="14" x2="10" y2="14"/><line x1="14" y1="14" x2="16" y2="14"/><line x1="8" y1="18" x2="16" y2="18"/></svg>
      </div>
      <div class="min-w-0">
        <div class="text-sm font-bold text-slate-900">สูตรคำนวณแบบถ่วงน้ำหนักตามระยะทาง (Weighted Average)</div>
        <div class="text-xs text-slate-600 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span><strong class="text-brand-700">1) น้ำมันที่คาดว่าใช้</strong> = ระยะทางที่วิ่ง ÷ กม./ลิตร ที่กรอกเอง</span>
          <span class="text-slate-300 hidden sm:inline">|</span>
          <span><strong class="text-brand-700">2) ค่าเฉลี่ยรวม</strong> = ผลรวมระยะทาง ÷ ผลรวมน้ำมันที่คาดว่าใช้</span>
        </div>
      </div>
    </div>
    <div id="feStorageBadge" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-medium text-slate-600 self-start lg:self-center shrink-0">
      <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
      <span>กำลังตรวจสอบพื้นที่จัดเก็บ...</span>
    </div>
  </div>
</section>

<!-- KPI Cards -->
<section class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4" aria-label="สรุปผลคำนวณอัตราสิ้นเปลือง">
  <div class="kpi-card bg-white rounded-2xl border border-brand-600/25 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2.5 sm:gap-3 ring-1 ring-brand-600/10">
    <div class="flex items-center justify-between">
      <span class="text-xs font-semibold text-brand-700">อัตราสิ้นเปลืองเฉลี่ยรวม (สูตร)</span>
      <span class="w-8 h-8 rounded-lg bg-brand-50 text-brand-600 grid place-items-center">
        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20V10"/><path d="M18 20V4"/><path d="M6 20v-4"/></svg>
      </span>
    </div>
    <div id="feKpiWeightedKml" class="text-2xl sm:text-[28px] font-bold text-brand-700 tracking-tight tabular-nums">-</div>
    <div class="flex items-center justify-between text-xs gap-2">
      <span id="feKpiCounted" class="text-slate-500">คำนวณจาก 0 / 0 คัน</span>
      <span id="feKpiActualKml" class="font-medium text-slate-600 tabular-nums">จริง -</span>
    </div>
  </div>

  <div class="kpi-card bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2.5 sm:gap-3">
    <div class="flex items-center justify-between">
      <span class="text-xs font-semibold text-slate-500">ระยะทางวิ่งรวม (คันที่คำนวณ)</span>
      <span class="w-8 h-8 rounded-lg bg-sky-50 text-sky-600 grid place-items-center">
        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/></svg>
      </span>
    </div>
    <div id="feKpiTotalKm" class="text-2xl sm:text-[26px] font-bold text-slate-900 tracking-tight tabular-nums">-</div>
    <div class="flex items-center justify-between text-xs">
      <span id="feKpiAllKm" class="text-slate-500">ระยะทางทั้งหมด - กม.</span>
    </div>
  </div>

  <div class="kpi-card bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2.5 sm:gap-3">
    <div class="flex items-center justify-between">
      <span class="text-xs font-semibold text-slate-500">น้ำมันที่คาดว่าใช้รวม (สูตร)</span>
      <span class="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 grid place-items-center">
        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>
      </span>
    </div>
    <div id="feKpiEstLiters" class="text-2xl sm:text-[26px] font-bold text-slate-900 tracking-tight tabular-nums">-</div>
    <div class="flex items-center justify-between text-xs">
      <span id="feKpiAvgEstPerVeh" class="text-slate-500">เฉลี่ย - ลิตร/คัน</span>
    </div>
  </div>

  <div class="kpi-card bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2.5 sm:gap-3">
    <div class="flex items-center justify-between">
      <span class="text-xs font-semibold text-slate-500">เทียบน้ำมันที่เติมจริง (บิล)</span>
      <span class="w-8 h-8 rounded-lg bg-amber-50 text-amber-600 grid place-items-center">
        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 22h12"/><path d="M4 9h10"/><path d="M14 22V4a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v18"/><path d="M14 13h2a2 2 0 0 1 2 2v2a2 2 0 0 0 2 2a2 2 0 0 0 2-2V9.83a2 2 0 0 0-.59-1.42L18 5"/></svg>
      </span>
    </div>
    <div id="feKpiActualLiters" class="text-2xl sm:text-[26px] font-bold text-slate-900 tracking-tight tabular-nums">-</div>
    <div class="flex items-center justify-between text-xs gap-2">
      <span id="feKpiDiffLiters" class="font-semibold text-slate-500">ส่วนต่าง -</span>
      <span id="feKpiDiffPct" class="text-slate-500 tabular-nums">-</span>
    </div>
  </div>
</section>

<!-- Comparison Chart -->
<section class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs">
  <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
    <div>
      <h2 class="text-[15px] font-bold text-slate-900">เปรียบเทียบน้ำมันที่คาดว่าใช้ (ตามสูตร) vs เติมจริง</h2>
      <p class="text-xs text-slate-500 mt-0.5">แสดง Top 15 คันที่กรอกค่ามาตรฐานและมีระยะทางวิ่ง</p>
    </div>
    <div class="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/70 self-start sm:self-auto" role="group">
      <button type="button" class="mini-tab fe-chart-mode active px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer" data-mode="distance">เรียงตามระยะทาง</button>
      <button type="button" class="mini-tab fe-chart-mode px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer" data-mode="diff">เรียงตามส่วนต่างมากสุด</button>
    </div>
  </div>
  <div id="feChartWrap" class="chart-wrap h-[260px] sm:h-[300px]">
    <canvas id="feCompareChart"></canvas>
  </div>
  <div id="feChartEmpty" class="hidden py-10 text-center text-sm text-slate-400">
    ยังไม่มีรถที่กรอกอัตราสิ้นเปลืองมาตรฐานและมีระยะทางวิ่ง — ลองกรอกค่า กม./ลิตร ในตารางด้านล่างเพื่อดูกราฟเปรียบเทียบ
  </div>
</section>

<!-- Main Editable Table -->
<section class="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
  <!-- Filter & Bulk Action Toolbar -->
  <div class="px-4 sm:px-5 py-4 border-b border-slate-100 space-y-3">
    <div class="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
      <div>
        <h2 class="text-[15px] font-bold text-slate-900">ตารางกรอกอัตราสิ้นเปลืองมาตรฐานรายคัน</h2>
        <p class="text-xs text-slate-500 mt-0.5">พิมพ์ตัวเลข กม./ลิตร ในช่องแล้วกด <kbd class="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[10px] font-mono">Enter</kbd> หรือคลิกออกนอกช่อง ระบบจะบันทึกและคำนวณใหม่ทันที</p>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <div class="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5">
          <span class="text-xs text-slate-600 whitespace-nowrap">เติมค่าเริ่มต้นให้คันที่ว่าง:</span>
          <input id="feBulkDefaultInput" type="number" step="0.1" min="0.1" max="100" placeholder="เช่น 12" class="w-20 px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs text-right font-mono tabular-nums focus:border-brand-600 focus:ring-2 focus:ring-brand-600/15 outline-none">
          <button id="feBulkApplyBtn" type="button" class="px-2.5 py-1 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap">ใส่ทั้งหมด</button>
        </div>
        <button id="feExportCsvBtn" type="button" class="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer">
          <svg class="w-3.5 h-3.5 text-slate-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          <span>ส่งออก CSV</span>
        </button>
      </div>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
      <div class="relative">
        <svg class="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input id="feSearchInput" type="search" placeholder="ค้นหาทะเบียน, คนขับ, สาขา..." class="w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 text-sm bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-600/15 outline-none">
      </div>
      <select id="feBranchFilter" class="px-3 py-1.5 rounded-xl border border-slate-200 text-sm bg-white text-slate-700 focus:border-brand-600 outline-none">
        <option value="">ทุกสาขา</option>
      </select>
      <select id="feStatusFilter" class="px-3 py-1.5 rounded-xl border border-slate-200 text-sm bg-white text-slate-700 focus:border-brand-600 outline-none">
        <option value="">แสดงทุกคัน</option>
        <option value="has_std">เฉพาะคันที่กรอกค่ามาตรฐานแล้ว</option>
        <option value="missing_std">เฉพาะคันที่ยังไม่กรอกค่ามาตรฐาน</option>
        <option value="has_km">เฉพาะคันที่มีระยะทางวิ่ง &gt; 0</option>
      </select>
      <select id="feSortSelect" class="px-3 py-1.5 rounded-xl border border-slate-200 text-sm bg-white text-slate-700 focus:border-brand-600 outline-none">
        <option value="valid_km_desc">เรียง: ระยะทางมาก → น้อย</option>
        <option value="est_liters_desc">เรียง: น้ำมันที่คาดว่าใช้มาก → น้อย</option>
        <option value="diff_liters_desc">เรียง: เติมเกินมาตรฐานมาก → น้อย</option>
        <option value="std_kml_desc">เรียง: ค่ามาตรฐาน กม./ลิตร มาก → น้อย</option>
        <option value="actual_liters_desc">เรียง: เติมจริงมาก → น้อย</option>
        <option value="plate_asc">เรียง: ทะเบียน ก → ฮ</option>
      </select>
    </div>
  </div>

  <!-- Table -->
  <div class="overflow-x-auto">
    <table class="data-table w-full text-sm">
      <thead>
        <tr class="text-left text-[11.5px] font-semibold text-slate-500 uppercase tracking-wide border-b border-slate-200 bg-slate-50/80">
          <th class="w-10 text-center">#</th>
          <th>ทะเบียนรถ / คนขับ</th>
          <th>สาขา</th>
          <th class="text-right">ระยะทางที่วิ่ง<br><span class="text-[10px] font-normal normal-case text-slate-400">(กม.)</span></th>
          <th class="text-center w-44">อัตราสิ้นเปลืองมาตรฐาน<br><span class="text-[10px] font-normal normal-case text-brand-600">(กม./ลิตร · กรอกเอง)</span></th>
          <th class="text-right">น้ำมันที่คาดว่าใช้<br><span class="text-[10px] font-normal normal-case text-slate-400">(ระยะทาง ÷ ค่ามาตรฐาน)</span></th>
          <th class="text-right">น้ำมันที่เติมจริง<br><span class="text-[10px] font-normal normal-case text-slate-400">(ลิตรจากบิล)</span></th>
          <th class="text-right">ส่วนต่างลิตร<br><span class="text-[10px] font-normal normal-case text-slate-400">(เติมจริง − คาดว่าใช้)</span></th>
          <th class="text-right">กม./ลิตร จริง<br><span class="text-[10px] font-normal normal-case text-slate-400">(จากบิล)</span></th>
        </tr>
      </thead>
      <tbody id="feTableBody" class="divide-y divide-slate-100">
        <tr><td colspan="9" class="py-12 text-center text-slate-400">กำลังโหลดข้อมูล...</td></tr>
      </tbody>
      <tfoot id="feTableFoot" class="bg-brand-50/70 border-t-2 border-brand-600/20 font-semibold text-slate-800"></tfoot>
    </table>
  </div>
</section>

<?php
renderLayoutEnd(false);
