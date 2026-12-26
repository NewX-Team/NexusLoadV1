# NEXUS LOAD

**AI-Powered B2B Logistics and Backhaul Matching Platform**
*"Connecting Capacity, Creating Opportunities."*

Nexus Load adalah platform web logistik B2B tahap **Minimum Viable Product (MVP)** yang mempertemukan perusahaan pemilik armada (*carrier/provider*) dengan perusahaan pemilik muatan (*cargo owner/requester*) untuk mengidentifikasi dan mengoordinasikan peluang muatan balik (*backhaul matching*) berbasis analisis operasional berbantuan *Machine Learning*.

| Sumber Daya | Tautan |
| --- | --- |
| Aplikasi Web (Frontend) | [nexus-load-v1-xag9.vercel.app](https://nexus-load-v1-xag9.vercel.app/) |
| API Backend (Base / Health) | [nexusloadv1-y2i1.ethiodeploy.app](https://nexusloadv1-y2i1.ethiodeploy.app/) · [`/api/health`](https://nexusloadv1-y2i1.ethiodeploy.app/api/health) |
| Layanan AI Engine (Base / Health) | [nexus-load-v1.vercel.app](https://nexus-load-v1.vercel.app/) · [`/api/health`](https://nexus-load-v1.vercel.app/api/health) |
| Integrasi Backend ke AI Engine | [`/api/ai/health`](https://nexusloadv1-y2i1.ethiodeploy.app/api/ai/health) |
| Kode Sumber | [github.com/NewX-Team/NexusLoadV1](https://github.com/NewX-Team/NexusLoadV1) |
| Dokumen & Sumber Daya Proyek | [Google Drive Folder](https://drive.google.com/drive/folders/1qKGNk7Ab3rQAKUwBu6ORIb9vnyrN--3N?usp=sharing) |

**Stack Utama:** Next.js 16.5 · React 19.3 · TypeScript · Tailwind CSS 4.3 · Express.js 5.3 · PostgreSQL (Neon) · S3-Compatible Object Storage (Neon) · Python FastAPI 0.128 · Scikit-learn 1.6

---

## Daftar Isi

1. [Ringkasan Eksekutif](#1-ringkasan-eksekutif)
2. [Pernyataan Masalah dan Tujuan](#2-pernyataan-masalah-dan-tujuan)
3. [Fitur dan Ruang Lingkup Fungsional](#3-fitur-dan-ruang-lingkup-fungsional)
4. [Arsitektur Sistem](#4-arsitektur-sistem)
5. [Technology Stack](#5-technology-stack)
6. [Kecerdasan Buatan dan Machine Learning](#6-kecerdasan-buatan-dan-machine-learning)
7. [Struktur Direktori Proyek](#7-struktur-direktori-proyek)
8. [Prasyarat Sistem](#8-prasyarat-sistem)
9. [Instalasi dan Pengembangan Lokal](#9-instalasi-dan-pengembangan-lokal)
10. [Environment Variables](#10-environment-variables)
11. [Database dan Object Storage](#11-database-dan-object-storage)
12. [Pengujian dan Validasi](#12-pengujian-dan-validasi)
13. [Deployment dan Tautan Produksi](#13-deployment-dan-tautan-produksi)
14. [Dokumentasi API](#14-dokumentasi-api)
15. [Keterbatasan Saat Ini dan Pengembangan Selanjutnya](#15-keterbatasan-saat-ini-dan-pengembangan-selanjutnya)
16. [Dokumen Teknis Terkait](#16-dokumen-teknis-terkait)

---

## 1. Ringkasan Eksekutif

Operasional logistik darat antar-kota sering kali menghadapi ketidakseimbangan arus muatan: kendaraan berangkat penuh ke kota tujuan, lalu kembali dalam kondisi kosong atau berutilisasi rendah. **Nexus Load** dirancang sebagai konsol operasional B2B yang memusatkan manajemen armada, perjalanan (*trip*), permintaan pengiriman (*shipment*), verifikasi perusahaan, proses *booking*, pelaporan pengemudi, serta penilaian kelayakan peluang *backhaul* dalam satu alur terintegrasi.

Platform ini melayani tiga peran akun terpisah:

- **Company (`company`)**: Perusahaan logistik atau pemilik muatan yang mengelola profil dan dokumen legalitas, armada, pengemudi, perjalanan, permintaan pengiriman, pemindaian *backhaul*, serta transaksi *booking*.
- **Driver (`driver`)**: Pengemudi yang ditugaskan perusahaan untuk melihat detail perjalanan dan mengirim laporan lapangan manual (`departure`, `checkpoint`, `incident`, `arrival`) beserta foto opsional.
- **Super Admin (`super_admin`)**: Pengelola platform yang meninjau dokumen legalitas perusahaan, menetapkan keputusan verifikasi perusahaan, dan mencatat hasil inspeksi resmi kendaraan.

Peran **AI/ML** (*Nexus Opportunity Engine*) berfokus pada lapisan pendukung keputusan: setelah backend Express menyaring pasangan *trip* dan *shipment* dengan aturan kelayakan keras (*hard eligibility constraints*), layanan FastAPI menghitung skor kesesuaian operasional (`opportunity_suitability_score`, rentang `0.0–1.0`) serta — pada mode V3B — menghasilkan indikator risiko operasional deterministik yang independen terhadap skor ML.

> **Catatan Tahap Pengembangan:** Nexus Load saat ini berada pada tahap **MVP**. Model ML dilatih dan dievaluasi menggunakan **dataset sintetis**, sehingga skor yang dihasilkan merepresentasikan kesesuaian operasional simulasi, bukan probabilitas keberhasilan transaksi nyata maupun proyeksi penghematan biaya/emisi yang telah terbukti secara empiris.

---

## 2. Pernyataan Masalah dan Tujuan

### Permasalahan yang Ditangani

1. **Utilisasi kapasitas kendaraan yang belum optimal:** Kendaraan pengangkut sering beroperasi di bawah kapasitas berat atau volume maksimum tanpa mekanisme pencocokan muatan yang terstruktur.
2. **Perjalanan balik kosong (*empty return trips*):** Armada yang telah menyelesaikan pengiriman rute pergi (misalnya Semarang ke Yogyakarta) sulit menemukan muatan arah balik (Yogyakarta ke Semarang) sebelum jadwal operasional berlalu.
3. **Koordinasi terfragmentasi:** Komunikasi antara pemilik armada dan pemilik muatan kerap berlangsung manual tanpa verifikasi identitas perusahaan, status kelaikan kendaraan, maupun jejak status *booking* yang seragam.
4. **Kompleksitas penilaian kecocokan rute balik:** Memilih kandidat *backhaul* tidak cukup hanya mencocokkan kota asal dan tujuan; keputusan memerlukan evaluasi simultan atas sisa kapasitas, waktu tunggu (*turnaround*), jeda *pickup*, estimasi durasi kembali, *deadline slack*, preferensi jenis kendaraan, dan status inspeksi armada.

### Tujuan Produk (Berdasarkan Bukti Implementasi MVP)

| Tujuan | Indikator Teknis dalam Repository |
| --- | --- |
| Memastikan hanya pihak dan armada memenuhi syarat yang masuk ke pencocokan | Filter *hard eligibility* deterministik di backend (`verification_status = verified`, kendaraan `active`, bukan `not_roadworthy`, pengemudi aktif, rute terbalik persis, beban/volume tidak melebihi kapasitas, muatan diizinkan, serta *time window* valid). |
| Menjaga integritas kapasitas dan transaksi *booking* | Skema PostgreSQL ternormalisasi (15 tabel), validasi *foreign key* & *check constraint*, serta strategi penguncian baris transaksi (`FOR UPDATE`) untuk alokasi kapasitas *booking*. |
| Menyediakan penilaian peluang *backhaul* yang terukur dan dapat diaudit | Empat generasi artefak model lokal (`v1`, `v2`, `v3`, `v3b`) dengan *metadata JSON*, validasi *schema* ketat, pemeriksaan integritas SHA-256 pada startup, serta pemisahan ranking antar-versi model. |
| Meminimalkan risiko operasional yang tersembunyi di balik skor ML | Lapisan *operational risk flags* deterministik V3B (`flag_version: 1.0.0`) yang independen dari skor ML dan tidak otomatis menyembunyikan kandidat yang memenuhi syarat. |
| Melindungi data pribadi pengemudi dan dokumen legalitas | Penyimpanan file privat berbasis S3-compatible / lokal terotorisasi dan aturan *driver contact sharing* yang hanya terbuka pada *booking* berstatus `confirmed`, `in_progress`, atau `completed`. |

### Pembedaan Manfaat yang Diharapkan vs Hasil Terbukti

- **Manfaat yang diharapkan (belum tervalidasi di lapangan):** Berkurangnya jarak tempuh kosong (*empty mileage*), peningkatan utilisasi armada nyata, efisiensi biaya bahan bakar, serta penurunan emisi karbon per ton-km.
- **Hasil yang sudah terverifikasi di repository:** Keterpisahan alur peran, lulusnya pengujian terotomatisasi backend dan AI Engine, pemuatan artefak model dengan verifikasi SHA-256, serta kinerja peringkat/kalibrasi model pada **data uji sintetis** (lihat [Bagian 6.5](#65-evaluasi-model)).

---

## 3. Fitur dan Ruang Lingkup Fungsional

Legenda status:
- **Diimplementasikan**: Tersedia di backend API, skema database, dan antarmuka Next.js (serta memiliki automated test terkait di backend/AI Engine).
- **Skema saja**: Tabel tersedia di migrasi database awal, namun endpoint API dan antarmuka pengguna belum dibuat pada MVP.
- **Pengembangan lanjutan**: Belum tersedia pada repository saat ini.

| Kategori | Fitur | Status | Keterangan Aktual |
| --- | --- | --- | --- |
| **A. Company Management** | Registrasi, login, logout (HttpOnly JWT cookie) | Diimplementasikan | Dilengkapi *rate limiting* auth, validasi sesi `/api/auth/me`, dan pembaruan akun/kata sandi. |
| | Onboarding profil perusahaan & pusat profil | Diimplementasikan | `/onboarding/company` dan `/dashboard/profile` (`owner`/`member` pada `company_members`). |
| | Unggah dokumen legalitas & verifikasi Super Admin | Diimplementasikan | Endpoint privat `/api/company/documents` dan konsol `/admin/companies`. |
| | Manajemen banyak anggota perusahaan (*invite/role UI*) | Pengembangan lanjutan | Skema `company_members` mendukung multi-anggota, namun manajemen undangan belum ada di UI. |
| **B. Fleet Management** | Registrasi, pembaruan, status operasional kendaraan | Diimplementasikan | Kapasitas berat/volume dan jenis muatan diizinkan (`/dashboard/fleet`, `/api/vehicles`). |
| | Pencatatan inspeksi resmi kendaraan | Diimplementasikan | Dikelola oleh Super Admin (`/admin/inspections`, `/api/admin/vehicles/:vehicleId/inspections`). |
| | Dokumen kendaraan & riwayat perawatan | Skema saja | Tabel `vehicle_documents` dan `vehicle_maintenance_records` ada di `001_initial_schema.sql`, belum memiliki route API/UI. |
| **C. Driver Management** | Pembuatan profil pengemudi & akun login | Diimplementasikan | `/dashboard/drivers`, `/api/drivers`, beserta status aktif/nonaktif. |
| | Penugasan pengemudi & profil pengemudi | Diimplementasikan | Penugasan saat pembuatan/edit *trip* dan halaman `/dashboard/driver-profile`. |
| **D. Trip Management** | Pembuatan, edit, publikasi, dan pembatalan *trip* | Diimplementasikan | `/dashboard/trips`, `/api/trips` (asal, tujuan, jadwal, kendaraan, pengemudi, kapasitas ditawarkan). |
| **E. Shipment Management** | Pembuatan, edit, dan pembatalan permintaan muatan | Diimplementasikan | `/dashboard/shipments`, `/api/shipments` (kategori kargo, berat, volume, jadwal *pickup*, *deadline*, preferensi kendaraan). |
| | Tampilan minat penyedia armada pada detail *shipment* | Diimplementasikan | Menampilkan `interested_providers_count` dan `interested_offers` dari rekomendasi AI yang diterima *provider*. |
| **F. AI Backhaul** | *Pre-filtering* kelayakan keras & pemindaian kandidat | Diimplementasikan | `POST /api/ai/opportunities/backhaul/scan` dan UI `/dashboard/backhaul`. |
| | Skor kesesuaian operasional & pemisahan ranking versi | Diimplementasikan | Mendukung `v1` (default), `v2`, `v3`, `v3b` via `AI_ENGINE_MODEL_VERSION` tanpa *silent fallback*. |
| | Indikator risiko operasional deterministik | Diimplementasikan | Tersedia pada mode `v3b` (`flag_version: 1.0.0`, 5 kode flag independen skor ML). |
| | Penandaan status rekomendasi & minat *provider* | Diimplementasikan | Transisi `viewed`, `accepted` (*tertarik*), atau `dismissed` beserta notifikasi ke *requester*. |
| **G. Booking Management** | Pencarian *trip* kompatibel & pengajuan *booking* | Diimplementasikan | `/dashboard/bookings`, `/api/bookings/available-trips`, `POST /api/bookings`. |
| | Persetujuan, penolakan, dan pembatalan *booking* | Diimplementasikan | Transisi status `pending` → `confirmed` / `rejected` / `cancelled` (hingga `in_progress` dan `completed`). |
| | *Driver contact sharing* berbasis izin | Diimplementasikan | Kontak pengemudi hanya dibuka untuk *requester* saat status *booking* `confirmed`, `in_progress`, atau `completed`. |
| **H. Driver Operations** | Daftar & detail perjalanan yang ditugaskan | Diimplementasikan | `/dashboard/my-trips` dan `/api/driver/trips`. |
| | Laporan perjalanan manual & foto bukti | Diimplementasikan | Tipe `departure`, `checkpoint`, `arrival`, `incident`; riwayat di `/dashboard/my-trips/history`. |
| | Pelacakan GPS *real-time* / telematika | Pengembangan lanjutan | Pelaporan saat ini sepenuhnya manual. |
| **I. Notifications** | Notifikasi alur *booking*, perjalanan, dan minat AI | Diimplementasikan | Lonceng notifikasi UI dan endpoint `/api/notifications` (`booking_requested`, `booking_accepted`, `booking_auto_cancelled`, `booking_rejected`, `booking_cancelled`, `trip_departure`, `trip_arrival`, `ai_backhaul_interest`). |
| **J. System Diagnostics** | Halaman diagnostik koneksi Backend & AI Engine | Diimplementasikan | Dapat diakses langsung melalui `/system-status` (tidak ditautkan dari navigasi utama). |

### Perbedaan Rekomendasi AI, Minat Provider, dan Booking Terkonfirmasi

Tiga tahap ini memiliki makna bisnis berbeda dan **tidak** saling menggantikan:

1. **Rekomendasi AI (`ai_recommendations.status = 'suggested'` / `'viewed'`):** Hasil pemindaian sistem yang menunjukkan pasangan *trip* dan *shipment* memenuhi aturan kelayakan serta memiliki skor kesesuaian operasional dari model.
2. **Minat Provider (`ai_recommendations.status = 'accepted'`):** Perusahaan penyedia armada menyatakan *tertarik* untuk melayani permintaan muatan tersebut. Status ini **bukan** transaksi *booking*, tidak mengunci kapasitas, dan memicu notifikasi `ai_backhaul_interest` ke *requester*.
3. **Booking Terkonfirmasi (`bookings.status = 'confirmed'`):** Setelah *requester* mengajukan *booking* (`pending`) terhadap *trip* resmi *provider*, lalu *provider* menyetujuinya, barulah kapasitas teralokasi dan akses kontak pengemudi dibuka bagi *requester*.

---

## 4. Arsitektur Sistem

Nexus Load menggunakan arsitektur layanan modular terpisah yang berkomunikasi melalui HTTP/JSON:

```mermaid
flowchart TD
    User["Pengguna (Company / Driver / Super Admin)"]
    FE["Next.js Frontend (App Router, TypeScript)"]
    BE["Express.js Backend API (Node.js ESM)"]
    DB[("PostgreSQL (Neon / Lokal)")]
    OBJ[("S3-Compatible Object Storage (Neon / Lokal)")]
    AI["FastAPI AI Engine (Python)"]
    ML["Model Artifacts (.joblib + Metadata JSON)"]

    User -->|"HTTPS / Browser"| FE
    FE -->|"/api/* (Same-Origin Rewrite atau URL lokal)"| BE
    BE -->|"SQL Pool (pg + SSL)"| DB
    BE -->|"AWS SDK S3 (Private Bucket) / Disk Dev"| OBJ
    BE -->|"HTTP JSON (AI_ENGINE_URL)"| AI
    AI -->|"Load & Verify SHA-256"| ML
```

### Tanggung Jawab Tiap Komponen

| Komponen | Tanggung Jawab Utama |
| --- | --- |
| **Next.js Frontend** (`frontend/`) | Antarmuka pengguna responsif untuk ketiga peran (`Company`, `Driver`, `Super Admin`), halaman publik `/`, formulir operasional, tampilan rekomendasi *backhaul* dan risiko operasional, *skeleton loading*, serta opsional *same-origin API proxy* (`/api/:path*` melalui `BACKEND_PROXY_URL`). |
| **Express.js Backend** (`backend/`) | Gerbang API utama, autentikasi cookie `HttpOnly` JWT, otorisasi peran (RBAC), validasi bisnis, transaksi database PostgreSQL, pengelolaan unggahan dokumen/foto terotorisasi, filter kelayakan keras *backhaul*, pemanggilan AI Engine tanpa *silent fallback*, dan penyimpanan notifikasi serta rekomendasi. |
| **FastAPI AI Engine** (`ai-engine/`) | Layanan inferensi lokal yang memuat artefak model `v1`, `v2`, `v3`, dan `v3b` saat startup, memverifikasi integritas model (termasuk SHA-256), menghitung fitur turunan *in-pipeline*, menghasilkan skor kesesuaian operasional (`opportunity_suitability_score`), dan mengevaluasi *operational risk flags* deterministik (V3B). |
| **PostgreSQL** | Sumber kebenaran (*source of truth*) untuk 15 tabel relasional mencakup akun, perusahaan, armada, inspeksi, perjalanan, laporan, permintaan muatan, *booking*, rekomendasi AI, dan notifikasi. |
| **Object Storage (S3-Compatible)** | Penyimpanan privat untuk dokumen legalitas perusahaan dan foto bukti laporan perjalanan. Di lingkungan non-produksi tanpa variabel S3, backend otomatis menggunakan direktori lokal `backend/uploads/`. |

---

## 5. Technology Stack

Seluruh versi di bawah ini diverifikasi langsung dari `frontend/package.json`, `backend/package.json`, dan `ai-engine/requirements.txt`.

### Frontend (`frontend/`)

| Teknologi | Versi | Fungsi |
| --- | --- | --- |
| Next.js | `16.5.0` | Framework React App Router, SSR/static rendering, dan rewrite proxy API. |
| React / React DOM | `19.3.1` | Pustaka antarmuka pengguna berbasis komponen. |
| TypeScript | `^5` | Pengetikan statis pada seluruh halaman, komponen, dan API client. |
| Tailwind CSS / `@tailwindcss/turbopack` | `4.3.3` | Utilitas styling dan sistem desain antarmuka. |
| `lucide-react` | `^1.91.0` | Set ikon UI konsisten. |
| ESLint / `eslint-config-next` | `^10` / `16.5.0` | Pemeriksaan kualitas dan konvensi kode. |

### Backend (`backend/`)

| Teknologi | Versi | Fungsi |
| --- | --- | --- |
| Node.js (ES Modules) | *Runtime* | Menjalankan server Express dan pengujian bawaan `node --test`. |
| Express.js | `^5.3.0` | Framework REST API dan manajemen middleware/routing. |
| `pg` | `^8.23.1` | Driver PostgreSQL dengan *connection pool* (`DATABASE_URL` SSL & lokal `DB_*`). |
| `@aws-sdk/client-s3` | `^3.1190.0` | Integrasi S3-compatible object storage (`Put/Get/Head/DeleteObject`). |
| `jsonwebtoken` | `^9.0.3` | Pembuatan dan verifikasi token sesi JWT dalam cookie `HttpOnly`. |
| `bcryptjs` | `^3.0.3` | Hashing kata sandi pengguna. |
| `multer` | `^2.5.0` | Penanganan upload multipart di memori (batas 10 MB per file). |
| `express-rate-limit` | `^8.7.5` | Pembatasan laju permintaan pada endpoint sensitif autentikasi. |
| `cookie-parser`, `cors`, `dotenv` | `^1.4.7`, `^2.8.6`, `^18.0.10` | Parsing cookie, konfigurasi CORS dengan credentials, dan pemuatan `.env`. |
| `nodemon` *(dev)* | `^3.1.11` | Auto-reload selama pengembangan lokal. |

### AI Engine (`ai-engine/`)

| Teknologi | Versi | Fungsi |
| --- | --- | --- |
| Python | 3.9+ *(3.11/3.12 pada deployment)* | Runtime layanan inferensi dan skrip training lokal. |
| FastAPI | `0.128.8` | Framework API inferensi beserta dokumentasi OpenAPI (`/docs`, `/redoc`). |
| Uvicorn (`[standard]`) | `0.39.0` | ASGI server. |
| Pydantic | `2.13.5` | Validasi skema request dan response kandidat *backhaul*. |
| Scikit-learn | `1.6.1` | Pipeline preprocessing, `SplineTransformer`, `LogisticRegression`, `CalibratedClassifierCV`, dan keluarga model V1–V3B. |
| NumPy / Pandas | `2.0.2` / `2.3.3` | Komputasi numerik dan manipulasi data tabular fitur. |
| SciPy | `1.13.1` | Dependensi interpolasi `BSpline` yang di-pin agar kompatibel dengan artefak `v3`/`v3b`. |
| Joblib | `1.5.3` | Serialisasi dan pemuatan artefak pipeline `.joblib`. |
| HTTPX | `0.28.1` | Klien HTTP untuk pengujian layanan API FastAPI. |

### Infrastruktur

| Komponen | Layanan / Platform |
| --- | --- |
| Database PostgreSQL | **Neon** (cloud PostgreSQL dengan SSL; lokal PostgreSQL untuk pengembangan) |
| Object Storage | **Neon Object Storage** (bucket privat S3-compatible; filesystem lokal untuk pengembangan) |
| Hosting Frontend & AI Engine | **Vercel** |
| Hosting Backend API | **EthioDeploy** |
| Version Control | **GitHub** |

---

## 6. Kecerdasan Buatan dan Machine Learning

Layanan **Nexus Opportunity Engine** berada di direktori `ai-engine/` dan berjalan secara lokal tanpa ketergantungan pada API AI eksternal.

### 6.1 Pendekatan Pembelajaran

- **Paradigma:** *Supervised Machine Learning* (klasifikasi biner dan estimasi skor kesesuaian operasional terkalibrasi).
- **Pelatihan & Inferensi:** *Offline training* dilakukan melalui skrip Python terisolasi di `ai-engine/scripts/`. Server FastAPI hanya menjalankan *online inference* dengan memuat artefak `.joblib` terlatih satu kali saat startup (*lifespan*).
- **Seleksi Versi Model:** Express mengarahkan panggilan scoring sesuai environment variable `AI_ENGINE_MODEL_VERSION` (`v1` sebagai default jika tidak disetel; `v2`, `v3`, dan `v3b` bersifat *opt-in* eksplisit tanpa *silent fallback*).

### 6.2 Dataset Sintetis

Dataset sintetis digunakan karena:
1. Keterbatasan ketersediaan dataset operasional logistik B2B publik yang mencakup pasangan rute pergi–pulang, kapasitas berat/volume, *turnaround*, dan status inspeksi armada secara lengkap.
2. Kerahasiaan komersial dan batasan akses terhadap riwayat transaksi perusahaan logistik nyata.
3. Kebutuhan menguji kombinasi kondisi batas (*edge cases*) dan risiko operasional gabungan secara terkendali sebelum data transaksi historis tersedia.

Pada **V3B** (`dataset_version: 3.1.0`, generator `generate_synthetic_dataset_v3b.py`, `master_seed: 20261211`):
- Dihasilkan **18.000 baris kandidat *eligible*** dalam **4.006 `scenario_group_id`** (rata-rata 4,49 kandidat per grup) dan **1.800 baris *ineligible*** untuk validasi pemisahan aturan kelayakan keras.
- Pembagian dilakukan berbasis grup (`scenario_group_id`) untuk mencegah *group leakage*: **Train** 12.614 baris (2.806 grup), **Validation** 2.690 baris (600 grup), dan **Test** 2.696 baris (600 grup).
- Label target `opportunity_suitability` merepresentasikan **`simulated_operational_suitability`** yang dihitung dari fungsi utilitas laten matematis + *Gaussian noise* (`sigma=0.55`).
- Proporsi skenario ekstrem dan multi-risiko sengaja diperkaya (*tight deadline slack*, `turnaround` 24–72 jam, utilisasi `<0.12` dan `>=0.94`, ketidakseimbangan berat-volume `>=0.50`, serta 6 skenario *compound risk*). Oleh karena itu, distribusi dataset sintetis **tidak** diklaim mencerminkan frekuensi operasional dunia nyata.

### 6.3 Rekayasa Fitur

Sistem memisahkan secara tegas antara **aturan *pre-filtering* deterministik** di backend dan **fitur yang masuk ke model ML**.

**A. Aturan Kelayakan Keras (Pre-Filtering di `backend/src/services/backhaulOpportunityService.js`):**
Kandidat ditolak *sebelum* dikirim ke AI Engine apabila melanggar salah satu kondisi berikut: status *trip* awal bukan `scheduled`/`in_transit`, kendaraan bukan `active`, status inspeksi `not_roadworthy`, pengemudi tidak aktif/kosong, *shipment* bukan `open`, perusahaan sama, rute tidak berlawanan persis, berat/volume melebihi kapasitas maksimum, tipe kendaraan tidak sesuai preferensi, kategori kargo tidak diizinkan, *pickup* sebelum estimasi tiba Trip 1, *turnaround* `< 1.0 jam`, *pickup buffer* `< 0.5 jam`, atau *deadline slack* `< 0.0 jam`.

**B. 8 Fitur Input Eksternal (Kontrak Express ke FastAPI, sama di V1–V3B):**

| Fitur | Tipe / Rentang | Makna |
| --- | --- | --- |
| `weight_utilization_ratio` | Float `[0, 1]` | Rasio berat muatan terhadap kapasitas maksimum kendaraan. |
| `volume_utilization_ratio` | Float `[0, 1]` | Rasio volume muatan terhadap kapasitas volume maksimum kendaraan. |
| `turnaround_time_hours` | Float `>= 0` | Jeda waktu antara estimasi tiba Trip 1 hingga estimasi berangkat Trip 2 (jam). |
| `pickup_to_departure_buffer_hours` | Float `>= 0` | Asumsi waktu penanganan *pickup* hingga berangkat (default aplikasi `2.0` jam). |
| `estimated_return_duration_hours` | Float `> 0` | Estimasi durasi tempuh rute balik (menggunakan proksi durasi rencana Trip 1). |
| `delivery_deadline_slack_hours` | Float `>= 0` | Sisa waktu antara estimasi tiba rute balik dan batas pengiriman (jam). |
| `has_vehicle_preference` | Int `0 \| 1` | Penanda apakah *shipment* mensyaratkan tipe kendaraan tertentu. |
| `vehicle_inspection_status` | Kategori | Status inspeksi kendaraan *eligible*: `fit`, `unknown`, atau `needs_attention`. |

**C. Fitur Turunan Internal V3B (`DerivedOpportunityFeaturesV3B@3.1.0`):**
Dihitung otomatis di dalam pipeline (tidak mengubah kontrak 8 fitur eksternal):
- **Rasio & agregasi utilisasi/slack (5):** `relative_deadline_slack`, `utilization_mean`, `utilization_imbalance`, `max_utilization_ratio`, `min_utilization_ratio`.
- **Transformasi `log1p` durasi (5):** `log1p_turnaround_hours`, `log1p_pickup_buffer_hours`, `log1p_return_duration_hours`, `log1p_deadline_slack_hours`, `log1p_relative_deadline_slack`.
- **Interaksi operasional eksplisit (10):** `tight_rel_slack_x_long_trip`, `very_tight_abs_slack_x_short_turn`, `near_full_x_needs_attention`, `high_util_x_long_trip`, `imbalance_x_deadline_pressure`, `long_turnaround_x_low_util`, `needs_attention_x_long_trip`, `heavy_load_x_tight_buffer`, `imbalance_x_rush_turn`, `sweet_util_x_healthy_turn`.

### 6.4 Arsitektur Model V3B (dan Evolusi Versi)

Model **V3B (`3.1.0`)** adalah model paling mutakhir yang tersedia secara *opt-in*:
- **Keluarga Model:** `LogisticRegression` dengan **`SplineTransformer` berbasis kuantil** (*quantile splines*, `n_knots=7`, memisahkan fitur kontinu padat dari fitur biner dan `pickup_buffer` bermodus `2.0` jam untuk stabilitas *knot*), regularisasi `C=0.1`.
- **Feature Engineering:** `DerivedOpportunityFeaturesV3B@3.1.0` terintegrasi di dalam objek pipeline sehingga konsisten antara *training* dan *inference*.
- **Kalibrasi Probabilitas:** `CalibratedClassifierCV` dengan metode **`sigmoid`** untuk menghasilkan skor kesesuaian yang lebih terkalibrasi.
- **Validasi Silang:** `StratifiedGroupKFold(n_splits=5, group='scenario_group_id')`.
- **Verifikasi Integritas Artefak:** File `opportunity_model_v3b.joblib` diverifikasi saat startup terhadap `recommended_model_sha256` (`8e4274114bc50cc9e80c95fd1f8a4ad4d5a71e823a17befa40371da59f0dc56c`) di `model_metadata_v3b.json`.

Seluruh versi model tetap hidup berdampingan untuk kompatibilitas mundur dan perbandingan terkontrol:

| Selector | Versi Model | Algoritma Terpilih | Status di Backend |
| --- | --- | --- | --- |
| `v1` | `1.0.0` | `RandomForestClassifier` | Default (`AI_ENGINE_MODEL_VERSION` kosong/`v1`) |
| `v2` | `2.0.0` | `HistGradientBoostingClassifier` | Opt-in |
| `v3` | `3.0.0` | `LogisticRegression` + *uniform spline* + *sigmoid calibration* (V3A) | Opt-in |
| `v3b` | `3.1.0` | `LogisticRegression` + *quantile spline* + interaksi + *sigmoid calibration* + *risk flags* | Opt-in |

### 6.5 Evaluasi Model

Metrik di bawah ini bersumber langsung dari file metadata resmi masing-masing versi (`ai-engine/models/model_metadata_*.json`) pada **test set sintetis** terpisah berbasis grup.

| Metrik (Test Set Sintetis) | V1 (`1.0.0`, n=1.197) | V2 (`2.0.0`, n=2.103) | V3A (`3.0.0`, n=2.242) | **V3B (`3.1.0`, n=2.696)** |
| --- | --- | --- | --- | --- |
| ROC-AUC | `0.8124` | `0.8332` | `0.8443` | **`0.9239`** |
| PR-AUC | `0.8318` | `0.8249` | `0.8244` | **`0.8811`** |
| NDCG@3 | `0.8867` | `0.8893` | `0.8609` | **`0.9025`** |
| F1-Score (`threshold = 0.50`) | `0.7620` | `0.7842` | `0.7636` | **`0.8144`** |
| Brier Score *(lebih rendah lebih baik)* | `0.1778` | `0.1652` | `0.1607` | **`0.1080`** |
| Log Loss *(lebih rendah lebih baik)* | `0.5327` | `0.5017` | `0.4881` | **`0.3435`** |
| ECE *(Expected Calibration Error)* | — | — | `0.0227` | **`0.0150`** |
| MCE *(Maximum Calibration Error)* | — | — | `0.0882` | **`0.0480`** |

Pada **V3B (`3.1.0`)**, tercatat pula `precision = 0.8018`, `recall = 0.8274`, dan `precision@3` (grup relevan) `0.6461`.

> **Peringatan Interpretasi:** Seluruh metrik di atas dihitung pada **dataset sintetis yang berbeda antar-versi**, sehingga tidak boleh dibandingkan secara mentah sebagai benchmark identik, **bukan** merupakan akurasi klasifikasi konvensional, dan **bukan** bukti kinerja produksi pada transaksi logistik dunia nyata.

### 6.6 Operational Risk Flags (`flag_version: 1.0.0`)

Pada V3B, modul murni Python `ai-engine/app/services/operational_risk_flags_v3b.py` mengevaluasi 5 indikator risiko operasional secara deterministik dan **independen dari skor ML** (tidak mengubah skor dan tidak menyaring keluar kandidat *eligible*):

| Kode Flag | Tingkat Keparahan | Kondisi Pemicu Utama |
| --- | --- | --- |
| `INSPECTION_NEEDS_ATTENTION` | `medium` / `high` | `vehicle_inspection_status == "needs_attention"` (`high` bila durasi kembali `>= 20 jam` atau utilisasi maks `>= 0.85`). |
| `TIGHT_DEADLINE_RISK` | `medium` / `high` | `high` bila `delivery_deadline_slack_hours <= 0.5` atau `relative_deadline_slack < 0.08`; `medium` bila `relative_deadline_slack < 0.15`. |
| `EXTREME_UTILIZATION_95PLUS` | `high` | `max(weight_utilization_ratio, volume_utilization_ratio) >= 0.95`. |
| `LONG_IDLE_TURNAROUND` | `medium` / `high` | `medium` bila `turnaround_time_hours >= 24.0`; `high` bila `>= 48.0`. |
| `WEIGHT_VOLUME_IMBALANCE` | `medium` | `abs(weight_utilization_ratio - volume_utilization_ratio) >= 0.50`. |

Dokumentasi batas dan rasional lengkap tersedia di [docs/V3B_OPERATIONAL_RISK_FLAGS.md](docs/V3B_OPERATIONAL_RISK_FLAGS.md).

### 6.7 Keterbatasan Model

- **Berbasis data sintetis:** Label dibangkitkan dari fungsi utilitas laten dan belum dikalibrasi terhadap data *booking* maupun penolakan historis nyata.
- **Proksi durasi rute balik:** `estimated_return_duration_hours` menggunakan durasi rencana Trip 1 tanpa memperhitungkan lalu lintas aktual, cuaca, atau perbedaan kontur rute.
- **Kalibrasi pada irisan risiko gabungan sempit:** Berdasarkan `model_metadata_v3b.json`, beberapa *slice* sempit menunjukkan MCE lebih tinggi dibanding rata-rata global, misalnya `tight_slack_and_short_turn` (`MCE = 0.3203`), `needs_attn_and_long_or_heavy` (`MCE = 0.3116`), dan `very_tight_slack_0_5h` (`MCE = 0.2578`). *Operational risk flags* berperan memberi peringatan eksplisit di zona tersebut.
- **Pencocokan rute berbasis teks ternormalisasi:** *Hard filter* mencocokkan nama kota asal/tujuan secara persis (setelah normalisasi spasi dan huruf kecil), belum mendukung *radius matching* atau *multi-stop routing*.

---

## 7. Struktur Direktori Proyek

```text
NexusLoadV1/
├── ai-engine/                 # Layanan inferensi & pipeline ML Python/FastAPI
│   ├── app/
│   │   ├── main.py            # Entry point FastAPI & lifespan model loader
│   │   ├── routers/           # health.py, opportunities.py
│   │   ├── schemas/           # Validasi request/response Pydantic v2
│   │   └── services/          # Scoring service, feature engineering & risk flags
│   ├── data/generated/        # Dataset sintetis & metadata V1, V2, V3A, V3B
│   ├── models/                # Artefak .joblib, metadata, metrik & importance JSON
│   ├── scripts/               # Generator, validator, training & smoke test
│   ├── tests/                 # Automated tests (unittest)
│   └── requirements.txt
├── backend/                   # API utama Express.js (ES Modules)
│   ├── database/migrations/   # Skema PostgreSQL & rollback SQL
│   ├── scripts/               # Utilitas migrasi file lokal ke S3
│   ├── src/
│   │   ├── config/            # database.js, auth.js, storage.js
│   │   ├── controllers/       # Request handler per domain
│   │   ├── middleware/        # Auth/RBAC, rate limit, upload (multer)
│   │   ├── routes/            # Definisi route /api/*
│   │   ├── scripts/           # createSuperAdmin.js
│   │   ├── services/          # Logika bisnis & klien AI Engine
│   │   ├── app.js             # Factory Express app
│   │   └── server.js          # Entry point HTTP server
│   ├── tests/                 # Automated tests (node --test)
│   ├── .env.example
│   └── package.json
├── docs/
│   ├── database-schema.md
│   └── V3B_OPERATIONAL_RISK_FLAGS.md
├── frontend/                  # Aplikasi web Next.js 16 (App Router)
│   ├── app/                   # Route publik, (auth), dashboard, admin, system-status
│   ├── components/            # Shell workspace, fitur UI, modal & skeleton loading
│   ├── lib/                   # API clients (lib/api/*) & helper humanize
│   ├── tests/                 # Pengujian helper humanize (Node test)
│   ├── .env.example
│   ├── next.config.ts
│   └── package.json
├── DEPLOYMENT_RENDER_NEON.md  # Referensi alternatif deployment Render Free + Neon Free
└── README.md
```

---

## 8. Prasyarat Sistem

### Wajib (Pengembangan Lokal)

- **Git** untuk menyalin repository.
- **Node.js & npm** (kompatibel dengan ES Modules, `node --test`, Express 5, dan Next.js 16). Versi spesifik tidak di-pin melalui `.nvmrc` atau field `engines` di `package.json`; gunakan rilis LTS modern (misalnya Node.js 20 LTS atau 22 LTS).
- **Python 3.9+** beserta `pip` dan `venv` (deployment menggunakan Python 3.11/3.12).
- **PostgreSQL** lokal atau instance PostgreSQL remote (misalnya Neon). Header skema migrasi menargetkan **PostgreSQL 18**.

### Opsional

- `psql` CLI untuk menjalankan file migrasi SQL dari terminal.
- `curl` untuk verifikasi endpoint health check.

### Khusus Produksi

- Bucket **S3-compatible Object Storage** privat (wajib ketika `NODE_ENV=production` pada backend).
- Koneksi **PostgreSQL dengan SSL** (melalui `DATABASE_URL`).

> **Catatan Docker:** Repository ini **tidak** menyertakan `Dockerfile` maupun `docker-compose.yml`. Jalankan PostgreSQL secara lokal atau gunakan instance PostgreSQL cloud (seperti Neon).

---

## 9. Instalasi dan Pengembangan Lokal

Jalankan setiap layanan (**Backend**, **AI Engine**, dan **Frontend**) pada **jendela terminal terpisah** setelah melakukan clone repository.

```bash
git clone https://github.com/NewX-Team/NexusLoadV1.git
cd NexusLoadV1
```

### A. Database PostgreSQL & Backend (`http://localhost:5000`)

1. Pastikan server PostgreSQL berjalan dan database kosong (misalnya `nexus_load`) telah dibuat.
2. Terapkan skema migrasi awal:
   ```bash
   psql -h 127.0.0.1 -p 5432 -U nexus_admin -d nexus_load \
     -f backend/database/migrations/001_initial_schema.sql
   ```
   *(Repository tidak menyediakan script `npm run migrate` maupun `npm run seed`.)*
3. Masuk ke folder `backend/`, instal dependensi, dan salin `.env.example` ke `.env`:
   ```bash
   cd backend
   npm install
   cp .env.example .env
   ```
4. Sesuaikan nilai `DB_*` (atau `DATABASE_URL`) dan isi `JWT_SECRET` (string acak minimal 32 karakter; batas validasi kode minimal 16 karakter) di `backend/.env`.
5. *(Opsional)* Buat akun Super Admin secara interaktif:
   ```bash
   npm run create-super-admin
   ```
6. Jalankan server backend:
   ```bash
   npm run dev
   ```
   *(Atau `npm start` untuk menjalankan tanpa `nodemon`.)*

### B. AI Engine (`http://localhost:8000`)

1. Masuk ke folder `ai-engine/`, buat dan aktifkan virtual environment:
   ```bash
   cd ai-engine
   python3 -m venv .venv
   ```
   - **macOS / Linux:** `source .venv/bin/activate`
   - **Windows (PowerShell):** `.venv\Scripts\Activate.ps1`
2. Instal dependensi sesuai versi ter-pin:
   ```bash
   pip install -r requirements.txt
   ```
3. Pastikan artefak model (`opportunity_model_v1.joblib`, `v2`, `v3`, `v3b` serta `model_metadata_*.json`) tersedia di `ai-engine/models/`.
4. Jalankan server FastAPI:
   ```bash
   uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
   ```

Untuk mengaktifkan model **V3B** pada backend lokal secara sementara tanpa mengubah `backend/.env`:

```bash
cd backend
AI_ENGINE_MODEL_VERSION=v3b npm start
```

### C. Frontend (`http://localhost:3000`)

1. Masuk ke folder `frontend/`, instal dependensi, dan buat `.env.local` dari contoh:
   ```bash
   cd frontend
   npm install
   cp .env.example .env.local
   ```
2. Pastikan `NEXT_PUBLIC_BACKEND_URL=http://localhost:5000` terisi untuk pengembangan lokal (biarkan `BACKEND_PROXY_URL` dikomentari bila tidak memakai Next.js rewrite proxy).
3. Jalankan server pengembangan Next.js:
   ```bash
   npm run dev
   ```

### Ringkasan URL Lokal

| Layanan | URL Lokal | Health Check |
| --- | --- | --- |
| Frontend (Next.js) | `http://localhost:3000` | `http://localhost:3000/system-status` |
| Backend (Express.js) | `http://localhost:5000` | `http://localhost:5000/api/health` · `/api/db/health` · `/api/ai/health` |
| AI Engine (FastAPI) | `http://localhost:8000` | `http://localhost:8000/api/health` · Swagger: `/docs` |

---

## 10. Environment Variables

Jangan pernah melakukan *commit* terhadap file `.env` atau `.env.local`. Buat file konfigurasi lokal dari `.env.example` yang tersedia di `backend/` dan `frontend/`. Gunakan nilai *placeholder* berikut hanya sebagai referensi.

| Variabel | Komponen | Wajib | Keterangan |
| --- | --- | --- | --- |
| `PORT` | Backend | Tidak *(default `5000`)* | Port HTTP server Express (`server.js`). |
| `NODE_ENV` | Backend | Tidak | `development` di lokal; `production` mengaktifkan cookie `Secure`, `trust proxy = 1` otomatis, dan mewajibkan S3 storage. |
| `FRONTEND_URL` | Backend | Tidak *(default `http://localhost:3000`)* | Origin frontend yang diizinkan CORS dengan `credentials: true` (tidak boleh `*`). |
| `TRUST_PROXY` | Backend | Tidak | `false` di lokal; `1` atau `true` di belakang 1 reverse proxy (otomatis `1` saat `NODE_ENV=production`). |
| `AI_ENGINE_URL` | Backend | Tidak *(default `http://127.0.0.1:8000`)* | Base URL layanan FastAPI AI Engine. |
| `AI_ENGINE_TIMEOUT_MS` | Backend | Tidak *(default `120000`)* | Batas timeout HTTP ke AI Engine dalam milidetik (direkomendasikan `120000` untuk toleransi *cold start*). |
| `AI_ENGINE_MODEL_VERSION` | Backend | Tidak *(default `v1`)* | Selector model AI: `v1`, `v2`, `v3`, atau `v3b`. Nilai lain ditolak eksplisit. |
| `BACKHAUL_PICKUP_BUFFER_HOURS` | Backend | Tidak *(default `2.0`)* | Asumsi jeda *pickup* ke keberangkatan rute balik (minimum `0.5` jam). |
| `DATABASE_URL` | Backend | Salah satu opsi DB | Connection string PostgreSQL cloud (misalnya Neon). Bila diisi, mengalahkan variabel `DB_*` dan mengaktifkan SSL otomatis untuk host non-lokal. |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Backend | Salah satu opsi DB | Konfigurasi PostgreSQL lokal/Docker bila `DATABASE_URL` tidak diisi. |
| `DB_SSL` | Backend | Tidak | Override SSL manual (`true`/`require` atau `false`/`disable`). |
| `DB_CONNECTION_TIMEOUT_MS` | Backend | Tidak *(default `10000`)* | Timeout koneksi pool PostgreSQL dalam milidetik (maks. `120000`). |
| `DB_POOL_MAX` | Backend | Tidak | Ukuran maksimum pool (`10` lokal, `5` cloud `DATABASE_URL`). |
| `JWT_SECRET` | Backend | Ya | Secret penandatanganan JWT (minimal 16 karakter di validasi kode; gunakan string acak >= 32 karakter). |
| `JWT_EXPIRES_IN` | Backend | Tidak *(default `1d`)* | Masa berlaku JWT dan `maxAge` cookie sesi. |
| `AUTH_COOKIE_NAME` | Backend | Tidak *(default `nexus_auth_token`)* | Nama cookie sesi `HttpOnly`. |
| `S3_BUCKET_NAME`, `AWS_ENDPOINT_URL_S3`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION` | Backend | Wajib saat produksi | Konfigurasi S3-compatible object storage (Neon). Pada non-produksi, kosongkan kelimanya untuk mode lokal; pengisian parsial ditolak eksplisit. |
| `UPLOAD_STORAGE_DIR` | Backend | Tidak *(default `backend/uploads`)* | Direktori lokal penyimpanan file saat mode `local` aktif. |
| `NEXT_PUBLIC_BACKEND_URL` | Frontend | Tidak *(khusus dev lokal)* | Fallback URL backend di browser pada mode pengembangan lokal (`http://localhost:5000`). Jangan disetel pada produksi berbasis *same-origin proxy*. |
| `BACKEND_PROXY_URL` | Frontend | Khusus produksi proxy | Variabel *server-only* (tanpa prefix `NEXT_PUBLIC_`) yang mengaktifkan Next.js rewrite `/api/:path*` → `$BACKEND_PROXY_URL/api/:path*`. Harus terpasang sebelum `npm run build`. |

*(Layanan AI Engine saat ini tidak memerlukan file `.env` khusus untuk memuat artefak model lokal.)*

---

## 11. Database dan Object Storage

### PostgreSQL (15 Tabel)

Skema tunggal didefinisikan pada [backend/database/migrations/001_initial_schema.sql](backend/database/migrations/001_initial_schema.sql) (dengan rollback di `001_initial_schema_rollback.sql`) dan didokumentasikan rinci di [docs/database-schema.md](docs/database-schema.md):

- **Akun & Perusahaan:** `users`, `companies`, `company_members`, `company_documents`.
- **Armada & Pengemudi:** `driver_profiles`, `vehicles`, `vehicle_documents` *(skema saja)*, `vehicle_maintenance_records` *(skema saja)*, `vehicle_inspections`.
- **Operasional & Transaksi:** `trips`, `trip_reports`, `shipment_requests`, `bookings`.
- **AI & Notifikasi:** `ai_recommendations`, `notifications`.

Untuk pengembangan lokal maupun remote Neon, terapkan migrasi secara manual menggunakan `psql` terhadap database target Anda (jangan menyimpan *connection string* produksi di repository). Transaksi *booking* menggunakan penguncian baris (`FOR UPDATE`) untuk mencegah alokasi ganda atas sisa kapasitas *trip*.

### Dual-Mode Object Storage

Konfigurasi di `backend/src/config/storage.js` mendukung dua mode:

- **Mode `local` (development/test):** Aktif otomatis bila kelima variabel S3 dikosongkan dan `NODE_ENV !== "production"`. File disimpan di `backend/uploads/` (atau `UPLOAD_STORAGE_DIR`).
- **Mode `s3` (wajib pada `NODE_ENV=production`):** Menggunakan `@aws-sdk/client-s3` dengan `forcePathStyle: true` untuk kompatibilitas dengan **Neon Object Storage** (bucket privat, tanpa fallback lokal).

**Kategori dan Validasi File:**
- **Dokumen legalitas perusahaan (`company-documents/<companyId>/...`):** Mendukung `.pdf`, `.jpg`, `.jpeg`, dan `.png` (maksimum **10 MB**), divalidasi berdasarkan ekstensi, *MIME type*, dan *magic bytes*.
- **Foto bukti laporan perjalanan (`trip-reports/<tripId>/...`):** Mendukung `.jpg`, `.jpeg`, dan `.png` saja (maksimum **10 MB**).
- Seluruh file dialirkan melalui endpoint terotorisasi dengan header `X-Content-Type-Options: nosniff`, bukan tautan publik langsung.

**Utilitas Migrasi File Lokal ke S3:**
Repository menyediakan [backend/scripts/migrate-local-uploads-to-s3.js](backend/scripts/migrate-local-uploads-to-s3.js) (default berjalan dalam mode `--dry-run`, dilengkapi verifikasi target database dan pemeriksaan SHA-256 sebelum mengunggah).

---

## 12. Pengujian dan Validasi

### Automated Tests & Static Checks

```bash
# 1. Backend tests (14 file di backend/tests/*.test.js menggunakan node --test)
cd backend
npm test

# 2. AI Engine tests & smoke test artefak model
cd ai-engine
.venv/bin/python3 -m unittest discover -s tests -v
.venv/bin/python3 scripts/smoke_test_model.py

# 3. Frontend static checks & production build
cd frontend
npx tsc --noEmit
npm run lint
npm run build
```

Catatan pengujian:
- **Backend:** Cakupan suite mencakup `auth`, `company`, `profileCenter`, `verification`, `vehicles`, `vehicleInspections`, `drivers`, `trips`, `shipments`, `bookings`, `notifications`, `backhaulOpportunities`, `deploymentConfig`, dan `storageS3`.
- **AI Engine:** Suite mencakup `test_opportunities_api.py`, `test_opportunities_v2_and_regression.py`, `test_opportunities_v3a.py`, `test_opportunities_v3b.py`, `test_feature_engineering_v3b.py`, `test_operational_risk_flags_v3b.py`, dan `test_training_v3b.py`.
- **Frontend:** `frontend/package.json` belum mendefinisikan script `npm test`. Verifikasi resmi menggunakan `tsc --noEmit`, `npm run lint`, dan `npm run build`, ditambah file test terpisah `frontend/tests/humanize.test.ts` berbasis `node:test`.

### Pembedaan Jenis Validasi

- **Automated tests:** Memverifikasi kontrak logika API, integrasi layanan, validasi keamanan/RBAC, penyimpanan S3 (mock), dan inferensi model.
- **Manual functional & visual QA:** Memastikan pengalaman pengguna aktual pada browser desktop dan mobile (misalnya alur *onboarding*, *booking*, notifikasi, dan *skeleton loading*).
- **Deployment health checks:** Memeriksa status proses HTTP, koneksi PostgreSQL, dan status muat model pada layanan produksi.
- **Synthetic model evaluation:** Mengukur kinerja ranking, diskriminasi, dan kalibrasi model V1–V3B pada data uji sintetis (bukan data transaksi nyata).

Repository ini tidak mencatat angka persentase *code coverage* maupun pipeline CI otomatis (tidak terdapat `.github/workflows/`).

---

## 13. Deployment dan Tautan Produksi

### Tautan Layanan Publik

| Layanan | URL | Kegunaan |
| --- | --- | --- |
| Frontend (Vercel) | [https://nexus-load-v1-xag9.vercel.app/](https://nexus-load-v1-xag9.vercel.app/) | Aplikasi web utama Nexus Load. |
| Backend API (EthioDeploy) | [https://nexusloadv1-y2i1.ethiodeploy.app/](https://nexusloadv1-y2i1.ethiodeploy.app/) | Root endpoint API Express.js. |
| Backend Health | [https://nexusloadv1-y2i1.ethiodeploy.app/api/health](https://nexusloadv1-y2i1.ethiodeploy.app/api/health) | Memeriksa status hidup proses backend. |
| AI Engine (Vercel) | [https://nexus-load-v1.vercel.app/](https://nexus-load-v1.vercel.app/) | Root endpoint layanan FastAPI AI Engine. |
| AI Engine Health | [https://nexus-load-v1.vercel.app/api/health](https://nexus-load-v1.vercel.app/api/health) | Memeriksa status AI Engine dan pemuatan model (`v1`/`v2`/`v3`/`v3b`). |
| Backend → AI Health | [https://nexusloadv1-y2i1.ethiodeploy.app/api/ai/health](https://nexusloadv1-y2i1.ethiodeploy.app/api/ai/health) | Memeriksa konektivitas backend ke layanan AI Engine. |
| Repository GitHub | [https://github.com/NewX-Team/NexusLoadV1](https://github.com/NewX-Team/NexusLoadV1) | Kode sumber, riwayat commit, dan artefak model. |
| Project Resources | [Google Drive Folder](https://drive.google.com/drive/folders/1qKGNk7Ab3rQAKUwBu6ORIb9vnyrN--3N?usp=sharing) | Dokumen proyek dan bahan pendukung eksternal. |

### Ringkasan Arsitektur Deployment

- **Frontend** di-deploy di **Vercel** (`Next.js`).
- **AI Engine** di-deploy di **Vercel** (`FastAPI` Python runtime; `scipy==1.13.1` di-pin untuk menjaga kompatibilitas deserialisasi `BSpline` pada model `v3`/`v3b`).
- **Backend** di-deploy di **EthioDeploy** (`Express.js`).
- **PostgreSQL & Object Storage** dikelola melalui **Neon** (koneksi SSL dan bucket privat S3-compatible).

*(Panduan alternatif deployment gratis berbasis Render Free + Neon Free juga terdokumentasi di [DEPLOYMENT_RENDER_NEON.md](DEPLOYMENT_RENDER_NEON.md) sebagai referensi historis repository.)*

> **Catatan Verifikasi:** Akses publik yang aktif dan respons *health check* HTTP 200 tidak secara otomatis membuktikan seluruh alur bisnis *end-to-end* pada lingkungan produksi berjalan tanpa kendala. Pengujian fungsional tetap perlu dilakukan secara berkala sesuai skenario pengguna.

---

## 14. Dokumentasi API

### Backend Express API (Base URL: `/api`)

| Grup Route | Autentikasi / Peran | Endpoint Utama |
| --- | --- | --- |
| `/api/health`, `/api/db/health` | Publik | Pemeriksaan kesehatan server backend dan koneksi PostgreSQL. |
| `/api/auth` | Campuran | `POST /register`, `/login`, `/logout`; `GET /me`; `PATCH /account`, `/password`. |
| `/api/company` | `company` *(unduh doc: +`super_admin`)* | `GET/POST/PATCH /profile`, `GET/POST /documents`, `GET /documents/:documentId/file`. |
| `/api/vehicles` | `company` | `GET/POST /`, `GET/PATCH /:id`, `PATCH /:id/status`. |
| `/api/drivers` | `company` | `GET/POST /`, `GET/PATCH /:id`, `PATCH /:id/status`. |
| `/api/trips` | `company` | `GET/POST /`, `GET/PATCH /:id`, `POST /:id/publish`, `PATCH /:id/cancel`, `GET /:tripId/reports/:reportId/photo`. |
| `/api/driver/trips` | `driver` | `GET /`, `GET /:id`, `POST /:id/reports`, `GET /:tripId/reports/:reportId/photo`. |
| `/api/shipments` | `company` | `GET/POST /`, `GET/PATCH /:id`, `PATCH /:id/cancel`. |
| `/api/bookings` | `company` | `GET /available-trips`, `GET/POST /`, `GET /:id`, `PATCH /:id/accept`, `/reject`, `/cancel`. |
| `/api/notifications` | Terautentikasi | `GET /`, `PATCH /read-all`, `PATCH /:id/read`. |
| `/api/admin` | `super_admin` | `GET /companies`, `GET /companies/:id`, `PATCH /companies/:id/verification`, `GET /documents/:documentId/file`, `GET/POST /vehicles/:vehicleId/inspections`. |
| `/api/ai` | `/health` publik; lainnya `company` | `GET /health`, `POST /opportunities/backhaul/scan`, `GET /opportunities/backhaul`, `PATCH /opportunities/backhaul/:id/status`. |

Backend Express **tidak** menyediakan UI Swagger/OpenAPI pada `/docs`.

### FastAPI AI Engine (Base URL: `/api`)

| Endpoint | Keterangan |
| --- | --- |
| `GET /api/health` | Status layanan dan ketersediaan model `v1`, `v2`, `v3`, dan `v3b`. |
| `POST /api/opportunities/score` | Menilai dan mengurutkan 1–100 kandidat *eligible* (default `v1`; opsional `?version=v2\|v3\|v3b`). Tersedia pula alias `/v2/score`, `/v3/score`, `/v3b/score`. |
| `GET /api/opportunities/model-info` | Metadata, fitur, dan metrik evaluasi model (opsional `?version=v2\|v3\|v3b`). Tersedia pula alias `/v2/model-info`, `/v3/model-info`, `/v3b/model-info`. |
| `GET /docs` · `GET /redoc` | Dokumentasi interaktif Swagger UI dan ReDoc bawaan FastAPI. |

---

## 15. Keterbatasan Saat Ini dan Pengembangan Selanjutnya

### Keterbatasan Saat Ini (MVP)

- **Dataset dan evaluasi sintetis:** Belum tersedia data transaksi historis dunia nyata untuk melatih ulang maupun memvalidasi akurasi bisnis *Nexus Opportunity Engine*.
- **Pelaporan perjalanan manual:** Kemajuan perjalanan, titik singgah, dan insiden bergantung pada input manual pengemudi tanpa telematika GPS otomatis.
- **Aturan pencocokan rute sederhana:** Pencocokan mensyaratkan kesamaan persis nama kota asal/tujuan terbalik (setelah normalisasi teks) dan belum memperhitungkan deviasi koridor, *multi-drop*, atau jarak koordinat.
- **Cakupan modul belum lengkap di UI:** Tabel `vehicle_documents`, `vehicle_maintenance_records`, serta fitur undangan multi-anggota `company_members` belum memiliki antarmuka API/UI.
- **Ketergantungan kualitas input:** Rekomendasi dan flag risiko bergantung pada kelengkapan data kapasitas kendaraan, status inspeksi resmi, jadwal, dan spesifikasi muatan yang dimasukkan pengguna.
- **Sumber daya hosting tier gratis:** Berpotensi mengalami *cold start* atau jeda aktivasi awal pada layanan serverless/cloud tier gratis setelah periode tidak aktif.

### Rencana Pengembangan Selanjutnya

- Pengumpulan data transaksi riil dan validasi *offline/shadow* terhadap performa model V3B sebelum penyesuaian ambang atau *retraining*.
- Peningkatan pencocokan rute berbasis koordinat geografis, koridor jarak, estimasi waktu tempuh dinamis, serta dukungan *partial load* multi-muatan.
- Integrasi GPS/telematika untuk pembaruan lokasi dan estimasi kedatangan aktual (*ETA*) secara otomatis.
- Pembangunan pipeline *model monitoring*, pelacakan *data drift*, dan *retraining* terjadwal.
- Penyelesaian API & antarmuka manajemen dokumen kendaraan, riwayat perawatan armada, serta kolaborasi multi-pengguna per perusahaan.
- Penambahan otomasi CI/CD dan pengukuran *test coverage* lintas layanan.

---

## 16. Dokumen Teknis Terkait

- [docs/database-schema.md](docs/database-schema.md) — Spesifikasi rinci 15 tabel PostgreSQL, relasi, indeks, dan aturan transaksi kapasitas.
- [docs/V3B_OPERATIONAL_RISK_FLAGS.md](docs/V3B_OPERATIONAL_RISK_FLAGS.md) — Spesifikasi ambang batas dan rasional 5 *operational risk flags* deterministik V3B.
- [backend/README.md](backend/README.md) — Catatan konfigurasi `AI_ENGINE_MODEL_VERSION` dan endpoint *backhaul* backend.
- [ai-engine/README.md](ai-engine/README.md) — Panduan operasional dan contoh payload API AI Engine.
- [ai-engine/models/README.md](ai-engine/models/README.md) — Dokumentasi artefak model V1, V2, dan V3A.
- [DEPLOYMENT_RENDER_NEON.md](DEPLOYMENT_RENDER_NEON.md) — Panduan alternatif deployment Render Free + Neon Free.

*(Identitas visual aplikasi Nexus Load menggunakan palet Deep Navy `#18324B`, Warm Ivory `#F4F1E8`, Off White `#FBF9F4`, dan Terracotta `#C8754D`.)*
