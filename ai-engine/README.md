# Nexus Load AI Engine

Fondasi service **AI Engine** berbasis **Python** dan **FastAPI** untuk platform **Nexus Load** (*web-based logistics capacity optimization platform*).

Tahap ini menyediakan struktur dasar API, endpoint health check, serta dokumentasi interaktif sebagai fondasi sebelum pengembangan **Nexus Opportunity Engine** (prediksi kapasitas kosong kendaraan dan *backhaul matching*).

---

## Struktur Folder

```text
ai-engine/
├── app/
│   ├── __init__.py
│   ├── main.py              # Entry point FastAPI & konfigurasi router
│   ├── routers/
│   │   ├── __init__.py
│   │   └── health.py        # Router endpoint health check (/api/health)
│   └── services/
│       └── __init__.py      # Tempat logika bisnis & ML service di tahap berikutnya
├── data/
│   └── .gitkeep             # Direktori penyimpanan dataset
├── models/
│   └── .gitkeep             # Direktori penyimpanan model terlatih
├── requirements.txt         # Daftar dependensi Python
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
| `GET` | `/api/health` | Status kesehatan AI Engine |
| `GET` | `/docs` | Dokumentasi API interaktif (Swagger UI) |
| `GET` | `/redoc` | Dokumentasi API alternatif (ReDoc) |

---

## Pengujian Cepat

Menggunakan `curl`:

```bash
curl http://localhost:8000/
curl http://localhost:8000/api/health
```

Atau buka di browser:

- Root info: `http://localhost:8000/`
- Health check: `http://localhost:8000/api/health`
- Swagger Docs: `http://localhost:8000/docs`
