# Nexus Load AI Engine

Fondasi service **AI Engine** berbasis **Python** dan **FastAPI** untuk platform **Nexus Load** (*web-based logistics capacity optimization platform*).

Tahap ini menyediakan struktur dasar API, endpoint health check, serta dokumentasi interaktif sebagai fondasi sebelum pengembangan **Nexus Opportunity Engine** (prediksi kapasitas kosong kendaraan dan *backhaul matching*).

---

## Struktur Folder

```text
ai-engine/
├── app/
│   ├── __init__.py
│   ├── main.py                              # Entry point FastAPI, lifespan & konfigurasi router
│   ├── routers/
│   │   ├── __init__.py
│   │   ├── health.py                        # Router endpoint health check (/api/health)
│   │   └── opportunities.py                 # Router scoring & metadata (/api/opportunities/*)
│   ├── schemas/
│   │   ├── __init__.py
│   │   └── opportunity.py                   # Pydantic v2 request/response schemas
│   └── services/
│       ├── __init__.py
│       └── opportunity_scoring_service.py   # Loader & inference pipeline (.joblib)
├── data/                                    # Generator & dataset sintetis V1
├── models/                                  # Artefak model terlatih (.joblib & metadata JSON)
├── scripts/                                 # Skrip generator, validator, training & smoke test
├── tests/                                   # Automated API tests (TestClient)
├── requirements.txt                         # Daftar dependensi Python
└── README.md
```

---

## Prasyarat

- Python **3.9** atau lebih baru
- `pip` dan `venv`

---

## Instalasi & Menjalankan Server

Semua perintah di bawah ini dijalankan dari dalam direktori `ai-engine/`:

```bash
cd ai-engine
```

### 1. Buat dan Aktifkan Virtual Environment

**macOS / Linux:**

```bash
python3 -m venv .venv
source .venv/bin/activate
```

**Windows (PowerShell):**

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
```

### 2. Install Dependensi

```bash
pip install -r requirements.txt
```

### 3. Jalankan Server (Port Default 8000)

```bash
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Atau jalankan langsung modul `app.main`:

```bash
python -m app.main
```

Server akan berjalan di `http://localhost:8000`.

---

## Endpoint Tersedia

| Method | Endpoint | Deskripsi |
| :--- | :--- | :--- |
| `GET` | `/` | Informasi nama Nexus Load AI Engine dan status server |
| `GET` | `/api/health` | Status kesehatan AI Engine serta status ketersediaan model (`model_loaded`) |
| `POST` | `/api/opportunities/score` | Menilai dan mengurutkan 1–100 kandidat backhaul eligible (default V1; opsional `?version=v2` atau `?version=v3`) |
| `POST` | `/api/opportunities/v2/score` | Menilai dan mengurutkan 1–100 kandidat backhaul menggunakan Nexus Opportunity Engine V2 |
| `POST` | `/api/opportunities/v3/score` | Menilai dan mengurutkan 1–100 kandidat backhaul menggunakan Nexus Opportunity Engine V3A |
| `GET` | `/api/opportunities/model-info` | Metadata model (default V1; opsional `?version=v2` atau `?version=v3`), daftar fitur, dan metrik test |
| `GET` | `/api/opportunities/v2/model-info` | Metadata model V2 beserta `feature_observed_ranges` dan `slice_test_summary` |
| `GET` | `/api/opportunities/v3/model-info` | Metadata model V3A beserta fitur turunan, metode kalibrasi, `feature_observed_ranges`, dan `slice_test_summary` |
| `GET` | `/docs` | Dokumentasi API interaktif (Swagger UI) |
| `GET` | `/redoc` | Dokumentasi API alternatif (ReDoc) |

> **Catatan Dataset Sintetis & Makna Skor:** Model V1 (`opportunity_model_v1.joblib`) dilatih secara lokal menggunakan **dataset sintetis** (`opportunity_eligible_v1.csv`). Nilai output **`opportunity_suitability_score`** (rentang `0.0–1.0`) adalah skor prediksi kesesuaian peluang backhaul simulasi, **bukan** probabilitas transaksi booking nyata.

---

## Contoh Request & Response `POST /api/opportunities/score`

### Request

```json
{
  "candidates": [
    {
      "candidate_id": "candidate-001",
      "weight_utilization_ratio": 0.65,
      "volume_utilization_ratio": 0.60,
      "turnaround_time_hours": 5.0,
      "pickup_to_departure_buffer_hours": 2.0,
      "estimated_return_duration_hours": 8.0,
      "delivery_deadline_slack_hours": 12.0,
      "has_vehicle_preference": 1,
      "vehicle_inspection_status": "fit"
    }
  ]
}
```

### Response

```json
{
  "success": true,
  "model_version": "1.0.0",
  "model_type": "RandomForestClassifier",
  "dataset_type": "synthetic",
  "scoring_semantics": "opportunity_suitability_score",
  "warnings": [],
  "candidates": [
    {
      "candidate_id": "candidate-001",
      "opportunity_suitability_score": 0.843912,
      "rank": 1,
      "warnings": []
    }
  ]
}
```

---

## Menjalankan Automated Tests

Dari dalam direktori `ai-engine/`:

```bash
.venv/bin/python3 -m unittest discover -s tests -v
.venv/bin/python3 scripts/smoke_test_model.py
```

---

## Pengujian Cepat

Menggunakan `curl`:

```bash
curl http://localhost:8000/
curl http://localhost:8000/api/health
curl http://localhost:8000/api/opportunities/model-info
```

Atau buka di browser:

- Root info: `http://localhost:8000/`
- Health check: `http://localhost:8000/api/health`
- Model info: `http://localhost:8000/api/opportunities/model-info`
- Swagger Docs: `http://localhost:8000/docs`
