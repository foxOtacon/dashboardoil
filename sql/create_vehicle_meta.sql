-- ============================================================================
-- Optional Shared Database Table for Manual Vehicle Metadata (อายุรถ)
-- ============================================================================
-- ระบบสามารถบันทึกข้อมูลอายุรถลงไฟล์ data/vehicle_meta.json ได้ทันที (สำหรับ XAMPP / เซิร์ฟเวอร์ทั่วไป)
-- หากต้องการแชร์ค่าที่แก้ไขข้ามอุปกรณ์ หรือใช้งานบน Vercel (Serverless):
-- 1) รัน SQL นี้บนฐานข้อมูล bugsolut_appsscript (phpMyAdmin / MySQL CLI)
-- 2) ตั้งค่า Environment Variable: VEHICLE_META_TABLE=ser_fleet_vehicle_meta
-- ============================================================================

CREATE TABLE IF NOT EXISTS `ser_fleet_vehicle_meta` (
  `plate_key` VARCHAR(64) NOT NULL,
  `plate` VARCHAR(120) NOT NULL DEFAULT '',
  `vehicle_age` VARCHAR(60) NOT NULL DEFAULT '',
  `std_km_per_liter` DECIMAL(6,2) NULL DEFAULT NULL,
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`plate_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- หากสร้างตารางไว้ก่อนหน้านี้แล้ว สามารถเพิ่มคอลัมน์ std_km_per_liter ด้วยคำสั่งนี้:
-- ALTER TABLE `ser_fleet_vehicle_meta` ADD COLUMN `std_km_per_liter` DECIMAL(6,2) NULL DEFAULT NULL AFTER `vehicle_age`;
