-- =============================================================================
-- Nexus Load - Initial Database Schema Migration (Final Review)
-- Target: PostgreSQL 18
-- File: 001_initial_schema.sql
-- =============================================================================

BEGIN;

-- =============================================================================
-- HELPER TRIGGER FUNCTIONS
-- =============================================================================

-- Memperbarui kolom updated_at secara otomatis sebelum UPDATE
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Memastikan user yang ditambahkan ke company_members memiliki account_type = 'company'
CREATE OR REPLACE FUNCTION enforce_company_member_account_type()
RETURNS TRIGGER AS $$
DECLARE
    v_account_type VARCHAR(20);
BEGIN
    SELECT account_type INTO v_account_type
    FROM users
    WHERE id = NEW.user_id;

    IF v_account_type IS DISTINCT FROM 'company' THEN
        RAISE EXCEPTION 'User % must have account_type ''company'' to join company_members (got: %)',
            NEW.user_id, v_account_type
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Memastikan user yang ditambahkan ke driver_profiles memiliki account_type = 'driver'
CREATE OR REPLACE FUNCTION enforce_driver_profile_account_type()
RETURNS TRIGGER AS $$
DECLARE
    v_account_type VARCHAR(20);
BEGIN
    SELECT account_type INTO v_account_type
    FROM users
    WHERE id = NEW.user_id;

    IF v_account_type IS DISTINCT FROM 'driver' THEN
        RAISE EXCEPTION 'User % must have account_type ''driver'' to have a driver_profile (got: %)',
            NEW.user_id, v_account_type
            USING ERRCODE = '23514';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Mencegah perubahan users.account_type apabila user sudah terikat ke company_members atau driver_profiles
CREATE OR REPLACE FUNCTION prevent_invalid_user_account_type_change()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.account_type IS DISTINCT FROM OLD.account_type THEN
        IF NEW.account_type <> 'company' AND EXISTS (
            SELECT 1 FROM company_members WHERE user_id = NEW.id
        ) THEN
            RAISE EXCEPTION 'Cannot change account_type for user % while referenced in company_members',
                NEW.id
                USING ERRCODE = '23514';
        END IF;

        IF NEW.account_type <> 'driver' AND EXISTS (
            SELECT 1 FROM driver_profiles WHERE user_id = NEW.id
        ) THEN
            RAISE EXCEPTION 'Cannot change account_type for user % while referenced in driver_profiles',
                NEW.id
                USING ERRCODE = '23514';
        END IF;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- =============================================================================
-- A. AKUN DAN PERUSAHAAN
-- =============================================================================

-- 1. users
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username VARCHAR(50) NOT NULL,
    email VARCHAR(255) NOT NULL,
    password_hash TEXT NOT NULL,
    account_type VARCHAR(20) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_users_username_length CHECK (length(btrim(username)) >= 3),
    CONSTRAINT chk_users_email_non_empty CHECK (length(btrim(email)) >= 5),
    CONSTRAINT chk_users_password_hash_non_empty CHECK (length(btrim(password_hash)) > 0),
    CONSTRAINT chk_users_account_type CHECK (account_type IN ('super_admin', 'company', 'driver'))
);

-- Uniqueness case-insensitive tanpa indeks ganda yang redundan
CREATE UNIQUE INDEX ux_users_username_lower ON users (LOWER(username));
CREATE UNIQUE INDEX ux_users_email_lower ON users (LOWER(email));
CREATE INDEX idx_users_account_type ON users (account_type);
CREATE INDEX idx_users_is_active ON users (is_active);

CREATE TRIGGER trg_users_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_users_prevent_invalid_account_type_change
    BEFORE UPDATE OF account_type ON users
    FOR EACH ROW
    EXECUTE FUNCTION prevent_invalid_user_account_type_change();

-- 2. companies
CREATE TABLE companies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(200) NOT NULL,
    description TEXT,
    industry_category VARCHAR(100) NOT NULL,
    contact_email VARCHAR(255),
    contact_phone VARCHAR(30),
    address TEXT NOT NULL,
    verification_status VARCHAR(20) NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_companies_name_non_empty CHECK (length(btrim(name)) > 0),
    CONSTRAINT chk_companies_industry_non_empty CHECK (length(btrim(industry_category)) > 0),
    CONSTRAINT chk_companies_address_non_empty CHECK (length(btrim(address)) > 0),
    CONSTRAINT chk_companies_verification_status CHECK (
        verification_status IN ('pending', 'under_review', 'verified', 'rejected', 'suspended')
    )
);

CREATE INDEX idx_companies_verification_status ON companies (verification_status);
CREATE INDEX idx_companies_industry_category ON companies (industry_category);
CREATE INDEX idx_companies_name ON companies (name);

CREATE TRIGGER trg_companies_updated_at
    BEFORE UPDATE ON companies
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

-- 3. company_members
-- Untuk MVP: 1 akun company hanya dapat tergabung ke 1 perusahaan (uq_company_members_user_id),
-- dan 1 perusahaan hanya memiliki maksimal 1 owner utama (ux_company_members_single_owner).
CREATE TABLE company_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    membership_type VARCHAR(20) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_company_members_user_id UNIQUE (user_id),
    CONSTRAINT chk_company_members_type CHECK (membership_type IN ('owner', 'member'))
);

CREATE UNIQUE INDEX ux_company_members_single_owner
    ON company_members (company_id)
    WHERE membership_type = 'owner';

CREATE INDEX idx_company_members_company_id ON company_members (company_id);

CREATE TRIGGER trg_company_members_enforce_account_type
    BEFORE INSERT OR UPDATE OF user_id ON company_members
    FOR EACH ROW
    EXECUTE FUNCTION enforce_company_member_account_type();

-- 4. company_documents
CREATE TABLE company_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    document_type VARCHAR(50) NOT NULL,
    file_url TEXT NOT NULL,
    review_status VARCHAR(20) NOT NULL DEFAULT 'pending',
    uploaded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    review_note TEXT,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ,
    CONSTRAINT chk_company_documents_type_non_empty CHECK (length(btrim(document_type)) > 0),
    CONSTRAINT chk_company_documents_file_url_non_empty CHECK (length(btrim(file_url)) > 0),
    CONSTRAINT chk_company_documents_review_status CHECK (
        review_status IN ('pending', 'approved', 'rejected')
    )
);

CREATE INDEX idx_company_documents_company_id ON company_documents (company_id);
CREATE INDEX idx_company_documents_review_status ON company_documents (review_status);
CREATE INDEX idx_company_documents_uploaded_by ON company_documents (uploaded_by);
CREATE INDEX idx_company_documents_reviewed_by ON company_documents (reviewed_by);

-- =============================================================================
-- B. PENGEMUDI
-- =============================================================================

-- 5. driver_profiles
CREATE TABLE driver_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    company_id UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    full_name VARCHAR(150) NOT NULL,
    phone_number VARCHAR(30) NOT NULL,
    license_number VARCHAR(50) NOT NULL,
    license_type VARCHAR(20) NOT NULL,
    license_expires_at DATE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_driver_profiles_user_id UNIQUE (user_id),
    -- Mendukung composite FK dari trips agar pengemudi hanya ditugaskan ke trip milik perusahaannya
    CONSTRAINT uq_driver_profiles_company_id_user_id UNIQUE (company_id, user_id),
    CONSTRAINT chk_driver_profiles_full_name_non_empty CHECK (length(btrim(full_name)) > 0),
    CONSTRAINT chk_driver_profiles_phone_non_empty CHECK (length(btrim(phone_number)) > 0),
    CONSTRAINT chk_driver_profiles_license_number_non_empty CHECK (length(btrim(license_number)) > 0),
    CONSTRAINT chk_driver_profiles_license_type CHECK (
        license_type IN ('A', 'B1', 'B1_UMUM', 'B2', 'B2_UMUM', 'OTHER')
    )
);

CREATE UNIQUE INDEX ux_driver_profiles_license_number_upper ON driver_profiles (UPPER(license_number));
CREATE INDEX idx_driver_profiles_license_expires_at ON driver_profiles (license_expires_at);

CREATE TRIGGER trg_driver_profiles_updated_at
    BEFORE UPDATE ON driver_profiles
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_driver_profiles_enforce_account_type
    BEFORE INSERT OR UPDATE OF user_id ON driver_profiles
    FOR EACH ROW
    EXECUTE FUNCTION enforce_driver_profile_account_type();

-- =============================================================================
-- C. MANAJEMEN ARMADA & INSPEKSI
-- =============================================================================

-- 6. vehicles
CREATE TABLE vehicles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    plate_number VARCHAR(20) NOT NULL,
    vehicle_type VARCHAR(50) NOT NULL,
    max_weight_kg NUMERIC(12, 2) NOT NULL,
    max_volume_m3 NUMERIC(12, 3) NOT NULL,
    allowed_cargo_types TEXT[] NOT NULL DEFAULT '{}',
    status VARCHAR(20) NOT NULL DEFAULT 'active',
    -- Status inspeksi terpisah dari status operasional & verifikasi perusahaan/dokumen
    inspection_status VARCHAR(20) NOT NULL DEFAULT 'unknown',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Mendukung composite FK dari trips agar kendaraan hanya dipakai perusahaan pemiliknya
    CONSTRAINT uq_vehicles_company_id_id UNIQUE (company_id, id),
    CONSTRAINT chk_vehicles_plate_length CHECK (length(btrim(plate_number)) >= 3),
    CONSTRAINT chk_vehicles_type_non_empty CHECK (length(btrim(vehicle_type)) > 0),
    CONSTRAINT chk_vehicles_max_weight_positive CHECK (max_weight_kg > 0),
    CONSTRAINT chk_vehicles_max_volume_positive CHECK (max_volume_m3 > 0),
    CONSTRAINT chk_vehicles_status CHECK (
        status IN ('active', 'in_maintenance', 'inactive', 'retired')
    ),
    CONSTRAINT chk_vehicles_inspection_status CHECK (
        inspection_status IN ('unknown', 'fit', 'needs_attention', 'not_roadworthy')
    )
);

-- Uniqueness case-insensitive tanpa indeks ganda yang redundan
CREATE UNIQUE INDEX ux_vehicles_plate_number_upper ON vehicles (UPPER(plate_number));
CREATE INDEX idx_vehicles_vehicle_type ON vehicles (vehicle_type);
CREATE INDEX idx_vehicles_status ON vehicles (status);
CREATE INDEX idx_vehicles_inspection_status ON vehicles (inspection_status);

CREATE TRIGGER trg_vehicles_updated_at
    BEFORE UPDATE ON vehicles
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

-- 7. vehicle_documents
CREATE TABLE vehicle_documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
    document_type VARCHAR(50) NOT NULL,
    file_url TEXT NOT NULL,
    document_number VARCHAR(100),
    expires_at DATE,
    verification_status VARCHAR(20) NOT NULL DEFAULT 'pending',
    uploaded_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    review_note TEXT,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at TIMESTAMPTZ,
    CONSTRAINT chk_vehicle_documents_type_non_empty CHECK (length(btrim(document_type)) > 0),
    CONSTRAINT chk_vehicle_documents_file_url_non_empty CHECK (length(btrim(file_url)) > 0),
    CONSTRAINT chk_vehicle_documents_verification_status CHECK (
        verification_status IN ('pending', 'approved', 'rejected', 'expired')
    )
);

CREATE INDEX idx_vehicle_documents_vehicle_id ON vehicle_documents (vehicle_id);
CREATE INDEX idx_vehicle_documents_verification_status ON vehicle_documents (verification_status);
CREATE INDEX idx_vehicle_documents_expires_at ON vehicle_documents (expires_at);
CREATE INDEX idx_vehicle_documents_uploaded_by ON vehicle_documents (uploaded_by);
CREATE INDEX idx_vehicle_documents_reviewed_by ON vehicle_documents (reviewed_by);

-- 8. vehicle_maintenance_records
CREATE TABLE vehicle_maintenance_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
    maintenance_date DATE NOT NULL,
    maintenance_type VARCHAR(50) NOT NULL,
    description TEXT NOT NULL,
    cost_idr NUMERIC(14, 2),
    next_maintenance_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_vehicle_maintenance_type_non_empty CHECK (length(btrim(maintenance_type)) > 0),
    CONSTRAINT chk_vehicle_maintenance_description_non_empty CHECK (length(btrim(description)) > 0),
    CONSTRAINT chk_vehicle_maintenance_cost_non_negative CHECK (cost_idr IS NULL OR cost_idr >= 0),
    CONSTRAINT chk_vehicle_maintenance_next_date CHECK (
        next_maintenance_date IS NULL OR next_maintenance_date >= maintenance_date
    )
);

CREATE INDEX idx_vehicle_maintenance_vehicle_id ON vehicle_maintenance_records (vehicle_id);
CREATE INDEX idx_vehicle_maintenance_date ON vehicle_maintenance_records (maintenance_date);
CREATE INDEX idx_vehicle_maintenance_next_date ON vehicle_maintenance_records (next_maintenance_date);

-- 9. vehicle_inspections
CREATE TABLE vehicle_inspections (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE RESTRICT,
    inspected_by UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    inspection_date DATE NOT NULL,
    condition_status VARCHAR(20) NOT NULL,
    findings TEXT,
    recommended_action TEXT,
    next_inspection_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_vehicle_inspections_condition_status CHECK (
        condition_status IN ('unknown', 'fit', 'needs_attention', 'not_roadworthy')
    ),
    CONSTRAINT chk_vehicle_inspections_next_date CHECK (
        next_inspection_date IS NULL OR next_inspection_date >= inspection_date
    )
);

CREATE INDEX idx_vehicle_inspections_vehicle_date
    ON vehicle_inspections (vehicle_id, inspection_date DESC);
CREATE INDEX idx_vehicle_inspections_inspected_by ON vehicle_inspections (inspected_by);
CREATE INDEX idx_vehicle_inspections_condition_status ON vehicle_inspections (condition_status);
CREATE INDEX idx_vehicle_inspections_next_date ON vehicle_inspections (next_inspection_date);

-- =============================================================================
-- D. OPERASIONAL LOGISTIK
-- =============================================================================

-- 10. trips
-- Setiap baris merepresentasikan satu perjalanan terarah (asal -> tujuan),
-- baik perjalanan berangkat maupun perjalanan balik secara independen.
-- offered_weight_kg dan offered_volume_m3 adalah total kapasitas awal yang ditawarkan untuk trip ini.
CREATE TABLE trips (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    vehicle_id UUID NOT NULL,
    driver_user_id UUID,
    origin_location VARCHAR(150) NOT NULL,
    destination_location VARCHAR(150) NOT NULL,
    origin_address TEXT,
    destination_address TEXT,
    planned_departure_at TIMESTAMPTZ NOT NULL,
    planned_arrival_at TIMESTAMPTZ NOT NULL,
    actual_departure_at TIMESTAMPTZ,
    actual_arrival_at TIMESTAMPTZ,
    offered_weight_kg NUMERIC(12, 2) NOT NULL,
    offered_volume_m3 NUMERIC(12, 3) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'scheduled',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Composite FK menjamin kendaraan dan pengemudi milik perusahaan yang sama dengan trips.company_id
    CONSTRAINT fk_trips_vehicle_same_company
        FOREIGN KEY (company_id, vehicle_id) REFERENCES vehicles(company_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_trips_driver_same_company
        FOREIGN KEY (company_id, driver_user_id) REFERENCES driver_profiles(company_id, user_id) ON DELETE RESTRICT,
    -- Mendukung composite FK pada bookings dan trip_reports
    CONSTRAINT uq_trips_company_id_id UNIQUE (company_id, id),
    CONSTRAINT uq_trips_id_driver_user_id UNIQUE (id, driver_user_id),
    CONSTRAINT chk_trips_origin_non_empty CHECK (length(btrim(origin_location)) > 0),
    CONSTRAINT chk_trips_destination_non_empty CHECK (length(btrim(destination_location)) > 0),
    CONSTRAINT chk_trips_planned_window CHECK (planned_arrival_at > planned_departure_at),
    CONSTRAINT chk_trips_actual_window CHECK (
        actual_arrival_at IS NULL OR actual_departure_at IS NULL OR actual_arrival_at >= actual_departure_at
    ),
    CONSTRAINT chk_trips_offered_weight_non_negative CHECK (offered_weight_kg >= 0),
    CONSTRAINT chk_trips_offered_volume_non_negative CHECK (offered_volume_m3 >= 0),
    CONSTRAINT chk_trips_status CHECK (
        status IN ('draft', 'scheduled', 'in_transit', 'completed', 'cancelled')
    )
);

CREATE INDEX idx_trips_vehicle_id ON trips (vehicle_id);
CREATE INDEX idx_trips_driver_user_id ON trips (driver_user_id);
CREATE INDEX idx_trips_status ON trips (status);
CREATE INDEX idx_trips_route_schedule
    ON trips (origin_location, destination_location, planned_departure_at);

CREATE TRIGGER trg_trips_updated_at
    BEFORE UPDATE ON trips
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

-- 11. trip_reports
-- Lokasi laporan diinput manual oleh pengemudi (bukan pelacakan GPS real-time).
CREATE TABLE trip_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL,
    driver_user_id UUID NOT NULL,
    report_type VARCHAR(20) NOT NULL,
    reported_location VARCHAR(255) NOT NULL,
    description TEXT,
    photo_url TEXT,
    reported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Composite FK memastikan pelapor adalah pengemudi yang ditugaskan pada trip tersebut
    CONSTRAINT fk_trip_reports_assigned_driver
        FOREIGN KEY (trip_id, driver_user_id) REFERENCES trips(id, driver_user_id) ON DELETE RESTRICT,
    CONSTRAINT chk_trip_reports_type CHECK (
        report_type IN ('departure', 'checkpoint', 'arrival', 'incident')
    ),
    CONSTRAINT chk_trip_reports_location_non_empty CHECK (length(btrim(reported_location)) > 0)
);

CREATE INDEX idx_trip_reports_trip_id ON trip_reports (trip_id);
CREATE INDEX idx_trip_reports_driver_user_id ON trip_reports (driver_user_id);
CREATE INDEX idx_trip_reports_reported_at ON trip_reports (reported_at);

-- 12. shipment_requests
CREATE TABLE shipment_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requester_company_id UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    origin_location VARCHAR(150) NOT NULL,
    destination_location VARCHAR(150) NOT NULL,
    pickup_scheduled_at TIMESTAMPTZ NOT NULL,
    delivery_deadline_at TIMESTAMPTZ NOT NULL,
    cargo_type VARCHAR(100) NOT NULL,
    weight_kg NUMERIC(12, 2) NOT NULL,
    volume_m3 NUMERIC(12, 3) NOT NULL,
    required_vehicle_type VARCHAR(50),
    status VARCHAR(20) NOT NULL DEFAULT 'open',
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Mendukung composite FK pada bookings agar requester_company_id tidak tertukar
    CONSTRAINT uq_shipment_requests_company_id_id UNIQUE (requester_company_id, id),
    CONSTRAINT chk_shipment_requests_origin_non_empty CHECK (length(btrim(origin_location)) > 0),
    CONSTRAINT chk_shipment_requests_destination_non_empty CHECK (length(btrim(destination_location)) > 0),
    CONSTRAINT chk_shipment_requests_schedule CHECK (delivery_deadline_at > pickup_scheduled_at),
    CONSTRAINT chk_shipment_requests_cargo_non_empty CHECK (length(btrim(cargo_type)) > 0),
    CONSTRAINT chk_shipment_requests_weight_positive CHECK (weight_kg > 0),
    CONSTRAINT chk_shipment_requests_volume_positive CHECK (volume_m3 > 0),
    CONSTRAINT chk_shipment_requests_status CHECK (
        status IN ('draft', 'open', 'matched', 'in_transit', 'completed', 'cancelled')
    )
);

CREATE INDEX idx_shipment_requests_status ON shipment_requests (status);
CREATE INDEX idx_shipment_requests_route_pickup
    ON shipment_requests (origin_location, destination_location, pickup_scheduled_at);

CREATE TRIGGER trg_shipment_requests_updated_at
    BEFORE UPDATE ON shipment_requests
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

-- 13. bookings
CREATE TABLE bookings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shipment_request_id UUID NOT NULL,
    trip_id UUID NOT NULL,
    provider_company_id UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    requester_company_id UUID NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
    -- Snapshot kapasitas berat dan volume yang dialokasikan saat booking dibuat/dikonfirmasi
    allocated_weight_kg NUMERIC(12, 2) NOT NULL,
    allocated_volume_m3 NUMERIC(12, 3) NOT NULL,
    agreed_price_idr NUMERIC(14, 2),
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    agreed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    -- Composite FK menjamin provider_company_id = pemilik trip_id dan requester_company_id = pemilik shipment_request_id
    CONSTRAINT fk_bookings_trip_provider_company
        FOREIGN KEY (provider_company_id, trip_id) REFERENCES trips(company_id, id) ON DELETE RESTRICT,
    CONSTRAINT fk_bookings_request_requester_company
        FOREIGN KEY (requester_company_id, shipment_request_id) REFERENCES shipment_requests(requester_company_id, id) ON DELETE RESTRICT,
    -- Provider dan requester tidak boleh perusahaan yang sama
    CONSTRAINT chk_bookings_distinct_companies CHECK (provider_company_id <> requester_company_id),
    CONSTRAINT chk_bookings_allocated_weight_positive CHECK (allocated_weight_kg > 0),
    CONSTRAINT chk_bookings_allocated_volume_positive CHECK (allocated_volume_m3 > 0),
    CONSTRAINT chk_bookings_price_non_negative CHECK (agreed_price_idr IS NULL OR agreed_price_idr >= 0),
    CONSTRAINT chk_bookings_status CHECK (
        status IN ('pending', 'confirmed', 'in_progress', 'completed', 'cancelled', 'rejected')
    )
);

-- Satu shipment_request hanya boleh memiliki maksimal 1 booking aktif/berhasil bersamaan,
-- sementara riwayat penawaran pending/rejected/cancelled tetap tersimpan.
CREATE UNIQUE INDEX ux_bookings_one_active_per_request
    ON bookings (shipment_request_id)
    WHERE status IN ('confirmed', 'in_progress', 'completed');

-- Index khusus untuk perhitungan cepat total kapasitas booking aktif per trip
CREATE INDEX idx_bookings_trip_active_capacity
    ON bookings (trip_id)
    INCLUDE (allocated_weight_kg, allocated_volume_m3)
    WHERE status IN ('confirmed', 'in_progress', 'completed');

-- Index non-partial untuk seluruh riwayat booking per shipment_request dan trip
CREATE INDEX idx_bookings_shipment_request_id ON bookings (shipment_request_id);
CREATE INDEX idx_bookings_trip_id ON bookings (trip_id);
CREATE INDEX idx_bookings_provider_trip ON bookings (provider_company_id, trip_id);
CREATE INDEX idx_bookings_requester_shipment ON bookings (requester_company_id, shipment_request_id);
CREATE INDEX idx_bookings_status ON bookings (status);

CREATE TRIGGER trg_bookings_updated_at
    BEFORE UPDATE ON bookings
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

-- =============================================================================
-- E. AI DAN NOTIFIKASI
-- =============================================================================

-- 14. ai_recommendations
CREATE TABLE ai_recommendations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE RESTRICT,
    shipment_request_id UUID NOT NULL REFERENCES shipment_requests(id) ON DELETE RESTRICT,
    recommendation_score NUMERIC(5, 4) NOT NULL,
    predicted_available_weight_kg NUMERIC(12, 2),
    model_version VARCHAR(50) NOT NULL,
    explanation JSONB NOT NULL DEFAULT '{}'::jsonb,
    status VARCHAR(20) NOT NULL DEFAULT 'suggested',
    generated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_ai_recommendations_score_range CHECK (
        recommendation_score >= 0 AND recommendation_score <= 1
    ),
    CONSTRAINT chk_ai_recommendations_predicted_weight_non_negative CHECK (
        predicted_available_weight_kg IS NULL OR predicted_available_weight_kg >= 0
    ),
    CONSTRAINT chk_ai_recommendations_model_version_non_empty CHECK (length(btrim(model_version)) > 0),
    CONSTRAINT chk_ai_recommendations_status CHECK (
        status IN ('suggested', 'viewed', 'accepted', 'dismissed', 'expired')
    )
);

CREATE INDEX idx_ai_recommendations_trip_id ON ai_recommendations (trip_id);
CREATE INDEX idx_ai_recommendations_shipment_request_id ON ai_recommendations (shipment_request_id);
CREATE INDEX idx_ai_recommendations_status ON ai_recommendations (status);
CREATE INDEX idx_ai_recommendations_generated_at ON ai_recommendations (generated_at DESC);

-- 15. notifications
CREATE TABLE notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    notification_type VARCHAR(50) NOT NULL,
    title VARCHAR(200) NOT NULL,
    message TEXT NOT NULL,
    metadata JSONB,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_notifications_type_non_empty CHECK (length(btrim(notification_type)) > 0),
    CONSTRAINT chk_notifications_title_non_empty CHECK (length(btrim(title)) > 0),
    CONSTRAINT chk_notifications_message_non_empty CHECK (length(btrim(message)) > 0)
);

CREATE INDEX idx_notifications_user_id ON notifications (user_id);
CREATE INDEX idx_notifications_user_unread
    ON notifications (user_id, created_at DESC)
    WHERE read_at IS NULL;

COMMIT;
