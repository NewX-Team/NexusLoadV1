from typing import Literal, Union

from fastapi import APIRouter, HTTPException, Query, status

from app.schemas.opportunity import (
    OpportunityModelInfoResponse,
    OpportunityModelInfoResponseV3B,
    OpportunityScoreRequest,
    OpportunityScoreResponse,
    OpportunityScoreResponseV3B,
)
from app.services.operational_risk_flags_v3b import RiskFlagValidationError
from app.services.opportunity_scoring_service import (
    ModelNotLoadedError,
    OpportunityScoringService,
    RiskFlagEvaluationError,
    scoring_service,
    scoring_service_v2,
    scoring_service_v3,
    scoring_service_v3b,
)

router = APIRouter(tags=["Opportunities"])


def _resolve_service(version: Literal["v1", "v2", "v3", "v3b"]) -> OpportunityScoringService:
    if version == "v3b":
        return scoring_service_v3b
    if version == "v3":
        return scoring_service_v3
    if version == "v2":
        return scoring_service_v2
    return scoring_service


def _score_with_service(
    service: OpportunityScoringService, payload: OpportunityScoreRequest
) -> Union[OpportunityScoreResponseV3B, OpportunityScoreResponse]:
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
    except RiskFlagValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "code": "RISK_FLAG_INPUT_INVALID",
                "message": str(exc),
            },
        ) from exc
    except RiskFlagEvaluationError as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={
                "code": "RISK_FLAG_EVALUATION_ERROR",
                "message": str(exc),
            },
        ) from exc

    if service is scoring_service_v3b or "risk_flag_version" in result:
        return OpportunityScoreResponseV3B(success=True, **result)
    return OpportunityScoreResponse(success=True, **result)


def _model_info_with_service(
    service: OpportunityScoringService,
) -> Union[OpportunityModelInfoResponseV3B, OpportunityModelInfoResponse]:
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

    if service is scoring_service_v3b or "risk_flag_version" in info:
        return OpportunityModelInfoResponseV3B(success=True, **info)
    return OpportunityModelInfoResponse(success=True, **info)


@router.post(
    "/score",
    response_model=Union[OpportunityScoreResponseV3B, OpportunityScoreResponse],
    summary="Score & Rank Eligible Backhaul Candidates",
    description=(
        "Menilai dan mengurutkan kandidat backhaul yang sudah lolos aturan eligibility "
        "menggunakan model lokal Nexus Opportunity Engine (default 'v1', opsional ?version=v2|v3|v3b). "
        "Mengembalikan opportunity_suitability_score pada rentang [0, 1] "
        "(skor kesesuaian simulasi, bukan probabilitas booking nyata)."
    ),
)
def score_opportunities(
    payload: OpportunityScoreRequest,
    version: Literal["v1", "v2", "v3", "v3b"] = Query(
        default="v1",
        description="Versi model Nexus Opportunity Engine yang digunakan ('v1' default, 'v2', 'v3', atau 'v3b').",
    ),
) -> Union[OpportunityScoreResponseV3B, OpportunityScoreResponse]:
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


@router.post(
    "/v3b/score",
    response_model=OpportunityScoreResponseV3B,
    summary="Score & Rank Eligible Backhaul Candidates (V3B)",
    description=(
        "Endpoint khusus Nexus Opportunity Engine V3B (model 3.1.0 terkalibrasi sigmoid + quantile spline "
        "dengan operational risk flags deterministik independen skor). Tetap mempertahankan kontrak 8 fitur."
    ),
)
def score_opportunities_v3b(payload: OpportunityScoreRequest) -> OpportunityScoreResponseV3B:
    return _score_with_service(scoring_service_v3b, payload)


@router.get(
    "/model-info",
    response_model=Union[OpportunityModelInfoResponseV3B, OpportunityModelInfoResponse],
    summary="Opportunity Engine Model Metadata",
    description=(
        "Mengembalikan metadata model yang sedang dimuat (default 'v1', opsional ?version=v2|v3|v3b), "
        "daftar fitur, hyperparameter terpilih, serta metrik evaluasi pada dataset sintetis."
    ),
)
def get_model_info(
    version: Literal["v1", "v2", "v3", "v3b"] = Query(
        default="v1",
        description="Versi model Nexus Opportunity Engine yang diperiksa ('v1' default, 'v2', 'v3', atau 'v3b').",
    ),
) -> Union[OpportunityModelInfoResponseV3B, OpportunityModelInfoResponse]:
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


@router.get(
    "/v3b/model-info",
    response_model=OpportunityModelInfoResponseV3B,
    summary="Opportunity Engine V3B Model Metadata",
    description=(
        "Mengembalikan metadata model V3B (3.1.0), target_semantics simulated_operational_suitability, "
        "versi risk flags, feature_observed_ranges, dan metrik evaluasi pada dataset sintetis V3B."
    ),
)
def get_model_info_v3b() -> OpportunityModelInfoResponseV3B:
    return _model_info_with_service(scoring_service_v3b)
