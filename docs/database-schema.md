# Dokumentasi Skema Database Awal — Nexus Load

Dokumen ini menjelaskan rancangan skema PostgreSQL 18 pada [001_initial_schema.sql](../backend/database/migrations/001_initial_schema.sql) dan rollback-nya pada [001_initial_schema_rollback.sql](../backend/database/migrations/001_initial_schema_rollback.sql).

---

## 1. Daftar Tabel dan Fungsinya (15 Tabel)

### A. Akun & Perusahaan
| Tabel | Fungsi |
| :--- | :--- |
| `users` | Menyimpan seluruh akun pengguna (`super_admin`, `company`, `driver`) dengan kredensial ter-hash (`password_hash`). Uniqueness `username` dan `email` dijaga case-insensitive via `ux_users_username_lower` & `ux_users_email_lower`. |
| `companies` | Profil perusahaan penyedia armada maupun pengirim barang beserta status verifikasinya. |
| `company_members` | Relasi akun `company` dengan `companies` (`owner` atau `member`). Untuk MVP: 1 akun hanya boleh tergabung ke 1 perusahaan (`uq_company_members_user_id`), 1 perusahaan maksimal memiliki 1 `owner` (`ux_company_members_single_owner`), dan akun `driver` tidak boleh masuk ke tabel ini. |
| `company_documents` | Dokumen legalitas perusahaan (disimpan sebagai URL/storage key) beserta audit pengunggah (`uploaded_by`), pemeriksa (`reviewed_by`), dan catatan review (`review_note`). |

### B. Pengemudi
| Tabel | Fungsi |
| :--- | :--- |
| `driver_profiles` | Profil pengemudi (SIM unik case-insensitive, jenis SIM, masa berlaku, telepon) yang terhubung ke akun bertipe `driver` dan `companies`. |

### C. Manajemen Armada & Inspeksi
| Tabel | Fungsi |
| :--- | :--- |
| `vehicles` | Data armada milik perusahaan beserta kapasitas maksimum berat (`max_weight_kg`), volume (`max_volume_m3`), status operasional (`status`), dan status kelayakan inspeksi (`inspection_status`, default `'unknown'`). |
| `vehicle_documents` | Dokumen kendaraan (STNK, KIR, asuransi, dll.) berupa URL/storage key, tanggal kedaluwarsa, serta audit pengunggah (`uploaded_by`), pemeriksa (`reviewed_by`), dan catatan review (`review_note`). |
| `vehicle_maintenance_records` | Catatan riwayat perawatan kendaraan, biaya (`IDR`), dan jadwal perawatan berikutnya. |
| `vehicle_inspections` | Riwayat inspeksi fisik kelayakan kendaraan (`unknown`, `fit`, `needs_attention`, `not_roadworthy`), temuan, tindakan yang disarankan, dan jadwal inspeksi berikutnya. |

### D. Operasional Logistik
| Tabel | Fungsi |
| :--- | :--- |
| `trips` | Rencana dan pelaksanaan perjalanan armada searah (asal → tujuan), mencakup perjalanan utama maupun balik secara independen. Kolom `offered_weight_kg` dan `offered_volume_m3` menyatakan total kapasitas awal yang ditawarkan pada trip sebelum booking dikurangi. |
| `trip_reports` | Laporan manual oleh pengemudi (`departure`, `checkpoint`, `arrival`, `incident`) beserta lokasi teks manual. Pelapor wajib merupakan pengemudi yang ditugaskan pada `trip_id` tersebut. |
| `shipment_requests` | Permintaan pengiriman kargo dari perusahaan pengirim (`requester_company_id`). |
| `bookings` | Kesepakatan pemesanan kapasitas penuh untuk sebuah `shipment_requests` pada `trips`, dengan snapshot `allocated_weight_kg` dan `allocated_volume_m3`. |

### E. AI & Notifikasi
| Tabel | Fungsi |
| :--- | :--- |
| `ai_recommendations` | Output rekomendasi pencocokan `trip` dan `shipment_request` dari Nexus Opportunity Engine beserta skor (`0.0000`–`1.0000`), versi model, dan penjelasan (`JSONB`). |
| `notifications` | Notifikasi in-app untuk pengguna beserta status baca (`read_at`) dan payload opsional (`metadata`). |

---

## 2. Relasi Antar-Tabel & Struktur Indeks

```text
users ──< company_members >── companies
  │                              ├──< company_documents
  ├──< driver_profiles >─────────┤
  │        │                     ├──< vehicles ──< vehicle_documents (uploaded_by, reviewed_by)
  │        │                     │       │     ├──< vehicle_maintenance_records
  │        │                     │       │     └──< vehicle_inspections >── users (inspected_by)
  │        └──────────< trips >──┴───────┘
  │                      ├──< trip_reports (composite FK ke trips(id, driver_user_id))
  │                      ├──< bookings >── shipment_requests >── companies (requester)
  │                      └──< ai_recommendations >──┘
  └──< notifications
```

### Catatan Indeks Utama & Non-Redundansi
- **`trips(company_id)`**: Sudah terindeks melalui composite unique constraint `uq_trips_company_id_id (company_id, id)` yang menempatkan `company_id` sebagai *leading column*, sehingga tidak dibuat indeks tunggal terpisah yang redundan.
- **`shipment_requests(requester_company_id)`**: Sudah terindeks melalui composite unique constraint `uq_shipment_requests_company_id_id (requester_company_id, id)` dengan `requester_company_id` sebagai *leading column*.
- **`trip_reports(trip_id)`**: Terindeks via `idx_trip_reports_trip_id` untuk mendukung lookup laporan per perjalanan dan pengecekan FK.
- **`vehicle_documents`**: Memiliki indeks pada `vehicle_id`, `verification_status`, `expires_at`, `uploaded_by`, dan `reviewed_by`.
- **`bookings`**: Memiliki `idx_bookings_shipment_request_id` (seluruh riwayat), `ux_bookings_one_active_per_request` (partial unique untuk status aktif/selesai), `idx_bookings_trip_id`, `idx_bookings_trip_active_capacity` (partial covering index), `idx_bookings_provider_trip`, `idx_bookings_requester_shipment`, dan `idx_bookings_status`.

---

## 3. Pembagian Aturan Database vs Aturan Backend

### A. Aturan yang Dijaga Langsung oleh Database (PostgreSQL)
1. **Uniqueness Case-Insensitive**: `ux_users_username_lower`, `ux_users_email_lower`, `ux_vehicles_plate_number_upper`, dan `ux_driver_profiles_license_number_upper`.
2. **Keanggotaan Perusahaan (MVP)**:
   - `uq_company_members_user_id` menjamin 1 user hanya tergabung pada 1 perusahaan.
   - `ux_company_members_single_owner` menjamin 1 perusahaan maksimal memiliki 1 `owner` utama.
   - Trigger `trg_company_members_enforce_account_type`, `trg_driver_profiles_enforce_account_type`, dan `trg_users_prevent_invalid_account_type_change` memastikan akun di `company_members` bertipe `company` dan akun di `driver_profiles` bertipe `driver`.
3. **Konsistensi Kepemilikan Perusahaan pada `trips` & `trip_reports`**:
   - `fk_trips_vehicle_same_company` & `fk_trips_driver_same_company` menjamin kendaraan dan pengemudi yang ditugaskan milik `trips.company_id`.
   - `fk_trip_reports_assigned_driver` memastikan pelapor `trip_reports` adalah pengemudi yang ditugaskan pada trip tersebut.
4. **Konsistensi Perusahaan & Alokasi pada `bookings`**:
   - `fk_bookings_trip_provider_company` menjamin `provider_company_id` sama dengan pemilik `trip_id`.
   - `fk_bookings_request_requester_company` menjamin `requester_company_id` sama dengan pemilik `shipment_request_id`.
   - `chk_bookings_distinct_companies` menjamin `provider_company_id <> requester_company_id`.
   - `ux_bookings_one_active_per_request` menjamin maksimal 1 booking aktif/selesai (`confirmed`, `in_progress`, `completed`) per `shipment_request_id`, sementara riwayat `pending`, `cancelled`, dan `rejected` tetap tersimpan.
   - `chk_bookings_allocated_weight_positive` dan `chk_bookings_allocated_volume_positive` menjamin alokasi kapasitas bernilai positif.
5. **Validasi Waktu & Status**:
   - Seluruh tabel memiliki `CHECK` constraint status/role, serta validasi waktu (`planned_arrival_at > planned_departure_at`, `delivery_deadline_at > pickup_scheduled_at`, dll.) dan nilai kapasitas non-negatif/positif.
6. **Status Inspeksi Terpisah**:
   - `vehicles.inspection_status` memiliki default `'unknown'`, terpisah dari `companies.verification_status`, `vehicle_documents.verification_status`, dan `vehicles.status`.

### B. Aturan Lintas-Tabel & Otorisasi yang Harus Ditangani oleh Backend
1. **Pembuatan Perusahaan & Owner Pertama**: Harus dijalankan dalam **satu transaksi SQL atomik** (`BEGIN ... COMMIT`) saat registrasi perusahaan agar tidak pernah terbentuk perusahaan tanpa `owner`.
2. **Validasi Booking Penuh (MVP) dalam Transaksi**:
   - Saat mengonfirmasi booking, backend wajib memverifikasi lintas-tabel bahwa `bookings.allocated_weight_kg = shipment_requests.weight_kg` dan `bookings.allocated_volume_m3 = shipment_requests.volume_m3` (satu permintaan dipenuhi secara penuh oleh satu booking aktif, bukan parsial).
   - Backend juga memverifikasi `shipment_requests.status` masih dapat dipenuhi (mis. `'open'`) dan memperbaruinya menjadi `'matched'` saat booking dikonfirmasi.
3. **Pengelolaan Kapasitas & Transaksi Berbasis Row Locking** *(lihat Bagian 4)*.
4. **Pencegahan Jadwal Perjalanan Bertabrakan** *(lihat Bagian 5 — tanggung jawab backend, bukan constraint DB)*.
5. **Hak Akses Operasional & Audit Dokumen**:
   - **Pengunggah dokumen perusahaan (`company_documents.uploaded_by`)**: Wajib merupakan anggota (`company_members`) dari `company_id` terkait.
   - **Pemeriksa dokumen perusahaan (`company_documents.reviewed_by`)**: Wajib memiliki hak `super_admin` (`users.account_type = 'super_admin'`).
   - **Pengunggah dokumen kendaraan (`vehicle_documents.uploaded_by`)**: Wajib merupakan anggota (`company_members`) dari perusahaan pemilik kendaraan (`vehicles.company_id`).
   - **Pemeriksa dokumen kendaraan (`vehicle_documents.reviewed_by`)**: Wajib memiliki hak `super_admin` atau petugas dengan kewenangan pemeriksaan dokumen; ketika pemeriksaan dilakukan, backend wajib mencatat `reviewed_by` dan `reviewed_at` bersamaan dengan pembaruan `verification_status` dan `review_note`.
   - **Inspeksi kendaraan (`vehicle_inspections.inspected_by`)**: Wajib dicatat oleh pengguna yang berwenang (`super_admin` / inspektor yang ditetapkan).
   - **Isolasi Tenant Perusahaan**: Perusahaan hanya boleh membuat, mengubah, dan mengelola armada (`vehicles`), dokumen kendaraan, profil pengemudi (`driver_profiles`), dan perjalanan (`trips`) miliknya sendiri berdasarkan `company_members.company_id`.
6. **Sinkronisasi Status Aplikasi**:
   - Memperbarui `vehicles.inspection_status` ketika entri inspeksi terbaru dicatat ke `vehicle_inspections`.
   - Memastikan `trips.offered_weight_kg <= vehicles.max_weight_kg` dan `trips.offered_volume_m3 <= vehicles.max_volume_m3`, serta memastikan `companies.verification_status = 'verified'`, `vehicles.status = 'active'`, dan `vehicles.inspection_status = 'fit'` sebelum trip dibuka untuk booking.

---

## 4. Pengelolaan Kapasitas Booking & Strategi Transaksi (`FOR UPDATE`)

`CHECK` constraint tidak dapat menjumlahkan kapasitas antar-baris. Oleh karena itu, **setiap operasi** yang memengaruhi kapasitas atau alokasi trip wajib berjalan di dalam transaksi SQL (`BEGIN ... COMMIT`) dan mengunci baris `trips` terkait dengan `SELECT ... FOR UPDATE`:

1. **Mengunci baris `trips` terlebih dahulu**:
   ```sql
   SELECT offered_weight_kg, offered_volume_m3, status
   FROM trips
   WHERE id = $1
   FOR UPDATE;
   ```
2. **Menghitung total kapasitas yang sudah terpakai** (memanfaatkan `idx_bookings_trip_active_capacity`):
   ```sql
   SELECT
       COALESCE(SUM(allocated_weight_kg), 0) AS used_weight_kg,
       COALESCE(SUM(allocated_volume_m3), 0) AS used_volume_m3
   FROM bookings
   WHERE trip_id = $1
     AND status IN ('confirmed', 'in_progress', 'completed');
   ```
3. **Operasi yang Wajib Memakai Transaksi + Lock Baris `trips`**:
   - **Pembuatan dan konfirmasi booking**: Kunci `trips` (`FOR UPDATE`) dan `shipment_requests` (`FOR UPDATE`), validasi `allocated_weight_kg = shipment_request.weight_kg` dan `allocated_volume_m3 = shipment_request.volume_m3`, lalu pastikan `used_weight_kg + allocated_weight_kg <= trip.offered_weight_kg` dan `used_volume_m3 + allocated_volume_m3 <= trip.offered_volume_m3` sebelum status menjadi `'confirmed'`.
   - **Perubahan alokasi booking**: Kunci `trips` (`FOR UPDATE`), hitung ulang total kapasitas aktif selain booking terkait, pastikan alokasi baru tetap memenuhi syarat penuh `shipment_requests` dan tidak melebihi kapasitas `offered_*`.
   - **Perubahan status booking**: Kunci `trips` (`FOR UPDATE`) terutama saat transisi menuju status aktif (`confirmed`, `in_progress`, `completed`) agar dua transaksi paralel tidak melampaui sisa kapasitas.
   - **Pembatalan booking**: Kunci `trips` (`FOR UPDATE`) dan `shipment_requests` (`FOR UPDATE`), ubah status booking ke `'cancelled'`, dan kembalikan status `shipment_requests` ke `'open'` (jika permintaan belum dibatalkan) secara atomik.
   - **Perubahan kapasitas yang ditawarkan pada trip (`offered_weight_kg`, `offered_volume_m3`)**: Kunci `trips` (`FOR UPDATE`), hitung kapasitas yang sudah dialokasikan oleh booking aktif, dan tolak pembaruan apabila nilai `offered_*` baru lebih kecil dari `used_*` atau lebih besar dari `vehicles.max_weight_kg`/`max_volume_m3`.

---

## 5. Pencegahan Jadwal Perjalanan Bertabrakan (Aturan Backend)

Skema database tidak memberlakukan `EXCLUDE` constraint jadwal secara langsung; **pemeriksaan bentrokan jadwal merupakan tanggung jawab backend** saat pembuatan maupun pembaruan `trips` (`planned_departure_at`, `planned_arrival_at`, `vehicle_id`, `driver_user_id`, atau re-aktivasi dari status `cancelled`).

### Aturan Bisnis
- Satu **kendaraan** (`vehicle_id`) tidak boleh memiliki dua perjalanan aktif dengan rentang `planned_departure_at` – `planned_arrival_at` yang bertabrakan.
- Satu **pengemudi** (`driver_user_id`, jika tidak `NULL`) tidak boleh memiliki dua perjalanan aktif dengan rentang `planned_departure_at` – `planned_arrival_at` yang bertabrakan.
- Perjalanan dengan `status = 'cancelled'` **tidak** dihitung sebagai bentrokan.

### Urutan Penguncian Konsisten untuk Mencegah Deadlock
Di dalam satu transaksi (`BEGIN ... COMMIT`), backend wajib mengunci parent resource secara berurutan dan deterministik sebelum mengecek tabel `trips`:

1. **Kunci baris kendaraan terlebih dahulu**:
   ```sql
   SELECT id, company_id, status, inspection_status
   FROM vehicles
   WHERE id = $1
   FOR UPDATE;
   ```
2. **Kunci baris pengemudi berikutnya (jika `driver_user_id` diisi)**:
   ```sql
   SELECT id, user_id, company_id
   FROM driver_profiles
   WHERE user_id = $2
   FOR UPDATE;
   ```
   *(Urutan tetap `vehicles` → `driver_profiles` mencegah AB-BA deadlock ketika dua transaksi paralel menjadwalkan trip secara bersamaan.)*
3. **Periksa bentrokan jadwal pada `trips` aktif (`status <> 'cancelled'`)**:
   ```sql
   SELECT id, vehicle_id, driver_user_id, planned_departure_at, planned_arrival_at, status
   FROM trips
   WHERE status <> 'cancelled'
     AND ($exclude_trip_id::uuid IS NULL OR id <> $exclude_trip_id)
     AND planned_departure_at < $new_planned_arrival_at
     AND planned_arrival_at > $new_planned_departure_at
     AND (
         vehicle_id = $vehicle_id
         OR ($driver_user_id::uuid IS NOT NULL AND driver_user_id = $driver_user_id)
     );
   ```
4. Jika query di atas mengembalikan baris, lakukan `ROLLBACK` dan kembalikan error konflik jadwal (`HTTP 409`). Jika kosong, lanjutkan `INSERT`/`UPDATE` pada `trips` lalu `COMMIT`.

---

## 6. Cara Menjalankan Migration & Rollback (Manual)

Pastikan container Docker `nexus-load-db` aktif, lalu jalankan dari root project:

**Menjalankan Migration:**
```bash
docker exec -i nexus-load-db psql -U nexus_admin -d nexus_load < backend/database/migrations/001_initial_schema.sql
```

**Menjalankan Rollback (hanya jika diperlukan):**
```bash
docker exec -i nexus-load-db psql -U nexus_admin -d nexus_load < backend/database/migrations/001_initial_schema_rollback.sql
```

---

## 7. Query Verifikasi Database

### Daftar Tabel
```sql
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
ORDER BY table_name;
```

### Relasi Foreign Key & Delete Rule
```sql
SELECT
    tc.table_name AS source_table,
    kcu.column_name AS source_column,
    ccu.table_name AS target_table,
    ccu.column_name AS target_column,
    rc.delete_rule
FROM information_schema.table_constraints AS tc
JOIN information_schema.key_column_usage AS kcu
    ON tc.constraint_name = kcu.constraint_name
    AND tc.table_schema = kcu.table_schema
JOIN information_schema.constraint_column_usage AS ccu
    ON ccu.constraint_name = tc.constraint_name
    AND ccu.table_schema = tc.table_schema
JOIN information_schema.referential_constraints AS rc
    ON rc.constraint_name = tc.constraint_name
    AND rc.constraint_schema = tc.table_schema
WHERE tc.constraint_type = 'FOREIGN KEY'
  AND tc.table_schema = 'public'
ORDER BY tc.table_name, kcu.column_name;
```

### Cek Kapasitas Terpakai vs Kapasitas Ditawarkan pada Trip
```sql
SELECT
    t.id AS trip_id,
    t.offered_weight_kg,
    t.offered_volume_m3,
    COALESCE(SUM(b.allocated_weight_kg), 0) AS used_weight_kg,
    COALESCE(SUM(b.allocated_volume_m3), 0) AS used_volume_m3,
    t.offered_weight_kg - COALESCE(SUM(b.allocated_weight_kg), 0) AS remaining_weight_kg,
    t.offered_volume_m3 - COALESCE(SUM(b.allocated_volume_m3), 0) AS remaining_volume_m3
FROM trips t
LEFT JOIN bookings b
    ON b.trip_id = t.id
   AND b.status IN ('confirmed', 'in_progress', 'completed')
GROUP BY t.id, t.offered_weight_kg, t.offered_volume_m3;
```

### Cek Trigger & Index Penting
```sql
SELECT trigger_name, event_object_table, action_timing, event_manipulation
FROM information_schema.triggers
WHERE trigger_schema = 'public'
ORDER BY event_object_table, trigger_name;

SELECT indexname, tablename, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
      'ux_company_members_single_owner',
      'ux_bookings_one_active_per_request',
      'idx_bookings_trip_active_capacity',
      'idx_trip_reports_trip_id',
      'idx_bookings_shipment_request_id',
      'idx_bookings_requester_shipment',
      'idx_vehicle_documents_uploaded_by',
      'idx_vehicle_documents_reviewed_by'
  );
```
