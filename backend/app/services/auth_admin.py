"""Creation of Supabase Auth accounts for administrators.

This is the only code that uses the Supabase service-role key. The key stays on
the server and is used for one thing: the owner creating an admin account.
"""

from typing import Protocol
from uuid import UUID

import httpx

from app.core.errors import AppError, conflict, service_unavailable

_USERS_PER_PAGE = 200
_MAX_USER_PAGES = 25


class AuthAdminClient(Protocol):
    def create_user(self, email: str, password: str) -> UUID: ...


class SupabaseAuthAdminClient:
    def __init__(self, supabase_url: str, service_role_key: str, timeout: float = 10.0) -> None:
        self._base_url = supabase_url.rstrip("/")
        self._service_role_key = service_role_key
        self._timeout = timeout

    def create_user(self, email: str, password: str) -> UUID:
        if not self._base_url or not self._service_role_key:
            raise service_unavailable(
                "auth_admin_not_configured",
                "Creating admin accounts is not configured on the server yet.",
            )
        try:
            response = httpx.post(
                f"{self._base_url}/auth/v1/admin/users",
                headers={
                    "apikey": self._service_role_key,
                    "Authorization": f"Bearer {self._service_role_key}",
                },
                json={"email": email, "password": password, "email_confirm": True},
                timeout=self._timeout,
            )
        except httpx.HTTPError as error:
            raise service_unavailable(
                "auth_unavailable", "The sign-in service could not be reached. Please try again."
            ) from error

        if response.status_code in (409, 422):
            raise conflict(
                "account_exists_or_invalid",
                "That account could not be created. The email may already be in use, "
                "or the password may not meet the sign-in service's rules.",
            )
        if response.status_code >= 400:
            raise service_unavailable(
                "auth_unavailable", "The sign-in service rejected the request. Please try again."
            )
        try:
            return UUID(str(response.json()["id"]))
        except (KeyError, ValueError) as error:
            raise AppError(
                502, "auth_unexpected_response", "The sign-in service gave an unexpected answer."
            ) from error

    def find_user_id(self, email: str) -> UUID | None:
        """The id of the sign-in account with this email, or None. Used by first-time setup only."""
        if not self._base_url or not self._service_role_key:
            raise service_unavailable(
                "auth_admin_not_configured",
                "Looking up sign-in accounts is not configured on the server yet.",
            )
        wanted = email.strip().lower()
        for page in range(1, _MAX_USER_PAGES + 1):
            try:
                response = httpx.get(
                    f"{self._base_url}/auth/v1/admin/users",
                    params={"page": page, "per_page": _USERS_PER_PAGE},
                    headers={
                        "apikey": self._service_role_key,
                        "Authorization": f"Bearer {self._service_role_key}",
                    },
                    timeout=self._timeout,
                )
            except httpx.HTTPError as error:
                raise service_unavailable(
                    "auth_unavailable",
                    "The sign-in service could not be reached. Please try again.",
                ) from error
            if response.status_code >= 400:
                raise service_unavailable(
                    "auth_unavailable",
                    "The sign-in service rejected the request. Please try again.",
                )
            try:
                users = response.json()["users"]
                for user in users:
                    if str(user.get("email", "")).lower() == wanted:
                        return UUID(str(user["id"]))
            except (KeyError, TypeError, ValueError, AttributeError) as error:
                raise AppError(
                    502,
                    "auth_unexpected_response",
                    "The sign-in service gave an unexpected answer.",
                ) from error
            if len(users) < _USERS_PER_PAGE:
                break
        return None
