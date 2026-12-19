#!/usr/bin/env python3
# HiShot Tally — Create an organization and an admin user.
#
# Safe for production: creates no demo election, voters or candidates.
# Run inside the backend container:
#   docker compose -f infra/docker/docker-compose.prod.yml exec backend \
#       python scripts/create_admin.py
# (or pass --email/--password/--org-name/--org-slug non-interactively).

import argparse
import asyncio
import getpass
import os
import sys

from sqlalchemy import select

# Works both in Docker (/app) and when run from the backend directory.
sys.path.insert(0, os.environ.get("HISHOT_APP_DIR", "/app"))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "backend"))

from app.core.database import close_db, create_session, init_db  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.models.admin import AdminRole, AdminUser  # noqa: E402
from app.models.organization import Organization  # noqa: E402


async def create_admin(args: argparse.Namespace) -> int:
    init_db()
    session = create_session()
    try:
        org = (
            await session.execute(select(Organization).where(Organization.slug == args.org_slug))
        ).scalar_one_or_none()
        if org is None:
            org = Organization(
                name=args.org_name,
                slug=args.org_slug,
                settings_json={"timezone": "Asia/Tehran"},
            )
            session.add(org)
            await session.flush()
            print(f"Created organization: {org.name} ({org.slug})")
        else:
            print(f"Using existing organization: {org.name} ({org.slug})")

        existing = (
            await session.execute(select(AdminUser).where(AdminUser.email == args.email))
        ).scalar_one_or_none()
        if existing is not None:
            print(
                f"ERROR: an admin with email {args.email} already exists "
                f"(role={existing.role}, organization_id={existing.organization_id}).",
                file=sys.stderr,
            )
            return 1

        role = AdminRole(args.role)
        admin = AdminUser(
            organization_id=org.id,
            email=args.email,
            password_hash=hash_password(args.password),
            role=role,
            is_superadmin=(role == AdminRole.SUPER_ADMIN),
            is_active=True,
            totp_enforced=False,
            must_change_password=False,
        )
        session.add(admin)
        await session.commit()
        print(f"Created admin: {args.email} (role={role.value})")
        print("TOTP is not enforced for this account. Store the password securely.")
        return 0
    except Exception:
        await session.rollback()
        raise
    finally:
        await session.close()
        await close_db()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Create an organization and admin user.")
    parser.add_argument("--email", default=os.environ.get("ADMIN_EMAIL", ""))
    parser.add_argument("--password", default=os.environ.get("ADMIN_PASSWORD", ""))
    parser.add_argument("--org-name", default=os.environ.get("ADMIN_ORG_NAME", "سازمان اصلی"))
    parser.add_argument("--org-slug", default=os.environ.get("ADMIN_ORG_SLUG", "main"))
    parser.add_argument(
        "--role",
        default=os.environ.get("ADMIN_ROLE", "superadmin"),
        choices=["superadmin", "election_admin", "observer"],
    )
    args = parser.parse_args()

    if not args.email:
        args.email = input("Admin email: ").strip()
    if not args.password:
        first = getpass.getpass("Admin password (min 12 chars): ")
        second = getpass.getpass("Repeat password: ")
        if first != second:
            print("ERROR: passwords do not match.", file=sys.stderr)
            raise SystemExit(2)
        args.password = first
    if len(args.password) < 12:
        print("ERROR: password must be at least 12 characters.", file=sys.stderr)
        raise SystemExit(2)
    if not args.email or "@" not in args.email:
        print("ERROR: a valid email is required.", file=sys.stderr)
        raise SystemExit(2)
    if not args.org_slug.strip():
        print("ERROR: organization slug is required.", file=sys.stderr)
        raise SystemExit(2)
    return args


if __name__ == "__main__":
    raise SystemExit(asyncio.run(create_admin(parse_args())))
