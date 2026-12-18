import logging
import time

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse

from ragframework.api.schemas import (
    ComponentHealthResponse,
    ConfigResponse,
    HealthResponse,
    ReadyResponse,
)
from ragframework.config import Settings, get_settings
from ragframework.llms.registry import get_llm
from ragframework.vectorstores.registry import get_vector_store

logger = logging.getLogger(__name__)

router = APIRouter(tags=["health"])


_PROBE_TTL_SECONDS = 60.0
_probe_state: dict = {"at": 0.0, "ran": False}


def _probe_llm_cached(probe) -> bool:
    """Run the LLM probe, reusing a recent success to avoid hammering the API."""
    now = time.monotonic()
    if _probe_state["ran"] and now - _probe_state["at"] < _PROBE_TTL_SECONDS:
        return True
    ran = bool(probe())
    _probe_state.update(at=now, ran=ran)
    return ran


@router.get("/v1/health", response_model=HealthResponse)
def health():
    return HealthResponse(status="ok")


@router.get("/v1/ready")
def ready(settings: Settings = Depends(get_settings)):
    try:
        vs = get_vector_store(settings)
        if not vs.health_check():
            logger.warning("Readiness check failed: vector store unhealthy")
            return JSONResponse(
                content=ReadyResponse(
                    status="not_ready",
                    detail="vector store unhealthy",
                    vector_store=ComponentHealthResponse(
                        status="not_ready",
                        detail="vector store unhealthy",
                    ),
                    llm=ComponentHealthResponse(status="ok"),
                ).model_dump(),
                status_code=503,
            )
    except Exception as exc:
        logger.warning("Readiness check failed: vector store error", extra={"error": str(exc)})
        return JSONResponse(
            content=ReadyResponse(
                status="not_ready",
                detail=f"vector store error: {exc}",
                vector_store=ComponentHealthResponse(
                    status="not_ready",
                    detail=f"vector store error: {exc}",
                ),
                llm=ComponentHealthResponse(status="ok"),
            ).model_dump(),
            status_code=503,
        )

    llm_detail: str | None = None
    try:
        llm = get_llm(settings)
        probe = getattr(llm, "probe", None)
        if not (callable(probe) and _probe_llm_cached(probe)):
            llm_detail = "client configured; connectivity not probed"
    except Exception as exc:
        logger.warning("Readiness check failed: LLM unavailable", extra={"error": str(exc)})
        return JSONResponse(
            content=ReadyResponse(
                status="not_ready",
                detail=f"LLM unavailable: {exc}",
                vector_store=ComponentHealthResponse(status="ok"),
                llm=ComponentHealthResponse(
                    status="not_ready",
                    detail=f"LLM unavailable: {exc}",
                ),
            ).model_dump(),
            status_code=503,
        )

    return ReadyResponse(
        status="ok",
        vector_store=ComponentHealthResponse(status="ok"),
        llm=ComponentHealthResponse(status="ok", detail=llm_detail),
    )


@router.get("/v1/config", response_model=ConfigResponse)
def get_config(settings: Settings = Depends(get_settings)):
    return ConfigResponse(
        vector_store=settings.vector_store,
        llm_provider=settings.llm_provider,
        auth_enabled=settings.auth_enabled,
    )
