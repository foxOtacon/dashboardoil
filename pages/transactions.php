<?php
declare(strict_types=1);
date_default_timezone_set('Asia/Bangkok');

require_once dirname(__DIR__) . '/includes/layout.php';

renderLayoutStart([
    'active' => 'transactions',
    'title' => 'รายการเติมน้ำมัน & ตรวจความผิดปกติ',
    'heading' => 'รายการเติมน้ำมัน (Fleet Card)',
    'script' => 'assets/transactions.js',
]);
?>

<!-- Audit Summary Tabs -->
<section class="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
  <div class="px-5 pt-5 pb-4 flex items-center justify-between gap-3 flex-wrap">
    <div>
      <h2 class="text-base font-semibold text-slate-900">รายการเติมน้ำมันทั้งหมด & ตรวจสอบความผิดปกติ</h2>
      <p class="text-xs text-slate-500 mt-0.5">คลิกที่แถวเพื่อดูใบกำกับภาษี หลักฐานใบเสร็จ และแผนงานบริการ (ser_plans) ในวันเดียวกัน</p>
    </div>
    <div class="flex items-center gap-2">
      <span id="txnCountBadge" class="tag-chip">แสดง 0 รายการ</span>
      <a href="import.php" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold transition-colors">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
        นำเข้า CSV
      </a>
      <button id="exportTxnCsvBtn" type="button" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer">
        <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        ส่งออก CSV
      </button>
    </div>
  </div>

  <!-- Horizontal Audit Filter Tabs -->
  <div class="px-4 sm:px-5 pb-4 flex items-center gap-2 overflow-x-auto no-scrollbar" role="tablist" aria-label="ตัวกรองการตรวจสอบ">
    <button type="button" class="table-tab active" data-tab="all">
      <span class="table-tab-dot" style="--tab-color:#0d6b57"></span>
      <span>ทั้งหมด</span>
      <span id="tabCountAll" class="table-tab-count">0</span>
    </button>
    <button type="button" class="table-tab" data-tab="flagged">
      <span class="table-tab-dot" style="--tab-color:#dc2626"></span>
      <span>มีจุดควรตรวจ</span>
      <span id="tabCountFlagged" class="table-tab-count">0</span>
    </button>
    <button type="button" class="table-tab" data-tab="same_day_repeat">
      <span class="table-tab-dot" style="--tab-color:#f59e0b"></span>
      <span>เติมซ้ำวันเดียว</span>
      <span id="tabCountRepeat" class="table-tab-count">0</span>
    </button>
    <button type="button" class="table-tab" data-tab="missing_odometer">
      <span class="table-tab-dot" style="--tab-color:#64748b"></span>
      <span>ไม่กรอกเลขไมล์</span>
      <span id="tabCountOdo" class="table-tab-count">0</span>
    </button>
    <button type="button" class="table-tab" data-tab="no_plan_on_day">
      <span class="table-tab-dot" style="--tab-color:#0284c7"></span>
      <span>ไม่มีแผนงานวันนั้น</span>
      <span id="tabCountNoPlan" class="table-tab-count">0</span>
    </button>
  </div>

  <!-- Search & Dropdown Filters -->
  <div class="px-4 sm:px-5 pb-4 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5">
    <div class="relative flex-1 min-w-0 sm:min-w-[220px]">
      <svg class="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input id="txnSearchInput" type="search" placeholder="ค้นหาทะเบียนรถ, สถานีบริการ, เลขใบกำกับภาษี, พนักงาน, เลขบัตร..." class="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-600/15 outline-none text-sm transition-all">
    </div>

    <div class="grid grid-cols-2 sm:flex items-center gap-2">
      <select id="txnBranchFilter" aria-label="กรองตามสาขา" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
        <option value="">ทุกสาขา</option>
      </select>

      <select id="txnFuelFilter" aria-label="กรองประเภทน้ำมัน" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-700 focus:border-brand-600 outline-none cursor-pointer">
        <option value="">ทุกประเภทน้ำมัน</option>
      </select>
    </div>
  </div>

  <!-- Filtered Totals Strip -->
  <div class="px-5 py-2.5 bg-slate-50/80 border-t border-b border-slate-100 flex items-center flex-wrap gap-x-6 gap-y-1 text-xs text-slate-600">
    <span>ยอดรวมที่กรอง: <strong id="filteredSumAmount" class="text-slate-900 tabular-nums">0 ฿</strong></span>
    <span>ปริมาณรวม: <strong id="filteredSumLiters" class="text-slate-900 tabular-nums">0 ลิตร</strong></span>
    <span>ราคาเฉลี่ย: <strong id="filteredAvgPrice" class="text-slate-900 tabular-nums">0 ฿/ลิตร</strong></span>
  </div>

  <div class="overflow-x-auto">
    <table class="data-table">
      <thead>
        <tr>
          <th>วันเวลาที่เติม</th>
          <th>ทะเบียนรถ / สาขา</th>
          <th>สถานีบริการ / น้ำมัน</th>
          <th class="text-right">ยอดเงินรวม VAT</th>
          <th class="text-right">ลิตร / เลขไมล์</th>
          <th>แผนงานวันนั้น & สถานะตรวจ</th>
        </tr>
      </thead>
      <tbody id="txnsTableBody">
        <tr><td colspan="6" class="empty-state">กำลังโหลดข้อมูล...</td></tr>
      </tbody>
    </table>
  </div>

  <div class="px-5 py-3.5 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between flex-wrap gap-3 text-xs sm:text-sm text-slate-500">
    <span id="txnPaginationInfo">แสดง 0–0 จาก 0 รายการ</span>
    <div class="inline-flex items-center gap-2">
      <button id="txnPrevBtn" type="button" disabled class="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer text-xs font-medium">ก่อนหน้า</button>
      <span id="txnPageIndicator" class="text-xs font-medium text-slate-600 px-1">หน้า 1 / 1</span>
      <button id="txnNextBtn" type="button" disabled class="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer text-xs font-medium">ถัดไป</button>
    </div>
  </div>
</section>

<?php renderLayoutEnd(true, 'รายละเอียดรายการเติมน้ำมัน'); ?>
