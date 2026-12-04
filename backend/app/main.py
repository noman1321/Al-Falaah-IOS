import logging
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.api import admin, public
from app.core.config import APP_VERSION, Settings, get_settings
from app.core.errors import AppError
from app.core.rate_limit import RateLimiter
from app.core.security import SupabaseTokenVerifier, TokenVerifier
from app.db.engine import Database, build_engine
from app.services.auth_admin import AuthAdminClient, SupabaseAuthAdminClient
from app.services.push import DisabledPushSender, ExpoPushSender, PushSender

logger = logging.getLogger("alfalaah")

API_PREFIX = "/api/v1"
REQUEST_ID_HEADER = b"x-request-id"


class RequestIdMiddleware:
    """Gives every request an id, returned in the response and stored with audit records."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        request_id = uuid4().hex
        scope.setdefault("state", {})["request_id"] = request_id

        async def send_with_request_id(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                headers.append((REQUEST_ID_HEADER, request_id.encode()))
                message["headers"] = headers
            await send(message)

        await self.app(scope, receive, send_with_request_id)


def _error_response(
    request: Request, status_code: int, code: str, message: str, details: Any | None = None
) -> JSONResponse:
    body: dict[str, Any] = {
        "code": code,
        "message": message,
        "request_id": getattr(request.state, "request_id", None),
    }
    if details is not None:
        body["details"] = details
    return JSONResponse(status_code=status_code, content=body)


def _validation_details(error: RequestValidationError) -> list[dict[str, str]]:
    details = []
    for item in error.errors():
        location = [
            str(part) for part in item.get("loc", ()) if part not in ("body", "query", "path")
        ]
        message = str(item.get("msg", "Invalid value."))
        details.append(
            {"field": ".".join(location), "message": message.removeprefix("Value error, ")}
        )
    return details


def create_app(
    *,
    settings: Settings | None = None,
    database: Database | None = None,
    token_verifier: TokenVerifier | None = None,
    push_sender: PushSender | None = None,
    auth_admin_client: AuthAdminClient | None = None,
    clock: Callable[[], datetime] | None = None,
) -> FastAPI:
    settings = settings or get_settings()

    # The interactive API pages are a development aid. They are not served in production.
    docs_on = not settings.is_production
    app = FastAPI(
        title="Al-Falaah API",
        version=APP_VERSION,
        description="Backend for the Al-Falaah masjid companion app.",
        docs_url="/docs" if docs_on else None,
        redoc_url="/redoc" if docs_on else None,
        openapi_url="/openapi.json" if docs_on else None,
    )

    if database is None:
        engine = build_engine(settings.database_url) if settings.database_url else None
        database = Database(engine)

    issuer = f"{settings.supabase_url.rstrip('/')}/auth/v1" if settings.supabase_url else None
    jwks_url = settings.supabase_jwks_url or (
        f"{issuer}/.well-known/jwks.json" if issuer and not settings.supabase_jwt_secret else ""
    )

    app.state.settings = settings
    app.state.database = database
    app.state.clock = clock or (lambda: datetime.now(UTC))
    app.state.rate_limiter = RateLimiter()
    app.state.token_verifier = token_verifier or SupabaseTokenVerifier(
        jwks_url=jwks_url,
        jwt_secret=settings.supabase_jwt_secret,
        audience=settings.supabase_jwt_audience,
        issuer=issuer,
    )
    app.state.push_sender = push_sender or (
        ExpoPushSender(settings.expo_access_token)
        if settings.push_enabled
        else DisabledPushSender()
    )
    app.state.auth_admin_client = auth_admin_client or SupabaseAuthAdminClient(
        settings.supabase_url, settings.supabase_service_role_key
    )

    if settings.cors_origin_list:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=settings.cors_origin_list,
            allow_methods=["GET", "PUT", "POST", "PATCH", "DELETE"],
            allow_headers=["Authorization", "Content-Type"],
        )
    app.add_middleware(RequestIdMiddleware)

    @app.exception_handler(AppError)
    async def handle_app_error(request: Request, error: AppError) -> JSONResponse:
        return _error_response(request, error.status_code, error.code, error.message, error.details)

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request, error: RequestValidationError
    ) -> JSONResponse:
        return _error_response(
            request,
            422,
            "validation_error",
            "Some of the information sent is not valid.",
            _validation_details(error),
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_error(request: Request, error: StarletteHTTPException) -> JSONResponse:
        code = {404: "not_found", 405: "method_not_allowed"}.get(error.status_code, "http_error")
        message = {404: "Not found.", 405: "Method not allowed."}.get(
            error.status_code, "The request could not be completed."
        )
        return _error_response(request, error.status_code, code, message)

    @app.exception_handler(Exception)
    async def handle_unexpected_error(request: Request, error: Exception) -> JSONResponse:
        # Details go to the server log only. The client gets a generic message.
        logger.exception("Unhandled error (request %s)", getattr(request.state, "request_id", "-"))
        return _error_response(
            request, 500, "internal_error", "Something went wrong on the server."
        )

    app.include_router(public.router, prefix=API_PREFIX)
    app.include_router(admin.router, prefix=API_PREFIX)
    return app


def app_factory() -> FastAPI:
    """Entry point for uvicorn: `uvicorn app.main:app_factory --factory`."""
    logging.basicConfig(level=logging.INFO)
    return create_app()
