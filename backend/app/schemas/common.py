import re
from datetime import time
from typing import Annotated, Any, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

PrayerName = Literal["fajr", "dhuhr", "asr", "maghrib", "isha"]
PeriodName = Literal["tulu", "zawaal", "gurub", "ishraq", "tahajjud"]
Role = Literal["owner", "admin", "editor"]
Status = Literal["draft", "published"]
EventCategory = Literal["islamic", "masjid"]

_EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class InputModel(BaseModel):
    """Base for request bodies: unknown fields are rejected, text is trimmed."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class OutputModel(BaseModel):
    """Base for responses. Can be built straight from a database row."""

    model_config = ConfigDict(from_attributes=True)


def _wall_clock_time(value: time) -> time:
    if value.tzinfo is not None:
        raise ValueError("Use a local time without a timezone offset, for example 13:15.")
    return value.replace(second=0, microsecond=0)


def _https_url(value: str) -> str:
    if not value.lower().startswith("https://") or len(value) < 12 or " " in value:
        raise ValueError("Enter a full web address that starts with https://")
    return value


def _email(value: str) -> str:
    if not _EMAIL_PATTERN.match(value):
        raise ValueError("Enter a valid email address.")
    return value.lower()


def _not_blank(value: str) -> str:
    if not value:
        raise ValueError("This field cannot be empty.")
    return value


# A masjid wall-clock time. Seconds are dropped; timetable values are whole minutes.
LocalTime = Annotated[time, AfterValidator(_wall_clock_time)]
HttpsUrl = Annotated[str, Field(max_length=500), AfterValidator(_https_url)]
EmailAddress = Annotated[str, Field(max_length=254), AfterValidator(_email)]
ShortText = Annotated[str, Field(max_length=200), AfterValidator(_not_blank)]
LongText = Annotated[str, Field(max_length=5000), AfterValidator(_not_blank)]


class ErrorOut(OutputModel):
    code: str
    message: str
    details: Any | None = None
    request_id: str | None = None
