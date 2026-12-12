from contextlib import asynccontextmanager
import logging
import math
from typing import Any, AsyncIterator

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
import uvicorn

from app.routers import health, opportunities
from app.services.opportunity_scoring_service import (
    ModelNotLoadedError,
    scoring_service,
    scoring_service_v2,
    scoring_service_v3,
    scoring_service_v3b,
)

APP_NAME = "Nexus Load AI Engine"
APP_DESCRIPTION = (
    "Layanan AI Engine untuk Nexus Load (Nexus Opportunity Engine) "
    "yang melakukan scoring dan ranking kandidat backhaul menggunakan model lokal."
)
APP_VERSION = "0.1.0"

logger = logging.getLogger("nexus_ai_engine")


class RootResponse(BaseModel):
    """Schema response untuk endpoint root."""

    name: str = Field(description="Nama layanan AI Engine")
    status: str = Field(description="Status operasional server")
    version: str = Field(description="Versi aplikasi")
    description: str = Field(description="Deskripsi singkat layanan")
    docs_url: str = Field(description="Lokasi dokumentasi interaktif Swagger UI")


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    """Load V1, V2, V3A, and V3B ML model artifacts once on startup."""
    try:
        scoring_service.load_artifacts()
        logger.info("Nexus Opportunity Engine V1 model artifacts loaded successfully.")
    except ModelNotLoadedError as exc:
        logger.warning("AI Engine started without loaded V1 ML model: %s", exc)
    try:
        scoring_service_v2.load_artifacts()
        logger.info("Nexus Opportunity Engine V2 model artifacts loaded successfully.")
    except ModelNotLoadedError as exc:
        logger.warning("AI Engine started without loaded V2 ML model: %s", exc)
    try:
        scoring_service_v3.load_artifacts()
        logger.info("Nexus Opportunity Engine V3 model artifacts loaded successfully.")
    except ModelNotLoadedError as exc:
        logger.warning("AI Engine started without loaded V3 ML model: %s", exc)
    try:
        scoring_service_v3b.load_artifacts()
        logger.info("Nexus Opportunity Engine V3B model artifacts loaded successfully.")
    except ModelNotLoadedError as exc:
        logger.warning("AI Engine started without loaded V3B ML model: %s", exc)
    yield


def _sanitize_non_finite(obj: Any) -> Any:
    if isinstance(obj, float) and not math.isfinite(obj):
        return str(obj)
    if isinstance(obj, dict):
        return {k: _sanitize_non_finite(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_sanitize_non_finite(item) for item in obj]
    return obj


def create_app() -> FastAPI:
    """Membuat dan mengonfigurasi instance aplikasi FastAPI."""
    application = FastAPI(
        title=APP_NAME,
        description=APP_DESCRIPTION,
        version=APP_VERSION,
        docs_url="/docs",
        redoc_url="/redoc",
        openapi_url="/openapi.json",
        lifespan=lifespan,
    )

    @application.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        _: Request, exc: RequestValidationError
    ) -> JSONResponse:
        safe_errors = jsonable_encoder(_sanitize_non_finite(exc.errors()))
        return JSONResponse(status_code=422, content={"detail": safe_errors})

    # Izinkan akses dari frontend (Next.js :3000) dan backend (Express.js :5000)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            "http://localhost:5000",
            "http://127.0.0.1:5000",
        ],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.get(
        "/",
        response_model=RootResponse,
        tags=["Root"],
        summary="Informasi Layanan",
        description="Mengembalikan informasi dasar mengenai Nexus Load AI Engine dan status server.",
    )
    def read_root() -> RootResponse:
        """Endpoint root untuk memverifikasi identitas dan status server."""
        return RootResponse(
            name=APP_NAME,
            status="running",
            version=APP_VERSION,
            description=APP_DESCRIPTION,
            docs_url="/docs",
        )

    application.include_router(health.router, prefix="/api")
    application.include_router(opportunities.router, prefix="/api/opportunities")

    return application


app = create_app()


if __name__ == "__main__":
    uvicorn.run("app.main:app", host="0.0.0.0", port=8000, reload=True)
