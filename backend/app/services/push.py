"""Push notifications through the Expo push service.

Apple push credentials are held by Expo/EAS, not by this backend and never by
the app. Delivery is best effort: Apple does not guarantee that a push arrives.
"""

import logging
from dataclasses import dataclass
from typing import Protocol
from uuid import UUID

import httpx
from sqlalchemy import select, update

from app.db import tables as t
from app.db.engine import Database

logger = logging.getLogger("alfalaah.push")

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"
EXPO_BATCH_SIZE = 100


@dataclass(frozen=True)
class PushMessage:
    title: str
    body: str
    # Tells the app which screen to open. No personal data.
    data: dict[str, str]


class PushSender(Protocol):
    def send(self, tokens: list[str], message: PushMessage) -> list[str]:
        """Sends the message. Returns tokens that are no longer registered."""
        ...


class DisabledPushSender:
    """Used until Apple push credentials are configured. Sends nothing."""

    def send(self, tokens: list[str], message: PushMessage) -> list[str]:
        logger.info("Push is disabled; skipped a message for %d devices.", len(tokens))
        return []


class ExpoPushSender:
    def __init__(self, access_token: str = "", timeout: float = 15.0) -> None:
        self._access_token = access_token
        self._timeout = timeout

    def send(self, tokens: list[str], message: PushMessage) -> list[str]:
        headers = {"Accept": "application/json"}
        if self._access_token:
            headers["Authorization"] = f"Bearer {self._access_token}"

        unregistered: list[str] = []
        for start in range(0, len(tokens), EXPO_BATCH_SIZE):
            batch = tokens[start : start + EXPO_BATCH_SIZE]
            payload = [
                {
                    "to": token,
                    "title": message.title,
                    "body": message.body,
                    "data": message.data,
                    "sound": "default",
                }
                for token in batch
            ]
            try:
                response = httpx.post(
                    EXPO_PUSH_URL, json=payload, headers=headers, timeout=self._timeout
                )
                response.raise_for_status()
                tickets = response.json().get("data", [])
            except (httpx.HTTPError, ValueError):
                logger.exception("A push batch of %d messages failed.", len(batch))
                continue
            for token, ticket in zip(batch, tickets, strict=False):
                details = ticket.get("details") or {}
                if (
                    ticket.get("status") == "error"
                    and details.get("error") == "DeviceNotRegistered"
                ):
                    unregistered.append(token)
        return unregistered


def dispatch_push(
    database: Database, sender: PushSender, masjid_id: UUID, message: PushMessage
) -> None:
    """Sends a message to every device that allows push. Runs after the commit.

    Muted devices have `push_enabled` false and are skipped.
    """
    devices = t.notification_devices
    try:
        with database.transaction() as conn:
            tokens = [
                row.push_token
                for row in conn.execute(
                    select(devices.c.push_token).where(
                        devices.c.masjid_id == masjid_id,
                        devices.c.push_enabled,
                        devices.c.push_token.is_not(None),
                    )
                )
            ]
        if not tokens:
            return
        unregistered = sender.send(tokens, message)
        if unregistered:
            with database.transaction() as conn:
                conn.execute(
                    update(devices)
                    .where(devices.c.push_token.in_(unregistered))
                    .values(push_token=None, push_enabled=False)
                )
    except Exception:
        # A push failure must never turn a successful publish into an error.
        logger.exception("Push dispatch failed.")
