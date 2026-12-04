"""Hijri date display.

The base value is the Umm al-Qura calendar. The committee can shift it by a
whole number of days (local moon sighting) and can override any single date.
The result is a display label, not a ruling: the committee's override always wins.
"""

from collections.abc import Mapping
from datetime import date, timedelta
from typing import Any

from hijridate import Gregorian

from app.schemas.public import HijriOut

HIJRI_MONTH_NAMES: tuple[str, ...] = (
    "Muharram",
    "Safar",
    "Rabi al-Awwal",
    "Rabi al-Thani",
    "Jumada al-Awwal",
    "Jumada al-Thani",
    "Rajab",
    "Sha'ban",
    "Ramadan",
    "Shawwal",
    "Dhu al-Qa'dah",
    "Dhu al-Hijjah",
)


def _build(year: int, month: int, day: int, *, is_override: bool) -> HijriOut:
    month_name = HIJRI_MONTH_NAMES[month - 1]
    return HijriOut(
        year=year,
        month=month,
        day=day,
        month_name=month_name,
        label=f"{day} {month_name} {year} AH",
        is_override=is_override,
    )


def compute_hijri(
    gregorian: date,
    adjustment_days: int = 0,
    override: Mapping[str, Any] | None = None,
) -> HijriOut | None:
    """Returns the Hijri date to display, or None when it cannot be computed."""
    if override is not None:
        return _build(
            override["hijri_year"],
            override["hijri_month"],
            override["hijri_day"],
            is_override=True,
        )
    shifted = gregorian + timedelta(days=adjustment_days)
    try:
        hijri = Gregorian(shifted.year, shifted.month, shifted.day).to_hijri()
    except (OverflowError, ValueError):
        return None
    return _build(hijri.year, hijri.month, hijri.day, is_override=False)
