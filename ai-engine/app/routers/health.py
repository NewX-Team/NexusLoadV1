from datetime import datetime, timezone
from typing import Any, Dict, Optional

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.services.opportunity_scoring_service import (
    scoring_service,
    scoring_service_v2,
    scoring_service_v3,
    scoring_service_v3b,
)

router = APIRouter(tags=["Health"])


class HealthResponse(BaseModel):
    """Schema response untuk pengecekan kesehatan AI Engine."""

    status: str = Field(default="healthy", description="Status kesehatan layanan AI Engine")
    service: str = Field(
        default="Nexus Load AI Engine",
        description="Nama layanan AI Engine",
    )
    version: str = Field(default="0.1.0", description="Versi API saat ini")
    timestamp: str = Field(description="Waktu server saat pengecekan dalam format UTC ISO-8601")
    model_loaded: bool = Field(
        default=False,
        description="Apakah artefak model ML Nexus Opportunity Engine V1 berhasil dimuat.",
    )
    model_status: str = Field(
        default="unavailable",
        description="Status ketersediaan model V1 ('loaded' atau 'unavailable').",
    )
    model_error: Optional[str] = Field(
        default=None,
        description="Pesan error jika artefak model V1 gagal dimuat.",
    )
    models: Dict[str, Dict[str, Any]] = Field(
        default_factory=dict,
        description="Status ketersediaan masing-masing versi model ('v1', 'v2', 'v3', dan 'v3b').",
    )


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Health Check AI Engine",
    description="Memeriksa apakah layanan Nexus Load AI Engine dan artefak model V1/V2/V3/V3B berjalan dengan normal.",
)
def get_health_status() -> HealthResponse:
    """Mengembalikan status kesehatan AI Engine dan status ketersediaan model V1, V2, V3, serta V3B."""
    is_loaded = scoring_service.is_loaded
    is_loaded_v2 = scoring_service_v2.is_loaded
    is_loaded_v3 = scoring_service_v3.is_loaded
    is_loaded_v3b = scoring_service_v3b.is_loaded
    return HealthResponse(
        status="healthy",
        service="Nexus Load AI Engine",
        version="0.1.0",
        timestamp=datetime.now(timezone.utc).isoformat(),
        model_loaded=is_loaded,
        model_status="loaded" if is_loaded else "unavailable",
        model_error=None if is_loaded else scoring_service.load_error,
        models={
            "v1": {
                "loaded": is_loaded,
                "status": "loaded" if is_loaded else "unavailable",
                "error": None if is_loaded else scoring_service.load_error,
            },
            "v2": {
                "loaded": is_loaded_v2,
                "status": "loaded" if is_loaded_v2 else "unavailable",
                "error": None if is_loaded_v2 else scoring_service_v2.load_error,
            },
            "v3": {
                "loaded": is_loaded_v3,
                "status": "loaded" if is_loaded_v3 else "unavailable",
                "error": None if is_loaded_v3 else scoring_service_v3.load_error,
            },
            "v3b": {
                "loaded": is_loaded_v3b,
                "status": "loaded" if is_loaded_v3b else "unavailable",
                "error": None if is_loaded_v3b else scoring_service_v3b.load_error,
            },
        },
    )
