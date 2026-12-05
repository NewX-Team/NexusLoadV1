from datetime import datetime, timezone

from fastapi import APIRouter
from pydantic import BaseModel, Field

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


@router.get(
    "/health",
    response_model=HealthResponse,
    summary="Health Check AI Engine",
    description="Memeriksa apakah layanan Nexus Load AI Engine berjalan dengan normal.",
)
def get_health_status() -> HealthResponse:
    """Mengembalikan status kesehatan AI Engine."""
    return HealthResponse(
        status="healthy",
        service="Nexus Load AI Engine",
        version="0.1.0",
        timestamp=datetime.now(timezone.utc).isoformat(),
    )
