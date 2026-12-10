-- ============================================================================
-- Optional Shared Database Table for Manual Distance Overrides
-- ============================================================================
-- ระบบสามารถบันทึกระยะทางที่แก้ไขเองลงไฟล์ data/distance_overrides.json ได้ทันที
-- โดยไม่ต้องสร้างตารางนี้ (สำหรับ XAMPP / เซิร์ฟเวอร์ทั่วไป)
--
-- หากต้องการแชร์ค่าที่แก้ไขข้ามอุปกรณ์ หรือใช้งานบน Vercel (Serverless):
-- 1) รัน SQL นี้บนฐานข้อมูล bugsolut_appsscript (phpMyAdmin / MySQL CLI)
-- 2) ตั้งค่า Environment Variable: DISTANCE_OVERRIDE_TABLE=ser_fleet_distance_overrides
-- ============================================================================

CREATE TABLE IF NOT EXISTS `ser_fleet_distance_overrides` (
  `plate_key` VARCHAR(64) NOT NULL,
  `period_key` VARCHAR(40) NOT NULL,
  `plate` VARCHAR(120) NOT NULL DEFAULT '',
  `distance_km` DECIMAL(12, 2) NOT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`plate_key`, `period_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
