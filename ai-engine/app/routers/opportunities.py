from typing import Literal

from fastapi import APIRouter, HTTPException, Query, status

from app.schemas.opportunity import (
    OpportunityModelInfoResponse,
    OpportunityScoreRequest,
    OpportunityScoreResponse,
)
from app.services.opportunity_scoring_service import (
    ModelNotLoadedError,
    OpportunityScoringService,
    scoring_service,
    scoring_service_v2,
    scoring_service_v3,
)

router = APIRouter(tags=["Opportunities"])


def _resolve_service(version: Literal["v1", "v2", "v3"]) -> OpportunityScoringService:
    if version == "v3":
        return scoring_service_v3
    if version == "v2":
        return scoring_service_v2
    return scoring_service


def _score_with_service(
    service: OpportunityScoringService, payload: OpportunityScoreRequest
) -> OpportunityScoreResponse:
    try:
        result = service.score_candidates(payload.candidates)
    except ModelNotLoadedError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "MODEL_UNAVAILABLE",
                "message": f"Nexus Opportunity Engine model is unavailable: {exc}",
            },
        ) from exc

    return OpportunityScoreResponse(success=True, **result)


def _model_info_with_service(
    service: OpportunityScoringService,
) -> OpportunityModelInfoResponse:
    try:
        info = service.get_model_info()
    except ModelNotLoadedError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "MODEL_UNAVAILABLE",
                "message": f"Nexus Opportunity Engine model is unavailable: {exc}",
            },
        ) from exc

    return OpportunityModelInfoResponse(success=True, **info)


@router.post(
    "/score",
    response_model=OpportunityScoreResponse,
    summary="Score & Rank Eligible Backhaul Candidates",
    description=(
        "Menilai dan mengurutkan kandidat backhaul yang sudah lolos aturan eligibility "
        "menggunakan model lokal Nexus Opportunity Engine (default 'v1', opsional ?version=v2). "
        "Mengembalikan opportunity_suitability_score pada rentang [0, 1] "
        "(skor kesesuaian simulasi, bukan probabilitas booking nyata)."
    ),
)
def score_opportunities(
    payload: OpportunityScoreRequest,
    version: Literal["v1", "v2", "v3"] = Query(
        default="v1",
        description="Versi model Nexus Opportunity Engine yang digunakan ('v1' default, 'v2', atau 'v3').",
    ),
) -> OpportunityScoreResponse:
    return _score_with_service(_resolve_service(version), payload)


@router.post(
    "/v2/score",
    response_model=OpportunityScoreResponse,
    summary="Score & Rank Eligible Backhaul Candidates (V2)",
    description=(
        "Endpoint khusus Nexus Opportunity Engine V2 (dataset V2 dengan rentang fitur "
        "diperluas & OOD warnings berbasis metadata). Tetap mempertahankan kontrak 8 fitur."
    ),
)
def score_opportunities_v2(payload: OpportunityScoreRequest) -> OpportunityScoreResponse:
    return _score_with_service(scoring_service_v2, payload)


@router.post(
    "/v3/score",
    response_model=OpportunityScoreResponse,
    summary="Score & Rank Eligible Backhaul Candidates (V3A)",
    description=(
        "Endpoint khusus Nexus Opportunity Engine V3A (dataset V3A terkalibrasi dengan fitur turunan "
        "di dalam pipeline & metadata-driven OOD). Tetap mempertahankan kontrak 8 fitur."
    ),
)
def score_opportunities_v3(payload: OpportunityScoreRequest) -> OpportunityScoreResponse:
    return _score_with_service(scoring_service_v3, payload)


@router.get(
    "/model-info",
    response_model=OpportunityModelInfoResponse,
    summary="Opportunity Engine Model Metadata",
    description=(
        "Mengembalikan metadata model yang sedang dimuat (default 'v1', opsional ?version=v2|v3), "
        "daftar fitur, hyperparameter terpilih, serta metrik evaluasi pada dataset sintetis."
    ),
)
def get_model_info(
    version: Literal["v1", "v2", "v3"] = Query(
        default="v1",
        description="Versi model Nexus Opportunity Engine yang diperiksa ('v1' default, 'v2', atau 'v3').",
    ),
) -> OpportunityModelInfoResponse:
    return _model_info_with_service(_resolve_service(version))


@router.get(
    "/v2/model-info",
    response_model=OpportunityModelInfoResponse,
    summary="Opportunity Engine V2 Model Metadata",
    description=(
        "Mengembalikan metadata model V2, termasuk feature_observed_ranges, slice metrics, "
        "hyperparameter terpilih, serta metrik evaluasi pada dataset sintetis V2."
    ),
)
def get_model_info_v2() -> OpportunityModelInfoResponse:
    return _model_info_with_service(scoring_service_v2)


@router.get(
    "/v3/model-info",
    response_model=OpportunityModelInfoResponse,
    summary="Opportunity Engine V3A Model Metadata",
    description=(
        "Mengembalikan metadata model V3A, termasuk fitur turunan, metode kalibrasi, "
        "feature_observed_ranges, slice metrics, dan metrik evaluasi pada dataset sintetis V3A."
    ),
)
def get_model_info_v3() -> OpportunityModelInfoResponse:
    return _model_info_with_service(scoring_service_v3)
