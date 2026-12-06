from fastapi import APIRouter, HTTPException, status

from app.schemas.opportunity import (
    OpportunityModelInfoResponse,
    OpportunityScoreRequest,
    OpportunityScoreResponse,
)
from app.services.opportunity_scoring_service import (
    ModelNotLoadedError,
    scoring_service,
)

router = APIRouter(tags=["Opportunities"])


@router.post(
    "/score",
    response_model=OpportunityScoreResponse,
    summary="Score & Rank Eligible Backhaul Candidates",
    description=(
        "Menilai dan mengurutkan kandidat backhaul yang sudah lolos aturan eligibility "
        "menggunakan model Random Forest V1 lokal. Mengembalikan opportunity_suitability_score "
        "pada rentang [0, 1] (skor kesesuaian simulasi, bukan probabilitas booking nyata)."
    ),
)
def score_opportunities(payload: OpportunityScoreRequest) -> OpportunityScoreResponse:
    try:
        result = scoring_service.score_candidates(payload.candidates)
    except ModelNotLoadedError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "MODEL_UNAVAILABLE",
                "message": f"Nexus Opportunity Engine model is unavailable: {exc}",
            },
        ) from exc

    return OpportunityScoreResponse(success=True, **result)


@router.get(
    "/model-info",
    response_model=OpportunityModelInfoResponse,
    summary="Opportunity Engine Model Metadata",
    description=(
        "Mengembalikan metadata model V1 yang sedang dimuat, daftar fitur, "
        "hyperparameter terpilih, serta metrik evaluasi pada dataset sintetis."
    ),
)
def get_model_info() -> OpportunityModelInfoResponse:
    try:
        info = scoring_service.get_model_info()
    except ModelNotLoadedError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "MODEL_UNAVAILABLE",
                "message": f"Nexus Opportunity Engine model is unavailable: {exc}",
            },
        ) from exc

    return OpportunityModelInfoResponse(success=True, **info)
