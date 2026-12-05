-- =============================================================================
-- Nexus Load - Initial Database Schema Rollback (Final Review)
-- Target: PostgreSQL 18
-- File: 001_initial_schema_rollback.sql
-- PERINGATAN: Jangan jalankan otomatis di production; menghapus seluruh tabel awal.
-- =============================================================================

BEGIN;

-- Urutan DROP dibalik sesuai dependensi Foreign Key (trigger dan index ikut terhapus bersama tabel)
DROP TABLE IF EXISTS notifications;
DROP TABLE IF EXISTS ai_recommendations;
DROP TABLE IF EXISTS bookings;
DROP TABLE IF EXISTS shipment_requests;
DROP TABLE IF EXISTS trip_reports;
DROP TABLE IF EXISTS trips;
DROP TABLE IF EXISTS vehicle_inspections;
DROP TABLE IF EXISTS vehicle_maintenance_records;
DROP TABLE IF EXISTS vehicle_documents;
DROP TABLE IF EXISTS vehicles;
DROP TABLE IF EXISTS driver_profiles;
DROP TABLE IF EXISTS company_documents;
DROP TABLE IF EXISTS company_members;
DROP TABLE IF EXISTS companies;
DROP TABLE IF EXISTS users;

-- Hapus seluruh helper trigger function setelah tabel dan trigger-nya terhapus
DROP FUNCTION IF EXISTS prevent_invalid_user_account_type_change();
DROP FUNCTION IF EXISTS enforce_driver_profile_account_type();
DROP FUNCTION IF EXISTS enforce_company_member_account_type();
DROP FUNCTION IF EXISTS set_updated_at();

COMMIT;
