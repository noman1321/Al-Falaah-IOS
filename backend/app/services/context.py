from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

CONTENT_EDIT = "content.edit"
CONTENT_PUBLISH = "content.publish"
SETTINGS_MANAGE = "settings.manage"
AUDIT_READ = "audit.read"
USERS_MANAGE = "users.manage"

# What each role may do. Checked on the server for every admin request.
#   editor: prepares drafts and unpublished items. Cannot change what worshippers see.
#   admin:  everything an editor can do, plus publishing, settings and the audit log.
#   owner:  everything an admin can do, plus managing admin accounts.
ROLE_CAPABILITIES: dict[str, frozenset[str]] = {
    "editor": frozenset({CONTENT_EDIT}),
    "admin": frozenset({CONTENT_EDIT, CONTENT_PUBLISH, SETTINGS_MANAGE, AUDIT_READ}),
    "owner": frozenset({CONTENT_EDIT, CONTENT_PUBLISH, SETTINGS_MANAGE, AUDIT_READ, USERS_MANAGE}),
}


@dataclass(frozen=True)
class AdminContext:
    """The verified administrator making the current request."""

    auth_user_id: UUID
    email: str
    role: str
    masjid_id: UUID
    request_id: str | None
    now: datetime

    @property
    def capabilities(self) -> frozenset[str]:
        return ROLE_CAPABILITIES.get(self.role, frozenset())

    def can(self, capability: str) -> bool:
        return capability in self.capabilities
