# HiShot Tally — Admin API
# Implements docs/ADMIN_API_CONTRACT.md §1. Mounted at /api/v1/admin by
# app/api/v1/__init__.py, so this router must NOT add an /admin prefix.

from __future__ import annotations

import csv
import hashlib
import io
import json
import re
from dataclasses import dataclass
from datetime import date, datetime, time, timezone
from typing import Any
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import sqlalchemy as sa
from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, Response, UploadFile
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import noload

from app.core.config import settings
from app.core.database import get_session
from app.core.security import (
    generate_display_token,
    generate_token,
    hash_password,
    hash_receipt_code,
    normalize_iranian_mobile,
    verify_password,
)
from app.models.admin import AdminRole, AdminUser
from app.models.audit import AuditLog
from app.models.ballot import Ballot, BallotSelection
from app.models.candidate import Candidate
from app.models.display_token import DisplayToken
from app.models.draft import DraftSelection
from app.models.election import Election, ElectionState
from app.models.organization import Organization
from app.models.session import AdminSession, VoterSession
from app.models.voter import Voter, VoterStatus
from app.models.voter_participation import ParticipationState, VoterParticipation
from app.schemas.admin import (
    AdminLoginRequest,
    CandidateCreateRequest,
    CandidateReorderRequest,
    CandidateUpdateRequest,
    ChangePasswordRequest,
    DisplayTokenRequest,
    ElectionCreateRequest,
    ElectionUpdateRequest,
    SettingsUpdateRequest,
    StateActionRequest,
    VoterCreateRequest,
    VoterUpdateRequest,
)
from app.services.audit_log import log_audit_event
from app.services.election_state import sync_scheduled_state
from app.services.scoring import compute_scores

router = APIRouter(tags=["admin"])

ADMIN_SESSION_COOKIE = "hishot_admin_session"
CSRF_COOKIE = "csrf_token"
XLSX_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
SLUG_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$")

ALLOWED_TIEBREAK_RULES = {"voters_count_then_lottery", "lottery_only"}
ALLOWED_BALLOT_ORDERS = {"randomized_per_voter", "alphabetical", "admin_defined"}

EDITABLE_STATES = {ElectionState.DRAFT, ElectionState.CONFIGURED, ElectionState.SCHEDULED}
VOTER_ADD_STATES = EDITABLE_STATES | {ElectionState.OPEN, ElectionState.PAUSED}
SPECIAL_ACTION_STATES = EDITABLE_STATES | {
    ElectionState.OPEN,
    ElectionState.PAUSED,
    ElectionState.CLOSED,
    ElectionState.FINALIZED,
}

RULE_FIELDS = ("max_selections", "winners_count", "tiebreak_rule", "ballot_order", "empty_ballot_allowed")
ACTION_LABELS = {
    "configure": ("election_configured", "انتخاب پیکربندی شد"),
    "schedule": ("election_scheduled", "زمان‌بندی انتخاب ثبت شد"),
    "open": ("election_opened", "رأی‌گیری آغاز شد"),
    "pause": ("election_paused", "رأی‌گیری موقتاً متوقف شد"),
    "resume": ("election_resumed", "رأی‌گیری از سر گرفته شد"),
    "close": ("election_closed", "رأی‌گیری بسته شد"),
    "finalize": ("election_finalized", "انتخاب نهایی شد"),
}


# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------
def _error(status_code: int, code: str, message: str) -> HTTPException:
    """Build an HTTPException with the contract's error envelope."""
    return HTTPException(status_code=status_code, detail={"code": code, "message": message})


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _aware(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    return _aware(value).isoformat()


def _as_int(value: Any, default: int) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _clean_optional(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _clean_required(value: Any, message: str, max_len: int | None = None, label: str = "مقدار") -> str:
    if not isinstance(value, str) or not value.strip():
        raise _error(400, "VALIDATION_ERROR", message)
    text = value.strip()
    if max_len is not None and len(text) > max_len:
        raise _error(400, "VALIDATION_ERROR", f"{label} نباید بیشتر از {max_len} کاراکتر باشد")
    return text


def _clean_national_code(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, bool):
        return str(value)
    if isinstance(value, float) and value.is_integer():
        value = int(value)
    text = str(value).strip()
    return text or None


def _cell_to_str(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return str(value)
    if isinstance(value, float):
        if value.is_integer():
            return str(int(value))
        return str(value)
    return str(value).strip()


def _client_ip(request: Request) -> str | None:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()[:45] or None
    real_ip = request.headers.get("x-real-ip")
    if real_ip:
        return real_ip.strip()[:45] or None
    return request.client.host[:45] if request.client and request.client.host else None


def _is_superadmin(admin: AdminUser) -> bool:
    return bool(admin.is_superadmin or admin.role == AdminRole.SUPER_ADMIN)


def _admin_dto(admin: AdminUser, organization: Organization | None) -> dict:
    role = admin.role.value if hasattr(admin.role, "value") else str(admin.role)
    return {
        "id": str(admin.id),
        "email": admin.email,
        "role": role,
        "is_superadmin": _is_superadmin(admin),
        "organization_id": str(admin.organization_id),
        "organization_name": organization.name if organization is not None else None,
    }


# ---------------------------------------------------------------------------
# Timezone / schedule helpers
# ---------------------------------------------------------------------------
def _zone(tz_name: Any) -> ZoneInfo:
    if not isinstance(tz_name, str) or not tz_name.strip():
        raise _error(400, "INVALID_TIMEZONE", "منطقه زمانی نامعتبر است")
    try:
        return ZoneInfo(tz_name.strip())
    except (ZoneInfoNotFoundError, ValueError, KeyError):
        raise _error(400, "INVALID_TIMEZONE", "منطقه زمانی نامعتبر است")


def _parse_schedule_datetime(value: Any, tz_name: str) -> datetime | None:
    """Parse a scheduling input into an aware UTC datetime.

    Naive datetimes are interpreted in the election's timezone; an empty/None
    value clears the schedule field.
    """
    if value is None:
        return None
    if isinstance(value, bool):
        raise _error(400, "INVALID_SCHEDULE", "قالب تاریخ/زمان نامعتبر است")
    if isinstance(value, datetime):
        parsed = value
    elif isinstance(value, str):
        text = value.strip()
        if not text:
            return None
        if text.endswith(("Z", "z")):
            text = text[:-1] + "+00:00"
        try:
            parsed = datetime.fromisoformat(text)
        except ValueError:
            raise _error(400, "INVALID_SCHEDULE", "قالب تاریخ/زمان نامعتبر است")
    else:
        raise _error(400, "INVALID_SCHEDULE", "قالب تاریخ/زمان نامعتبر است")
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=_zone(tz_name))
    return parsed.astimezone(timezone.utc)


def _validate_schedule_pair(
    open_at: datetime | None,
    close_at: datetime | None,
    *,
    require_future: bool = False,
) -> None:
    if open_at is not None and close_at is not None and close_at <= open_at:
        raise _error(400, "INVALID_SCHEDULE", "زمان پایان باید بعد از زمان شروع باشد")
    if require_future and open_at is not None and open_at <= _utcnow():
        raise _error(400, "INVALID_SCHEDULE", "زمان شروع باید در آینده باشد")


def _validate_rules(max_selections: int, winners_count: int, tiebreak_rule: str, ballot_order: str) -> None:
    if max_selections < 1:
        raise _error(400, "INVALID_RULES", "حداکثر تعداد انتخاب باید حداقل ۱ باشد")
    if winners_count < 1:
        raise _error(400, "INVALID_RULES", "تعداد برندگان باید حداقل ۱ باشد")
    if winners_count > max_selections:
        raise _error(400, "INVALID_RULES", "تعداد برندگان نمی‌تواند بیشتر از حداکثر تعداد انتخاب باشد")
    if tiebreak_rule not in ALLOWED_TIEBREAK_RULES:
        raise _error(400, "INVALID_RULES", "قانون حل تساوی نامعتبر است")
    if ballot_order not in ALLOWED_BALLOT_ORDERS:
        raise _error(400, "INVALID_RULES", "ترتیب برگه رأی نامعتبر است")


# ---------------------------------------------------------------------------
# Admin authentication dependency + cookies
# ---------------------------------------------------------------------------
@dataclass
class AdminContext:
    admin: AdminUser
    session: AdminSession
    organization: Organization


async def require_admin(request: Request, session: AsyncSession = Depends(get_session)) -> AdminContext:
    """Validate the admin session cookie and return the current admin context."""
    token = request.cookies.get(ADMIN_SESSION_COOKIE)
    if not token:
        raise _error(401, "NOT_AUTHENTICATED", "احراز هویت نشده")

    token_hash = hash_receipt_code(token)
    row = (
        await session.execute(
            select(AdminSession, AdminUser, Organization)
            .join(AdminUser, AdminSession.admin_user_id == AdminUser.id)
            .join(Organization, AdminUser.organization_id == Organization.id)
            .where(
                AdminSession.session_token_hash == token_hash,
                AdminSession.revoked_at.is_(None),
            )
        )
    ).first()
    if row is None:
        raise _error(401, "INVALID_SESSION", "نشست نامعتبر یا منقضی شده است")

    admin_session, admin, organization = row

    now = _utcnow()
    created_at = _aware(admin_session.created_at)
    if created_at is not None and (now - created_at).total_seconds() > settings.session_max_age:
        admin_session.revoked_at = now
        await session.commit()
        raise _error(401, "INVALID_SESSION", "نشست نامعتبر یا منقضی شده است")

    if not admin.is_active:
        raise _error(403, "ACCOUNT_DISABLED", "حساب کاربری غیرفعال است")

    admin_session.last_seen_at = now
    return AdminContext(admin=admin, session=admin_session, organization=organization)


def _set_admin_cookies(response: Response, token: str, csrf_token: str) -> None:
    common = dict(
        max_age=settings.session_max_age,
        secure=settings.session_cookie_secure,
        samesite=settings.session_cookie_samesite,
        domain=settings.session_cookie_domain,
        path="/",
    )
    response.set_cookie(
        key=ADMIN_SESSION_COOKIE,
        value=token,
        httponly=settings.session_cookie_httponly,
        **common,
    )
    # JS-readable CSRF cookie for the double-submit pattern.
    response.set_cookie(key=CSRF_COOKIE, value=csrf_token, httponly=False, **common)


def _clear_admin_cookies(response: Response) -> None:
    common = dict(
        secure=settings.session_cookie_secure,
        samesite=settings.session_cookie_samesite,
        domain=settings.session_cookie_domain,
        path="/",
    )
    response.delete_cookie(key=ADMIN_SESSION_COOKIE, httponly=True, **common)
    response.delete_cookie(key=CSRF_COOKIE, httponly=False, **common)


async def _issue_admin_session(session: AsyncSession, admin: AdminUser, request: Request) -> tuple[str, str]:
    token = generate_token(32)
    csrf_token = generate_token(32)
    user_agent = request.headers.get("user-agent")
    admin_session = AdminSession(
        admin_user_id=admin.id,
        session_token_hash=hash_receipt_code(token),
        csrf_token=csrf_token,
        ip=_client_ip(request),
        user_agent=(user_agent[:500] if user_agent else None),
    )
    session.add(admin_session)
    await session.flush()
    return token, csrf_token


# ---------------------------------------------------------------------------
# Public admin routes
# ---------------------------------------------------------------------------
@router.get("/health")
async def admin_health():
    """Admin API health check (public)."""
    return {"status": "ok", "message": "Admin API"}


@router.post("/auth/login")
async def admin_login(
    payload: AdminLoginRequest,
    request: Request,
    response: Response,
    session: AsyncSession = Depends(get_session),
):
    email = (payload.email or "").strip().lower()
    admin_row = (
        await session.execute(
            select(AdminUser, Organization)
            .join(Organization, AdminUser.organization_id == Organization.id)
            .where(func.lower(AdminUser.email) == email)
        )
    ).first()
    if admin_row is None:
        raise _error(401, "INVALID_CREDENTIALS", "ایمیل یا رمز عبور نادرست است")

    admin, organization = admin_row

    try:
        password_ok = verify_password(payload.password or "", admin.password_hash)
    except Exception:
        password_ok = False
    if not password_ok:
        raise _error(401, "INVALID_CREDENTIALS", "ایمیل یا رمز عبور نادرست است")

    if not admin.is_active:
        raise _error(403, "ACCOUNT_DISABLED", "حساب کاربری غیرفعال است")

    # TOTP is only enforced when it is both enabled AND configured with a secret.
    # (The seed superadmin has totp_enforced=True but no secret — do not block.)
    if admin.totp_enabled and admin.totp_secret:
        code = "" if payload.totp_code is None else str(payload.totp_code).strip().replace(" ", "")
        if not code:
            raise _error(401, "TOTP_REQUIRED", "کد تایید دو مرحله‌ای را وارد کنید")
        try:
            import pyotp

            totp_valid = bool(pyotp.TOTP(admin.totp_secret.strip()).verify(code, valid_window=1))
        except Exception:
            totp_valid = False
        if not totp_valid:
            raise _error(401, "INVALID_TOTP_CODE", "کد تایید دو مرحله‌ای نادرست است")

    token, csrf_token = await _issue_admin_session(session, admin, request)
    admin.last_login_at = _utcnow()
    await log_audit_event(
        session,
        election_id=None,
        actor_type="admin",
        actor_id=str(admin.id),
        event_type="admin_login",
        payload={"email": admin.email, "ip": _client_ip(request)},
    )
    await session.commit()

    _set_admin_cookies(response, token, csrf_token)
    return {
        "requires_totp": False,
        "admin": _admin_dto(admin, organization),
        "message": "ورود موفق",
    }


@router.get("/auth/me")
async def admin_me(ctx: AdminContext = Depends(require_admin)):
    return _admin_dto(ctx.admin, ctx.organization)


@router.post("/auth/logout")
async def admin_logout(
    response: Response,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    ctx.session.revoked_at = _utcnow()
    await log_audit_event(
        session,
        election_id=None,
        actor_type="admin",
        actor_id=str(ctx.admin.id),
        event_type="admin_logout",
        payload={"email": ctx.admin.email},
    )
    await session.commit()
    _clear_admin_cookies(response)
    return {"message": "خروج موفق"}


@router.post("/auth/change-password")
async def admin_change_password(
    payload: ChangePasswordRequest,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    admin = ctx.admin
    try:
        current_ok = verify_password(payload.current_password or "", admin.password_hash)
    except Exception:
        current_ok = False
    if not current_ok:
        raise _error(400, "INVALID_CURRENT_PASSWORD", "رمز عبور فعلی نادرست است")

    new_password = payload.new_password or ""
    if len(new_password) < 8:
        raise _error(400, "WEAK_PASSWORD", "رمز عبور جدید باید حداقل ۸ کاراکتر باشد")
    if len(new_password) > 128:
        raise _error(400, "WEAK_PASSWORD", "رمز عبور جدید بیش از حد طولانی است")
    if new_password == payload.current_password:
        raise _error(400, "WEAK_PASSWORD", "رمز عبور جدید باید با رمز عبور فعلی متفاوت باشد")

    now = _utcnow()
    admin.password_hash = hash_password(new_password)
    admin.password_changed_at = now
    admin.must_change_password = False

    # Revoke every other active session for this admin.
    await session.execute(
        sa.update(AdminSession)
        .where(
            AdminSession.admin_user_id == admin.id,
            AdminSession.id != ctx.session.id,
            AdminSession.revoked_at.is_(None),
        )
        .values(revoked_at=now)
        .execution_options(synchronize_session=False)
    )

    await log_audit_event(
        session,
        election_id=None,
        actor_type="admin",
        actor_id=str(admin.id),
        event_type="password_changed",
        payload={"email": admin.email},
    )
    await session.commit()
    return {"message": "رمز عبور تغییر کرد"}


# ---------------------------------------------------------------------------
# Election loading / DTO helpers
# ---------------------------------------------------------------------------
def _election_stmt():
    # Avoid eager selectin loads of large collections; counts are queried
    # explicitly and deletes rely on the database ON DELETE CASCADE rules.
    return select(Election).options(
        noload(Election.candidates),
        noload(Election.voters),
        noload(Election.voter_participations),
        noload(Election.ballots),
        noload(Election.score_snapshots),
        noload(Election.audit_logs),
        noload(Election.import_jobs),
        noload(Election.display_tokens),
    )


async def _load_election(
    session: AsyncSession,
    admin: AdminUser,
    election_id: Any,
    *,
    sync: bool = False,
) -> Election:
    try:
        eid = UUID(str(election_id))
    except (ValueError, AttributeError, TypeError):
        raise _error(404, "ELECTION_NOT_FOUND", "انتخاب یافت نشد")

    stmt = _election_stmt().where(Election.id == eid)
    if not _is_superadmin(admin):
        stmt = stmt.where(Election.organization_id == admin.organization_id)
    election = (await session.execute(stmt)).scalar_one_or_none()
    if election is None:
        raise _error(404, "ELECTION_NOT_FOUND", "انتخاب یافت نشد")

    if sync:
        if await sync_scheduled_state(session, election):
            # Persist the lazy transition even if the current request fails later.
            await session.commit()
    return election


async def _election_dto(session: AsyncSession, election: Election) -> dict:
    eid = election.id
    candidates_count = (
        await session.execute(select(func.count(Candidate.id)).where(Candidate.election_id == eid))
    ).scalar() or 0
    voters_count = (
        await session.execute(select(func.count(Voter.id)).where(Voter.election_id == eid))
    ).scalar() or 0
    total_voted = (
        await session.execute(
            select(func.count(VoterParticipation.id)).where(
                VoterParticipation.election_id == eid,
                VoterParticipation.state == ParticipationState.SUBMITTED,
            )
        )
    ).scalar() or 0
    now = _utcnow()
    has_active_token = (
        await session.execute(
            select(DisplayToken.id)
            .where(
                DisplayToken.election_id == eid,
                DisplayToken.revoked_at.is_(None),
                or_(DisplayToken.expires_at.is_(None), DisplayToken.expires_at > now),
            )
            .limit(1)
        )
    ).scalar_one_or_none() is not None

    rules = election.rules_json or {}
    election_settings = election.settings_json or {}
    max_selections = _as_int(rules.get("max_selections"), settings.default_max_selections)
    winners_count = _as_int(rules.get("winners_count"), max_selections)

    return {
        "id": str(eid),
        "organization_id": str(election.organization_id),
        "title": election.title,
        "slug": election.public_slug,
        "description": election.description,
        "welcome_message": election.welcome_message,
        "state": election.state.value,
        "max_selections": max_selections,
        "winners_count": winners_count,
        "empty_ballot_allowed": bool(rules.get("empty_ballot_allowed", False)),
        "tiebreak_rule": rules.get("tiebreak_rule", settings.default_tiebreak_rule),
        "ballot_order": rules.get("ballot_order", "randomized_per_voter"),
        "show_live_results": bool(election_settings.get("show_live_results", True)),
        "timezone": election.timezone,
        "scheduled_open_at": _iso(election.scheduled_open_at),
        "scheduled_close_at": _iso(election.scheduled_close_at),
        "created_at": _iso(election.created_at),
        "updated_at": _iso(election.updated_at),
        "finalized_at": _iso(election.finalized_at),
        "finalized_hash": election.finalized_hash,
        "candidates_count": int(candidates_count),
        "voters_count": int(voters_count),
        "total_voted": int(total_voted),
        "display_token_active": bool(election.display_token_hash) or has_active_token,
    }


# ---------------------------------------------------------------------------
# Dashboard
# ---------------------------------------------------------------------------
@router.get("/dashboard")
async def admin_dashboard(
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    stmt = _election_stmt()
    if not _is_superadmin(ctx.admin):
        stmt = stmt.where(Election.organization_id == ctx.admin.organization_id)
    stmt = stmt.order_by(Election.created_at.desc())
    elections = list((await session.execute(stmt)).scalars().all())

    changed = False
    for election in elections:
        if await sync_scheduled_state(session, election):
            changed = True
    if changed:
        await session.commit()

    election_ids = [e.id for e in elections]
    voters_total = 0
    votes_total = 0
    if election_ids:
        voters_total = (
            await session.execute(select(func.count(Voter.id)).where(Voter.election_id.in_(election_ids)))
        ).scalar() or 0
        votes_total = (
            await session.execute(
                select(func.count(VoterParticipation.id)).where(
                    VoterParticipation.election_id.in_(election_ids),
                    VoterParticipation.state == ParticipationState.SUBMITTED,
                )
            )
        ).scalar() or 0

    active_elections = sum(1 for e in elections if e.state == ElectionState.OPEN)
    scheduled_elections = sum(1 for e in elections if e.state == ElectionState.SCHEDULED)
    finalized_elections = sum(1 for e in elections if e.state == ElectionState.FINALIZED)
    participation_rate = round(votes_total / voters_total * 100, 1) if voters_total else 0.0

    recent_elections = [await _election_dto(session, e) for e in elections[:5]]

    return {
        "elections_total": len(elections),
        "active_elections": active_elections,
        "scheduled_elections": scheduled_elections,
        "voters_total": int(voters_total),
        "votes_total": int(votes_total),
        "participation_rate": participation_rate,
        "finalized_elections": finalized_elections,
        "recent_elections": recent_elections,
    }


# ---------------------------------------------------------------------------
# Elections
# ---------------------------------------------------------------------------
@router.get("/elections")
async def list_elections(
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    stmt = _election_stmt()
    if not _is_superadmin(ctx.admin):
        stmt = stmt.where(Election.organization_id == ctx.admin.organization_id)
    stmt = stmt.order_by(Election.created_at.desc())
    elections = list((await session.execute(stmt)).scalars().all())

    changed = False
    for election in elections:
        if await sync_scheduled_state(session, election):
            changed = True
    if changed:
        await session.commit()

    return [await _election_dto(session, e) for e in elections]


@router.get("/elections/{election_id}")
async def get_election(
    election_id: str,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    election = await _load_election(session, ctx.admin, election_id, sync=True)
    return await _election_dto(session, election)


@router.post("/elections", status_code=201)
async def create_election(
    payload: ElectionCreateRequest,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    title = _clean_required(payload.title, "عنوان انتخاب الزامی است", 255, "عنوان انتخاب")

    slug = payload.slug.strip() if isinstance(payload.slug, str) else ""
    if not SLUG_RE.match(slug):
        raise _error(
            400,
            "INVALID_SLUG",
            "نامک باید ۲ تا ۱۰۰ کاراکتر و شامل حروف کوچک انگلیسی، اعداد و خط تیره باشد",
        )
    duplicate = (
        await session.execute(select(Election.id).where(Election.public_slug == slug))
    ).scalar_one_or_none()
    if duplicate is not None:
        raise _error(409, "DUPLICATE_SLUG", "این نامک قبلاً برای انتخاب دیگری استفاده شده است")

    timezone_name = (payload.timezone or "").strip() if isinstance(payload.timezone, str) else ""
    if not timezone_name:
        timezone_name = "Asia/Tehran"
    _zone(timezone_name)

    max_selections = (
        settings.default_max_selections if payload.max_selections is None else int(payload.max_selections)
    )
    winners_count = max_selections if payload.winners_count is None else int(payload.winners_count)
    tiebreak_rule = (
        payload.tiebreak_rule.strip()
        if isinstance(payload.tiebreak_rule, str) and payload.tiebreak_rule.strip()
        else settings.default_tiebreak_rule
    )
    ballot_order = (
        payload.ballot_order.strip()
        if isinstance(payload.ballot_order, str) and payload.ballot_order.strip()
        else "randomized_per_voter"
    )
    _validate_rules(max_selections, winners_count, tiebreak_rule, ballot_order)

    empty_ballot_allowed = bool(payload.empty_ballot_allowed) if payload.empty_ballot_allowed is not None else False
    show_live_results = bool(payload.show_live_results) if payload.show_live_results is not None else True

    open_at = _parse_schedule_datetime(payload.scheduled_open_at, timezone_name)
    close_at = _parse_schedule_datetime(payload.scheduled_close_at, timezone_name)
    _validate_schedule_pair(open_at, close_at, require_future=False)

    now = _utcnow()
    election = Election(
        organization_id=ctx.admin.organization_id,
        title=title,
        public_slug=slug,
        description=_clean_optional(payload.description),
        welcome_message=_clean_optional(payload.welcome_message),
        state=ElectionState.DRAFT,
        rules_json={
            "max_selections": max_selections,
            "winners_count": winners_count,
            "tiebreak_rule": tiebreak_rule,
            "ballot_order": ballot_order,
            "empty_ballot_allowed": empty_ballot_allowed,
        },
        settings_json={"show_live_results": show_live_results},
        timezone=timezone_name,
        scheduled_open_at=open_at,
        scheduled_close_at=close_at,
        created_at=now,
        updated_at=now,
    )
    session.add(election)
    await session.flush()

    await log_audit_event(
        session,
        election_id=election.id,
        actor_type="admin",
        actor_id=str(ctx.admin.id),
        event_type="election_created",
        payload={
            "title": title,
            "slug": slug,
            "organization_id": str(ctx.admin.organization_id),
            "max_selections": max_selections,
            "winners_count": winners_count,
            "tiebreak_rule": tiebreak_rule,
            "ballot_order": ballot_order,
            "empty_ballot_allowed": empty_ballot_allowed,
            "show_live_results": show_live_results,
            "timezone": timezone_name,
        },
    )
    await session.refresh(election)
    dto = await _election_dto(session, election)
    await session.commit()
    return dto


@router.patch("/elections/{election_id}")
async def update_election(
    election_id: str,
    payload: ElectionUpdateRequest,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    election = await _load_election(session, ctx.admin, election_id, sync=True)
    provided = payload.model_fields_set
    if not provided:
        return await _election_dto(session, election)

    if election.state == ElectionState.FINALIZED:
        raise _error(409, "ELECTION_LOCKED", "انتخاب نهایی شده و قابل ویرایش نیست")

    changes: dict[str, Any] = {}
    config_changed: list[str] = []

    if "title" in provided:
        title = _clean_required(payload.title, "عنوان انتخاب الزامی است", 255, "عنوان انتخاب")
        if title != election.title:
            election.title = title
            changes["title"] = title

    if "slug" in provided:
        slug = payload.slug.strip() if isinstance(payload.slug, str) else ""
        if not SLUG_RE.match(slug):
            raise _error(
                400,
                "INVALID_SLUG",
                "نامک باید ۲ تا ۱۰۰ کاراکتر و شامل حروف کوچک انگلیسی، اعداد و خط تیره باشد",
            )
        if slug != election.public_slug:
            duplicate = (
                await session.execute(
                    select(Election.id).where(Election.public_slug == slug, Election.id != election.id)
                )
            ).scalar_one_or_none()
            if duplicate is not None:
                raise _error(409, "DUPLICATE_SLUG", "این نامک قبلاً برای انتخاب دیگری استفاده شده است")
            election.public_slug = slug
            changes["slug"] = slug
            config_changed.append("slug")

    if "description" in provided:
        description = _clean_optional(payload.description)
        if description != election.description:
            election.description = description
            changes["description"] = description

    if "welcome_message" in provided:
        welcome_message = _clean_optional(payload.welcome_message)
        if welcome_message != election.welcome_message:
            election.welcome_message = welcome_message
            changes["welcome_message"] = welcome_message

    # Timezone: changing it is a configuration change (only allowed pre-open).
    effective_tz = election.timezone
    if "timezone" in provided:
        tz_name = payload.timezone.strip() if isinstance(payload.timezone, str) else ""
        _zone(tz_name)
        if tz_name != election.timezone:
            effective_tz = tz_name
            changes["timezone"] = tz_name
            config_changed.append("timezone")

    # Schedule (allowed in draft/configured/scheduled/open/paused/closed).
    old_open = _aware(election.scheduled_open_at)
    old_close = _aware(election.scheduled_close_at)
    new_open = old_open
    new_close = old_close
    open_supplied = "scheduled_open_at" in provided
    close_supplied = "scheduled_close_at" in provided
    if open_supplied:
        new_open = _parse_schedule_datetime(payload.scheduled_open_at, effective_tz)
    if close_supplied:
        new_close = _parse_schedule_datetime(payload.scheduled_close_at, effective_tz)
    if open_supplied or close_supplied:
        _validate_schedule_pair(new_open, new_close, require_future=False)
        if new_open != old_open:
            election.scheduled_open_at = new_open
            changes["scheduled_open_at"] = _iso(new_open)
        if new_close != old_close:
            election.scheduled_close_at = new_close
            changes["scheduled_close_at"] = _iso(new_close)

    if effective_tz != election.timezone:
        election.timezone = effective_tz

    # Rules (configuration; only allowed pre-open).
    rules = dict(election.rules_json or {})
    current_max = _as_int(rules.get("max_selections"), settings.default_max_selections)
    current_winners = _as_int(rules.get("winners_count"), current_max)
    current_tiebreak = rules.get("tiebreak_rule", settings.default_tiebreak_rule)
    current_ballot = rules.get("ballot_order", "randomized_per_voter")
    current_empty = bool(rules.get("empty_ballot_allowed", False))

    new_max, new_winners = current_max, current_winners
    new_tiebreak, new_ballot, new_empty = current_tiebreak, current_ballot, current_empty
    rule_changes: dict[str, Any] = {}

    if "max_selections" in provided:
        if payload.max_selections is None:
            raise _error(400, "INVALID_RULES", "حداکثر تعداد انتخاب باید حداقل ۱ باشد")
        new_max = int(payload.max_selections)
        if new_max != current_max:
            rule_changes["max_selections"] = new_max
    if "winners_count" in provided:
        if payload.winners_count is None:
            raise _error(400, "INVALID_RULES", "تعداد برندگان باید حداقل ۱ باشد")
        new_winners = int(payload.winners_count)
        if new_winners != current_winners:
            rule_changes["winners_count"] = new_winners
    if "tiebreak_rule" in provided:
        new_tiebreak = payload.tiebreak_rule.strip() if isinstance(payload.tiebreak_rule, str) else ""
        if new_tiebreak != current_tiebreak:
            rule_changes["tiebreak_rule"] = new_tiebreak
    if "ballot_order" in provided:
        new_ballot = payload.ballot_order.strip() if isinstance(payload.ballot_order, str) else ""
        if new_ballot != current_ballot:
            rule_changes["ballot_order"] = new_ballot
    if "empty_ballot_allowed" in provided:
        if payload.empty_ballot_allowed is None:
            raise _error(400, "INVALID_RULES", "مقدار مجاز بودن رأی سفید نامعتبر است")
        new_empty = bool(payload.empty_ballot_allowed)
        if new_empty != current_empty:
            rule_changes["empty_ballot_allowed"] = new_empty

    if rule_changes:
        _validate_rules(new_max, new_winners, new_tiebreak, new_ballot)
        new_rules = dict(rules)
        new_rules.update(rule_changes)
        election.rules_json = new_rules
        changes.update(rule_changes)
        config_changed.extend(rule_changes.keys())
    elif any(field in provided for field in RULE_FIELDS):
        # Values supplied but unchanged — still reject inconsistent rule sets.
        _validate_rules(new_max, new_winners, new_tiebreak, new_ballot)

    if "show_live_results" in provided:
        if payload.show_live_results is None:
            raise _error(400, "VALIDATION_ERROR", "مقدار نمایش نتایج زنده نامعتبر است")
        show_live = bool(payload.show_live_results)
        election_settings = dict(election.settings_json or {})
        current_show = bool(election_settings.get("show_live_results", True))
        if show_live != current_show:
            election_settings["show_live_results"] = show_live
            election.settings_json = election_settings
            changes["show_live_results"] = show_live

    # Lock check: only actual rule/roster/slug/timezone changes are locked once
    # voting has begun; unchanged values submitted by a full-form PATCH are fine.
    if config_changed and election.state not in EDITABLE_STATES:
        raise _error(
            409,
            "ELECTION_LOCKED",
            "قوانین، نامک و منطقه زمانی فقط در وضعیت پیش از شروع رأی‌گیری قابل ویرایش هستند",
        )

    if not changes:
        return await _election_dto(session, election)

    await session.flush()
    await log_audit_event(
        session,
        election_id=election.id,
        actor_type="admin",
        actor_id=str(ctx.admin.id),
        event_type="election_updated",
        payload={"changes": changes},
    )
    await session.refresh(election)
    dto = await _election_dto(session, election)
    await session.commit()
    return dto


@router.delete("/elections/{election_id}")
async def delete_election(
    election_id: str,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    election = await _load_election(session, ctx.admin, election_id, sync=True)
    if election.state not in (ElectionState.DRAFT, ElectionState.CONFIGURED):
        raise _error(
            409,
            "ELECTION_NOT_DELETABLE",
            "فقط انتخاب‌های پیش‌نویس یا پیکربندی‌شده قابل حذف هستند",
        )
    ballot_count = (
        await session.execute(select(func.count(Ballot.id)).where(Ballot.election_id == election.id))
    ).scalar() or 0
    if ballot_count:
        raise _error(409, "ELECTION_NOT_DELETABLE", "انتخاب دارای برگه رأی است و قابل حذف نیست")

    await log_audit_event(
        session,
        election_id=election.id,
        actor_type="admin",
        actor_id=str(ctx.admin.id),
        event_type="election_deleted",
        payload={"election_id": str(election.id), "title": election.title, "slug": election.public_slug},
    )
    await session.flush()

    # Roster, candidates, voters, sessions, tokens and audit rows are handled by
    # the database ON DELETE CASCADE / SET NULL rules.
    await session.execute(
        sa.delete(Election)
        .where(Election.id == election.id)
        .execution_options(synchronize_session=False)
    )
    await session.commit()
    return {"message": "انتخاب حذف شد"}


# ---------------------------------------------------------------------------
# State transitions
# ---------------------------------------------------------------------------
async def _counts(session: AsyncSession, election: Election) -> tuple[int, int]:
    """Return (candidates_count, active_voters_count)."""
    candidates_count = (
        await session.execute(select(func.count(Candidate.id)).where(Candidate.election_id == election.id))
    ).scalar() or 0
    active_voters_count = (
        await session.execute(
            select(func.count(Voter.id)).where(
                Voter.election_id == election.id,
                Voter.status == VoterStatus.ACTIVE,
            )
        )
    ).scalar() or 0
    return int(candidates_count), int(active_voters_count)


async def _finish_transition(
    session: AsyncSession,
    election: Election,
    admin: AdminUser,
    *,
    event_type: str,
    message: str,
    payload: dict,
):
    await log_audit_event(
        session,
        election_id=election.id,
        actor_type="admin",
        actor_id=str(admin.id),
        event_type=event_type,
        payload=payload,
    )
    await session.refresh(election)
    dto = await _election_dto(session, election)
    await session.commit()
    return {"message": message, "election": dto}


def _final_results_payload(election: Election, scores) -> dict:
    """The canonical final-results document whose SHA-256 is finalized_hash."""
    rules = election.rules_json or {}
    max_selections = _as_int(rules.get("max_selections"), settings.default_max_selections)
    winners_count = _as_int(rules.get("winners_count"), max_selections)
    return {
        "election_id": str(election.id),
        "title": election.title,
        "max_selections": max_selections,
        "winners_count": winners_count,
        "total_votes": int(scores.total_voted),
        "total_voters": int(scores.total_voters),
        "results": [
            {
                "candidate_id": str(c.candidate_id),
                "candidate_name": c.candidate_name,
                "score": int(c.score),
                "vote_count": int(c.voter_count),
                "rank": int(c.rank),
                "is_winner": bool(c.rank <= winners_count),
            }
            for c in scores.candidates
        ],
    }


def _canonical_json(payload: dict) -> str:
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False)


@router.post("/elections/{election_id}/state")
async def transition_election_state(
    election_id: str,
    payload: StateActionRequest,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    action = (payload.action or "").strip().lower()
    if action not in ACTION_LABELS:
        raise _error(400, "INVALID_ACTION", "عملیات نامعتبر است")

    election = await _load_election(session, ctx.admin, election_id, sync=True)
    state = election.state

    # Convenience for idempotent responses.
    async def _current(message: str):
        return {"message": message, "election": await _election_dto(session, election)}

    if action == "configure":
        if state == ElectionState.CONFIGURED:
            return await _current("انتخاب قبلاً پیکربندی شده است")
        if state != ElectionState.DRAFT:
            raise _error(409, "INVALID_STATE_TRANSITION", "این عملیات در وضعیت فعلی انتخاب مجاز نیست")
        candidates_count, active_voters_count = await _counts(session, election)
        total_voters = (
            await session.execute(select(func.count(Voter.id)).where(Voter.election_id == election.id))
        ).scalar() or 0
        if candidates_count < 1 or total_voters < 1:
            raise _error(400, "ELECTION_NOT_READY", "برای پیکربندی حداقل یک کاندیدا و یک رأی‌دهنده لازم است")
        election.state = ElectionState.CONFIGURED
        return await _finish_transition(
            session, election, ctx.admin,
            event_type="election_configured",
            message="انتخاب پیکربندی شد",
            payload={"action": action, "from": state.value, "to": ElectionState.CONFIGURED.value},
        )

    if action == "schedule":
        if state == ElectionState.SCHEDULED:
            return await _current("زمان‌بندی انتخاب قبلاً ثبت شده است")
        if state not in (ElectionState.DRAFT, ElectionState.CONFIGURED):
            raise _error(409, "INVALID_STATE_TRANSITION", "این عملیات در وضعیت فعلی انتخاب مجاز نیست")
        open_at = _aware(election.scheduled_open_at)
        close_at = _aware(election.scheduled_close_at)
        if open_at is None or close_at is None:
            raise _error(400, "SCHEDULE_REQUIRED", "برای زمان‌بندی، زمان شروع و پایان را تعیین کنید")
        _validate_schedule_pair(open_at, close_at, require_future=True)
        election.state = ElectionState.SCHEDULED
        return await _finish_transition(
            session, election, ctx.admin,
            event_type="election_scheduled",
            message="زمان‌بندی انتخاب ثبت شد",
            payload={
                "action": action,
                "from": state.value,
                "to": ElectionState.SCHEDULED.value,
                "scheduled_open_at": _iso(open_at),
                "scheduled_close_at": _iso(close_at),
            },
        )

    if action == "open":
        if state == ElectionState.OPEN:
            return await _current("رأی‌گیری در حال جریان است")
        if state not in (ElectionState.DRAFT, ElectionState.CONFIGURED, ElectionState.SCHEDULED):
            raise _error(409, "INVALID_STATE_TRANSITION", "این عملیات در وضعیت فعلی انتخاب مجاز نیست")
        candidates_count, active_voters_count = await _counts(session, election)
        if candidates_count < 1 or active_voters_count < 1:
            raise _error(400, "ELECTION_NOT_READY", "برای آغاز رأی‌گیری حداقل یک کاندیدا و یک رأی‌دهنده فعال لازم است")
        election.state = ElectionState.OPEN
        return await _finish_transition(
            session, election, ctx.admin,
            event_type="election_opened",
            message="رأی‌گیری آغاز شد",
            payload={"action": action, "from": state.value, "to": ElectionState.OPEN.value},
        )

    if action == "pause":
        if state == ElectionState.PAUSED:
            return await _current("رأی‌گیری قبلاً متوقف شده است")
        if state != ElectionState.OPEN:
            raise _error(409, "INVALID_STATE_TRANSITION", "فقط رأی‌گیری در حال جریان قابل توقف است")
        election.state = ElectionState.PAUSED
        return await _finish_transition(
            session, election, ctx.admin,
            event_type="election_paused",
            message="رأی‌گیری موقتاً متوقف شد",
            payload={"action": action, "from": state.value, "to": ElectionState.PAUSED.value},
        )

    if action == "resume":
        if state == ElectionState.OPEN:
            return await _current("رأی‌گیری در حال جریان است")
        if state != ElectionState.PAUSED:
            raise _error(409, "INVALID_STATE_TRANSITION", "فقط رأی‌گیری متوقف‌شده قابل ازسرگیری است")
        election.state = ElectionState.OPEN
        return await _finish_transition(
            session, election, ctx.admin,
            event_type="election_resumed",
            message="رأی‌گیری از سر گرفته شد",
            payload={"action": action, "from": state.value, "to": ElectionState.OPEN.value},
        )

    if action == "close":
        if state in (ElectionState.CLOSED, ElectionState.FINALIZED):
            return await _current("رأی‌گیری بسته شده است")
        if state not in (ElectionState.OPEN, ElectionState.PAUSED):
            raise _error(409, "INVALID_STATE_TRANSITION", "فقط رأی‌گیری در حال جریان یا متوقف‌شده قابل بستن است")
        election.state = ElectionState.CLOSED
        return await _finish_transition(
            session, election, ctx.admin,
            event_type="election_closed",
            message="رأی‌گیری بسته شد",
            payload={"action": action, "from": state.value, "to": ElectionState.CLOSED.value},
        )

    # action == "finalize"
    if state == ElectionState.FINALIZED:
        return await _current("انتخاب قبلاً نهایی شده است")
    if state != ElectionState.CLOSED:
        raise _error(409, "INVALID_STATE_TRANSITION", "فقط انتخاب بسته‌شده قابل نهایی‌سازی است")

    # compute_scores opens its own session: commit first so it sees the CLOSED state.
    await session.commit()
    scores = await compute_scores(election.id)
    final_payload = _final_results_payload(election, scores)
    final_hash = hashlib.sha256(_canonical_json(final_payload).encode("utf-8")).hexdigest()

    now = _utcnow()
    election.state = ElectionState.FINALIZED
    election.finalized_at = now
    election.finalized_hash = final_hash

    return await _finish_transition(
        session, election, ctx.admin,
        event_type="election_finalized",
        message="انتخاب نهایی شد",
        payload={
            "action": action,
            "from": ElectionState.CLOSED.value,
            "to": ElectionState.FINALIZED.value,
            "final_hash": final_hash,
            "finalized_at": _iso(now),
            "total_votes": final_payload["total_votes"],
            "total_voters": final_payload["total_voters"],
            "winners": [r["candidate_name"] for r in final_payload["results"] if r["is_winner"]],
        },
    )


# ---------------------------------------------------------------------------
# Display tokens
# ---------------------------------------------------------------------------
@router.post("/elections/{election_id}/display-token")
async def generate_display_token_endpoint(
    election_id: str,
    payload: DisplayTokenRequest | None = None,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    election = await _load_election(session, ctx.admin, election_id, sync=True)
    label_text = (payload.label or "").strip() if payload is not None else ""
    label_value = label_text or "سالن نمایش"
    if len(label_value) > 100:
        raise _error(400, "VALIDATION_ERROR", "عنوان نمایش نباید بیشتر از ۱۰۰ کاراکتر باشد")

    now = _utcnow()
    previous_tokens = (
        await session.execute(
            select(DisplayToken).where(
                DisplayToken.election_id == election.id,
                DisplayToken.revoked_at.is_(None),
            )
        )
    ).scalars().all()
    for previous in previous_tokens:
        previous.revoked_at = now
        previous.revoked_by = ctx.admin.email
        previous.revoked_reason = "regenerated"

    plain_token, token_hash = generate_display_token()
    token_row = DisplayToken(
        election_id=election.id,
        token_hash=token_hash,
        label=label_value,
        created_by=ctx.admin.email,
        created_at=now,
    )
    session.add(token_row)
    election.display_token_hash = token_hash
    await session.flush()

    await log_audit_event(
        session,
        election_id=election.id,
        actor_type="admin",
        actor_id=str(ctx.admin.id),
        event_type="display_token_generated",
        payload={"election_id": str(election.id), "label": label_value},
    )
    await session.commit()

    return {
        "token": plain_token,
        "election_id": str(election.id),
        "slug": election.public_slug,
        "label": label_value,
        "created_at": _iso(token_row.created_at),
    }


@router.get("/elections/{election_id}/display-token")
async def get_display_token_status(
    election_id: str,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    election = await _load_election(session, ctx.admin, election_id, sync=True)
    now = _utcnow()
    token_row = (
        await session.execute(
            select(DisplayToken)
            .where(
                DisplayToken.election_id == election.id,
                DisplayToken.revoked_at.is_(None),
                or_(DisplayToken.expires_at.is_(None), DisplayToken.expires_at > now),
            )
            .order_by(DisplayToken.created_at.desc())
            .limit(1)
        )
    ).scalars().first()
    if token_row is not None:
        return {"active": True, "label": token_row.label, "created_at": _iso(token_row.created_at)}
    if election.display_token_hash:
        # Legacy token hash stored directly on the election row.
        return {"active": True, "label": None, "created_at": None}
    return {"active": False, "label": None, "created_at": None}


# ---------------------------------------------------------------------------
# Candidates
# ---------------------------------------------------------------------------
def _candidate_dto(candidate: Candidate) -> dict:
    return {
        "id": str(candidate.id),
        "election_id": str(candidate.election_id),
        "name": candidate.name,
        "description": candidate.description,
        "photo_path": candidate.photo_path,
        "display_order": int(candidate.display_order),
    }


async def _load_candidate(
    session: AsyncSession,
    admin: AdminUser,
    candidate_id: Any,
    *,
    sync: bool = False,
) -> tuple[Candidate, Election]:
    try:
        cid = UUID(str(candidate_id))
    except (ValueError, AttributeError, TypeError):
        raise _error(404, "CANDIDATE_NOT_FOUND", "کاندیدا یافت نشد")
    candidate = await session.get(Candidate, cid)
    if candidate is None:
        raise _error(404, "CANDIDATE_NOT_FOUND", "کاندیدا یافت نشد")
    try:
        election = await _load_election(session, admin, str(candidate.election_id), sync=sync)
    except HTTPException:
        # Hide candidates of elections the admin cannot see.
        raise _error(404, "CANDIDATE_NOT_FOUND", "کاندیدا یافت نشد")
    return candidate, election


@router.get("/elections/{election_id}/candidates")
async def list_candidates(
    election_id: str,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    election = await _load_election(session, ctx.admin, election_id, sync=True)
    candidates = (
        await session.execute(
            select(Candidate)
            .where(Candidate.election_id == election.id)
            .order_by(Candidate.display_order.asc(), Candidate.created_at.asc())
        )
    ).scalars().all()
    return [_candidate_dto(c) for c in candidates]


@router.post("/elections/{election_id}/candidates", status_code=201)
async def create_candidate(
    election_id: str,
    payload: CandidateCreateRequest,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    election = await _load_election(session, ctx.admin, election_id, sync=True)
    if election.state not in EDITABLE_STATES:
        raise _error(409, "ELECTION_LOCKED", "امکان افزودن کاندیدا پس از شروع رأی‌گیری وجود ندارد")

    name = _clean_required(payload.name, "نام کاندیدا الزامی است", 255, "نام کاندیدا")
    if payload.display_order is None:
        max_order = (
            await session.execute(select(func.max(Candidate.display_order)).where(Candidate.election_id == election.id))
        ).scalar()
        display_order = 0 if max_order is None else int(max_order) + 1
    else:
        display_order = int(payload.display_order)
        if display_order < 0:
            raise _error(400, "VALIDATION_ERROR", "ترتیب نمایش نامعتبر است")

    candidate = Candidate(
        election_id=election.id,
        name=name,
        description=_clean_optional(payload.description),
        photo_path=_clean_optional(payload.photo_path),
        display_order=display_order,
    )
    session.add(candidate)
    await session.flush()

    await log_audit_event(
        session,
        election_id=election.id,
        actor_type="admin",
        actor_id=str(ctx.admin.id),
        event_type="candidate_created",
        payload={"candidate_id": str(candidate.id), "name": candidate.name, "display_order": display_order},
    )
    dto = _candidate_dto(candidate)
    await session.commit()
    return dto


@router.patch("/candidates/{candidate_id}")
async def update_candidate(
    candidate_id: str,
    payload: CandidateUpdateRequest,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    candidate, election = await _load_candidate(session, ctx.admin, candidate_id, sync=True)
    if election.state not in EDITABLE_STATES:
        raise _error(409, "ELECTION_LOCKED", "امکان ویرایش کاندیدا پس از شروع رأی‌گیری وجود ندارد")

    provided = payload.model_fields_set
    changes: dict[str, Any] = {}
    if "name" in provided:
        name = _clean_required(payload.name, "نام کاندیدا الزامی است", 255, "نام کاندیدا")
        if name != candidate.name:
            candidate.name = name
            changes["name"] = name
    if "description" in provided:
        description = _clean_optional(payload.description)
        if description != candidate.description:
            candidate.description = description
            changes["description"] = description
    if "photo_path" in provided:
        photo_path = _clean_optional(payload.photo_path)
        if photo_path != candidate.photo_path:
            candidate.photo_path = photo_path
            changes["photo_path"] = photo_path
    if "display_order" in provided:
        if payload.display_order is None:
            raise _error(400, "VALIDATION_ERROR", "ترتیب نمایش نامعتبر است")
        display_order = int(payload.display_order)
        if display_order < 0:
            raise _error(400, "VALIDATION_ERROR", "ترتیب نمایش نامعتبر است")
        if display_order != candidate.display_order:
            candidate.display_order = display_order
            changes["display_order"] = display_order

    if not changes:
        return _candidate_dto(candidate)

    await session.flush()
    await log_audit_event(
        session,
        election_id=election.id,
        actor_type="admin",
        actor_id=str(ctx.admin.id),
        event_type="candidate_updated",
        payload={"candidate_id": str(candidate.id), "changes": changes},
    )
    dto = _candidate_dto(candidate)
    await session.commit()
    return dto


@router.delete("/candidates/{candidate_id}")
async def delete_candidate(
    candidate_id: str,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    candidate, election = await _load_candidate(session, ctx.admin, candidate_id, sync=True)
    if election.state not in EDITABLE_STATES:
        raise _error(409, "ELECTION_LOCKED", "امکان حذف کاندیدا پس از شروع رأی‌گیری وجود ندارد")

    in_use = (
        await session.execute(
            select(func.count(BallotSelection.candidate_id)).where(BallotSelection.candidate_id == candidate.id)
        )
    ).scalar() or 0
    if in_use:
        raise _error(409, "CANDIDATE_IN_USE", "این کاندیدا در برگه‌های رأی ثبت‌شده استفاده شده و قابل حذف نیست")

    await log_audit_event(
        session,
        election_id=election.id,
        actor_type="admin",
        actor_id=str(ctx.admin.id),
        event_type="candidate_deleted",
        payload={"candidate_id": str(candidate.id), "name": candidate.name},
    )
    await session.flush()
    # Core DELETE so the database ON DELETE CASCADE rules apply without the ORM
    # trying to NULL out child foreign keys.
    await session.execute(
        sa.delete(Candidate)
        .where(Candidate.id == candidate.id)
        .execution_options(synchronize_session=False)
    )
    await session.commit()
    return {"message": "کاندیدا حذف شد"}


@router.post("/elections/{election_id}/candidates/reorder")
async def reorder_candidates(
    election_id: str,
    payload: CandidateReorderRequest,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    election = await _load_election(session, ctx.admin, election_id, sync=True)
    if election.state not in EDITABLE_STATES:
        raise _error(409, "ELECTION_LOCKED", "امکان تغییر ترتیب کاندیداها پس از شروع رأی‌گیری وجود ندارد")

    existing = list(
        (await session.execute(select(Candidate).where(Candidate.election_id == election.id))).scalars().all()
    )
    by_id = {str(c.id): c for c in existing}
    ordered: list[Candidate] = []
    seen: set[str] = set()
    for raw in payload.candidate_ids:
        try:
            cid = str(UUID(str(raw)))
        except (ValueError, AttributeError, TypeError):
            raise _error(400, "INVALID_CANDIDATE_ORDER", "فهرست کاندیداها نامعتبر است")
        if cid in seen or cid not in by_id:
            raise _error(400, "INVALID_CANDIDATE_ORDER", "فهرست کاندیداها باید شامل همه کاندیداهای انتخاب باشد")
        seen.add(cid)
        ordered.append(by_id[cid])
    if len(ordered) != len(existing):
        raise _error(400, "INVALID_CANDIDATE_ORDER", "فهرست کاندیداها باید شامل همه کاندیداهای انتخاب باشد")

    for index, candidate in enumerate(ordered):
        candidate.display_order = index

    await session.flush()
    await log_audit_event(
        session,
        election_id=election.id,
        actor_type="admin",
        actor_id=str(ctx.admin.id),
        event_type="candidates_reordered",
        payload={"candidate_ids": [str(c.id) for c in ordered]},
    )
    result = [_candidate_dto(c) for c in ordered]
    await session.commit()
    return result


# ---------------------------------------------------------------------------
# Voters
# ---------------------------------------------------------------------------
def _voter_dto(voter: Voter, participation: VoterParticipation | None, has_draft: bool) -> dict:
    extra = voter.extra_json or {}
    national_code = extra.get("national_code")
    return {
        "id": str(voter.id),
        "election_id": str(voter.election_id),
        "display_name": voter.display_name,
        "mobile": voter.mobile_normalized,
        "national_code": None if national_code is None or str(national_code) == "" else str(national_code),
        "weight": int(voter.weight),
        # Rows stored as LATE_ADDED are surfaced as "active".
        "status": "blocked" if voter.status == VoterStatus.BLOCKED else "active",
        "voted": bool(participation is not None and participation.state == ParticipationState.SUBMITTED),
        "participation_state": (
            participation.state.value if participation is not None else ParticipationState.NOT_STARTED.value
        ),
        "submitted_date": (
            participation.coarse_submitted_date.isoformat()
            if participation is not None and participation.coarse_submitted_date is not None
            else None
        ),
        "has_draft": bool(has_draft),
        "created_at": _iso(voter.created_at),
    }


async def _voter_dto_for(session: AsyncSession, voter: Voter) -> dict:
    participation = (
        await session.execute(
            select(VoterParticipation).where(
                VoterParticipation.voter_id == voter.id,
                VoterParticipation.election_id == voter.election_id,
            )
        )
    ).scalar_one_or_none()
    draft_id = (
        await session.execute(select(DraftSelection.id).where(DraftSelection.voter_id == voter.id))
    ).scalar_one_or_none()
    return _voter_dto(voter, participation, draft_id is not None)


async def _load_voter(
    session: AsyncSession,
    admin: AdminUser,
    voter_id: Any,
    *,
    sync: bool = False,
) -> tuple[Voter, Election]:
    try:
        vid = UUID(str(voter_id))
    except (ValueError, AttributeError, TypeError):
        raise _error(404, "VOTER_NOT_FOUND", "رأی‌دهنده یافت نشد")
    voter = await session.get(Voter, vid)
    if voter is None:
        raise _error(404, "VOTER_NOT_FOUND", "رأی‌دهنده یافت نشد")
    try:
        election = await _load_election(session, admin, str(voter.election_id), sync=sync)
    except HTTPException:
        # Hide voters of elections the admin cannot see.
        raise _error(404, "VOTER_NOT_FOUND", "رأی‌دهنده یافت نشد")
    return voter, election


def _escape_like(value: str) -> str:
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


@router.get("/elections/{election_id}/voters")
async def list_voters(
    election_id: str,
    search: str | None = None,
    status_filter: str | None = Query(None, alias="status"),
    voted: str | None = None,
    page: int = 1,
    page_size: int = 20,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    election = await _load_election(session, ctx.admin, election_id, sync=True)

    page = max(1, int(page or 1))
    page_size = min(max(1, int(page_size or 20)), 100)

    conditions = [Voter.election_id == election.id]

    if search is not None and search.strip():
        pattern = f"%{_escape_like(search.strip())}%"
        conditions.append(
            or_(
                Voter.display_name.ilike(pattern, escape="\\"),
                Voter.mobile_normalized.ilike(pattern, escape="\\"),
                Voter.extra_json["national_code"].astext.ilike(pattern, escape="\\"),
            )
        )

    if status_filter is not None and status_filter.strip():
        status_value = status_filter.strip().lower()
        if status_value == "active":
            conditions.append(Voter.status.in_([VoterStatus.ACTIVE, VoterStatus.LATE_ADDED]))
        elif status_value == "blocked":
            conditions.append(Voter.status == VoterStatus.BLOCKED)
        else:
            raise _error(400, "INVALID_FILTER", "وضعیت نامعتبر است")

    voted_bool: bool | None = None
    if voted is not None and str(voted).strip() != "":
        voted_value = str(voted).strip().lower()
        if voted_value in ("true", "1"):
            voted_bool = True
        elif voted_value in ("false", "0"):
            voted_bool = False
        else:
            raise _error(400, "INVALID_FILTER", "فیلتر رأی‌داده نامعتبر است")

    if voted_bool is True:
        conditions.append(VoterParticipation.state == ParticipationState.SUBMITTED)
    elif voted_bool is False:
        conditions.append(
            or_(
                VoterParticipation.id.is_(None),
                VoterParticipation.state != ParticipationState.SUBMITTED,
            )
        )

    participation_join = sa.and_(
        VoterParticipation.voter_id == Voter.id,
        VoterParticipation.election_id == Voter.election_id,
    )
    draft_join = sa.and_(
        DraftSelection.voter_id == Voter.id,
        DraftSelection.election_id == Voter.election_id,
    )

    rows = (
        await session.execute(
            select(Voter, VoterParticipation, DraftSelection.id)
            .outerjoin(VoterParticipation, participation_join)
            .outerjoin(DraftSelection, draft_join)
            .where(*conditions)
            .order_by(Voter.created_at.asc(), Voter.display_name.asc())
            .offset((page - 1) * page_size)
            .limit(page_size)
        )
    ).all()

    total = (
        await session.execute(
            select(func.count(Voter.id))
            .select_from(Voter)
            .outerjoin(VoterParticipation, participation_join)
            .outerjoin(DraftSelection, draft_join)
            .where(*conditions)
        )
    ).scalar() or 0

    items = [_voter_dto(voter, participation, draft_id is not None) for voter, participation, draft_id in rows]
    return {"items": items, "total": int(total), "page": page, "page_size": page_size}


@router.post("/elections/{election_id}/voters", status_code=201)
async def create_voter(
    election_id: str,
    payload: VoterCreateRequest,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    election = await _load_election(session, ctx.admin, election_id, sync=True)
    if election.state not in VOTER_ADD_STATES:
        raise _error(409, "ELECTION_LOCKED", "امکان افزودن رأی‌دهنده در این وضعیت وجود ندارد")

    display_name = _clean_required(payload.display_name, "نام نمایشی الزامی است", 255, "نام نمایشی")
    mobile = normalize_iranian_mobile(str(payload.mobile))
    if not mobile:
        raise _error(400, "INVALID_MOBILE", "شماره موبایل نامعتبر است")

    weight = 1 if payload.weight is None else int(payload.weight)
    if weight < 1:
        raise _error(400, "INVALID_WEIGHT", "وزن باید عددی مثبت باشد")

    national_code = _clean_national_code(payload.national_code)

    duplicate = (
        await session.execute(
            select(Voter.id).where(
                Voter.election_id == election.id,
                Voter.mobile_normalized == mobile,
            )
        )
    ).scalar_one_or_none()
    if duplicate is not None:
        raise _error(409, "DUPLICATE_MOBILE", "این شماره موبایل قبلاً در این انتخاب ثبت شده است")

    voter_id = uuid4()
    now = _utcnow()
    voter = Voter(
        id=voter_id,
        election_id=election.id,
        display_name=display_name,
        mobile_normalized=mobile,
        weight=weight,
        status=VoterStatus.ACTIVE,
        extra_json=({"national_code": national_code} if national_code else {}),
        created_at=now,
        updated_at=now,
    )
    participation = VoterParticipation(
        voter_id=voter_id,
        election_id=election.id,
        state=ParticipationState.NOT_STARTED,
    )
    session.add(voter)
    session.add(participation)
    await session.flush()

    is_late = election.state in (ElectionState.OPEN, ElectionState.PAUSED)
    await log_audit_event(
        session,
        election_id=election.id,
        actor_type="admin",
        actor_id=str(ctx.admin.id),
        event_type="voter_late_added" if is_late else "voter_created",
        payload={
            "voter_id": str(voter_id),
            "display_name": display_name,
            "mobile": mobile,
            "weight": weight,
            "late_added": is_late,
        },
    )
    dto = await _voter_dto_for(session, voter)
    await session.commit()
    return dto


@router.patch("/voters/{voter_id}")
async def update_voter(
    voter_id: str,
    payload: VoterUpdateRequest,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    voter, election = await _load_voter(session, ctx.admin, voter_id, sync=True)
    if election.state not in EDITABLE_STATES:
        raise _error(409, "ELECTION_LOCKED", "امکان ویرایش رأی‌دهنده پس از شروع رأی‌گیری وجود ندارد")

    provided = payload.model_fields_set
    changes: dict[str, Any] = {}

    if "display_name" in provided:
        display_name = _clean_required(payload.display_name, "نام نمایشی الزامی است", 255, "نام نمایشی")
        if display_name != voter.display_name:
            voter.display_name = display_name
            changes["display_name"] = display_name

    if "weight" in provided:
        if payload.weight is None:
            raise _error(400, "INVALID_WEIGHT", "وزن باید عددی مثبت باشد")
        weight = int(payload.weight)
        if weight < 1:
            raise _error(400, "INVALID_WEIGHT", "وزن باید عددی مثبت باشد")
        if weight != voter.weight:
            voter.weight = weight
            changes["weight"] = weight

    if "national_code" in provided:
        national_code = _clean_national_code(payload.national_code)
        extra = dict(voter.extra_json or {})
        current_code = extra.get("national_code")
        if national_code is None:
            if "national_code" in extra:
                extra.pop("national_code", None)
                voter.extra_json = extra
                changes["national_code"] = None
        elif current_code is None or str(current_code) != national_code:
            extra["national_code"] = national_code
            voter.extra_json = extra
            changes["national_code"] = national_code

    if "status" in provided:
        status_value = (payload.status or "").strip().lower() if isinstance(payload.status, str) else ""
        if status_value not in ("active", "blocked"):
            raise _error(400, "INVALID_STATUS", "وضعیت نامعتبر است")
        desired_status = VoterStatus.BLOCKED if status_value == "blocked" else VoterStatus.ACTIVE
        if desired_status != voter.status:
            voter.status = desired_status
            changes["status"] = status_value
            if desired_status == VoterStatus.BLOCKED:
                # Blocking a voter must invalidate every active voter session.
                await session.execute(
                    sa.update(VoterSession)
                    .where(
                        VoterSession.voter_id == voter.id,
                        VoterSession.revoked_at.is_(None),
                    )
                    .values(revoked_at=_utcnow(), revoked_reason="voter_blocked")
                    .execution_options(synchronize_session=False)
                )

    if not changes:
        return await _voter_dto_for(session, voter)

    if "status" in changes:
        event_type = "voter_blocked" if changes["status"] == "blocked" else "voter_unblocked"
    else:
        event_type = "voter_updated"

    await session.flush()
    await log_audit_event(
        session,
        election_id=election.id,
        actor_type="admin",
        actor_id=str(ctx.admin.id),
        event_type=event_type,
        payload={"voter_id": str(voter.id), "changes": changes},
    )
    dto = await _voter_dto_for(session, voter)
    await session.commit()
    return dto


@router.delete("/voters/{voter_id}")
async def delete_voter(
    voter_id: str,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    voter, election = await _load_voter(session, ctx.admin, voter_id, sync=True)
    if election.state not in EDITABLE_STATES:
        raise _error(409, "ELECTION_LOCKED", "امکان حذف رأی‌دهنده پس از شروع رأی‌گیری وجود ندارد")

    participation = (
        await session.execute(
            select(VoterParticipation).where(
                VoterParticipation.voter_id == voter.id,
                VoterParticipation.election_id == election.id,
            )
        )
    ).scalar_one_or_none()
    if participation is not None and participation.state == ParticipationState.SUBMITTED:
        raise _error(409, "VOTER_ALREADY_VOTED", "این رأی‌دهنده رأی خود را ثبت کرده و قابل حذف نیست")

    await log_audit_event(
        session,
        election_id=election.id,
        actor_type="admin",
        actor_id=str(ctx.admin.id),
        event_type="voter_deleted",
        payload={
            "voter_id": str(voter.id),
            "display_name": voter.display_name,
            "mobile": voter.mobile_normalized,
        },
    )
    await session.flush()
    # Core DELETE so the database ON DELETE CASCADE rules remove participation,
    # draft and session rows (the ORM would try to NULL NOT NULL foreign keys).
    await session.execute(
        sa.delete(Voter)
        .where(Voter.id == voter.id)
        .execution_options(synchronize_session=False)
    )
    await session.commit()
    return {"message": "رأی‌دهنده حذف شد"}


# ---------------------------------------------------------------------------
# Voters import (xlsx / csv)
# ---------------------------------------------------------------------------
def _normalize_label(value: Any) -> str:
    text = _cell_to_str(value).lower()
    text = text.replace("\u064a", "\u06cc").replace("\u0643", "\u06a9").replace("\u200c", " ").replace("_", " ")
    return re.sub(r"\s+", " ", text).strip()


_HEADER_ALIASES: dict[str, list[str]] = {
    "display_name": [
        "display_name", "display name", "name", "full name",
        "نام", "نام نمایشی", "نام و نام خانوادگی", "نام کامل",
    ],
    "mobile": [
        "mobile", "mobile_normalized", "mobile normalized", "phone", "phone number",
        "موبایل", "شماره موبایل", "شماره تلفن", "تلفن همراه", "شماره همراه",
    ],
    "weight": ["weight", "وزن", "متراژ", "متراژ (متر مربع)", "مساحت"],
    "national_code": ["national_code", "national code", "national id", "کد ملی", "کدملی", "شماره ملی"],
}
_HEADER_INDEX: dict[str, str] = {
    _normalize_label(alias): key for key, aliases in _HEADER_ALIASES.items() for alias in aliases
}


def _is_empty_row(row: list[Any]) -> bool:
    for cell in row:
        if cell is None:
            continue
        if isinstance(cell, str) and not cell.strip():
            continue
        return False
    return True


def _cell_at(row: list[Any], index: int | None) -> Any:
    if index is None or index < 0 or index >= len(row):
        return None
    return row[index]


def _read_import_rows(filename: str, content: bytes) -> list[list[Any]]:
    lower = (filename or "").lower()
    if lower.endswith(".xlsx"):
        try:
            import openpyxl

            workbook = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
        except Exception:
            raise _error(400, "INVALID_FILE", "فایل اکسل قابل خواندن نیست")
        try:
            sheet = workbook.active
            if sheet is None:
                raise _error(400, "EMPTY_FILE", "فایل خالی است")
            rows = [list(row) for row in sheet.iter_rows(values_only=True)]
        except HTTPException:
            raise
        except Exception:
            raise _error(400, "INVALID_FILE", "فایل اکسل قابل خواندن نیست")
        finally:
            try:
                workbook.close()
            except Exception:
                pass
        return rows

    if lower.endswith(".csv"):
        text: str | None = None
        for encoding in ("utf-8-sig", "utf-8", "cp1256"):
            try:
                text = content.decode(encoding)
                break
            except UnicodeDecodeError:
                continue
        if text is None:
            raise _error(400, "INVALID_FILE", "فایل CSV قابل خواندن نیست")
        try:
            return [list(row) for row in csv.reader(io.StringIO(text))]
        except csv.Error:
            raise _error(400, "INVALID_FILE", "فایل CSV قابل خواندن نیست")

    raise _error(400, "UNSUPPORTED_FILE_TYPE", "فقط فایل‌های xlsx و csv پشتیبانی می‌شوند")


def _parse_voter_rows(rows: list[list[Any]]) -> list[dict]:
    """Parse and validate import rows; errors are collected per row (never raised)."""
    from app.utils.import_validation import normalize_weight

    first_index: int | None = None
    for index, row in enumerate(rows):
        if not _is_empty_row(row):
            first_index = index
            break
    if first_index is None:
        raise _error(400, "EMPTY_FILE", "فایل خالی است")

    first_row = rows[first_index]
    mapping: dict[str, int] = {}
    for index, cell in enumerate(first_row):
        key = _HEADER_INDEX.get(_normalize_label(cell))
        if key is not None and key not in mapping:
            mapping[key] = index

    if mapping:
        # Header row detected.
        if "mobile" not in mapping or "display_name" not in mapping:
            raise _error(
                400,
                "INVALID_HEADERS",
                "ستون‌های نام و موبایل در ردیف سربرگ شناسایی نشدند",
            )
        data_start = first_index + 1
    else:
        # No recognised header row: assume column order
        # [national_code, mobile, display_name, weight].
        mapping = {"national_code": 0, "mobile": 1, "display_name": 2, "weight": 3}
        data_start = 0

    parsed: list[dict] = []
    for index in range(data_start, len(rows)):
        row = rows[index]
        row_number = index + 1  # 1-based row number in the uploaded file
        if _is_empty_row(row):
            continue

        errors: list[str] = []

        display_name = _cell_to_str(_cell_at(row, mapping.get("display_name")))
        if not display_name:
            errors.append("نام نمایشی خالی است")
        elif len(display_name) > 255:
            errors.append("نام نمایشی نباید بیشتر از ۲۵۵ کاراکتر باشد")

        mobile_raw = _cell_at(row, mapping.get("mobile"))
        mobile: str | None = None
        if mobile_raw is None or _cell_to_str(mobile_raw) == "":
            errors.append("شماره موبایل خالی است")
        else:
            mobile = normalize_iranian_mobile(_cell_to_str(mobile_raw))
            if not mobile:
                errors.append("شماره موبایل نامعتبر است")

        weight: int | None = 1
        if "weight" in mapping:
            weight_raw = _cell_at(row, mapping.get("weight"))
            weight_value, weight_errors, _warnings = normalize_weight(weight_raw)
            weight = weight_value
            errors.extend(weight_errors)

        national_code: str | None = None
        if "national_code" in mapping:
            national_code = _clean_national_code(_cell_at(row, mapping.get("national_code")))

        parsed.append(
            {
                "row": row_number,
                "display_name": display_name,
                "mobile": mobile,
                "weight": weight,
                "national_code": national_code,
                "errors": errors,
            }
        )
    return parsed


@router.post("/elections/{election_id}/voters/import")
async def import_voters(
    election_id: str,
    file: UploadFile = File(...),
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    election = await _load_election(session, ctx.admin, election_id, sync=True)
    if election.state not in EDITABLE_STATES:
        raise _error(409, "ELECTION_LOCKED", "امکان ورود رأی‌دهندگان پس از شروع رأی‌گیری وجود ندارد")

    filename = file.filename or ""
    if not filename.lower().endswith((".xlsx", ".csv")):
        raise _error(400, "UNSUPPORTED_FILE_TYPE", "فقط فایل‌های xlsx و csv پشتیبانی می‌شوند")

    content = await file.read()
    await file.close()
    if not content:
        raise _error(400, "EMPTY_FILE", "فایل خالی است")
    if len(content) > settings.max_upload_size_mb * 1024 * 1024:
        raise _error(
            400,
            "FILE_TOO_LARGE",
            f"حجم فایل نباید بیشتر از {settings.max_upload_size_mb} مگابایت باشد",
        )

    rows = _read_import_rows(filename, content)
    non_empty = sum(1 for row in rows if not _is_empty_row(row))
    if non_empty > settings.max_excel_rows + 1:
        raise _error(400, "TOO_MANY_ROWS", f"حداکثر {settings.max_excel_rows} ردیف داده مجاز است")

    parsed_rows = _parse_voter_rows(rows)

    existing_mobiles = set(
        (
            await session.execute(
                select(Voter.mobile_normalized).where(Voter.election_id == election.id)
            )
        ).scalars().all()
    )
    seen_mobiles = set(existing_mobiles)

    created = 0
    skipped = 0
    errors: list[dict] = []
    now = _utcnow()

    for item in parsed_rows:
        row_number = item["row"]
        if item["errors"]:
            skipped += 1
            for message in item["errors"]:
                errors.append({"row": row_number, "message": message})
            continue
        mobile = item["mobile"]
        if mobile in seen_mobiles:
            skipped += 1
            errors.append({"row": row_number, "message": "شماره موبایل تکراری است"})
            continue
        seen_mobiles.add(mobile)

        voter_id = uuid4()
        national_code = item["national_code"]
        session.add(
            Voter(
                id=voter_id,
                election_id=election.id,
                display_name=item["display_name"],
                mobile_normalized=mobile,
                weight=item["weight"],
                status=VoterStatus.ACTIVE,
                extra_json=({"national_code": national_code} if national_code else {}),
                created_at=now,
                updated_at=now,
            )
        )
        session.add(
            VoterParticipation(
                voter_id=voter_id,
                election_id=election.id,
                state=ParticipationState.NOT_STARTED,
            )
        )
        created += 1

    try:
        await session.flush()
    except IntegrityError:
        await session.rollback()
        raise _error(409, "IMPORT_CONFLICT", "برخی شماره موبایل‌ها هم‌زمان ثبت شده‌اند؛ دوباره تلاش کنید")

    await log_audit_event(
        session,
        election_id=election.id,
        actor_type="admin",
        actor_id=str(ctx.admin.id),
        event_type="voters_imported",
        payload={
            "created": created,
            "skipped": skipped,
            "errors_count": len(errors),
            "filename": filename,
        },
    )
    await session.commit()
    return {"created": created, "skipped": skipped, "errors": errors}


# ---------------------------------------------------------------------------
# Results (admin live view) + exports
# ---------------------------------------------------------------------------
def _live_results_payload(election: Election, scores, now: datetime) -> dict:
    rules = election.rules_json or {}
    max_selections = _as_int(rules.get("max_selections"), settings.default_max_selections)
    winners_count = _as_int(rules.get("winners_count"), max_selections)
    show_live_results = bool((election.settings_json or {}).get("show_live_results", True))
    total_votes = int(scores.total_voted)
    total_voters = int(scores.total_voters)
    participation_rate = round(total_votes / total_voters * 100, 1) if total_voters else 0.0

    return {
        "election": {
            "id": str(election.id),
            "title": election.title,
            "state": election.state.value,
            "maxSelections": max_selections,
            "winnersCount": winners_count,
        },
        "results": [
            {
                "candidateId": str(c.candidate_id),
                "candidateName": c.candidate_name,
                "score": int(c.score),
                "voteCount": int(c.voter_count),
                "rank": int(c.rank),
                "isWinner": bool(c.rank <= winners_count),
            }
            for c in scores.candidates
        ],
        "totalVotes": total_votes,
        "totalVoters": total_voters,
        "participationRate": participation_rate,
        "lastUpdated": _iso(now),
        "snapshotId": election.finalized_hash if election.state == ElectionState.FINALIZED else None,
        "showLiveResults": show_live_results,
        # Admin additions (docs/ADMIN_API_CONTRACT.md §1.7).
        "winners_count": winners_count,
        "show_live_results": show_live_results,
    }


@router.get("/elections/{election_id}/results/live")
async def admin_live_results(
    election_id: str,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    election = await _load_election(session, ctx.admin, election_id, sync=True)
    # compute_scores opens its own session: make sure synced state/ballots are committed.
    await session.commit()
    scores = await compute_scores(election.id)
    return _live_results_payload(election, scores, _utcnow())


def _export_filename(prefix: str, slug: str) -> str:
    safe = re.sub(r"[^a-z0-9-]+", "-", (slug or "").lower()).strip("-") or "election"
    return f"{prefix}-{safe}.xlsx"


def _load_export_callable(name: str):
    """Lazily resolve an export service function (owned by another module)."""
    try:
        from app.services import exports as export_service
    except Exception:
        export_service = None
    fn = getattr(export_service, name, None) if export_service is not None else None
    if fn is None:
        raise _error(503, "EXPORT_UNAVAILABLE", "سرویس خروجی اکسل در دسترس نیست")
    return fn


async def _serve_export(
    session: AsyncSession,
    ctx: AdminContext,
    election: Election,
    *,
    export_type: str,
    filename: str,
    export_fn_name: str,
):
    fn = _load_export_callable(export_fn_name)
    # The export service opens its own session; persist any lazy state first.
    await session.commit()
    data = await fn(election.id)
    data = bytes(data)

    await log_audit_event(
        session,
        election_id=election.id,
        actor_type="admin",
        actor_id=str(ctx.admin.id),
        event_type="export_generated",
        payload={
            "type": export_type,
            "format": "xlsx",
            "filename": filename,
            "size_bytes": len(data),
        },
    )
    await session.commit()

    return Response(
        content=data,
        media_type=XLSX_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/elections/{election_id}/voters/export.xlsx")
async def export_voters(
    election_id: str,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    election = await _load_election(session, ctx.admin, election_id, sync=True)
    return await _serve_export(
        session,
        ctx,
        election,
        export_type="voters",
        filename=_export_filename("voters", election.public_slug),
        export_fn_name="export_participation_excel",
    )


@router.get("/elections/{election_id}/exports/results.xlsx")
async def export_results(
    election_id: str,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    election = await _load_election(session, ctx.admin, election_id, sync=True)
    return await _serve_export(
        session,
        ctx,
        election,
        export_type="results",
        filename=_export_filename("results", election.public_slug),
        export_fn_name="export_results_excel",
    )


@router.get("/elections/{election_id}/exports/participation.xlsx")
async def export_participation(
    election_id: str,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    election = await _load_election(session, ctx.admin, election_id, sync=True)
    return await _serve_export(
        session,
        ctx,
        election,
        export_type="participation",
        filename=_export_filename("participation", election.public_slug),
        export_fn_name="export_participation_excel",
    )


@router.get("/elections/{election_id}/exports/audit.xlsx")
async def export_audit(
    election_id: str,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    election = await _load_election(session, ctx.admin, election_id, sync=True)
    return await _serve_export(
        session,
        ctx,
        election,
        export_type="audit",
        filename=_export_filename("audit", election.public_slug),
        export_fn_name="export_audit_excel",
    )


@router.get("/elections/{election_id}/exports/history")
async def export_history(
    election_id: str,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    election = await _load_election(session, ctx.admin, election_id, sync=True)
    logs = (
        await session.execute(
            select(AuditLog)
            .where(
                AuditLog.election_id == election.id,
                AuditLog.event_type == "export_generated",
            )
            .order_by(AuditLog.created_at.desc())
        )
    ).scalars().all()

    actor_ids: list[UUID] = []
    for log in logs:
        if log.actor_id:
            try:
                actor_ids.append(UUID(str(log.actor_id)))
            except (ValueError, TypeError):
                continue
    emails: dict[str, str] = {}
    if actor_ids:
        rows = (
            await session.execute(
                select(AdminUser.id, AdminUser.email).where(AdminUser.id.in_(set(actor_ids)))
            )
        ).all()
        emails = {str(row[0]): row[1] for row in rows}

    items = []
    for log in logs:
        payload = log.payload_json or {}
        if log.actor_id:
            created_by = emails.get(str(log.actor_id), str(log.actor_id))
        else:
            created_by = log.actor_type
        items.append(
            {
                "id": str(log.id),
                "type": payload.get("type", ""),
                "format": payload.get("format", "xlsx"),
                "filename": payload.get("filename", ""),
                "created_at": _iso(log.created_at),
                "created_by": created_by,
            }
        )
    return {"items": items}


# ---------------------------------------------------------------------------
# Settings / organization
# ---------------------------------------------------------------------------
def _settings_response(admin: AdminUser, organization: Organization) -> dict:
    return {
        "organization": {
            "id": str(organization.id),
            "name": organization.name,
            "slug": organization.slug,
            "settings_json": dict(organization.settings_json or {}),
        },
        "admin": _admin_dto(admin, organization),
    }


@router.get("/settings")
async def get_admin_settings(ctx: AdminContext = Depends(require_admin)):
    return _settings_response(ctx.admin, ctx.organization)


@router.patch("/settings")
async def update_admin_settings(
    payload: SettingsUpdateRequest,
    ctx: AdminContext = Depends(require_admin),
    session: AsyncSession = Depends(get_session),
):
    organization = ctx.organization
    provided = payload.model_fields_set
    changes: dict[str, Any] = {}

    if "organization_name" in provided:
        name = _clean_required(payload.organization_name, "نام سازمان الزامی است", 255, "نام سازمان")
        if name != organization.name:
            organization.name = name
            changes["organization_name"] = name

    if "settings_json" in provided:
        if payload.settings_json is None:
            raise _error(400, "VALIDATION_ERROR", "تنظیمات باید یک شیء باشد")
        current_settings = dict(organization.settings_json or {})
        merged = {**current_settings, **payload.settings_json}
        if merged != current_settings:
            organization.settings_json = merged
            changes["settings_json"] = payload.settings_json

    if not changes:
        return _settings_response(ctx.admin, organization)

    await session.flush()
    await log_audit_event(
        session,
        election_id=None,
        actor_type="admin",
        actor_id=str(ctx.admin.id),
        event_type="settings_changed",
        payload={
            "organization_id": str(organization.id),
            "changes": changes,
        },
    )
    await session.commit()
    return _settings_response(ctx.admin, organization)
