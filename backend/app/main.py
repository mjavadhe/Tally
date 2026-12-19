# HiShot Tally — FastAPI Application Entry Point

from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.core.config import settings
from app.core.database import init_db, close_db
from app.core.security import verify_csrf_token
from app.api.v1 import router as api_v1_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    init_db()
    yield
    # Shutdown
    await close_db()


app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    description="HiShot Tally — Weighted Online Voting Platform API",
    lifespan=lifespan,
    docs_url="/api/docs" if settings.app_debug else None,
    redoc_url="/api/redoc" if settings.app_debug else None,
    openapi_url="/api/openapi.json" if settings.app_debug else None,
)

# CORS — driven by CORS_ORIGINS so production can be restricted to the public
# domain (and same-origin calls need no CORS entry at all).
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=["X-Request-ID"],
)


# CSRF Middleware for state-changing requests.
#
# The JSON API under /api/v1 relies on SameSite=Lax session cookies, a strict
# CORS allow-list and JSON request bodies (which cannot be sent cross-site
# without a CORS preflight). The double-submit token is still issued as a
# `csrf_token` cookie and sent by the frontend as `X-CSRF-Token`; keep the
# middleware check for any non-API state-changing route.
@app.middleware("http")
async def csrf_middleware(request: Request, call_next):
    if (
        request.method in ("POST", "PUT", "PATCH", "DELETE")
        and not request.url.path.startswith("/api/v1/")
    ):
        cookie_token = request.cookies.get("csrf_token")
        header_token = request.headers.get("X-CSRF-Token")
        if not cookie_token or not header_token or not verify_csrf_token(cookie_token, header_token):
            return JSONResponse(
                status_code=403,
                content={"code": "CSRF_INVALID", "message": "Invalid CSRF token"},
            )
    response = await call_next(request)
    return response


# Request ID middleware
@app.middleware("http")
async def request_id_middleware(request: Request, call_next):
    import uuid
    request_id = request.headers.get("X-Request-ID", str(uuid.uuid4()))
    request.state.request_id = request_id
    response = await call_next(request)
    response.headers["X-Request-ID"] = request_id
    return response


# Health check (no auth)
@app.get("/health")
async def health_check():
    return {"status": "ok", "service": "hishot-tally-backend"}


# API Routes
app.include_router(api_v1_router, prefix="/api/v1")


# Global exception handler
@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    import structlog
    logger = structlog.get_logger()
    logger.error("unhandled_exception", path=request.url.path, error=str(exc), exc_info=True)
    return JSONResponse(
        status_code=500,
        content={
            "code": "INTERNAL_ERROR",
            "message": "An unexpected error occurred",
            "request_id": getattr(request.state, "request_id", "unknown"),
        },
    )


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "app.main:app",
        host=settings.app_host,
        port=settings.app_port,
        reload=settings.app_debug,
        workers=1 if settings.app_debug else settings.app_workers,
    )