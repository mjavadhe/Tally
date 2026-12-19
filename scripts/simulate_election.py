#!/usr/bin/env python3
# HiShot Tally — Election Simulation Script
# Creates a realistic election, simulates voting, and verifies results

import asyncio
import random
import sys
from datetime import datetime, timedelta
from uuid import uuid4

from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

# Add backend to path
sys.path.insert(0, "/app")

from app.core.config import settings
from app.core.database import init_db, create_session, Base
from app.core.security import hash_password, generate_receipt_code, hash_receipt_code, current_date_tehran
from app.models.organization import Organization
from app.models.election import Election, ElectionState
from app.models.admin import AdminUser, AdminRole
from app.models.voter import Voter, VoterStatus
from app.models.candidate import Candidate
from app.models.voter_participation import VoterParticipation, ParticipationState
from app.models.ballot import Ballot, BallotSelection
from app.models.voter_session import VoterSession
from app.services.scoring import compute_scores
import pendulum


async def simulate_election():
    """Run a complete election simulation."""
    print("🚀 Starting HiShot Tally Election Simulation")
    print("=" * 60)

    init_db()
    session = create_session()

    try:
        # ============================================================
        # 1. Create Organization
        # ============================================================
        org = Organization(
            name="مجمع پزشکان تهران",
            slug="tehran-physicians",
            settings_json={"timezone": "Asia/Tehran"},
        )
        session.add(org)
        await session.flush()
        print(f"✅ Organization created: {org.name} ({org.id})")

        # ============================================================
        # 2. Create Super Admin
        # ============================================================
        admin = AdminUser(
            organization_id=org.id,
            email="admin@hishot.example",
            password_hash=hash_password("SecurePass123!"),
            role=AdminRole.SUPER_ADMIN,
            is_superadmin=True,
            totp_enforced=True,
        )
        session.add(admin)
        await session.flush()
        print(f"✅ Super Admin created: {admin.email}")

        # ============================================================
        # 3. Create Election
        # ============================================================
        election = Election(
            organization_id=org.id,
            title="انتخاب هیئت مدیره سال ۱۴۰۵",
            description="رای‌دهی برای انتخاب ۵ عضو هیئت مدیره مجمع پزشکان",
            welcome_message="به نشست سالانه مجمع پزشکان تهران خوش آمدید. لطفاً کاندیدان‌های مورد نظر خود را انتخاب کنید.",
            state=ElectionState.OPEN,
            rules_json={
                "max_selections": 5,
                "winners_count": 5,
                "tiebreak_rule": "voters_count_then_lottery",
                "ballot_order": "randomized_per_voter",
                "empty_ballot_allowed": True,
            },
            settings_json={
                "branding": {
                    "organization_name": "مجمع پزشکان تهران",
                    "primary_color": "#00b4d8",
                }
            },
            timezone="Asia/Tehran",
            scheduled_open_at=pendulum.now("Asia/Tehran").subtract(hours=1),
            public_slug="tehran-board-1405",
        )
        session.add(election)
        await session.flush()
        print(f"✅ Election created: {election.title} ({election.id})")

        # ============================================================
        # 4. Create Candidates (12)
        # ============================================================
        candidate_names = [
            "دکتر فاطمه علوی", "دکتر محمد رضایی", "دکتر سارا کریمی",
            "دکتر علی محمدی", "دکتر زهرا احمدی", "دکتر حسینکریمی",
            "دکتر نarges حسینی", "دکتر رضا نقوی", "دکتر مریم صادقی",
            "دکتر امیر رحیمی", "دکتر لیلا محمدی", "دکتر سجاد قهرمانی",
        ]
        specialties = [
            "قلب و عروق", "مغز و اعصاب", "کودکان", "داخلی",
            "پوست و مو", "چشم", "جراحی عمومی", "اورولوژی",
            " ارتوپدی", "انف و حلق و گلو", "روانپزشکی", "تصویربرداری",
        ]

        candidates = []
        for i, (name, spec) in enumerate(zip(candidate_names, specialties)):
            c = Candidate(
                election_id=election.id,
                name=name,
                description=f"متخصص {spec}",
                display_order=i,
            )
            session.add(c)
            candidates.append(c)
        await session.flush()
        print(f"✅ {len(candidates)} candidates created")

        # ============================================================
        # 5. Create Voters (~100) with realistic weight distribution
        # ============================================================
        # Weight distribution: mostly 20-150 m², some larger clinics
        weights = []
        for _ in range(100):
            # Mixture: 60% small (20-50), 30% medium (50-100), 10% large (100-300)
            r = random.random()
            if r < 0.6:
                w = random.randint(20, 50)
            elif r < 0.9:
                w = random.randint(50, 100)
            else:
                w = random.randint(100, 300)
            weights.append(w)

        voters = []
        for i, weight in enumerate(weights):
            # Generate unique mobile
            mobile = f"09{random.randint(100000000, 999999999):09d}"
            voter = Voter(
                election_id=election.id,
                display_name=f"دکتر بیمار{i+1:03d}",
                mobile_normalized=mobile,
                weight=weight,
                status=VoterStatus.ACTIVE,
            )
            session.add(voter)
            voters.append(voter)
        await session.flush()
        print(f"✅ {len(voters)} voters created (weight range: {min(weights)}-{max(weights)} m²)")

        # Create participation records
        for voter in voters:
            participation = VoterParticipation(
                voter_id=voter.id,
                election_id=election.id,
                state=ParticipationState.NOT_STARTED,
            )
            session.add(participation)

        # ============================================================
        # 6. Simulate Voting
        # ============================================================
        print("\n🗳️  Simulating voting...")

        # Voting pattern: peak in first 30 minutes, then taper
        voted_voters = random.sample(voters, k=int(len(voters) * 0.85))  # 85% turnout
        voted_voters.sort(key=lambda v: random.random())  # Random order

        base_time = pendulum.now("Asia/Tehran").subtract(minutes=45)

        for idx, voter in enumerate(voted_voters):
            # Time distribution
            if idx < len(voted_voters) * 0.5:
                # First half: concentrated in first 20 minutes
                minutes_offset = random.uniform(0, 20)
            elif idx < len(voted_voters) * 0.8:
                # Next 30%: minutes 20-35
                minutes_offset = random.uniform(20, 35)
            else:
                # Last 20%: minutes 35-45
                minutes_offset = random.uniform(35, 45)

            vote_time = base_time.add(minutes=minutes_offset)

            # Select candidates (1 to max_selections)
            max_sel = election.max_selections
            num_selections = random.randint(1, max_sel)
            selected_candidates = random.sample(candidates, num_selections)

            # Create ballot
            receipt_code = generate_receipt_code()
            receipt_hash = hash_receipt_code(receipt_code)

            ballot = Ballot(
                election_id=election.id,
                weight=voter.weight,
                receipt_hash=receipt_hash,
                submitted_date=vote_time.date(),
                idempotency_key=f"idem_{uuid4().hex[:24]}",
            )
            session.add(ballot)
            await session.flush()

            for cand in selected_candidates:
                selection = BallotSelection(ballot_id=ballot.id, candidate_id=cand.id)
                session.add(selection)

            # Update participation
            participation_result = await session.execute(
                select(VoterParticipation).where(
                    VoterParticipation.voter_id == voter.id,
                    VoterParticipation.election_id == election.id,
                )
            )
            participation = participation_result.scalar_one()
            participation.state = ParticipationState.SUBMITTED
            participation.weight_snapshot = voter.weight
            participation.coarse_submitted_date = vote_time.date()

            if idx % 20 == 0:
                print(f"   Processed {idx+1}/{len(voted_voters)} ballots...")

        await session.commit()
        print(f"✅ {len(voted_voters)} ballots cast")

        # ============================================================
        # 7. Verify Results
        # ============================================================
        print("\n🔍 Verifying results...")
        results = await compute_scores(election.id)

        print(f"\n📊 ELECTION RESULTS: {election.title}")
        print(f"   Total voters: {results.total_voters}")
        print(f"   Total voted:  {results.total_voted} ({results.total_voted/results.total_voters*100:.1f}%)")
        print(f"   Winners:      Top {results.winners_cutoff_rank}")
        print()

        print("RANK | CANDIDATE                    | SCORE  | VOTERS | STATUS")
        print("-" * 75)
        for c in results.candidates:
            status = "🏆 WINNER" if c.rank <= results.winners_cutoff_rank else ""
            print(f"{c.rank:4d} | {c.candidate_name:30s} | {c.score:6d} | {c.voter_count:6d} | {status}")

        if results.ties:
            print("\n⚠️  TIES DETECTED:")
            for tie in results.ties:
                print(f"   Score {tie['score']}, Voters {tie['voter_count']}:")
                for c in tie['candidates']:
                    print(f"      - {c['name']} ({c['id']})")

        # ============================================================
        # 8. Independent Verification (brute force)
        # ============================================================
        print("\n🧮 Independent verification...")
        await verify_independent(session, election.id, candidates, voted_voters)

        print("\n✅ Simulation completed successfully!")
        return True

    except Exception as e:
        print(f"\n❌ Simulation failed: {e}")
        import traceback
        traceback.print_exc()
        return False
    finally:
        await session.close()


async def verify_independent(session: AsyncSession, election_id, candidates, voted_voters):
    """Brute-force verification of scores."""
    from app.models.ballot import Ballot, BallotSelection
    from sqlalchemy import select

    # Get all ballots
    result = await session.execute(
        select(Ballot).where(Ballot.election_id == election_id)
    )
    ballots = result.scalars().all()

    # Get selections per ballot
    ballot_selections = {}
    for ballot in ballots:
        sel_result = await session.execute(
            select(BallotSelection).where(BallotSelection.ballot_id == ballot.id)
        )
        ballot_selections[ballot.id] = [s.candidate_id for s in sel_result.scalars()]

    # Compute scores manually
    manual_scores = {c.id: 0 for c in candidates}
    manual_voter_counts = {c.id: 0 for c in candidates}

    for ballot in ballots:
        for cand_id in ballot_selections.get(ballot.id, []):
            manual_scores[cand_id] += ballot.weight
            manual_voter_counts[cand_id] += 1

    # Compare with engine
    engine_result = await compute_scores(election_id)

    matches = True
    for c in engine_result.candidates:
        if manual_scores[c.candidate_id] != c.score:
            print(f"   ❌ MISMATCH: {c.candidate_name} - Engine: {c.score}, Manual: {manual_scores[c.candidate_id]}")
            matches = False
        if manual_voter_counts[c.candidate_id] != c.voter_count:
            print(f"   ❌ VOTER COUNT MISMATCH: {c.candidate_name} - Engine: {c.voter_count}, Manual: {manual_voter_counts[c.candidate_id]}")
            matches = False

    if matches:
        print("   ✅ All scores match independent computation")
    else:
        print("   ❌ Verification FAILED")

    return matches


if __name__ == "__main__":
    success = asyncio.run(simulate_election())
    sys.exit(0 if success else 1)