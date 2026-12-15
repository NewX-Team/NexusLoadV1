# Panduan Deployment Gratis Nexus Load V1 (Render Free + Neon Free)

Dokumen ini merupakan panduan resmi deployment gratis (**\$0/bulan**) untuk **presentasi akademik dan evaluasi dosen** menggunakan **Render Free** (Frontend Next.js, Backend Express.js, AI Engine FastAPI) serta **Neon Free** (PostgreSQL).

> **Catatan Operasional Free Tier:** Layanan Render Free mengalami *spin down* (sleep) setelah ~15 menit tanpa trafik dan Neon Free mengalami *scale-to-zero* setelah ~5 menit idle. Kunjungan pertama setelah idle memerlukan waktu bangun (*cold start*) ~30–60 detik. Jangan memasang *cron/uptime pinger* terus-menerus agar kuota jam gratis bulanan tidak cepat habis.

---

## Arsitektur Komunikasi Produksi

```text
Browser Pengguna (Chrome / Safari / Edge)
   │  (Same-Origin HTTPS + HttpOnly Cookie, SameSite=Lax)
   ▼
https://<frontend>.onrender.com  (Next.js 16)
   │  Next.js Rewrites (/api/:path* -> $BACKEND_PROXY_URL/api/:path*)
   ▼
https://<backend>.onrender.com   (Express.js 5 + trust proxy = 1)
   ├──► Neon Free PostgreSQL (DATABASE_URL + SSL)
   └──► https://<ai-engine>.onrender.com  (FastAPI + V3B Model, timeout 120000 ms)
```

- **Same-Origin Proxy:** Browser memanggil `/api/...` pada origin Frontend sehingga cookie sesi `HttpOnly` berstatus **same-origin** (kompatibel penuh dengan **Safari ITP** dan mode proteksi tracking tanpa menurunkan `SameSite` menjadi `None`).
- **Keamanan URL Backend:** `BACKEND_PROXY_URL` bersifat *server-only* di Next.js dan tidak diekspos sebagai variabel publik browser.
- **Komunikasi ke AI Engine:** Render Free Web Services tidak menerima *private-network traffic*, sehingga Express memanggil AI Engine melalui **URL HTTPS publik** (`AI_ENGINE_URL`).

---

## 1. Setup Database di Neon Free (PostgreSQL)

### 1.1 Membuat Project & Mengambil Connection String
1. Masuk ke [Neon Console](https://console.neon.tech) dan buat project baru dengan region terdekat (mis. Singapore `ap-southeast-1`).
2. Buka dashboard project → **Connection Details** → salin connection string PostgreSQL (format: `postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require`).
3. **Kerahasiaan:** Jangan pernah menyimpan `DATABASE_URL` ke repository Git, screenshot publik, atau dokumentasi. Gunakan hanya di *Environment Variables* dashboard Render atau shell lokal sementara.

### 1.2 Menjalankan Schema Awal
Jalankan skrip migrasi tunggal dari terminal lokal menggunakan `psql`:

```bash
psql "<NEON_DATABASE_URL>" -f backend/database/migrations/001_initial_schema.sql
```

*(Alternatif: tempel isi `backend/database/migrations/001_initial_schema.sql` ke **SQL Editor** di Neon Console dan jalankan sekali.)*

### 1.3 Membuat Akun Super Admin Awal
Setelah tabel terbentuk, buat akun `super_admin` ke database Neon dari folder `backend/`:

```bash
cd backend
DATABASE_URL="<NEON_DATABASE_URL>" npm run create-super-admin
```

*(Skrip interaktif akan meminta username, email, dan password secara aman.)*

### 1.4 Backup & Restore (Dari / Ke Database Lokal)
- **Backup database lokal tanpa owner/privileges agar kompatibel dengan Neon:**
  ```bash
  pg_dump --no-owner --no-privileges --clean --if-exists \
    -h 127.0.0.1 -U nexus_admin -d nexus_load > nexus_load_backup.sql
  ```
- **Import / restore ke Neon:**
  ```bash
  psql "<NEON_DATABASE_URL>" -f nexus_load_backup.sql
  ```
- **Backup data dari Neon ke lokal:**
  ```bash
  pg_dump --no-owner --no-privileges "<NEON_DATABASE_URL>" > neon_backup.sql
  ```

> **Perhatian:** Data pada tabel `company_documents` dan `trip_reports` hanya menyimpan metadata & path relatif file. File fisik upload sebelumnya di komputer lokal tidak otomatis berpindah ke Render (lihat Bagian 5).

---

## 2. Deploy Service 1: AI Engine (`ai-engine`) di Render Free

Buat **Web Service** baru di Render dari repository GitHub:

- **Name:** `nexus-load-ai` *(contoh)*
- **Root Directory:** `ai-engine`
- **Runtime:** Python 3
- **Instance Type:** Free (`$0/month`)
- **Build Command:**
  ```bash
  pip install -r requirements.txt
  ```
- **Start Command:**
  ```bash
  uvicorn app.main:app --host 0.0.0.0 --port $PORT
  ```

### Environment Variables (`ai-engine`)
| Nama Variabel | Nilai / Keterangan |
| :--- | :--- |
| `PYTHON_VERSION` | `3.11.11` |
| `PORT` | *(Otomatis diisi oleh Render; wajib diteruskan ke `--port $PORT`)* |

### Verifikasi Setelah Live
- Buka `https://<ai-engine>.onrender.com/api/health`
- Pastikan JSON respons menampilkan `status: "healthy"` dan `models.v3b.loaded: true` (artefak `opportunity_model_v3b.joblib` serta checksum SHA-256 terverifikasi otomatis).
- `ai-engine/requirements.txt` telah mem-pin `numpy==2.0.2`, `pandas==2.3.3`, `scikit-learn==1.6.1`, `joblib==1.5.3`, `fastapi==0.128.8`, dan `uvicorn[standard]==0.39.0` sesuai model terlatih V3B.

---

## 3. Deploy Service 2: Backend Express.js (`backend`) di Render Free

Buat **Web Service** baru di Render dari repository yang sama:

- **Name:** `nexus-load-backend` *(contoh)*
- **Root Directory:** `backend`
- **Runtime:** Node
- **Instance Type:** Free (`$0/month`)
- **Build Command:**
  ```bash
  npm ci
  ```
- **Start Command:**
  ```bash
  npm run start
  ```

### Environment Variables (`backend`)
| Nama Variabel | Sifat | Nilai / Contoh |
| :--- | :--- | :--- |
| `NODE_ENV` | Public | `production` |
| `NODE_VERSION` | Public | `20.18.0` *(atau `22.14.0`)* |
| `PORT` | Public | *(Otomatis diisi oleh Render)* |
| `TRUST_PROXY` | Public | `1` *(otomatis `1` saat `NODE_ENV=production`; aman untuk `express-rate-limit`)* |
| `DATABASE_URL` | **Secret** | Connection string Neon Free (`postgresql://...?sslmode=require`) |
| `FRONTEND_URL` | Public | `https://<frontend>.onrender.com` *(tanpa `/` di akhir)* |
| `AI_ENGINE_URL` | Public | `https://<ai-engine>.onrender.com` *(wajib URL HTTPS publik Render, tanpa `/` di akhir)* |
| `AI_ENGINE_MODEL_VERSION` | Public | `v3b` |
| `AI_ENGINE_TIMEOUT_MS` | Public | `120000` *(120 detik untuk toleransi cold start AI Engine; bisa diubah lewat env tanpa edit kode)* |
| `JWT_SECRET` | **Secret** | String acak kriptografis baru minimal 32 karakter *(contoh generator: `openssl rand -hex 32`)* |
| `JWT_EXPIRES_IN` | Public | `1d` |
| `AUTH_COOKIE_NAME` | Public | `nexus_auth_token` |
| `S3_BUCKET_NAME` | Public | `nexus-load-uploads` *(wajib di production)* |
| `AWS_ENDPOINT_URL_S3` | Public | Endpoint HTTPS Neon Object Storage *(wajib di production)* |
| `AWS_ACCESS_KEY_ID` | **Secret** | Access key Neon Object Storage dengan scope `storage:read` dan `storage:write` *(wajib di production)* |
| `AWS_SECRET_ACCESS_KEY` | **Secret** | Secret key Neon Object Storage dengan scope `storage:read` dan `storage:write` *(wajib di production)* |
| `AWS_REGION` | Public | `ap-southeast-1` *(wajib di production)* |

### Verifikasi Setelah Live
- `https://<backend>.onrender.com/api/health` → `success: true`
- `https://<backend>.onrender.com/api/db/health` → `database.status: "connected"` (Neon PostgreSQL)
- `https://<backend>.onrender.com/api/ai/health` → `aiEngine.status: "healthy"`

---

## 4. Deploy Service 3: Frontend Next.js (`frontend`) di Render Free

Buat **Web Service** baru di Render:

- **Name:** `nexus-load-frontend` *(contoh)*
- **Root Directory:** `frontend`
- **Runtime:** Node
- **Instance Type:** Free (`$0/month`)
- **Build Command:**
  ```bash
  npm ci && npm run build
  ```
- **Start Command:**
  ```bash
  npm run start
  ```

### Environment Variables (`frontend`)
| Nama Variabel | Sifat | Nilai / Contoh |
| :--- | :--- | :--- |
| `NODE_VERSION` | Public | `20.18.0` *(atau `22.14.0`)* |
| `BACKEND_PROXY_URL` | Server-only | `https://<backend>.onrender.com` *(tanpa `/` di akhir; **wajib sudah terpasang sebelum `npm run build`**)* |

> **Penting:** Jangan menyetel `NEXT_PUBLIC_BACKEND_URL` di Render Production agar browser selalu menggunakan path relatif `/api/...` melalui Next.js rewrites (`BACKEND_PROXY_URL`). Jika `FRONTEND_URL` di service Backend sebelumnya memakai placeholder, perbarui menjadi URL final Frontend Render sekarang lalu simpan agar CORS cocok.

---

## 5. File Upload — Neon Object Storage (S3-Compatible)

Backend menggunakan arsitektur **dual-mode storage** pada `backend/src/config/storage.js`:
- **Mode Lokal (Development & Automated Tests):** Bila tidak ada variabel S3 yang disetel dan `NODE_ENV !== "production"`, file disimpan pada `backend/uploads/` (`UPLOAD_STORAGE_DIR`).
- **Mode S3 Production (`NODE_ENV=production`):** Wajib menyetel `S3_BUCKET_NAME`, `AWS_ENDPOINT_URL_S3`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, dan `AWS_REGION` dengan `forcePathStyle: true`. Backend langsung menolak start/request upload-read apabila konfigurasi S3 tidak lengkap atau hanya disetel sebagian (*fail-closed*, tanpa fallback ke disk sementara Render).
- **Private Bucket & Authenticated Streaming:** Bucket `nexus-load-uploads` tetap **private**. Preview dan unduhan dokumen perusahaan maupun foto laporan pengemudi tetap melewati endpoint Express terotorisasi (`GET /api/company/documents/:id/file`, `/api/admin/documents/:id/file`, `/api/trips/:tripId/reports/:reportId/photo`, `/api/driver/trips/:tripId/reports/:reportId/photo`) yang mengalirkan stream dari S3 tanpa mengubah UI maupun kontrak frontend.

### Utilitas Migrasi Satu Kali untuk File Upload Lama

Sebelum presentasi menggunakan database Neon yang sudah di-restore, jalankan skrip migrasi dari folder `backend/` untuk memindahkan berkas lokal di `backend/uploads/` yang berelasi dengan record database ke bucket `nexus-load-uploads` menggunakan *object key* relatif yang persis sama:

> **Keamanan Kredensial & Scope Neon:** Kredensial Neon Object Storage yang dipakai backend maupun migrasi harus memiliki scope **`storage:read`** dan **`storage:write`** (untuk `PutObject`, `HeadObject`, `GetObject` read-back verification / streaming, dan `DeleteObject`). Jangan menaruh secret di `.env` yang ter-commit, di source code, maupun menempelkannya ke prompt/chat.

1. **Dry-run terhadap Neon (default, aman, membaca record DB Neon sambil mengecek berkas lokal di `backend/uploads/` tanpa menyentuh S3):**
   ```bash
   cd backend
   read -r -s -p "Neon DATABASE_URL: " DATABASE_URL && echo
   export DATABASE_URL
   node scripts/migrate-local-uploads-to-s3.js
   unset DATABASE_URL
   ```
   - Variabel `DATABASE_URL` dari shell otomatis mengalahkan `DB_HOST`, `DB_USER`, dan `DB_NAME` di `backend/.env` (`dotenv` dipanggil dengan `override: false`).
   - Output `database_target` hanya mencetak `host`, `database`, `scope` (`remote`/`local`), dan status SSL secara tersamar (tanpa username/password).

2. **Eksekusi migrasi (`--execute`):**
   ```bash
   cd backend
   read -r -s -p "Neon DATABASE_URL: " DATABASE_URL && echo
   read -r -s -p "AWS_ACCESS_KEY_ID: " AWS_ACCESS_KEY_ID && echo
   read -r -s -p "AWS_SECRET_ACCESS_KEY: " AWS_SECRET_ACCESS_KEY && echo
   DATABASE_URL="$DATABASE_URL" \
   S3_BUCKET_NAME="nexus-load-uploads" \
   AWS_ENDPOINT_URL_S3="<NEON_S3_ENDPOINT>" \
   AWS_ACCESS_KEY_ID="$AWS_ACCESS_KEY_ID" \
   AWS_SECRET_ACCESS_KEY="$AWS_SECRET_ACCESS_KEY" \
   AWS_REGION="ap-southeast-1" \
   node scripts/migrate-local-uploads-to-s3.js --execute
   unset DATABASE_URL AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY
   ```
   - Guard target database menolak `--execute` apabila target masih berupa database lokal (`localhost`/`127.0.0.1`) atau tidak lengkap/tidak jelas, dan menampilkan `database_target` tersamar sebelum mulai mengunggah.
   - Skrip tidak menyentuh file yatim (*orphan*), tidak mengubah tabel database, dan tidak menghapus file lokal.
   - Untuk objek yang sudah ada di bucket (dan `--overwrite` tidak disetel), isi objek diunduh lewat `GetObject` lalu dibandingkan `ContentLength` dan SHA-256 aktualnya terhadap file lokal sebelum dilewati (`SKIPPED_EXISTING_VERIFIED`); jika berbeda, ditandai `CONFLICT_EXISTING_MISMATCH` tanpa menimpa otomatis.
   - Setiap unggahan baru (`PutObject`) langsung diunduh kembali dengan `GetObject` untuk memverifikasi kecocokan `ContentLength` dan SHA-256 body aktual terhadap file sumber (tanpa mengandalkan `ETag` atau metadata).

---

## 6. Urutan Checklist Cepat Sebelum Evaluasi

1. Jalankan schema `001_initial_schema.sql` dan buat Super Admin di Neon (atau restore backup lokal).
2. Jalankan migrasi upload lokal ke Neon Object Storage (`--execute` setelah `--dry-run`).
3. Deploy AI Engine → uji `/api/health` dan pastikan V3B `loaded: true`.
4. Deploy Backend dengan variabel Neon DB + Neon Object Storage → uji `/api/db/health` dan `/api/ai/health`.
5. Deploy Frontend dengan `BACKEND_PROXY_URL` terpasang sebelum build → samakan `FRONTEND_URL` pada Backend.
6. Buka `/system-status` secara manual di URL Frontend, uji Login → `/dashboard` → Reload → preview dokumen/foto & `/dashboard/backhaul` scan (V3B) → Logout.
