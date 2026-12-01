-- ============================================================================
-- Recommended Database Indexes for Fleet Fuel Analytics (bugsolut_appsscript)
-- ============================================================================
-- Note: This project accesses the database via appsscript-api (PostgREST).
-- Run these statements directly on the database server (phpMyAdmin / MySQL CLI)
-- AFTER verifying with EXPLAIN that the indexes do not already exist.
--
-- Before running, inspect existing indexes:
--   SHOW INDEX FROM `ser_fleet_card`;
--   SHOW INDEX FROM `ser_plans`;
-- ============================================================================

-- 1) ser_fleet_card:
--    Used by api/fuel.php (ORDER BY วันที่ทำรายการ DESC, id DESC LIMIT 1;
--    WHERE วันที่ทำรายการ BETWEEN ... ORDER BY วันที่ทำรายการ, เวลาที่ทำรายการ, id)
--    and api/import_fleet_card.php (duplicate check by วันที่ทำรายการ range).
CREATE INDEX `idx_ser_fleet_card_txn_date_time_id`
  ON `ser_fleet_card` (`วันที่ทำรายการ`, `เวลาที่ทำรายการ`, `id`);

-- Optional covering/lookup index when filtering by license plate + date
CREATE INDEX `idx_ser_fleet_card_plate_date`
  ON `ser_fleet_card` (`ทะเบียนรถ`(32), `วันที่ทำรายการ`);

-- 2) ser_plans:
--    Used by api/fuel.php (WHERE `วันที่แพลนงาน (เริ่ม)` BETWEEN ... ORDER BY `วันที่แพลนงาน (เริ่ม)`, id)
CREATE INDEX `idx_ser_plans_start_date_id`
  ON `ser_plans` (`วันที่แพลนงาน (เริ่ม)`, `id`);

-- ============================================================================
-- Verification queries (run before & after adding indexes):
--   EXPLAIN SELECT id, `วันที่ทำรายการ`, `ทะเบียนรถ`, `จำนวนเงินรวมภาษีมูลค่`
--   FROM `ser_fleet_card`
--   WHERE `วันที่ทำรายการ` >= '2026-09-01' AND `วันที่ทำรายการ` <= '2026-11-30'
--   ORDER BY `วันที่ทำรายการ` ASC, `เวลาที่ทำรายการ` ASC, `id` ASC;
--
--   EXPLAIN SELECT id, `วันที่แพลนงาน (เริ่ม)`, `ทะเบียนรถยนต์`, `สาขา`
--   FROM `ser_plans`
--   WHERE `วันที่แพลนงาน (เริ่ม)` >= '2026-09-01 00:00:00'
--     AND `วันที่แพลนงาน (เริ่ม)` <= '2026-11-30 23:59:59'
--   ORDER BY `วันที่แพลนงาน (เริ่ม)` ASC, `id` ASC;
-- ============================================================================
