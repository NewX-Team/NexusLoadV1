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

---

# Nexus Opportunity Engine — Model Artifacts V2

Artefak model V2 disimpan berdampingan dengan V1 tanpa menimpa file V1:

- `opportunity_model_v2.joblib` — Pipeline pemenang seleksi Validation V2 (`HistGradientBoostingClassifier`, `max_depth=4`, `learning_rate=0.05`, `min_samples_leaf=40`, `max_iter=300`).
- `logistic_regression_v2.joblib` — Pipeline terbaik `LogisticRegression` V2 (termasuk opsi `SplineTransformer` non-linear).
- `random_forest_v2.joblib` — Pipeline terbaik `RandomForestClassifier` V2.
- `hist_gradient_boosting_v2.joblib` — Pipeline terbaik `HistGradientBoostingClassifier` V2.
- `model_metadata_v2.json` — Metadata model V2 (`model_version: "2.0.0"`, `dataset_version: "2.0.0"`), `feature_observed_ranges`, `categorical_observed_values` (untuk deteksi OOD dinamis berbasis metadata), `test_summary`, dan `slice_test_summary`.
- `training_metrics_v2.json` — Hasil sweep Validation, evaluasi Dummy/LR/RF/HGB pada Test, serta evaluasi 4+ irisan operasional (`ultra_low_fill`, `long_haul_20h`, `near_full`, `long_turnaround_14h`, `special_heavy`).
- `feature_importance_v2.json` — *Permutation Importance* berbasis PR-AUC pada Validation untuk masing-masing keluarga model serta *Gini Importance* RF.

Menjalankan ulang training V2:

```bash
.venv/bin/python3 scripts/train_opportunity_model_v2.py
```

---

# Nexus Opportunity Engine — Model Artifacts V3A

Artefak model V3A (`model_version: "3.0.0"`) disimpan berdampingan dengan V1 dan V2 tanpa mengubah default V1 di Express maupun FastAPI:

- `opportunity_model_v3.joblib` — Pipeline terpilih (`LogisticRegression` dengan `SplineTransformer` + `DerivedOpportunityFeaturesV3` + `CalibratedClassifierCV(method="sigmoid")`, `C = 0.1`).
- `logistic_regression_v3.joblib`, `random_forest_v3.joblib`, `hist_gradient_boosting_v3.joblib` — Artefak hasil refit masing-masing keluarga model V3A.
- `model_metadata_v3.json` — Metadata versi (`3.0.0`), 8 fitur input eksternal + 4 fitur turunan di dalam pipeline, metode kalibrasi, `feature_observed_ranges`, `test_summary`, dan `slice_test_summary`.
- `training_metrics_v3.json` — Hasil seleksi 5-fold `StratifiedGroupKFold`, perbandingan kalibrasi (*none / sigmoid / isotonic*) pada Validation, evaluasi Test (`ECE`, `calibration_bins`, `Brier`, `PR-AUC`, `ROC-AUC`, `NDCG@3`), 7 irisan operasional, dan *counterfactual sanity checks*.
- `feature_importance_v3.json` — *Permutation Importance* pada Validation terhadap 8 fitur input asli.

Menjalankan ulang training V3A:

```bash
.venv/bin/python3 scripts/train_opportunity_model_v3.py
```
