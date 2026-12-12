# Nexus Load Backend (Express.js)

Service backend API utama platform logistik B2B **Nexus Load** menggunakan Express.js (ES Modules) dan PostgreSQL.

---

## Konfigurasi AI Engine (`AI_ENGINE_MODEL_VERSION`)

Lihat [`.env.example`](./.env.example) untuk daftar variabel lingkungan lengkap:

- `AI_ENGINE_URL` — Base URL layanan Python FastAPI AI Engine (default `http://127.0.0.1:8000`).
- `AI_ENGINE_TIMEOUT_MS` — Timeout permintaan HTTP ke AI Engine dalam milidetik (default `5000`).
- `AI_ENGINE_MODEL_VERSION` — Pemilihan versi **Nexus Opportunity Engine** yang digunakan oleh `scoreBackhaulOpportunities`:
  - `v1` *(default bila tidak disetel atau kosong)* → mengirim request ke `POST /api/opportunities/score` (`RandomForestClassifier`, model `1.0.0`).
  - `v2` *(opt-in)* → mengirim request ke `POST /api/opportunities/score?version=v2` (`HistGradientBoostingClassifier`, model `2.0.0`).
  - `v3` *(opt-in untuk V3A)* → mengirim request ke `POST /api/opportunities/score?version=v3` (`LogisticRegression (sigmoid_calibrated)`, model `3.0.0`).
  - `v3b` *(opt-in untuk V3B)* → mengirim request ke `POST /api/opportunities/score?version=v3b` (`LogisticRegression` + quantile splines + interactions + sigmoid calibration, model `3.1.0`) beserta `risk_flags` operasional deterministik (`risk_flag_version: "1.0.0"`).
  - Nilai selain `v1`, `v2`, `v3`, atau `v3b` ditolak secara eksplisit dengan error `AI_ENGINE_INVALID_MODEL_VERSION` tanpa diam-diam memilih model lain.
  - Jika `v2`, `v3`, atau `v3b` gagal/unavailable, backend **tidak** melakukan fallback diam-diam ke versi lain.
  - Untuk pengujian V3B secara opt-in, atur `AI_ENGINE_MODEL_VERSION=v3b` di `.env` lokal Anda tanpa mengubah default repo (`v1`). Catatan semantik: `opportunity_suitability_score` V3B memprediksi `simulated_operational_suitability` (skor kesesuaian operasional sintetis), bukan probabilitas booking nyata maupun profit finansial aktual, dan `risk_flags` bersifat independen terhadap skor ML serta tidak otomatis menolak kandidat yang lolos filter kelayakan Express.

---

## Endpoint Rekomendasi Backhaul (`/api/ai/opportunities/backhaul`)

- `POST /api/ai/opportunities/backhaul/scan` — Memindai pasangan Trip & open Shipment arah balik yang lolos *hard eligibility constraints*, menghitung 8 fitur, melakukan scoring via model aktif (`AI_ENGINE_MODEL_VERSION`), dan menyimpan hasil ke tabel `ai_recommendations` tanpa menimpa baris berstatus `accepted`, `dismissed`, atau `expired`.
- `GET /api/ai/opportunities/backhaul` — Mendukung query opsional `status`, `tripId`, dan `modelVersion` (contoh `?modelVersion=2.0.0`).
  - Apabila terdapat lebih dari satu `model_version` dalam hasil pembacaan tanpa filter `modelVersion`, skor mentah antar-versi **tidak** dibandingkan dalam satu ranking global (`ranking_mode: "separated_by_model_version"`), peringkat `rank` dihitung terpisah per `model_version`, dan hasil juga dikelompokkan pada `recommendations_by_model_version`.
- `PATCH /api/ai/opportunities/backhaul/:id/status` — Mengubah status rekomendasi menjadi `viewed`, `accepted`, atau `dismissed`.

---

## Menjalankan Automated Tests

```bash
cd backend
npm test
```

Untuk menguji V2, V3A, atau V3B secara manual pada server lokal tanpa menyentuh file `.env` utama maupun riwayat rekomendasi produksi:

```bash
# Jalankan AI Engine di terminal terpisah (cd ai-engine && .venv/bin/uvicorn app.main:app --port 8000)
# Uji Express dengan override variabel proses sementara (default tetap v1 jika tidak di-override):
AI_ENGINE_MODEL_VERSION=v2 npm start
# atau untuk V3A (opt-in):
AI_ENGINE_MODEL_VERSION=v3 npm start
# atau untuk V3B (opt-in dengan deterministic risk flags):
AI_ENGINE_MODEL_VERSION=v3b npm start
```
