"""First-time setup: the masjid row and the first owner account.

Run once by whoever deploys the backend. After that, the owner creates every
other admin account from inside the app.
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import Connection, func, select

from app.core.errors import conflict
from app.db import tables as t
from app.schemas.admin import MasjidUpdateIn
from app.services.audit import write_audit
from app.services.auth_admin import AuthAdminClient
from app.services.context import AdminContext


@dataclass(frozen=True)
class BootstrapResult:
    masjid_id: UUID
    masjid_created: bool
    owner_auth_user_id: UUID


def bootstrap(
    conn: Connection,
    auth_client: AuthAdminClient,
    *,
    masjid_name: str,
    masjid_slug: str,
    owner_email: str,
    owner_password: str | None,
    now: datetime,
    masjid_details: MasjidUpdateIn | None = None,
    existing_owner_auth_user_id: UUID | None = None,
) -> BootstrapResult:
    """`masjid_details` fills in the public profile of a masjid created here.

    It is ignored when the masjid row already exists: from then on the profile
    is changed only through the admin area.

    `existing_owner_auth_user_id` makes an account that already exists in the
    sign-in service the owner, instead of creating one. Its password is left
    as it is, so `owner_password` is not used.
    """
    masjids = t.masjids
    profiles = t.admin_profiles
    owner_email = owner_email.strip().lower()

    masjid_id = conn.execute(select(masjids.c.id).where(masjids.c.slug == masjid_slug)).scalar()
    masjid_created = masjid_id is None
    profile_values: dict[str, Any] = {"name": masjid_name}
    if masjid_id is None:
        masjid_id = uuid4()
        if masjid_details is not None:
            profile_values = masjid_details.model_dump()
        conn.execute(
            masjids.insert().values(
                id=masjid_id,
                slug=masjid_slug,
                timezone="Asia/Kolkata",
                is_active=True,
                created_at=now,
                updated_at=now,
                **profile_values,
            )
        )

    owners = conn.execute(
        select(func.count())
        .select_from(profiles)
        .where(profiles.c.masjid_id == masjid_id, profiles.c.role == "owner", profiles.c.is_active)
    ).scalar_one()
    if owners:
        raise conflict(
            "owner_exists",
            "This masjid already has an owner. Ask the owner to create further admin accounts.",
        )

    if existing_owner_auth_user_id is not None:
        already_admin = conn.execute(
            select(profiles.c.id).where(profiles.c.auth_user_id == existing_owner_auth_user_id)
        ).first()
        if already_admin is not None:
            raise conflict("account_already_admin", "That account already has an admin profile.")
        owner_auth_user_id = existing_owner_auth_user_id
    elif owner_password:
        owner_auth_user_id = auth_client.create_user(owner_email, owner_password)
    else:
        raise ValueError("A password is needed to create the owner account.")
    profile_id = uuid4()
    conn.execute(
        profiles.insert().values(
            id=profile_id,
            auth_user_id=owner_auth_user_id,
            masjid_id=masjid_id,
            email=owner_email,
            role="owner",
            is_active=True,
            created_at=now,
            updated_at=now,
        )
    )

    owner = AdminContext(
        auth_user_id=owner_auth_user_id,
        email=owner_email,
        role="owner",
        masjid_id=masjid_id,
        request_id="bootstrap",
        now=now,
    )
    if masjid_created:
        write_audit(
            conn,
            owner,
            entity_type="masjid",
            entity_id=str(masjid_id),
            action="create",
            before=None,
            after={"slug": masjid_slug, **profile_values},
        )
    write_audit(
        conn,
        owner,
        entity_type="admin_user",
        entity_id=str(profile_id),
        action="create",
        before=None,
        after={"email": owner_email, "role": "owner", "is_active": True},
    )
    return BootstrapResult(masjid_id, masjid_created, owner_auth_user_id)
