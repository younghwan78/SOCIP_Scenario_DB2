from __future__ import annotations

import re
import secrets
from dataclasses import dataclass
from typing import Callable, Literal

from fastapi import APIRouter, Depends, Header, HTTPException

from scenario_db.config import get_settings

PROTECTED_ROLES = frozenset({"analyst", "writer", "admin"})
ALL_ROLES = frozenset({"reader", *PROTECTED_ROLES})


LOCAL_SUBJECT = "local-auth-disabled"
RECORDER_HEADER = "X-ScenarioDB-User"
# Self-declared recorder IDs (until in-house SSO): ASCII because HTTP header values are ASCII,
# shaped like employee / directory IDs so they can map onto SSO subjects later.
RECORDER_ID_PATTERN = re.compile(r"[A-Za-z0-9][A-Za-z0-9._@-]{0,63}")

# How the subject was established. "sso" is reserved for a verified in-house SSO identity (not wired yet).
PrincipalSource = Literal["local", "declared", "key", "sso"]


def audit_user(principal: ApiPrincipal | None) -> str | None:
    """Identity worth recording on data (who ran / saved it); None while auth is disabled (no real user)."""
    if principal is None or principal.subject == LOCAL_SUBJECT:
        return None
    return principal.subject


@dataclass(frozen=True, slots=True)
class ApiPrincipal:
    subject: str
    roles: frozenset[str] = PROTECTED_ROLES
    source: PrincipalSource = "key"


def owner_subjects(principal: ApiPrincipal) -> tuple[str, ...]:
    """Subjects whose private records (experiments, jobs) this caller may open.

    With authentication disabled every caller used to share LOCAL_SUBJECT, so records saved
    before a recorder ID was declared stay visible after one is set. A declared ID only sorts
    records per person; it is not access control.
    """
    if principal.source == "declared":
        return (principal.subject, LOCAL_SUBJECT)
    return (principal.subject,)


def declared_recorder(value: str | None) -> str | None:
    """Validate the self-declared recorder ID header; None when absent or blank."""
    if value is None or not value.strip():
        return None
    recorder = value.strip()
    if recorder == LOCAL_SUBJECT or not RECORDER_ID_PATTERN.fullmatch(recorder):
        raise HTTPException(
            status_code=422,
            detail=(
                f"Invalid {RECORDER_HEADER}: use 1-64 letters, digits, '.', '_', '@' or '-' "
                "starting with a letter or digit"
            ),
        )
    return recorder


def require_api_principal(
    key_id: str | None = Header(default=None, alias="X-ScenarioDB-Key-Id"),
    api_key: str | None = Header(default=None, alias="X-ScenarioDB-API-Key"),
    recorder: str | None = Header(default=None, alias=RECORDER_HEADER),
) -> ApiPrincipal:
    """Authenticate protected API calls and return the configured roles.

    Key IDs are stable audit identities. Secrets are configured only on the
    server and compared in constant time. With authentication disabled, a
    self-declared recorder ID (``X-ScenarioDB-User``) becomes the subject that
    records carry; it is not verified and is ignored when an API key is used.
    """

    settings = get_settings()
    if settings.mutation_auth_disabled:
        declared = declared_recorder(recorder)
        if declared is not None:
            return ApiPrincipal(subject=declared, roles=ALL_ROLES, source="declared")
        return ApiPrincipal(subject=LOCAL_SUBJECT, roles=ALL_ROLES, source="local")

    configured_principals = getattr(settings, "api_principals", {})
    legacy_keys = settings.mutation_api_keys
    if not configured_principals and not legacy_keys:
        raise HTTPException(
            status_code=503,
            detail=(
                "API authentication is not configured. Set SCENARIO_DB_API_PRINCIPALS "
                "(preferred), SCENARIO_DB_MUTATION_API_KEYS (deprecated), or explicitly "
                "enable the local-only bypass."
            ),
        )
    if not key_id or not api_key:
        raise HTTPException(
            status_code=401,
            detail="API credentials are required",
            headers={"WWW-Authenticate": "ScenarioDBApiKey"},
        )

    configured = configured_principals.get(key_id)
    if configured is not None:
        expected_secret = configured.secret
        roles = frozenset(configured.roles)
    else:
        expected_secret = legacy_keys.get(key_id)
        roles = PROTECTED_ROLES
    if expected_secret is None or not secrets.compare_digest(api_key, expected_secret.get_secret_value()):
        raise HTTPException(
            status_code=401,
            detail="Invalid API credentials",
            headers={"WWW-Authenticate": "ScenarioDBApiKey"},
        )
    return ApiPrincipal(subject=key_id, roles=roles)


def require_roles(*allowed_roles: str) -> Callable[..., ApiPrincipal]:
    """Build a FastAPI dependency that requires at least one allowed role."""

    required = frozenset(allowed_roles)
    unknown = required - ALL_ROLES
    if not required or unknown:
        raise ValueError(f"Invalid role requirement: {sorted(unknown or required)}")

    def authorize(principal: ApiPrincipal = Depends(require_api_principal)) -> ApiPrincipal:
        if principal.roles.isdisjoint(required):
            raise HTTPException(
                status_code=403,
                detail=f"Required role: one of {', '.join(sorted(required))}",
            )
        return principal

    return authorize


router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/whoami", summary="Identity the server records for this caller")
def whoami(principal: ApiPrincipal = Depends(require_api_principal)) -> dict[str, object]:
    """Subject written into created_by / actor fields, how it was established, and its roles."""
    return {"subject": principal.subject, "source": principal.source, "roles": sorted(principal.roles)}


# Backward-compatible names for callers that have not migrated yet.
MutationPrincipal = ApiPrincipal
require_mutation_principal = require_api_principal
