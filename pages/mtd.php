<?php
declare(strict_types=1);
date_default_timezone_set('Asia/Bangkok');

require_once dirname(__DIR__) . '/includes/layout.php';

renderLayoutStart([
    'active' => 'mtd',
    'title' => 'ค่าเฉลี่ยสะสมรายวัน (Rolling / Cumulative MTD)',
    'heading' => 'ค่าเฉลี่ยสะสมรายวัน (Rolling / Cumulative MTD)',
    'script' => 'assets/mtd.js',
    'hide_period_filter' => true,
]);
?>

<!-- Filter & Control Bar -->
<section class="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-4 space-y-3" aria-label="ตัวกรองข้อมูลค่าเฉลี่ยสะสมรายวัน">
  <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
    <div class="flex items-center gap-2.5 flex-wrap">
      <label class="inline-flex items-center gap-2 text-xs font-semibold text-slate-600">
        <span>เดือน:</span>
        <select id="mtdMonthSelect" aria-label="เลือกเดือน" class="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-800 focus:border-brand-600 outline-none cursor-pointer">
          <option value="">กำลังโหลดเดือน...</option>
        </select>
      </label>

      <select id="mtdBranchFilter" aria-label="กรองตามสาขา" class="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
        <option value="">ทุกสาขา</option>
      </select>

      <select id="mtdVehicleFilter" aria-label="กรองตามทะเบียนรถ" class="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer min-w-[200px]">
        <option value="">รถทุกคัน (รวมฟลีท Morning Talk)</option>
      </select>

      <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-slate-200 bg-slate-50/70 text-xs text-slate-600" title="เกณฑ์มาตรฐาน กม./ลิตร สำหรับแสดงเส้นประเปรียบเทียบในกราฟ">
        <span>เกณฑ์ (กม./ล.)</span>
        <input id="mtdBenchmarkInput" type="number" step="0.5" min="3" max="30" value="11.0" class="w-14 px-1.5 py-0.5 rounded-md border border-slate-300 bg-white text-right font-semibold text-slate-900 tabular-nums outline-none focus:border-brand-600">
      </label>
    </div>

    <div class="flex items-center gap-2 flex-wrap">
      <button id="mtdRefreshBtn" type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><polyline points="21 3 21 8 16 8"/></svg>
        รีเฟรช
      </button>
      <button id="mtdExportCsvBtn" type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-brand-600 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold cursor-pointer">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        ส่งออก CSV รายวัน
      </button>
    </div>
  </div>

  <!-- Date Range Filter Row -->
  <div class="pt-2.5 border-t border-slate-100 flex items-center gap-2 flex-wrap">
    <span class="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
      <svg class="w-3.5 h-3.5 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
      กรองช่วงวันที่:
    </span>
    <input id="mtdStartDate" type="date" aria-label="ตั้งแต่วันที่" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none">
    <span class="text-xs text-slate-400">ถึง</span>
    <input id="mtdEndDate" type="date" aria-label="ถึงวันที่" class="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none">
    <button id="mtdApplyDateBtn" type="button" class="px-3.5 py-1.5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold cursor-pointer">
      กรองวันที่
    </button>
    <button id="mtdResetDateBtn" type="button" class="hidden px-3 py-1.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold cursor-pointer">
      ล้างช่วงวัน (ดูทั้งเดือน)
    </button>
    <span id="mtdDateRangeHint" class="text-[11px] text-slate-400 ml-auto hidden sm:inline">เลือกช่วงวันที่เฉพาะได้ (เช่น วันที่ 1–15 หรือข้ามเดือน)</span>
  </div>

  <!-- Formula & Matching Info Strip -->
  <div class="rounded-xl bg-emerald-50/70 border border-emerald-200/80 px-3.5 py-2.5 flex flex-col md:flex-row md:items-center justify-between gap-2 text-xs text-emerald-950">
    <div class="flex items-start sm:items-center gap-2">
      <span class="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-600 text-white text-[11px] font-bold shrink-0 mt-0.5 sm:mt-0">∑</span>
      <div>
        <span class="font-semibold">สูตร Rolling / Cumulative MTD (ตาราง <code class="px-1 py-0.5 rounded bg-white/80 font-mono text-[11px]">ser_morning_talk</code>):</span>
        <span class="text-emerald-900">วันที่ N = (ระยะทางสะสมวันที่ 1..N) ÷ (ลิตรที่เติมสะสมวันที่ 1..N) · ระยะทางรายวัน = ไมล์สิ้นสุด − ไมล์เริ่ม (Fallback: ไมล์เริ่มวันถัดไป − ไมล์เริ่มวันนี้)</span>
      </div>
    </div>
    <div id="mtdMatchBadge" class="text-[11px] font-semibold text-emerald-800 whitespace-nowrap">กำลังตรวจสอบข้อมูล...</div>
  </div>
</section>

<!-- 4 KPI Summary Cards -->
<section class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5 sm:gap-4" aria-label="สรุปตัวชี้วัด MTD">
  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2.5">
    <div class="flex items-center justify-between gap-2">
      <span class="text-xs sm:text-sm font-medium text-slate-500">ค่าเฉลี่ยสะสม MTD (กม./ลิตร)</span>
      <span id="mtdKpiGradeBadge" class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">-</span>
    </div>
    <div class="flex items-baseline gap-2 flex-wrap">
      <span id="mtdKpiKml" class="text-2xl sm:text-3xl font-bold text-brand-700 tabular-nums tracking-tight">-</span>
      <span class="text-xs text-slate-400">กม./ลิตร</span>
    </div>
    <div id="mtdKpiKmlNote" class="text-xs text-slate-500">คำนวณจากระยะทางสะสม ÷ ลิตรสะสม</div>
  </article>

  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2.5">
    <div class="flex items-center justify-between gap-2">
      <span class="text-xs sm:text-sm font-medium text-slate-500">ระยะทางสะสมรวม (Morning Talk)</span>
      <span class="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 grid place-items-center shrink-0">
        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 17l6-6 4 4 8-8"/><path d="M17 7h4v4"/></svg>
      </span>
    </div>
    <div class="flex items-baseline gap-2 flex-wrap">
      <span id="mtdKpiKm" class="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums tracking-tight">-</span>
      <span class="text-xs text-slate-400">กม.</span>
    </div>
    <div id="mtdKpiKmBreakdown" class="text-xs text-slate-500">ตรง - วัน · Fallback - วัน</div>
  </article>

  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2.5">
    <div class="flex items-center justify-between gap-2">
      <span class="text-xs sm:text-sm font-medium text-slate-500">ปริมาณน้ำมันสะสม (Fleet Card)</span>
      <span class="w-8 h-8 rounded-xl bg-sky-50 text-sky-600 grid place-items-center shrink-0">
        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"/></svg>
      </span>
    </div>
    <div class="flex items-baseline gap-2 flex-wrap">
      <span id="mtdKpiLiters" class="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums tracking-tight">-</span>
      <span class="text-xs text-slate-400">ลิตร</span>
    </div>
    <div id="mtdKpiLitersMeta" class="text-xs text-slate-500">เติมทั้งหมด - ครั้ง (เฉพาะรถที่จับคู่ได้)</div>
  </article>

  <article class="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-xs flex flex-col justify-between gap-2.5">
    <div class="flex items-center justify-between gap-2">
      <span class="text-xs sm:text-sm font-medium text-slate-500">ต้นทุนสะสม (บาท/กม.)</span>
      <span class="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 grid place-items-center shrink-0">
        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>
      </span>
    </div>
    <div class="flex items-baseline gap-2 flex-wrap">
      <span id="mtdKpiBpk" class="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums tracking-tight">-</span>
      <span class="text-xs text-slate-400">บาท/กม.</span>
    </div>
    <div id="mtdKpiAmountMeta" class="text-xs text-slate-500">ยอดค่าน้ำมันสะสม - ฿</div>
  </article>
</section>

<!-- Charts Section -->
<section class="grid grid-cols-1 xl:grid-cols-3 gap-5" aria-label="กราฟค่าเฉลี่ยสะสมรายวัน">
  <!-- Main Chart: Rolling MTD km/L + Daily KM -->
  <div class="xl:col-span-2 bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col">
    <div class="px-5 pt-5 pb-3 flex items-start justify-between gap-3 flex-wrap">
      <div>
        <h2 id="mtdChartTitle" class="text-base font-semibold text-slate-900">แนวโน้มค่าเฉลี่ยสะสมรายวัน (Rolling / Cumulative MTD)</h2>
        <p class="text-xs text-slate-500 mt-0.5">เส้นสีเขียว = กม./ลิตร สะสมตั้งแต่วันที่ 1 จนถึงวันนั้น · แท่งสีฟ้าอ่อน = ระยะทางรายวัน (กม.)</p>
      </div>
      <span id="mtdScopeChip" class="tag-chip text-[11px]">รวมฟลีท</span>
    </div>
    <div class="px-5 pb-5 flex-1">
      <div class="relative h-72 sm:h-80 w-full">
        <canvas id="mtdKmlChart"></canvas>
      </div>
    </div>
  </div>

  <!-- Secondary Chart: Cumulative KM vs Cumulative Liters -->
  <div class="bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col">
    <div class="px-5 pt-5 pb-3">
      <h2 class="text-base font-semibold text-slate-900">ระยะทางสะสม vs ลิตรสะสม</h2>
      <p class="text-xs text-slate-500 mt-0.5">เปรียบเทียบการเติบโตของระยะทางสะสมกับปริมาณน้ำมันที่เติมสะสมรายวัน</p>
    </div>
    <div class="px-5 pb-5 flex-1">
      <div class="relative h-72 sm:h-80 w-full">
        <canvas id="mtdCumChart"></canvas>
      </div>
    </div>
  </div>
</section>

<!-- Daily Rolling / Cumulative MTD Table -->
<section class="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden" aria-label="ตารางค่าเฉลี่ยสะสมรายวัน">
  <div class="px-5 pt-5 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100">
    <div>
      <h2 class="text-base font-semibold text-slate-900">ตารางไล่ระดับค่าเฉลี่ยสะสมรายวัน (วันที่ 1 → สิ้นเดือน)</h2>
      <p class="text-xs text-slate-500 mt-0.5">คลิกที่แถวของแต่ละวันเพื่อดูรายละเอียดเลขไมล์ Morning Talk และบิลเติมน้ำมันรายคันของวันนั้น</p>
    </div>
    <div class="flex items-center gap-2 flex-wrap">
      <div class="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200/70">
        <button type="button" class="mini-tab mtd-day-mode-tab active px-2.5 py-1 rounded-md text-xs font-medium" data-mode="active">เฉพาะวันที่มีข้อมูล</button>
        <button type="button" class="mini-tab mtd-day-mode-tab px-2.5 py-1 rounded-md text-xs font-medium" data-mode="all">ครบทุกวันในเดือน</button>
      </div>
    </div>
  </div>
  <div class="overflow-x-auto">
    <table class="data-table">
      <thead>
        <tr>
          <th>วันที่</th>
          <th id="mtdColVehicleOrOdo" class="text-center">รถลงข้อมูล</th>
          <th class="text-right">ระยะทางวันนั้น (กม.)</th>
          <th class="text-right">ระยะทางสะสม MTD (กม.)</th>
          <th class="text-right">ลิตรวันนั้น</th>
          <th class="text-right">ลิตรสะสม MTD</th>
          <th class="text-center">กม./ลิตร สะสม (MTD)</th>
          <th class="text-center">บาท/กม. สะสม</th>
          <th class="text-center">แหล่งที่มาไมล์</th>
        </tr>
      </thead>
      <tbody id="mtdDailyBody">
        <tr><td colspan="9" class="empty-state">กำลังโหลดข้อมูลค่าเฉลี่ยสะสมรายวัน...</td></tr>
      </tbody>
      <tfoot id="mtdDailyFoot"></tfoot>
    </table>
  </div>
</section>

<!-- Per-Vehicle MTD Summary Table -->
<section class="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden" aria-label="สรุปค่าเฉลี่ยสะสม MTD รายคัน">
  <div class="px-5 pt-5 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100">
    <div>
      <h2 class="text-base font-semibold text-slate-900">สรุปค่าเฉลี่ยสะสม MTD แยกรายคัน (รถที่มีข้อมูล Morning Talk)</h2>
      <p class="text-xs text-slate-500 mt-0.5">คลิกที่แถวรถเพื่อกรองดูกราฟและตารางค่าเฉลี่ยสะสมรายวันเฉพาะรถคันนั้น</p>
    </div>
    <span id="mtdVehicleCountBadge" class="tag-chip">0 คัน</span>
  </div>
  <!-- Legend for Odometer Data Quality -->
  <div class="px-5 py-2.5 bg-slate-50/70 border-b border-slate-100 flex items-center gap-2 flex-wrap text-[11px] text-slate-600">
    <span class="font-semibold text-slate-700">คำอธิบายคุณภาพข้อมูลไมล์:</span>
    <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80 font-medium">ไมล์ครบ</span>
    <span class="text-slate-400">มีเริ่ม–สิ้นสุดครบ</span>
    <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-50 text-sky-700 border border-sky-200/80 font-medium">ใช้วันถัดไป (FB)</span>
    <span class="text-slate-400">ไม่มีสิ้นสุด ใช้ไมล์เริ่มวันถัดไปแทน</span>
    <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200/80 font-medium">รอไมล์สิ้นสุด</span>
    <span class="text-slate-400">กรอกแค่ไมล์เริ่ม</span>
    <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200/80 font-medium">ไมล์ผิดปกติ</span>
    <span class="text-slate-400">ติดลบ / เป็น 0 / กระโดด &gt; 1,500 กม.</span>
  </div>
  <div class="overflow-x-auto">
    <table class="data-table">
      <thead>
        <tr>
          <th>ทะเบียนรถ / CAR ID</th>
          <th>สาขา / คนขับ</th>
          <th class="text-center">วันลง Morning Talk</th>
          <th class="text-right">ระยะทางสะสม (กม.)</th>
          <th class="text-right">ลิตรสะสม</th>
          <th class="text-right">ค่าน้ำมันสะสม (฿)</th>
          <th class="text-center">กม./ลิตร (MTD)</th>
          <th class="text-center">บาท/กม.</th>
          <th class="text-center">คุณภาพข้อมูลไมล์</th>
        </tr>
      </thead>
      <tbody id="mtdVehiclesBody">
        <tr><td colspan="9" class="empty-state">กำลังโหลดข้อมูลรายคัน...</td></tr>
      </tbody>
      <tfoot id="mtdVehiclesFoot"></tfoot>
    </table>
  </div>
</section>

<!-- Unmatched Fleet Card Vehicles Notice (if any) -->
<section id="mtdUnmatchedNotice" class="hidden rounded-2xl border border-amber-200/90 bg-amber-50/60 px-4 py-3 text-xs text-amber-900"></section>

<?php renderLayoutEnd(true, 'รายละเอียดรายวัน (Morning Talk & Fleet Card)'); ?>
