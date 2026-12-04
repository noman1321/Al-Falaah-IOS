from typing import Any


class AppError(Exception):
    """An error that is safe to show to the client in the standard error shape."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        details: Any | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details


def bad_request(code: str, message: str, details: Any | None = None) -> AppError:
    return AppError(400, code, message, details)


def unauthenticated(message: str = "Sign in is required.") -> AppError:
    return AppError(401, "unauthenticated", message)


def permission_denied(message: str = "You are not allowed to do this.") -> AppError:
    return AppError(403, "permission_denied", message)


def not_found(message: str = "Not found.") -> AppError:
    return AppError(404, "not_found", message)


def conflict(code: str, message: str, details: Any | None = None) -> AppError:
    return AppError(409, code, message, details)


def validation_failed(message: str, details: Any | None = None) -> AppError:
    return AppError(422, "validation_error", message, details)


def rate_limited() -> AppError:
    return AppError(429, "rate_limited", "Too many requests. Please wait and try again.")


def service_unavailable(code: str, message: str) -> AppError:
    return AppError(503, code, message)
