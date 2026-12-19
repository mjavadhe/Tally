# HiShot Tally — Admin API request schemas
# Response shapes are documented in docs/ADMIN_API_CONTRACT.md §1.2 and are
# returned as plain dicts from app/api/v1/admin.py.

from __future__ import annotations

from typing import Any

from pydantic import BaseModel


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------
class AdminLoginRequest(BaseModel):
    email: str
    password: str
    totp_code: str | int | None = None


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str


# ---------------------------------------------------------------------------
# Elections
# ---------------------------------------------------------------------------
class ElectionCreateRequest(BaseModel):
    title: str
    slug: str
    description: str | None = None
    welcome_message: str | None = None
    timezone: str | None = None
    # Accept datetime objects or ISO strings; parsed/validated by the endpoint so
    # that malformed values produce the contract error envelope.
    scheduled_open_at: Any = None
    scheduled_close_at: Any = None
    max_selections: int | None = None
    winners_count: int | None = None
    empty_ballot_allowed: bool | None = None
    show_live_results: bool | None = None
    tiebreak_rule: str | None = None
    ballot_order: str | None = None


class ElectionUpdateRequest(BaseModel):
    title: str | None = None
    slug: str | None = None
    description: str | None = None
    welcome_message: str | None = None
    timezone: str | None = None
    scheduled_open_at: Any = None
    scheduled_close_at: Any = None
    max_selections: int | None = None
    winners_count: int | None = None
    empty_ballot_allowed: bool | None = None
    show_live_results: bool | None = None
    tiebreak_rule: str | None = None
    ballot_order: str | None = None


class StateActionRequest(BaseModel):
    action: str


class DisplayTokenRequest(BaseModel):
    label: str | None = None


# ---------------------------------------------------------------------------
# Candidates
# ---------------------------------------------------------------------------
class CandidateCreateRequest(BaseModel):
    name: str
    description: str | None = None
    photo_path: str | None = None
    display_order: int | None = None


class CandidateUpdateRequest(BaseModel):
    name: str | None = None
    description: str | None = None
    photo_path: str | None = None
    display_order: int | None = None


class CandidateReorderRequest(BaseModel):
    candidate_ids: list[str]


# ---------------------------------------------------------------------------
# Voters
# ---------------------------------------------------------------------------
class VoterCreateRequest(BaseModel):
    display_name: str
    mobile: str | int
    national_code: str | int | None = None
    weight: int | None = None


class VoterUpdateRequest(BaseModel):
    display_name: str | None = None
    national_code: str | int | None = None
    weight: int | None = None
    status: str | None = None


# ---------------------------------------------------------------------------
# Settings
# ---------------------------------------------------------------------------
class SettingsUpdateRequest(BaseModel):
    organization_name: str | None = None
    settings_json: dict[str, Any] | None = None
