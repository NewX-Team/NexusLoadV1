import hashlib
import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import joblib
import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.compose import ColumnTransformer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, SplineTransformer, StandardScaler

from app.schemas.opportunity import (
    ELIGIBLE_INSPECTION_CATEGORIES,
    OperationalRiskFlagSchema,
    OpportunityCandidateInput,
    ScoredCandidate,
    ScoredCandidateV3B,
)
from app.services.feature_engineering_v3 import DerivedOpportunityFeaturesV3
from app.services.feature_engineering_v3b import (
    FEATURE_ENGINEERING_VERSION_V3B,
    RAW_INPUT_FEATURES_V3B,
    DerivedOpportunityFeaturesV3B,
)
from app.services.operational_risk_flags_v3b import (
    FLAG_VERSION as V3B_RISK_FLAG_VERSION,
    RiskFlagValidationError,
    evaluate_operational_risk_flags,
)

# Observed simulated training feature bounds for out-of-distribution advisory warnings
TRAINING_OBSERVED_RANGES: Dict[str, Tuple[float, float]] = {
    "weight_utilization_ratio": (0.12, 0.99),
    "volume_utilization_ratio": (0.10, 0.99),
    "turnaround_time_hours": (1.0, 14.0),
    "pickup_to_departure_buffer_hours": (0.5, 6.0),
    "estimated_return_duration_hours": (2.0, 19.0),
    "delivery_deadline_slack_hours": (0.25, 24.0),
}


class ModelNotLoadedError(RuntimeError):
    """Raised when the trained ML model artifact is unavailable or invalid."""


class RiskFlagEvaluationError(RuntimeError):
    """Raised when V3B operational risk flag evaluation fails unexpectedly."""


def compute_file_sha256(file_path: Path) -> str:
    """Compute SHA-256 hex digest of an artifact file."""
    digest = hashlib.sha256()
    with file_path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


class OpportunityScoringService:
    """Service responsible for loading model artifacts once and performing batch scoring."""

    def __init__(
        self,
        models_dir: Optional[Path] = None,
        metadata_filename: str = "model_metadata_v1.json",
        enable_risk_flags: bool = False,
    ) -> None:
        default_models_dir = Path(__file__).resolve().parent.parent.parent / "models"
        self._models_dir: Path = models_dir or default_models_dir
        self._metadata_filename: str = metadata_filename
        self._enable_risk_flags: bool = enable_risk_flags
        self._pipeline: Optional[Pipeline] = None
        self._metadata: Optional[Dict[str, Any]] = None
        self._load_error: Optional[str] = None

    @property
    def is_loaded(self) -> bool:
        return self._pipeline is not None and self._metadata is not None

    @property
    def load_error(self) -> Optional[str]:
        return self._load_error

    def reset(self, models_dir: Optional[Path] = None) -> None:
        if models_dir is not None:
            self._models_dir = models_dir
        self._pipeline = None
        self._metadata = None
        self._load_error = None

    def load_artifacts(self) -> None:
        """Load trained scikit-learn pipeline and metadata once during FastAPI startup."""
        self._pipeline = None
        self._metadata = None
        self._load_error = None

        metadata_path = self._models_dir / self._metadata_filename
        if not metadata_path.is_file():
            self._load_error = f"Model metadata file '{self._metadata_filename}' not found"
            raise ModelNotLoadedError(self._load_error)

        try:
            with metadata_path.open("r", encoding="utf-8") as f:
                metadata = json.load(f)
        except Exception as exc:
            self._load_error = f"Failed to parse model metadata: {type(exc).__name__}"
            raise ModelNotLoadedError(self._load_error) from exc

        feature_columns = metadata.get("feature_columns")
        artifacts_cfg = metadata.get("artifacts", {})
        primary_filename = artifacts_cfg.get("primary_model") or artifacts_cfg.get(
            "recommended_model_file"
        )
        if not isinstance(feature_columns, list) or not feature_columns:
            self._load_error = "Model metadata is missing valid feature_columns"
            raise ModelNotLoadedError(self._load_error)
        if not isinstance(primary_filename, str) or not primary_filename.strip():
            self._load_error = "Model metadata is missing model artifact filename"
            raise ModelNotLoadedError(self._load_error)

        model_path = self._models_dir / primary_filename
        if not model_path.is_file():
            self._load_error = "Trained model artifact file not found"
            raise ModelNotLoadedError(self._load_error)

        is_v3a = self._is_v3a_metadata(metadata)
        is_v3b = self._is_v3b_metadata(metadata)
        expected_sha256 = metadata.get("recommended_model_sha256") or artifacts_cfg.get(
            "recommended_model_sha256"
        )
        if is_v3a or is_v3b:
            if (
                not isinstance(expected_sha256, str)
                or len(expected_sha256.strip()) != 64
                or any(ch not in "0123456789abcdefABCDEF" for ch in expected_sha256.strip())
            ):
                label = "V3B" if is_v3b else "V3A"
                self._load_error = (
                    f"{label} model metadata is missing a valid recommended_model_sha256 checksum"
                )
                raise ModelNotLoadedError(self._load_error)

        if isinstance(expected_sha256, str) and expected_sha256.strip():
            actual_sha256 = compute_file_sha256(model_path)
            if actual_sha256.lower() != expected_sha256.strip().lower():
                self._load_error = (
                    f"Model artifact SHA-256 mismatch for '{primary_filename}' "
                    f"(expected {expected_sha256.strip().lower()}, got {actual_sha256.lower()})"
                )
                raise ModelNotLoadedError(self._load_error)

        try:
            loaded_obj = joblib.load(model_path)
        except Exception as exc:
            self._load_error = f"Failed to load joblib model artifact: {type(exc).__name__}"
            raise ModelNotLoadedError(self._load_error) from exc

        if not isinstance(loaded_obj, Pipeline) or not hasattr(loaded_obj, "predict_proba"):
            self._load_error = "Loaded artifact is not a scikit-learn Pipeline with predict_proba"
            raise ModelNotLoadedError(self._load_error)

        pipeline_features = getattr(loaded_obj, "feature_names_in_", None)
        if pipeline_features is not None and list(pipeline_features) != list(feature_columns):
            self._load_error = "Model pipeline feature_names_in_ does not match metadata feature_columns"
            raise ModelNotLoadedError(self._load_error)

        if is_v3b:
            v3b_struct_error = self._validate_v3b_pipeline_structure(
                loaded_obj, metadata, feature_columns
            )
            if v3b_struct_error is not None:
                self._load_error = v3b_struct_error
                raise ModelNotLoadedError(self._load_error)
        elif is_v3a:
            v3_struct_error = self._validate_v3_pipeline_structure(loaded_obj, feature_columns)
            if v3_struct_error is not None:
                self._load_error = v3_struct_error
                raise ModelNotLoadedError(self._load_error)

        self._metadata = metadata
        self._pipeline = loaded_obj
        self._load_error = None

    def _is_v3a_metadata(self, metadata: Dict[str, Any]) -> bool:
        ver = str(metadata.get("model_version", ""))
        return self._metadata_filename == "model_metadata_v3.json" or ver.startswith("3.0")

    def _is_v3b_metadata(self, metadata: Dict[str, Any]) -> bool:
        ver = str(metadata.get("model_version", ""))
        return self._metadata_filename == "model_metadata_v3b.json" or ver.startswith("3.1")

    def _validate_v3_pipeline_structure(
        self, loaded_obj: Pipeline, feature_columns: List[str]
    ) -> Optional[str]:
        if len(feature_columns) != 8:
            return f"V3A requires exactly 8 external feature_columns, got {len(feature_columns)}"

        pipeline_features = getattr(loaded_obj, "feature_names_in_", None)
        if pipeline_features is None or list(pipeline_features) != list(feature_columns):
            return "V3A pipeline feature_names_in_ missing or does not match 8 expected features"

        feature_eng = loaded_obj.named_steps.get("feature_eng")
        if not isinstance(feature_eng, DerivedOpportunityFeaturesV3):
            return "V3A pipeline missing DerivedOpportunityFeaturesV3 step 'feature_eng'"

        classifier = loaded_obj.named_steps.get("classifier")
        if not isinstance(classifier, CalibratedClassifierCV):
            return "V3A pipeline classifier must be CalibratedClassifierCV"

        if getattr(classifier, "method", None) != "sigmoid":
            return (
                f"V3A CalibratedClassifierCV method must be 'sigmoid', "
                f"got '{getattr(classifier, 'method', None)}'"
            )

        cal_folds = getattr(classifier, "calibrated_classifiers_", None)
        if not cal_folds:
            return "V3A CalibratedClassifierCV has no fitted calibrated_classifiers_"

        for idx, cal_clf in enumerate(cal_folds):
            fold_pipe = getattr(cal_clf, "estimator", None)
            if not isinstance(fold_pipe, Pipeline):
                return f"V3A calibration fold {idx} estimator is not a Pipeline"

            preprocessor = fold_pipe.named_steps.get("preprocessor")
            estimator = fold_pipe.named_steps.get("estimator")
            if not isinstance(preprocessor, ColumnTransformer):
                return f"V3A calibration fold {idx} missing ColumnTransformer 'preprocessor'"
            if not isinstance(estimator, LogisticRegression):
                return (
                    f"V3A calibration fold {idx} estimator must be LogisticRegression, "
                    f"got {type(estimator).__name__}"
                )

            num_trans = preprocessor.named_transformers_.get("num")
            cat_trans = preprocessor.named_transformers_.get("cat")
            if not isinstance(num_trans, Pipeline) or not any(
                isinstance(step, SplineTransformer) for _, step in num_trans.steps
            ):
                return f"V3A calibration fold {idx} numeric pipeline missing SplineTransformer"
            if not isinstance(cat_trans, Pipeline) or not any(
                isinstance(step, OneHotEncoder) for _, step in cat_trans.steps
            ):
                return f"V3A calibration fold {idx} categorical pipeline missing OneHotEncoder"

        return None

    def _validate_v3b_pipeline_structure(
        self,
        loaded_obj: Pipeline,
        metadata: Dict[str, Any],
        feature_columns: List[str],
    ) -> Optional[str]:
        if metadata.get("model_version") != "3.1.0":
            return (
                f"V3B metadata model_version must be '3.1.0', "
                f"got '{metadata.get('model_version')}'"
            )
        if metadata.get("dataset_version") != "3.1.0":
            return (
                f"V3B metadata dataset_version must be '3.1.0', "
                f"got '{metadata.get('dataset_version')}'"
            )
        if metadata.get("target_semantics") != "simulated_operational_suitability":
            return (
                "V3B metadata target_semantics must be 'simulated_operational_suitability', "
                f"got '{metadata.get('target_semantics')}'"
            )
        if list(feature_columns) != list(RAW_INPUT_FEATURES_V3B):
            return "V3B feature_columns must match the exact 8 raw input features"

        pipeline_features = getattr(loaded_obj, "feature_names_in_", None)
        if pipeline_features is None or list(pipeline_features) != list(feature_columns):
            return "V3B pipeline feature_names_in_ missing or does not match 8 expected features"

        feature_eng = loaded_obj.named_steps.get("feature_eng")
        if not isinstance(feature_eng, DerivedOpportunityFeaturesV3B):
            return "V3B pipeline missing DerivedOpportunityFeaturesV3B step 'feature_eng'"

        classifier = loaded_obj.named_steps.get("classifier")
        if not isinstance(classifier, CalibratedClassifierCV):
            return "V3B pipeline classifier must be CalibratedClassifierCV"
        if getattr(classifier, "method", None) != "sigmoid":
            return (
                f"V3B CalibratedClassifierCV method must be 'sigmoid', "
                f"got '{getattr(classifier, 'method', None)}'"
            )

        cal_folds = getattr(classifier, "calibrated_classifiers_", None)
        if not cal_folds:
            return "V3B CalibratedClassifierCV has no fitted calibrated_classifiers_"

        for idx, cal_clf in enumerate(cal_folds):
            fold_pipe = getattr(cal_clf, "estimator", None)
            if not isinstance(fold_pipe, Pipeline):
                return f"V3B calibration fold {idx} estimator is not a Pipeline"

            preprocessor = fold_pipe.named_steps.get("preprocessor")
            estimator = fold_pipe.named_steps.get("estimator")
            if not isinstance(preprocessor, ColumnTransformer):
                return f"V3B calibration fold {idx} missing ColumnTransformer 'preprocessor'"
            if not isinstance(estimator, LogisticRegression):
                return (
                    f"V3B calibration fold {idx} estimator must be LogisticRegression, "
                    f"got {type(estimator).__name__}"
                )

            q_trans = preprocessor.named_transformers_.get("num_qspline")
            u_trans = preprocessor.named_transformers_.get("num_uspline_buf")
            d_trans = preprocessor.named_transformers_.get("num_direct")
            cat_trans = preprocessor.named_transformers_.get("cat")

            if not isinstance(q_trans, Pipeline) or not any(
                isinstance(step, SplineTransformer)
                and getattr(step, "knots", None) == "quantile"
                and getattr(step, "extrapolation", None) == "constant"
                for _, step in q_trans.steps
            ):
                return (
                    f"V3B calibration fold {idx} 'num_qspline' pipeline missing "
                    "SplineTransformer(knots='quantile', extrapolation='constant')"
                )
            if not isinstance(u_trans, Pipeline) or not any(
                isinstance(step, SplineTransformer)
                and getattr(step, "knots", None) == "uniform"
                and getattr(step, "extrapolation", None) == "constant"
                for _, step in u_trans.steps
            ):
                return (
                    f"V3B calibration fold {idx} 'num_uspline_buf' pipeline missing "
                    "SplineTransformer(knots='uniform', extrapolation='constant')"
                )
            if not isinstance(d_trans, Pipeline) or not any(
                isinstance(step, StandardScaler) for _, step in d_trans.steps
            ):
                return f"V3B calibration fold {idx} 'num_direct' pipeline missing StandardScaler"
            if not isinstance(cat_trans, Pipeline) or not any(
                isinstance(step, OneHotEncoder) for _, step in cat_trans.steps
            ):
                return f"V3B calibration fold {idx} 'cat' pipeline missing OneHotEncoder"

        return None

    def _resolve_model_type_label(self) -> str:
        clf = self._pipeline.named_steps.get("classifier") if self._pipeline is not None else None
        if clf is not None and clf.__class__.__name__ not in ("Pipeline", "CalibratedClassifierCV"):
            return clf.__class__.__name__
        if isinstance(self._metadata, dict) and self._metadata.get("recommended_model_type"):
            return str(self._metadata["recommended_model_type"])
        return "RandomForestClassifier"

    def get_model_info(self) -> Dict[str, Any]:
        if not self.is_loaded or self._metadata is None or self._pipeline is None:
            raise ModelNotLoadedError(self._load_error or "Model artifact is not loaded")

        model_type = self._resolve_model_type_label()

        raw_hyper = self._metadata.get("selected_hyperparameters", {})
        hyperparameters = (
            dict(raw_hyper["recommended"])
            if isinstance(raw_hyper.get("recommended"), dict)
            else dict(raw_hyper)
        )

        thresholds_cfg = self._metadata.get("thresholds", {})
        default_threshold = thresholds_cfg.get(
            "default", thresholds_cfg.get("default_operational_threshold", 0.5)
        )

        raw_test_summary = self._metadata.get("test_summary", {})
        if isinstance(raw_test_summary.get("recommended_default_threshold"), dict):
            test_summary = raw_test_summary["recommended_default_threshold"]
        else:
            test_summary = raw_test_summary

        metric_keys = (
            "roc_auc",
            "pr_auc",
            "accuracy",
            "balanced_accuracy",
            "precision",
            "recall",
            "f1_score",
            "f1_score_at_0_5",
            "precision_at_3_relevant_groups",
            "ndcg_at_3",
            "log_loss",
            "brier_score",
            "ece",
            "mce",
            "ranking",
        )
        training_metrics: Dict[str, Any] = {
            "splits": self._metadata.get("splits", {}),
            "default_threshold": default_threshold,
            "test_default_threshold": {
                k: v for k, v in test_summary.items() if k in metric_keys
            },
        }
        if isinstance(self._metadata.get("slice_test_summary"), dict):
            training_metrics["slice_test_summary"] = self._metadata["slice_test_summary"]
        if isinstance(self._metadata.get("feature_observed_ranges"), dict):
            training_metrics["feature_observed_ranges"] = self._metadata["feature_observed_ranges"]
        if self._metadata.get("calibration_method") is not None:
            training_metrics["calibration_method"] = self._metadata["calibration_method"]
        if isinstance(self._metadata.get("derived_features_inside_pipeline"), list):
            training_metrics["derived_features_inside_pipeline"] = self._metadata[
                "derived_features_inside_pipeline"
            ]
        if isinstance(self._metadata.get("preprocessing_summary"), dict):
            training_metrics["preprocessing_summary"] = self._metadata["preprocessing_summary"]

        if isinstance(self._metadata.get("feature_engineering_version"), str):
            training_metrics["feature_engineering_version"] = self._metadata[
                "feature_engineering_version"
            ]

        disclaimer = self._metadata.get("score_disclaimer") or (
            "Model dilatih pada dataset sintetis untuk eksperimen backhaul. "
            "Skor output adalah opportunity_suitability_score (bukan probabilitas transaksi nyata)."
        )

        info: Dict[str, Any] = {
            "model_name": self._metadata.get("model_name", "Nexus Opportunity Engine"),
            "model_version": self._metadata.get("model_version", "1.0.0"),
            "model_type": model_type,
            "dataset_version": self._metadata.get("dataset_version", "1.0.0"),
            "dataset_type": "synthetic",
            "target_name": self._metadata.get("target_column", "opportunity_suitability"),
            "scoring_semantics": self._metadata.get(
                "output_score_name", "opportunity_suitability_score"
            ),
            "feature_columns": list(self._metadata["feature_columns"]),
            "hyperparameters": hyperparameters,
            "training_metrics": training_metrics,
            "disclaimer": disclaimer,
        }
        if self._enable_risk_flags:
            info["target_semantics"] = self._metadata.get(
                "target_semantics", "simulated_operational_suitability"
            )
            info["risk_flag_version"] = V3B_RISK_FLAG_VERSION
        return info

    def _get_observed_ranges(self) -> Dict[str, Tuple[float, float]]:
        meta_ranges = (
            self._metadata.get("feature_observed_ranges")
            if isinstance(self._metadata, dict)
            else None
        )
        if isinstance(meta_ranges, dict) and meta_ranges:
            parsed: Dict[str, Tuple[float, float]] = {}
            for field_name, bounds in meta_ranges.items():
                if isinstance(bounds, dict) and "min" in bounds and "max" in bounds:
                    parsed[field_name] = (float(bounds["min"]), float(bounds["max"]))
                elif isinstance(bounds, (list, tuple)) and len(bounds) == 2:
                    parsed[field_name] = (float(bounds[0]), float(bounds[1]))
            if parsed:
                return parsed
        return TRAINING_OBSERVED_RANGES

    def _get_known_inspection_categories(self) -> Tuple[str, ...]:
        cat_map = (
            self._metadata.get("categorical_observed_values")
            if isinstance(self._metadata, dict)
            else None
        )
        if isinstance(cat_map, dict):
            cats = cat_map.get("vehicle_inspection_status")
            if isinstance(cats, (list, tuple)) and cats:
                return tuple(str(x) for x in cats)
        return ELIGIBLE_INSPECTION_CATEGORIES

    def _collect_candidate_warnings(
        self, candidate: OpportunityCandidateInput
    ) -> List[str]:
        warnings: List[str] = []
        known_categories = self._get_known_inspection_categories()
        if candidate.vehicle_inspection_status not in known_categories:
            warnings.append(
                f"Unknown vehicle_inspection_status '{candidate.vehicle_inspection_status}'; "
                "handled via OneHotEncoder(handle_unknown='ignore')."
            )

        for field_name, (low, high) in self._get_observed_ranges().items():
            val = float(getattr(candidate, field_name))
            if val < low or val > high:
                warnings.append(
                    f"Feature '{field_name}' ({val}) is outside simulated training range "
                    f"[{low}, {high}]; model is extrapolating outside synthetic distribution."
                )

        return warnings

    def score_candidates(
        self, candidates: List[OpportunityCandidateInput]
    ) -> Dict[str, Any]:
        if not self.is_loaded or self._pipeline is None or self._metadata is None:
            raise ModelNotLoadedError(self._load_error or "Model artifact is not loaded")

        feature_columns: List[str] = list(self._metadata["feature_columns"])
        rows = [
            {col: getattr(candidate, col) for col in feature_columns}
            for candidate in candidates
        ]
        df_features = pd.DataFrame(rows, columns=feature_columns)

        # Evaluate deterministic risk flags independently from the same 8 raw features (V3B only).
        # Fail closed: validation errors propagate as RiskFlagValidationError (HTTP 422),
        # and unexpected runtime errors raise RiskFlagEvaluationError (HTTP 500).
        risk_flag_results: Optional[List[Dict[str, Any]]] = None
        if self._enable_risk_flags:
            risk_flag_results = []
            for raw_row in rows:
                try:
                    flag_res = evaluate_operational_risk_flags(raw_row)
                except RiskFlagValidationError:
                    raise
                except Exception as exc:
                    raise RiskFlagEvaluationError(
                        f"Unexpected failure evaluating V3B operational risk flags: {type(exc).__name__}"
                    ) from exc
                risk_flag_results.append(flag_res)

        probabilities = self._pipeline.predict_proba(df_features)[:, 1]
        probabilities = np.clip(probabilities, 0.0, 1.0)

        scored: List[Any] = []
        request_warnings: List[str] = []

        for idx, (candidate, raw_prob) in enumerate(zip(candidates, probabilities)):
            cand_warnings = self._collect_candidate_warnings(candidate)
            if cand_warnings:
                request_warnings.extend(
                    f"[{candidate.candidate_id}] {msg}" for msg in cand_warnings
                )

            if self._enable_risk_flags and risk_flag_results is not None:
                flag_res = risk_flag_results[idx]
                scored.append(
                    ScoredCandidateV3B(
                        candidate_id=candidate.candidate_id,
                        opportunity_suitability_score=round(float(raw_prob), 6),
                        rank=1,
                        warnings=cand_warnings,
                        risk_flags=[OperationalRiskFlagSchema(**f) for f in flag_res["flags"]],
                        risk_flag_count=int(flag_res["flag_count"]),
                    )
                )
            else:
                scored.append(
                    ScoredCandidate(
                        candidate_id=candidate.candidate_id,
                        opportunity_suitability_score=round(float(raw_prob), 6),
                        rank=1,
                        warnings=cand_warnings,
                    )
                )

        # Sort descending by score; tie-break deterministically by candidate_id
        scored.sort(
            key=lambda item: (-item.opportunity_suitability_score, item.candidate_id)
        )
        for idx, item in enumerate(scored, start=1):
            item.rank = idx

        model_type = self._resolve_model_type_label()

        response: Dict[str, Any] = {
            "model_version": self._metadata.get("model_version", "1.0.0"),
            "model_type": model_type,
            "dataset_type": "synthetic",
            "scoring_semantics": self._metadata.get(
                "output_score_name", "opportunity_suitability_score"
            ),
            "warnings": request_warnings,
            "candidates": scored,
        }
        if self._enable_risk_flags:
            response["target_semantics"] = self._metadata.get(
                "target_semantics", "simulated_operational_suitability"
            )
            response["risk_flag_version"] = V3B_RISK_FLAG_VERSION
        return response


scoring_service = OpportunityScoringService(metadata_filename="model_metadata_v1.json")
scoring_service_v2 = OpportunityScoringService(metadata_filename="model_metadata_v2.json")
scoring_service_v3 = OpportunityScoringService(metadata_filename="model_metadata_v3.json")
scoring_service_v3b = OpportunityScoringService(
    metadata_filename="model_metadata_v3b.json",
    enable_risk_flags=True,
)
