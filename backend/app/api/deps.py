from collections.abc import Callable
from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import Depends, Header, Request
from sqlalchemy import select

from app.core.config import Settings
from app.core.errors import permission_denied, rate_limited, service_unavailable, unauthenticated
from app.core.rate_limit import RateLimiter
from app.core.security import TokenVerifier
from app.db import tables as t
from app.db.engine import Database
from app.services.auth_admin import AuthAdminClient
from app.services.context import AdminContext
from app.services.push import PushSender

Clock = Callable[[], datetime]

ADMIN_WRITES_PER_MINUTE = 120
PUBLIC_DEVICE_WRITES_PER_MINUTE = 10


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_database(request: Request) -> Database:
    return request.app.state.database


def get_clock(request: Request) -> Clock:
    return request.app.state.clock


def get_now(clock: Annotated[Clock, Depends(get_clock)]) -> datetime:
    return clock()


def get_rate_limiter(request: Request) -> RateLimiter:
    return request.app.state.rate_limiter


def get_token_verifier(request: Request) -> TokenVerifier:
    return request.app.state.token_verifier


def get_push_sender(request: Request) -> PushSender:
    return request.app.state.push_sender


def get_auth_admin_client(request: Request) -> AuthAdminClient:
    return request.app.state.auth_admin_client


def get_request_id(request: Request) -> str | None:
    return getattr(request.state, "request_id", None)


def get_masjid_id(settings: Annotated[Settings, Depends(get_settings)]) -> UUID:
    if settings.masjid_id is None:
        raise service_unavailable("masjid_not_configured", "The masjid has not been set up yet.")
    return settings.masjid_id


def client_address(request: Request) -> str:
    """The caller's network address. Used only as a rate-limit key, never stored.

    Behind a hosting provider every request arrives from the provider's proxy,
    so all phones would share one address. Each trusted proxy appends the
    address it received from to X-Forwarded-For, so the caller is the entry
    `trusted_proxy_count` places from the right. Entries further left are
    supplied by the caller and are not trusted.
    """
    hops = request.app.state.settings.trusted_proxy_count
    if hops > 0:
        forwarded = [
            part.strip()
            for value in request.headers.getlist("x-forwarded-for")
            for part in value.split(",")
            if part.strip()
        ]
        if len(forwarded) >= hops:
            return forwarded[-hops]
    return request.client.host if request.client else "unknown"


def limit_device_writes(
    request: Request, limiter: Annotated[RateLimiter, Depends(get_rate_limiter)]
) -> None:
    key = f"device:{client_address(request)}"
    if not limiter.allow(key, PUBLIC_DEVICE_WRITES_PER_MINUTE, 60):
        raise rate_limited()


def _bearer_token(authorization: str | None) -> str:
    if not authorization:
        raise unauthenticated()
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise unauthenticated()
    return token.strip()


def get_admin(
    request: Request,
    database: Annotated[Database, Depends(get_database)],
    verifier: Annotated[TokenVerifier, Depends(get_token_verifier)],
    limiter: Annotated[RateLimiter, Depends(get_rate_limiter)],
    masjid_id: Annotated[UUID, Depends(get_masjid_id)],
    now: Annotated[datetime, Depends(get_now)],
    authorization: Annotated[str | None, Header()] = None,
) -> AdminContext:
    """Verifies the token, then loads the caller's active role for this masjid.

    The role always comes from the database on every request. Nothing the app
    sends can grant a role.
    """
    user = verifier.verify(_bearer_token(authorization))

    profiles = t.admin_profiles
    with database.transaction() as conn:
        profile = conn.execute(
            select(profiles.c.role, profiles.c.email).where(
                profiles.c.auth_user_id == user.id,
                profiles.c.masjid_id == masjid_id,
                profiles.c.is_active,
            )
        ).first()
    if profile is None:
        raise permission_denied("This account is not an authorised admin for this masjid.")

    if request.method not in ("GET", "HEAD", "OPTIONS") and not limiter.allow(
        f"admin-write:{user.id}", ADMIN_WRITES_PER_MINUTE, 60
    ):
        raise rate_limited()

    return AdminContext(
        auth_user_id=user.id,
        email=profile.email,
        role=profile.role,
        masjid_id=masjid_id,
        request_id=get_request_id(request),
        now=now,
    )


def require(capability: str) -> Callable[[AdminContext], AdminContext]:
    """Dependency that lets the request through only if the admin's role has the capability."""

    def dependency(admin: Annotated[AdminContext, Depends(get_admin)]) -> AdminContext:
        if not admin.can(capability):
            raise permission_denied("Your role does not allow this action.")
        return admin

    return dependency
