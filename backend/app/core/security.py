"""Verification of Supabase Auth access tokens.

The backend never trusts the app. Every admin request carries a Supabase access
token, which is verified here before any role lookup happens.
"""

from dataclasses import dataclass
from typing import Any, Protocol
from uuid import UUID

import jwt

from app.core.errors import service_unavailable, unauthenticated

ASYMMETRIC_ALGORITHMS = ["ES256", "RS256", "EdDSA"]
REQUIRED_CLAIMS = ["exp", "sub", "aud"]


@dataclass(frozen=True)
class AuthUser:
    id: UUID
    email: str | None


class TokenVerifier(Protocol):
    def verify(self, token: str) -> AuthUser: ...


def _user_from_claims(claims: dict[str, Any]) -> AuthUser:
    # Supabase issues "authenticated" tokens to signed-in users. The public anon
    # key is also a signed token (role "anon") and must never count as a user.
    if claims.get("role") != "authenticated":
        raise unauthenticated("Your session is not valid. Please sign in again.")
    try:
        user_id = UUID(str(claims["sub"]))
    except (KeyError, ValueError) as error:
        raise unauthenticated("Your session is not valid. Please sign in again.") from error
    email = claims.get("email")
    return AuthUser(id=user_id, email=email if isinstance(email, str) else None)


class SupabaseTokenVerifier:
    def __init__(
        self,
        *,
        jwks_url: str = "",
        jwt_secret: str = "",
        audience: str = "authenticated",
        issuer: str | None = None,
    ) -> None:
        self._jwks_client = jwt.PyJWKClient(jwks_url, cache_keys=True) if jwks_url else None
        self._jwt_secret = jwt_secret
        self._audience = audience
        self._issuer = issuer

    def _decode(self, token: str) -> dict[str, Any]:
        options = {"require": REQUIRED_CLAIMS}
        algorithm = jwt.get_unverified_header(token).get("alg", "")

        if algorithm in ASYMMETRIC_ALGORITHMS and self._jwks_client is not None:
            signing_key = self._jwks_client.get_signing_key_from_jwt(token)
            return jwt.decode(
                token,
                signing_key.key,
                algorithms=ASYMMETRIC_ALGORITHMS,
                audience=self._audience,
                issuer=self._issuer,
                options=options,
            )
        if algorithm == "HS256" and self._jwt_secret:
            return jwt.decode(
                token,
                self._jwt_secret,
                algorithms=["HS256"],
                audience=self._audience,
                issuer=self._issuer,
                options=options,
            )
        raise jwt.InvalidAlgorithmError("Unsupported token algorithm.")

    def verify(self, token: str) -> AuthUser:
        if self._jwks_client is None and not self._jwt_secret:
            raise service_unavailable(
                "auth_not_configured", "Admin sign-in is not configured on the server yet."
            )
        try:
            claims = self._decode(token)
        except jwt.ExpiredSignatureError as error:
            raise unauthenticated("Your session has expired. Please sign in again.") from error
        except jwt.PyJWKClientConnectionError as error:
            raise service_unavailable(
                "auth_unavailable", "Sign-in could not be checked right now. Please try again."
            ) from error
        except jwt.PyJWTError as error:
            raise unauthenticated("Your session is not valid. Please sign in again.") from error
        return _user_from_claims(claims)
