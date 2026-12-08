# Nexus Opportunity Engine — Synthetic Dataset Documentation (V1)

Direktori ini berisi rancangan dan hasil pembangkitan dataset sintetis lokal untuk eksperimen **Nexus Opportunity Engine** (rekomendasi peluang pemanfaatan kapasitas kendaraan pada perjalanan balik / *backhaul*).

> **Penting:** Dataset ini sepenuhnya bersifat **simulasi/sintetis** untuk pengembangan pipeline dan eksperimen Machine Learning V1. Label `opportunity_suitability` (`0` / `1`) merepresentasikan skor kesesuaian simulasi dari *latent utility*, **bukan** data transaksi riil dan **bukan** probabilitas booking nyata.

---

## 1. Pemetaan Nilai Aktual Aplikasi

Seluruh status dan kategori pada dataset diselaraskan dengan schema PostgreSQL (`backend/database/migrations/001_initial_schema.sql`) dan komponen frontend (`VehicleFormModal.tsx`, `shipments.ts`):

- **`trips.status`**: `draft`, `scheduled`, `in_transit`, `completed`, `cancelled` *(untuk V1 pre-arrival backhaul recommendation, kandidat Trip 1 dibatasi hanya `scheduled` dan `in_transit`)*.
- **`shipment_requests.status`**: `draft`, `open`, `matched`, `in_transit`, `completed`, `cancelled` *(hanya `open` yang layak)*.
- **`vehicles.status`**: `active`, `in_maintenance`, `inactive`, `retired` *(hanya `active` yang layak)*.
- **`vehicles.inspection_status`**: `unknown`, `fit`, `needs_attention`, `not_roadworthy` *(nilai `not_roadworthy` ditolak pada aturan operasional).*
- **Kategori `vehicle_type`**: `Pickup`, `CDE`, `CDD Box`, `Fuso`, `Wingbox`, `Tronton`, `Reefer`.
- **Kategori `cargo_type` / `allowed_cargo_types`**: `General Cargo`, `Food & Beverage`, `Frozen Goods`, `Electronics`, `Construction Materials`, `Industrial Goods`, `Others` (atau array kosong pada armada = `ALL_UNRESTRICTED`).

---

## 2. File yang Dihasilkan (`ai-engine/data/generated/`)

1. `opportunity_eligible_v1.csv` — **8.000 baris** kandidat pasangan *(Trip 1 + Kendaraan + Open Shipment arah balik)* yang seluruhnya lolos aturan *hard constraints* dan siap digunakan untuk eksperimen training/validasi/testing ML.
2. `opportunity_ineligible_v1.csv` — **1.200 baris** kasus uji negatif yang sengaja melanggar aturan operasional (`is_operationally_eligible = 0`, lengkap dengan `eligibility_reason`) untuk menguji filter rule-based.
3. `dataset_metadata_v1.json` — konfigurasi generator, versi (`1.0.0`), master seed (`20261206`), kontrak daftar fitur ML, daftar kolom terlarang, serta statistik split dan distribusi label.

---

## 3. Cara Menjalankan Generator dan Validator

Dari dalam folder `ai-engine/`:

```bash
python3 scripts/generate_synthetic_dataset.py
python3 scripts/validate_synthetic_dataset.py
```

---

## 4. Kontrak Fitur & Catatan Penting

- **Kapasitas Backhaul**: Sebelum Trip 2 dibuat, kendaraan diasumsikan menurunkan seluruh muatan Trip 1 terlebih dahulu. Kapasitas yang tersedia berasal dari `vehicles.max_weight_kg` dan `vehicles.max_volume_m3`. Nilai sisa setelah muatan dimasukkan **tidak** dipakai sebagai fitur.
- **Proksi Durasi Balik V1**: `estimated_return_duration_hours` menggunakan rencana durasi Trip 1 (`planned_arrival_at - planned_departure_at`) sebagai proksi koridor terbalik, bukan estimasi lalu lintas live.
- **Point-in-Time Audit**: V1 menerapkan rezim prediksi **pre-arrival** (`first_trip_status` dalam `['scheduled', 'in_transit']`), sehingga metadata `prediction_as_of_at` selalu lebih awal daripada `estimated_first_trip_arrival_at` (`first_trip_planned_arrival_at`) dan tidak mencampur skenario post-arrival (`completed`).
- **Pemisahan Fitur & Multikolinearitas**: Identifier (`scenario_group_id`, `trip_group_id`, `shipment_group_id`), raw timestamp (`*_at`), kolom konstan hasil hard constraint (`vehicle_type_compatibility`, `cargo_compatibility`), serta `pickup_lead_time_hours` (yang membentuk kolinearitas eksak `turnaround_time_hours = pickup_lead_time_hours + pickup_to_departure_buffer_hours`) tetap disimpan di CSV untuk audit, namun **tidak** dimasukkan ke daftar `ml_feature_columns` (8 fitur final).

---

# Nexus Opportunity Engine — Synthetic Dataset Documentation (V2)

Dataset V2 dibangun berdampingan dengan V1 (`opportunity_eligible_v2.csv`, `opportunity_ineligible_v2.csv`, `dataset_metadata_v2.json`) tanpa menimpa artefak V1.

## Ringkasan Peningkatan V2

1. **Skala & Cakupan**: **14.000 baris eligible** (3.482 `scenario_group_id`, split grup 70/15/15 bebas leakage) + **1.500 baris ineligible** (`ALL V2 VALIDATIONS PASSED`).
2. **Pemisahan Profil Armada**: Tier `regular` vs `special_heavy` (hingga `95.000 kg` / `110 m³`), tetap mempertahankan 8 fitur input ML yang sama dengan V1.
3. **Rentang Operasional Diperluas (Mengatasi OOD V1)**:
   - Utilisasi berat & volume: `0.01 – 1.00` (mencakup muatan ultra-ringan hingga nyaris penuh).
   - Durasi koridor balik: `~1.5 – 60.0 jam` (intra-kota, antar-kota, lintas pulau).
   - Turnaround kontinu: `1.0 – 36.0 jam`; pickup buffer kontinu: `0.5 – 12.0 jam`; deadline slack: `0.0 – 72.0 jam`.
4. **Mekanisme Label Non-Linear (Inverted-U + Interaksi)**:
   - Utilisasi membentuk kurva U-terbalik (puncak sekitar ~0.68–0.75, penalti ultra-low fill `<0.15` dan near-full squeeze `>0.86`).
   - Turnaround membentuk kurva U-terbalik (penalti turnaround sangat pendek `1–2.5h` dan penalti idle `>=14h`).
   - Evaluasi *deadline slack* memperhitungkan nilai absolut maupun rasio relatif terhadap durasi perjalanan balik.
   - `opportunity_suitability` tetap merupakan **label kesesuaian sintetis** (bukan profitabilitas/margin dan bukan probabilitas booking nyata).

## Cara Menjalankan Generator & Validator V2

Dari dalam folder `ai-engine/`:

```bash
.venv/bin/python3 scripts/generate_synthetic_dataset_v2.py
.venv/bin/python3 scripts/validate_synthetic_dataset_v2.py
```

---

# Nexus Opportunity Engine — Synthetic Dataset Documentation (V3A)

Dataset V3A (`opportunity_eligible_v3.csv`, `opportunity_ineligible_v3.csv`, `dataset_metadata_v3.json`) dibuat terpisah untuk meningkatkan validitas eksperimen tanpa mengubah V1, V2, maupun kontrak 8 fitur Express:

- **Skala & Reproduktibilitas**: **15.000 baris eligible** (`3.355` grup, split 70/15/15 bebas leakage, seed `20261207`) + **1.500 baris ineligible**.
- **Penyelarasan Operasional**: `63.39%` baris memakai `pickup_to_departure_buffer_hours = 2.0` (sesuai default aplikasi Express), `25.37%` mencakup *tight relative deadline slack* (`< 0.25`), dan `28.59%` mencakup *ultra-low utilization* (`< 0.12`).
- **De-dominasi Label & Konteks Grup**: Menjenuhkan bonus deadline di atas `rel_slack >= 0.80` (`single_slack_roc_auc = 0.6111` vs `0.7041` di V2), memperkuat interaksi operasional, dan mengelompokkan kandidat kompetitif yang mirip dalam satu `scenario_group_id`.
- **Keterbatasan**: Label `opportunity_suitability` tetap merupakan simulasi utilitas + noise Gaussian (`sigma = 0.55`), **bukan** probabilitas booking nyata atau ukuran profitabilitas.

Menjalankan generator & validator V3A:

```bash
.venv/bin/python3 scripts/generate_synthetic_dataset_v3.py
.venv/bin/python3 scripts/validate_synthetic_dataset_v3.py
```
