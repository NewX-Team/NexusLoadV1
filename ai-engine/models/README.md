# Nexus Opportunity Engine — Model Artifacts V1

Direktori ini menyimpan artefak model Machine Learning lokal hasil training **Nexus Opportunity Engine V1** (tanpa ketergantungan API AI eksternal).

> **Catatan Metodologi:** Seluruh model V1 dilatih menggunakan dataset sintetis (`opportunity_eligible_v1.csv`) dengan target `opportunity_suitability`. Skor output **`opportunity_suitability_score`** (rentang `0.0–1.0`) merepresentasikan kesesuaian kandidat *backhaul* menurut simulasi V1, **bukan** probabilitas booking diterima di dunia nyata.

---

## Daftar File Artefak

- `opportunity_model_v1.joblib` — Pipeline utama yang direkomendasikan dari evaluasi Validation (`preprocessor` + classifier dalam satu unit).
- `logistic_regression_v1.joblib` — Pipeline baseline `LogisticRegression` (dengan `SimpleImputer`, `StandardScaler`, dan `OneHotEncoder(handle_unknown="ignore")`).
- `random_forest_v1.joblib` — Pipeline `RandomForestClassifier` (dengan `SimpleImputer` dan `OneHotEncoder(handle_unknown="ignore")`).
- `model_metadata_v1.json` — Spesifikasi versi model (`1.0.0`), daftar 8 fitur input final (`feature_columns`), hyperparameter terpilih, threshold default (`0.50`) & threshold F1 optimal berbasis validation, informasi split, serta daftar artefak.
- `training_metrics_v1.json` — Hasil metrik lengkap untuk seluruh kandidat konfigurasi pada **Validation**, evaluasi **DummyClassifier**, serta evaluasi satu kali pada **Test** (`ROC-AUC`, `PR-AUC`, `Accuracy`, `Balanced Accuracy`, `Precision`, `Recall`, `F1`, `Log Loss`, `Brier Score`, `Confusion Matrix`, `Precision@3`, dan `NDCG@3`).
- `feature_importance_v1.json` — Koefisien `LogisticRegression` setelah standarisasi dan *Gini + Permutation Importance* `RandomForestClassifier` pada Validation set.

---

## Cara Menjalankan Ulang Training & Smoke Test

Dari dalam direktori `ai-engine/`:

```bash
.venv/bin/python3 scripts/train_opportunity_model.py
.venv/bin/python3 scripts/smoke_test_model.py
```
