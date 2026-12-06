from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.services.opportunity_scoring_service import scoring_service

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
        description="Apakah artefak model ML Nexus Opportunity Engine berhasil dimuat.",
    )
    model_status: str = Field(
        default="unavailable",
        description="Status ketersediaan model ('loaded' atau 'unavailable').",
    )
    model_error: Optional[str] = Field(
        default=None,
        description="Pesan error jika artefak model gagal dimuat.",
    )


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Health Check AI Engine",
    description="Memeriksa apakah layanan Nexus Load AI Engine dan artefak model berjalan dengan normal.",
)
def get_health_status() -> HealthResponse:
    """Mengembalikan status kesehatan AI Engine dan status ketersediaan model."""
    is_loaded = scoring_service.is_loaded
    return HealthResponse(
        status="healthy",
        service="Nexus Load AI Engine",
        version="0.1.0",
        timestamp=datetime.now(timezone.utc).isoformat(),
        model_loaded=is_loaded,
        model_status="loaded" if is_loaded else "unavailable",
        model_error=None if is_loaded else scoring_service.load_error,
    )
