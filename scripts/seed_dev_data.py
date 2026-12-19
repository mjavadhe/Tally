#!/usr/bin/env python3
# HiShot Tally — Development Data Seeding

import asyncio
import sys
from uuid import uuid4

from sqlalchemy import select

sys.path.insert(0, "/app")

from app.core.config import settings
from app.core.database import init_db, create_session
from app.core.security import hash_password
from app.models.organization import Organization
from app.models.election import Election, ElectionState
from app.models.admin import AdminUser, AdminRole
from app.models.voter import Voter, VoterStatus
from app.models.candidate import Candidate
from app.models.voter_participation import VoterParticipation, ParticipationState
import pendulum


async def seed_dev_data():
    """Seed development database with test data."""
    print("🌱 Seeding development data...")

    init_db()
    session = create_session()

    try:
        # Check if already seeded
        existing_org = await session.execute(select(Organization).limit(1))
        if existing_org.scalar_one_or_none():
            print("   Database already seeded, skipping")
            return

        # Organization
        org = Organization(
            name="مجمع پزشکان تست",
            slug="test-physicians",
            settings_json={"timezone": "Asia/Tehran"},
        )
        session.add(org)
        await session.flush()

        # Super Admin
        admin = AdminUser(
            organization_id=org.id,
            email="admin@test.local",
            password_hash=hash_password("TestPass123!"),
            role=AdminRole.SUPER_ADMIN,
            is_superadmin=True,
            # TOTP is only enforced once a secret has been enrolled. The dev
            # admin has no TOTP secret, so keep the flag consistent (false).
            totp_enforced=False,
        )
        session.add(admin)

        # Election Admin
        election_admin = AdminUser(
            organization_id=org.id,
            email="election@test.local",
            password_hash=hash_password("TestPass123!"),
            role=AdminRole.ELECTION_ADMIN,
            is_superadmin=False,
        )
        session.add(election_admin)

        # Election (DRAFT state for testing wizard)
        election = Election(
            organization_id=org.id,
            title="انتخاب هیئت مدیره تست",
            description="انتخاب تستی برای توسعه",
            welcome_message="به انتخاب تست خوش آمدید.",
            state=ElectionState.DRAFT,
            rules_json={
                "max_selections": 5,
                "winners_count": 5,
                "tiebreak_rule": "voters_count_then_lottery",
                "ballot_order": "randomized_per_voter",
                "empty_ballot_allowed": True,
            },
            settings_json={"branding": {"organization_name": "مجمع پزشکان تست"}},
            timezone="Asia/Tehran",
            public_slug="test-election-001",
        )
        session.add(election)
        await session.flush()

        # Candidates (5 for testing)
        candidate_data = [
            ("دکتر فاطمه علوی", "قلب و عروق"),
            ("دکتر محمد رضایی", "مغز و اعصاب"),
            ("دکتر سارا کریمی", "کودکان"),
            ("دکتر علی محمدی", "داخلی"),
            ("دکتر زهرا احمدی", "پوست و مو"),
        ]
        for i, (name, spec) in enumerate(candidate_data):
            c = Candidate(
                election_id=election.id,
                name=name,
                description=f"متخصص {spec}",
                display_order=i,
            )
            session.add(c)

        # Voters (10 for testing)
        for i in range(10):
            mobile = f"09{123456789 + i:09d}"
            voter = Voter(
                election_id=election.id,
                display_name=f"دکتر تست {i+1:02d}",
                mobile_normalized=mobile,
                weight=50 + (i * 10),  # 50, 60, 70, ...
                status=VoterStatus.ACTIVE,
            )
            session.add(voter)

        await session.flush()

        # Participation records
        voters_result = await session.execute(
            select(Voter).where(Voter.election_id == election.id)
        )
        for voter in voters_result.scalars():
            participation = VoterParticipation(
                voter_id=voter.id,
                election_id=election.id,
                state=ParticipationState.NOT_STARTED,
            )
            session.add(participation)

        await session.commit()
        print("✅ Development data seeded successfully!")
        print(f"   Organization: {org.name}")
        print(f"   Election: {election.title} ({election.public_slug})")
        print(f"   Admin: admin@test.local / TestPass123!")
        print(f"   Election Admin: election@test.local / TestPass123!")

    except Exception as e:
        print(f"❌ Seeding failed: {e}")
        import traceback
        traceback.print_exc()
        raise
    finally:
        await session.close()


if __name__ == "__main__":
    asyncio.run(seed_dev_data())