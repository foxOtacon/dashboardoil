<?php
declare(strict_types=1);
date_default_timezone_set('Asia/Bangkok');

require_once dirname(__DIR__) . '/includes/layout.php';

renderLayoutStart([
    'active' => 'import',
    'title' => 'นำเข้าข้อมูล CSV / Excel (ser_fleet_card)',
    'heading' => 'นำเข้าข้อมูล CSV / Excel ฟลีทการ์ด',
    'script' => 'assets/import.js',
    'hide_period_filter' => true,
]);
?>

<!-- Success Banner -->
<div id="importSuccessBanner" class="hidden rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 px-5 py-4 flex items-center justify-between gap-4 flex-wrap">
  <div class="flex items-start gap-3">
    <span class="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 grid place-items-center shrink-0">
      <svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
    </span>
    <div>
      <div id="importSuccessTitle" class="font-bold text-sm sm:text-base">นำเข้าข้อมูลสำเร็จ</div>
      <div id="importSuccessDetail" class="text-xs sm:text-sm text-emerald-800/90 mt-0.5"></div>
    </div>
  </div>
  <div class="flex items-center gap-2">
    <a href="index.php" class="px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs sm:text-sm font-semibold transition-colors">ดูภาพรวม Dashboard &rarr;</a>
    <a href="transactions.php" class="px-3.5 py-2 rounded-xl bg-white border border-emerald-200 hover:bg-emerald-100/60 text-emerald-800 text-xs sm:text-sm font-semibold transition-colors">ดูรายการเติมน้ำมัน</a>
  </div>
</div>

<!-- Upload / Paste Card -->
<section class="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 sm:p-6">
  <div class="flex items-start justify-between gap-3 flex-wrap mb-4">
    <div>
      <h2 class="text-base font-semibold text-slate-900">นำเข้าข้อมูลเข้าสู่ตาราง <span class="font-mono text-brand-700">ser_fleet_card</span></h2>
      <p class="text-xs sm:text-sm text-slate-500 mt-1">เลือกอัปโหลดไฟล์ Excel (.xls, .xlsx), ไฟล์ CSV หรือคัดลอกตารางจาก Excel / Google Sheets แล้ววางได้ทันที พร้อมตรวจสอบข้อมูลซ้ำอัตโนมัติ</p>
    </div>
    <a href="api/import_fleet_card.php?action=template" class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs sm:text-sm font-semibold transition-colors shrink-0">
      <svg class="w-4 h-4 text-slate-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
      ดาวน์โหลดไฟล์ตัวอย่าง CSV
    </a>
  </div>

  <!-- Input Mode Tabs -->
  <div class="flex items-center gap-2 mb-4" role="tablist">
    <button type="button" class="table-tab import-mode-tab active" data-mode="file">
      <span class="table-tab-dot" style="--tab-color:#0d6b57"></span>
      <span>อัปโหลดไฟล์ CSV / Excel (.xls, .xlsx)</span>
    </button>
    <button type="button" class="table-tab import-mode-tab" data-mode="paste">
      <span class="table-tab-dot" style="--tab-color:#0284c7"></span>
      <span>ก็อปปี้วางจาก Excel</span>
    </button>
  </div>

  <!-- Mode 1: File Dropzone -->
  <div id="modeFileWrap" class="space-y-3">
    <div id="dropZone" class="border-2 border-dashed border-slate-300 hover:border-brand-600/60 rounded-2xl bg-slate-50/70 hover:bg-brand-50/30 transition-all p-8 sm:p-10 text-center cursor-pointer">
      <input id="csvFileInput" type="file" accept=".xls,.xlsx,.csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" class="hidden">
      <div class="w-12 h-12 rounded-2xl bg-white border border-slate-200 shadow-xs text-brand-600 grid place-items-center mx-auto mb-3">
        <svg class="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
      </div>
      <div class="text-sm sm:text-base font-semibold text-slate-800">ลากไฟล์ Excel (.xls, .xlsx) หรือ CSV มาวางที่นี่ หรือคลิกเพื่อเลือกไฟล์</div>
      <div id="selectedFileLabel" class="text-xs text-slate-500 mt-1.5">รองรับไฟล์ .xls, .xlsx, .csv ขนาดไม่เกิน 15 MB (ต้องมีอย่างน้อยคอลัมน์ "วันที่ทำรายการ" และ "ทะเบียนรถ")</div>
    </div>

    <div id="sheetSelectBar" class="hidden rounded-xl bg-brand-50/70 border border-brand-600/20 px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap">
      <div class="text-xs text-brand-800 font-medium">พบหลายชีตในไฟล์ Excel เลือกชีตที่ต้องการนำเข้า:</div>
      <select id="excelSheetSelect" aria-label="เลือกชีตในไฟล์ Excel" class="px-3 py-1.5 rounded-lg border border-brand-600/30 bg-white text-xs sm:text-sm font-medium text-slate-800 focus:border-brand-600 outline-none cursor-pointer"></select>
    </div>
  </div>

  <!-- Mode 2: Copy & Paste from Excel -->
  <div id="modePasteWrap" class="hidden space-y-3">
    <div class="rounded-xl bg-sky-50/70 border border-sky-200/80 px-3.5 py-2.5 text-xs text-sky-900">
      <strong>วิธีใช้:</strong> เปิดไฟล์ใน Excel / Google Sheets &rarr; คุมดำเลือกแถวทั้งหมด <strong>รวมบรรทัดหัวตาราง (Header)</strong> &rarr; กด <kbd class="px-1.5 py-0.5 rounded bg-white border border-sky-200 font-mono">Ctrl+C</kbd> &rarr; คลิกในช่องด้านล่างแล้วกด <kbd class="px-1.5 py-0.5 rounded bg-white border border-sky-200 font-mono">Ctrl+V</kbd>
    </div>
    <textarea id="excelPasteArea" rows="8" placeholder="วางข้อมูลที่ก็อปปี้จาก Excel ที่นี่ (ต้องมีบรรทัดหัวตาราง เช่น วันที่ทำรายการ	เวลาที่ทำรายการ	ทะเบียนรถ	จำนวนเงินรวมภาษีมูลค่าเพิ่ม	จำนวนลิตร	เลขกิโลเมตร)..." class="w-full p-3.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white focus:border-brand-600 focus:ring-2 focus:ring-brand-600/15 outline-none text-xs font-mono leading-relaxed"></textarea>
    <div class="flex items-center justify-between gap-3 flex-wrap">
      <span id="pasteLineInfo" class="text-xs text-slate-500">ยังไม่ได้วางข้อมูล</span>
      <div class="flex items-center gap-2">
        <button id="clearPasteBtn" type="button" class="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs sm:text-sm font-medium cursor-pointer">ล้างข้อความ</button>
        <button id="previewPasteBtn" type="button" class="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs sm:text-sm font-semibold shadow-xs transition-colors cursor-pointer">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          ตรวจสอบข้อมูล (Preview)
        </button>
      </div>
    </div>
  </div>
</section>

<!-- Preview & Confirmation Section (Hidden until file is parsed) -->
<section id="previewSection" class="hidden space-y-5">
  <!-- Preview KPI Strip -->
  <div class="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
    <div class="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
      <div class="text-xs font-medium text-slate-500">อ่านข้อมูลได้ทั้งหมด</div>
      <div id="pvTotalParsed" class="text-2xl font-bold text-slate-900 tabular-nums mt-1">0</div>
      <div id="pvDateRange" class="text-xs text-slate-500 mt-0.5">-</div>
    </div>
    <div class="bg-white rounded-2xl border border-emerald-200 p-4 shadow-xs">
      <div class="text-xs font-medium text-emerald-700">รายการใหม่พร้อมนำเข้า</div>
      <div id="pvNewRows" class="text-2xl font-bold text-emerald-700 tabular-nums mt-1">0</div>
      <div id="pvTotalAmount" class="text-xs text-slate-500 mt-0.5">ยอดรวมในไฟล์ -</div>
    </div>
    <button id="pvDupCardBtn" type="button" class="text-left bg-white hover:bg-amber-50/50 rounded-2xl border border-amber-200 p-4 shadow-xs transition-colors cursor-pointer">
      <div class="text-xs font-medium text-amber-700">รายการซ้ำกับฐานข้อมูล (คลิกดูทั้งหมด)</div>
      <div id="pvDupRows" class="text-2xl font-bold text-amber-600 tabular-nums mt-1">0</div>
      <div class="text-xs text-slate-500 mt-0.5">ตรวจจากวัน-เวลา ทะเบียน ใบกำกับ</div>
    </button>
    <div class="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-xs">
      <div class="text-xs font-medium text-slate-500">แถวที่ไม่สมบูรณ์ (ข้าม)</div>
      <div id="pvInvalidRows" class="text-2xl font-bold text-rose-600 tabular-nums mt-1">0</div>
      <div id="pvMatchedCols" class="text-xs text-slate-500 mt-0.5">จับคู่คอลัมน์ได้ 0 คอลัมน์</div>
    </div>
  </div>

  <!-- Column Mapping & Action Bar -->
  <div class="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 space-y-4">
    <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
      <label class="inline-flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer select-none">
        <input id="skipDuplicatesChk" type="checkbox" checked class="w-4 h-4 rounded border-slate-300 text-brand-600 focus:ring-brand-600">
        <span><strong>ข้ามรายการซ้ำอัตโนมัติ</strong> (ป้องกันการนำเข้าบิลเดือนเดิมซ้ำ)</span>
      </label>

      <div class="flex items-center gap-2.5">
        <button id="resetImportBtn" type="button" class="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium cursor-pointer">เลือกไฟล์ใหม่</button>
        <button id="confirmImportBtn" type="button" class="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-600 hover:bg-brand-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold shadow-xs transition-colors cursor-pointer">
          <svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="20 6 9 17 4 12"/></svg>
          <span id="confirmImportLabel">ยืนยันนำเข้าข้อมูล</span>
        </button>
      </div>
    </div>

    <div id="unmatchedColsWarn" class="hidden rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-800"></div>
    <div id="invalidSampleWarn" class="hidden rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-800"></div>
  </div>

  <!-- Preview & All Duplicates Table -->
  <div id="previewTableCard" class="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
    <div class="px-5 pt-4 pb-3 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap">
      <div>
        <h3 id="previewTableTitle" class="text-sm font-semibold text-slate-900">ตรวจสอบรายการในไฟล์ / ข้อมูลซ้ำทั้งหมด</h3>
        <p class="text-xs text-slate-500 mt-0.5">สลับแท็บเพื่อดูรายการซ้ำทุกแถว (แยกซ้ำในฐานข้อมูล vs ซ้ำกันเองในไฟล์) หรือค้นหาทะเบียน/เลขใบกำกับ</p>
      </div>
      <div class="flex items-center gap-2 flex-wrap">
        <div class="inline-flex bg-slate-100 p-0.5 rounded-lg border border-slate-200/70">
          <button type="button" class="mini-tab pv-filter-tab active px-2.5 py-1 rounded-md text-xs font-medium" data-filter="all">ทั้งหมด (<span id="pvTabAllCnt">0</span>)</button>
          <button type="button" class="mini-tab pv-filter-tab px-2.5 py-1 rounded-md text-xs font-medium" data-filter="new">รายการใหม่ (<span id="pvTabNewCnt">0</span>)</button>
          <button type="button" class="mini-tab pv-filter-tab px-2.5 py-1 rounded-md text-xs font-medium" data-filter="dup">รายการซ้ำทั้งหมด (<span id="pvTabDupCnt">0</span>)</button>
        </div>
        <input id="pvSearchInput" type="search" placeholder="ค้นหาทะเบียน, ใบกำกับ, สถานี..." class="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white focus:border-brand-600 outline-none text-xs w-48 sm:w-56">
      </div>
    </div>
    <div class="overflow-x-auto max-h-[540px] overflow-y-auto">
      <table class="data-table">
        <thead class="sticky top-0 z-10">
          <tr>
            <th>แถวที่</th>
            <th>สถานะ</th>
            <th>วันเวลาทำรายการ</th>
            <th>ทะเบียนรถ</th>
            <th>สถานีบริการ / น้ำมัน</th>
            <th>เลขใบกำกับภาษี</th>
            <th class="text-right">ยอดรวม VAT</th>
            <th class="text-right">ลิตร</th>
            <th class="text-right">เลขไมล์</th>
          </tr>
        </thead>
        <tbody id="previewTableBody"></tbody>
      </table>
    </div>
  </div>
</section>

<?php renderLayoutEnd(false); ?>
