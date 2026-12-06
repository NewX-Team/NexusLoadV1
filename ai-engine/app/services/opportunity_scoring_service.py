import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import joblib
import numpy as np
import pandas as pd
from sklearn.pipeline import Pipeline

from app.schemas.opportunity import (
    ELIGIBLE_INSPECTION_CATEGORIES,
    OpportunityCandidateInput,
    ScoredCandidate,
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


class OpportunityScoringService:
    """Service responsible for loading model artifacts once and performing batch scoring."""

    def __init__(self, models_dir: Optional[Path] = None) -> None:
        default_models_dir = Path(__file__).resolve().parent.parent.parent / "models"
        self._models_dir: Path = models_dir or default_models_dir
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

        metadata_path = self._models_dir / "model_metadata_v1.json"
        if not metadata_path.is_file():
            self._load_error = "Model metadata file not found"
            raise ModelNotLoadedError(self._load_error)

        try:
            with metadata_path.open("r", encoding="utf-8") as f:
                metadata = json.load(f)
        except Exception as exc:
            self._load_error = f"Failed to parse model metadata: {type(exc).__name__}"
            raise ModelNotLoadedError(self._load_error) from exc

        feature_columns = metadata.get("feature_columns")
        primary_filename = metadata.get("artifacts", {}).get("primary_model")
        if not isinstance(feature_columns, list) or not feature_columns:
            self._load_error = "Model metadata is missing valid feature_columns"
            raise ModelNotLoadedError(self._load_error)
        if not isinstance(primary_filename, str) or not primary_filename.strip():
            self._load_error = "Model metadata is missing artifacts.primary_model"
            raise ModelNotLoadedError(self._load_error)

        model_path = self._models_dir / primary_filename
        if not model_path.is_file():
            self._load_error = "Trained model artifact file not found"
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

        self._metadata = metadata
        self._pipeline = loaded_obj
        self._load_error = None

    def get_model_info(self) -> Dict[str, Any]:
        if not self.is_loaded or self._metadata is None or self._pipeline is None:
            raise ModelNotLoadedError(self._load_error or "Model artifact is not loaded")

        clf = self._pipeline.named_steps.get("classifier")
        model_type = clf.__class__.__name__ if clf is not None else str(
            self._metadata.get("recommended_model_type", "RandomForestClassifier")
        )

        test_summary = self._metadata.get("test_summary", {}).get(
            "recommended_default_threshold", {}
        )

        return {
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
            "hyperparameters": dict(
                self._metadata.get("selected_hyperparameters", {}).get("recommended", {})
            ),
            "training_metrics": {
                "splits": self._metadata.get("splits", {}),
                "default_threshold": self._metadata.get("thresholds", {}).get("default", 0.5),
                "test_default_threshold": {
                    k: v
                    for k, v in test_summary.items()
                    if k
                    in (
                        "roc_auc",
                        "pr_auc",
                        "accuracy",
                        "balanced_accuracy",
                        "precision",
                        "recall",
                        "f1_score",
                        "log_loss",
                        "brier_score",
                        "ranking",
                    )
                },
            },
            "disclaimer": (
                "Model V1 dilatih pada dataset sintetis untuk eksperimen awal. "
                "Skor output adalah opportunity_suitability_score (bukan probabilitas transaksi nyata)."
            ),
        }

    def _collect_candidate_warnings(
        self, candidate: OpportunityCandidateInput
    ) -> List[str]:
        warnings: List[str] = []
        if candidate.vehicle_inspection_status not in ELIGIBLE_INSPECTION_CATEGORIES:
            warnings.append(
                f"Unknown vehicle_inspection_status '{candidate.vehicle_inspection_status}'; "
                "handled via OneHotEncoder(handle_unknown='ignore')."
            )

        for field_name, (low, high) in TRAINING_OBSERVED_RANGES.items():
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

        probabilities = self._pipeline.predict_proba(df_features)[:, 1]
        probabilities = np.clip(probabilities, 0.0, 1.0)

        scored: List[ScoredCandidate] = []
        request_warnings: List[str] = []

        for candidate, raw_prob in zip(candidates, probabilities):
            cand_warnings = self._collect_candidate_warnings(candidate)
            if cand_warnings:
                request_warnings.extend(
                    f"[{candidate.candidate_id}] {msg}" for msg in cand_warnings
                )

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

        clf = self._pipeline.named_steps.get("classifier")
        model_type = clf.__class__.__name__ if clf is not None else "RandomForestClassifier"

        return {
            "model_version": self._metadata.get("model_version", "1.0.0"),
            "model_type": model_type,
            "dataset_type": "synthetic",
            "scoring_semantics": self._metadata.get(
                "output_score_name", "opportunity_suitability_score"
            ),
            "warnings": request_warnings,
            "candidates": scored,
        }


scoring_service = OpportunityScoringService()
