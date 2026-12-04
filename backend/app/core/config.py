from functools import lru_cache
from uuid import UUID

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

APP_VERSION = "1.0.0"
MASJID_TIMEZONE = "Asia/Kolkata"

# Largest date range accepted by range endpoints, in days.
MAX_PUBLIC_RANGE_DAYS = 62
MAX_ADMIN_RANGE_DAYS = 62


class Settings(BaseSettings):
    """Server-side configuration. Every value here is a backend secret or setting."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    environment: str = "local"
    database_url: str = ""
    masjid_id: UUID | None = None

    supabase_url: str = ""
    supabase_jwks_url: str = ""
    supabase_jwt_secret: str = ""
    supabase_jwt_audience: str = "authenticated"
    supabase_service_role_key: str = ""

    push_enabled: bool = False
    expo_access_token: str = ""

    cors_origins: str = ""

    # How many proxies the hosting provider puts in front of this service.
    # 0 means requests arrive directly and X-Forwarded-For is ignored.
    trusted_proxy_count: int = Field(default=0, ge=0, le=5)

    @field_validator("masjid_id", mode="before")
    @classmethod
    def _empty_masjid_id_is_none(cls, value: object) -> object:
        return None if value == "" else value

    @property
    def is_production(self) -> bool:
        return self.environment.strip().lower() == "production"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
