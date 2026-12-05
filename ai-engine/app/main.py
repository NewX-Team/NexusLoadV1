from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import uvicorn

from app.routers import health

APP_NAME = "Nexus Load AI Engine"
APP_DESCRIPTION = (
    "Fondasi layanan AI Engine untuk Nexus Load (Nexus Opportunity Engine) "
    "yang dirancang untuk optimasi kapasitas logistik."
)
APP_VERSION = "0.1.0"


class RootResponse(BaseModel):
    """Schema response untuk endpoint root."""

    name: str = Field(description="Nama layanan AI Engine")
    status: str = Field(description="Status operasional server")
    version: str = Field(description="Versi aplikasi")
    description: str = Field(description="Deskripsi singkat layanan")
    docs_url: str = Field(description="Lokasi dokumentasi interaktif Swagger UI")


def create_app() -> FastAPI:
    """Membuat dan mengonfigurasi instance aplikasi FastAPI."""
    application = FastAPI(
        title=APP_NAME,
        description=APP_DESCRIPTION,
        version=APP_VERSION,
        docs_url="/docs",
        redoc_url="/redoc",
        openapi_url="/openapi.json",
    )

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

    return application


app = create_app()


if __name__ == "__main__":
    uvicorn.run("app.main:app", host="0.0.0.0", port=8000, reload=True)
