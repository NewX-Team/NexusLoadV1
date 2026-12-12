import math
from typing import Any, Dict, List

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

ELIGIBLE_INSPECTION_CATEGORIES = ("fit", "unknown", "needs_attention")


class OpportunityCandidateInput(BaseModel):
    """Input features for a single eligible backhaul opportunity candidate."""

    model_config = ConfigDict(extra="forbid")

    candidate_id: str = Field(
        ...,
        min_length=1,
        max_length=128,
        description="Identifier kandidat dari Express untuk mencocokkan hasil ranking (bukan fitur model).",
    )
    weight_utilization_ratio: float = Field(
        ...,
        gt=0.0,
        allow_inf_nan=False,
        description="Rasio berat muatan terhadap kapasitas berat maksimum kendaraan (> 0).",
    )
    volume_utilization_ratio: float = Field(
        ...,
        gt=0.0,
        allow_inf_nan=False,
        description="Rasio volume muatan terhadap kapasitas volume maksimum kendaraan (> 0).",
    )
    turnaround_time_hours: float = Field(
        ...,
        ge=0.0,
        allow_inf_nan=False,
        description="Selisih estimasi keberangkatan balik terhadap estimasi kedatangan Trip 1 (jam, >= 0).",
    )
    pickup_to_departure_buffer_hours: float = Field(
        ...,
        ge=0.0,
        allow_inf_nan=False,
        description="Selisih estimasi keberangkatan balik terhadap jadwal pickup shipment (jam, >= 0).",
    )
    estimated_return_duration_hours: float = Field(
        ...,
        gt=0.0,
        allow_inf_nan=False,
        description="Proksi durasi perjalanan balik berdasarkan durasi rencana Trip 1 (jam, > 0).",
    )
    delivery_deadline_slack_hours: float = Field(
        ...,
        ge=0.0,
        allow_inf_nan=False,
        description="Kelonggaran waktu dari estimasi tiba balik ke delivery deadline shipment (jam, >= 0).",
    )
    has_vehicle_preference: int = Field(
        ...,
        description="Indikator biner (0 atau 1) apakah shipment mensyaratkan tipe kendaraan tertentu.",
    )
    vehicle_inspection_status: str = Field(
        ...,
        min_length=1,
        max_length=64,
        description="Status inspeksi kendaraan (nilai eligible V1: fit, unknown, needs_attention).",
    )

    @field_validator("candidate_id", "vehicle_inspection_status", mode="before")
    @classmethod
    def validate_non_empty_strings(cls, value: Any) -> str:
        if not isinstance(value, str):
            raise ValueError("Value must be a string")
        trimmed = value.strip()
        if not trimmed:
            raise ValueError("Value must not be empty or whitespace only")
        return trimmed

    @field_validator("has_vehicle_preference", mode="before")
    @classmethod
    def validate_binary_preference(cls, value: Any) -> int:
        if isinstance(value, bool) or not isinstance(value, int) or value not in (0, 1):
            raise ValueError("has_vehicle_preference must be integer 0 or 1")
        return value

    @field_validator(
        "weight_utilization_ratio",
        "volume_utilization_ratio",
        "turnaround_time_hours",
        "pickup_to_departure_buffer_hours",
        "estimated_return_duration_hours",
        "delivery_deadline_slack_hours",
        mode="after",
    )
    @classmethod
    def validate_finite_numbers(cls, value: float) -> float:
        if not math.isfinite(value):
            raise ValueError("Numeric feature must be a finite number")
        return value


class OpportunityScoreRequest(BaseModel):
    """Request body for scoring 1 to 100 eligible backhaul candidates."""

    model_config = ConfigDict(extra="forbid")

    candidates: List[OpportunityCandidateInput] = Field(
        ...,
        min_length=1,
        max_length=100,
        description="Daftar kandidat backhaul yang sudah lolos validasi eligibility (1-100 kandidat).",
    )

    @model_validator(mode="after")
    def validate_unique_candidate_ids(self) -> "OpportunityScoreRequest":
        seen = set()
        for item in self.candidates:
            if item.candidate_id in seen:
                raise ValueError(
                    f"Duplicate candidate_id '{item.candidate_id}' is not allowed in the same request"
                )
            seen.add(item.candidate_id)
        return self


class ScoredCandidate(BaseModel):
    """Scoring and deterministic rank output for one candidate."""

    candidate_id: str = Field(description="Identifier kandidat sesuai input.")
    opportunity_suitability_score: float = Field(
        ge=0.0,
        le=1.0,
        description="Skor kesesuaian peluang sintetis pada rentang [0, 1] (bukan probabilitas booking nyata).",
    )
    rank: int = Field(ge=1, description="Peringkat kandidat dimulai dari 1 (skor tertinggi).")
    warnings: List[str] = Field(
        default_factory=list,
        description="Peringatan jika ada fitur di luar rentang simulasi atau kategori inspeksi tak dikenal.",
    )


class OpportunityScoreResponse(BaseModel):
    """Response schema for POST /api/opportunities/score."""

    success: bool = True
    model_version: str
    model_type: str
    dataset_type: str = "synthetic"
    scoring_semantics: str = "opportunity_suitability_score"
    warnings: List[str] = Field(default_factory=list)
    candidates: List[ScoredCandidate]


class OpportunityModelInfoResponse(BaseModel):
    """Response schema for GET /api/opportunities/model-info."""

    success: bool = True
    model_name: str
    model_version: str
    model_type: str
    dataset_version: str
    dataset_type: str = "synthetic"
    target_name: str
    scoring_semantics: str
    feature_columns: List[str]
    hyperparameters: Dict[str, Any]
    training_metrics: Dict[str, Any]
    disclaimer: str


class OperationalRiskFlagSchema(BaseModel):
    """Structured deterministic operational risk flag (V3B)."""

    code: str
    severity: str
    title: str
    description: str
    evidence: Dict[str, Any]
    threshold: Dict[str, Any]
    flag_version: str


class ScoredCandidateV3B(ScoredCandidate):
    """V3B candidate score output including score-independent operational risk flags."""

    risk_flags: List[OperationalRiskFlagSchema] = Field(default_factory=list)
    risk_flag_count: int = Field(default=0, ge=0)


class OpportunityScoreResponseV3B(OpportunityScoreResponse):
    """Response schema for V3B opportunity scoring."""

    target_semantics: str = "simulated_operational_suitability"
    risk_flag_version: str = "1.0.0"
    candidates: List[ScoredCandidateV3B]


class OpportunityModelInfoResponseV3B(OpportunityModelInfoResponse):
    """Response schema for V3B model metadata."""

    target_semantics: str = "simulated_operational_suitability"
    risk_flag_version: str = "1.0.0"
