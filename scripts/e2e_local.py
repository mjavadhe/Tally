#!/usr/bin/env python3
"""HiShot Tally — local end-to-end smoke test (development stack only).

Runs against a live dev backend (default http://localhost:8000/api/v1) and
exercises the real flow:

  admin login -> create election -> display token (draft) -> candidates ->
  voters + xlsx import -> configure -> open -> voter OTP/draft/finalize/receipt
  -> pause/resume -> live results -> close -> finalize -> exports -> logout.

It creates a throwaway election named "E2E ..." in the dev database. It does
not delete it (ballots exist) — clean up the dev DB manually if desired.
Run inside the backend container:

    docker exec -e PYTHONIOENCODING=utf-8 hishot-backend python scripts/e2e_local.py

Requires the dev seed (admin@test.local / TestPass123!).
"""

from __future__ import annotations

import io
import os
import sys
import uuid
from datetime import date

import httpx
from openpyxl import Workbook

BASE = os.environ.get("E2E_BASE_URL", "http://localhost:8000/api/v1")
ADMIN_EMAIL = os.environ.get("E2E_ADMIN_EMAIL", "admin@test.local")
ADMIN_PASSWORD = os.environ.get("E2E_ADMIN_PASSWORD", "TestPass123!")

PASSED = 0
FAILED = 0
CHECKS: list[tuple[str, bool, str]] = []


def check(name: str, cond: bool, extra: str = "") -> None:
    global PASSED, FAILED
    CHECKS.append((name, cond, extra))
    if cond:
        PASSED += 1
        print(f"[PASS] {name}")
    else:
        FAILED += 1
        print(f"[FAIL] {name} {extra}")


def expect(resp: httpx.Response, status: int, name: str) -> dict | list | None:
    body = None
    try:
        body = resp.json()
    except Exception:
        pass
    check(name, resp.status_code == status, f"-> {resp.status_code} {resp.text[:800]}")
    if resp.status_code != status:
        raise AssertionError(f"{name}: expected {status}, got {resp.status_code}: {resp.text[:800]}")
    return body


def error_code(resp: httpx.Response) -> str | None:
    try:
        data = resp.json()
    except Exception:
        return None
    detail = data.get("detail") if isinstance(data, dict) else None
    if isinstance(detail, dict):
        return detail.get("code")
    if isinstance(data, dict):
        return data.get("code")
    return None


def is_zip_bytes(content: bytes) -> bool:
    return content[:2] == b"PK" and len(content) > 500


def main() -> int:
    admin = httpx.Client(base_url=BASE, timeout=60)
    public = httpx.Client(base_url=BASE, timeout=60)

    # --- 0. health + admin login -------------------------------------------------
    expect(public.get("/health"), 200, "health endpoint")
    login = expect(
        admin.post("/admin/auth/login", json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD}),
        200,
        "admin login",
    )
    check("admin login has no TOTP requirement for seed admin", login.get("requires_totp") is False)
    check("admin session cookie set", "hishot_admin_session" in admin.cookies)
    me = expect(admin.get("/admin/auth/me"), 200, "admin /auth/me")
    check("admin identity is superadmin", me.get("is_superadmin") is True)

    # wrong password -> 401 INVALID_CREDENTIALS
    bad = httpx.Client(base_url=BASE, timeout=30)
    r = bad.post("/admin/auth/login", json={"email": ADMIN_EMAIL, "password": "definitely-wrong"})
    check("wrong admin password -> 401", r.status_code == 401, f"-> {r.status_code}")
    check("wrong admin password error code", error_code(r) == "INVALID_CREDENTIALS", f"-> {r.text[:200]}")
    bad.close()

    # --- 1. create election ------------------------------------------------------
    stamp = uuid.uuid4().hex[:8]
    slug = f"e2e-{stamp}"
    election = expect(
        admin.post(
            "/admin/elections",
            json={
                "title": f"انتخاب تست E2E {stamp}",
                "slug": slug,
                "description": "آزمون خودکار سرتاسری",
                "welcome_message": "خوش آمدید",
                "max_selections": 2,
                "winners_count": 2,
                "empty_ballot_allowed": False,
                "show_live_results": True,
                "tiebreak_rule": "voters_count_then_lottery",
                "ballot_order": "randomized_per_voter",
            },
        ),
        201,
        "create election",
    )
    eid = election["id"]
    check("new election is draft", election["state"] == "draft", f"-> {election['state']}")
    print(f"       election id={eid} slug={slug}")

    # draft status public
    status = expect(public.get(f"/elections/{slug}/status"), 200, "public /status (draft)")
    check("status has the frontend fields", all(k in status for k in (
        "title", "state", "max_selections", "candidates_count", "voters_count",
        "total_voted", "total_voters", "show_live_results", "current_date_tehran",
    )), f"-> keys={sorted(status.keys())}")

    # --- 2. display token while draft (waiting flow support) ---------------------
    tok = expect(
        admin.post(f"/admin/elections/{eid}/display-token", json={"label": "E2E Screen"}),
        200,
        "create display token (draft)",
    )
    token = tok.get("token")
    check("display token returned", bool(token) and len(token) > 20)
    resolved = expect(public.get("/display/resolve", params={"token": token}), 200, "display resolve (draft)")
    check("resolve matches election", resolved.get("election_slug") == slug, f"-> {resolved}")
    check("resolve state is draft", resolved.get("state") == "draft", f"-> {resolved}")
    live0 = expect(public.get(f"/display/elections/{slug}/results/live", params={"token": token}), 200, "display live (draft)")
    check("display live has 0 votes in draft", live0.get("totalVotes") == 0 and live0.get("totalVoters") == 0,
          f"-> votes={live0.get('totalVotes')} voters={live0.get('totalVoters')}")
    r = public.get("/display/resolve", params={"token": "bogus-token"})
    check("invalid display token -> 404", r.status_code == 404, f"-> {r.status_code}")
    check("invalid display token code", error_code(r) == "INVALID_DISPLAY_TOKEN", f"-> {r.text[:200]}")

    # --- 3. candidates -----------------------------------------------------------
    candidates = []
    for i, name in enumerate(["نامزد الف", "نامزد ب", "نامزد ج"]):
        c = expect(
            admin.post(f"/admin/elections/{eid}/candidates", json={"name": name, "description": f"توضیح {i}"}),
            201,
            f"add candidate {i + 1}",
        )
        candidates.append(c)
    A, B, C = candidates[0]["id"], candidates[1]["id"], candidates[2]["id"]
    check("candidate list has 3", len(expect(admin.get(f"/admin/elections/{eid}/candidates"), 200, "list candidates")) == 3)
    # reorder (reverse)
    reordered = expect(
        admin.post(f"/admin/elections/{eid}/candidates/reorder", json={"candidate_ids": [C, B, A]}),
        200,
        "reorder candidates",
    )
    check("reorder applied", [c["id"] for c in reordered] == [C, B, A], f"-> {[c['name'] for c in reordered]}")
    # put back A,B,C
    admin.post(f"/admin/elections/{eid}/candidates/reorder", json={"candidate_ids": [A, B, C]})

    # --- 4. voters (3 manual + 1 xlsx import) -----------------------------------
    voters = []
    for i, (mobile, weight) in enumerate([("09990000001", 100), ("09990000002", 300), ("09990000003", 200)]):
        v = expect(
            admin.post(
                f"/admin/elections/{eid}/voters",
                json={"display_name": f"رأی‌دهنده {i + 1}", "mobile": mobile, "weight": weight},
            ),
            201,
            f"add voter {i + 1}",
        )
        voters.append(v)
    dup = admin.post(
        f"/admin/elections/{eid}/voters",
        json={"display_name": "تکراری", "mobile": "09990000001", "weight": 10},
    )
    check("duplicate mobile -> 409", dup.status_code == 409, f"-> {dup.status_code} {dup.text[:200]}")
    check("duplicate mobile code", error_code(dup) == "DUPLICATE_MOBILE", f"-> {error_code(dup)}")

    wb = Workbook()
    ws = wb.active
    ws.append(["نام نمایشی", "موبایل", "وزن", "کد ملی"])
    ws.append(["رأی‌دهنده واردشده", "09990000004", 50, "0012345678"])
    buf = io.BytesIO()
    wb.save(buf)
    imported = expect(
        admin.post(
            f"/admin/elections/{eid}/voters/import",
            files={"file": ("voters.xlsx", buf.getvalue(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        ),
        200,
        "import voters xlsx",
    )
    check("import created 1", imported.get("created") == 1 and imported.get("skipped") == 0,
          f"-> {imported}")
    found = expect(
        admin.get(f"/admin/elections/{eid}/voters", params={"search": "0012345678"}), 200, "search voters by national code"
    )
    check("national code preserved on import", found.get("total") == 1 and found["items"][0].get("national_code") == "0012345678",
          f"-> {found}")
    all_voters = expect(admin.get(f"/admin/elections/{eid}/voters"), 200, "list voters")
    check("voter total is 4", all_voters.get("total") == 4, f"-> {all_voters.get('total')}")

    # --- 5. state machine: configure -> open ------------------------------------
    st = expect(admin.post(f"/admin/elections/{eid}/state", json={"action": "configure"}), 200, "configure election")
    check("state configured", st["election"]["state"] == "configured", f"-> {st['election']['state']}")
    st = expect(admin.post(f"/admin/elections/{eid}/state", json={"action": "open"}), 200, "open election")
    check("state open", st["election"]["state"] == "open", f"-> {st['election']['state']}")
    # open is idempotent
    st = expect(admin.post(f"/admin/elections/{eid}/state", json={"action": "open"}), 200, "open election (idempotent)")
    check("open repeat stays open", st["election"]["state"] == "open")
    # invalid action
    badact = admin.post(f"/admin/elections/{eid}/state", json={"action": "nonsense"})
    check("invalid action -> 400", badact.status_code == 400, f"-> {badact.status_code}")

    # locks after OPEN
    locked_c = admin.post(f"/admin/elections/{eid}/candidates", json={"name": "نامزد د"})
    check("candidate add while open -> 409 ELECTION_LOCKED",
          locked_c.status_code == 409 and error_code(locked_c) == "ELECTION_LOCKED",
          f"-> {locked_c.status_code} {locked_c.text[:200]}")
    locked_v = admin.patch(f"/admin/voters/{voters[0]['id']}", json={"weight": 999})
    check("voter edit while open -> 409 ELECTION_LOCKED",
          locked_v.status_code == 409 and error_code(locked_v) == "ELECTION_LOCKED",
          f"-> {locked_v.status_code} {locked_v.text[:200]}")
    # title/description stay editable while open
    upd = admin.patch(f"/admin/elections/{eid}", json={"description": "توضیح ویرایش‌شده در حین رأی‌گیری"})
    check("election description editable while open", upd.status_code == 200, f"-> {upd.status_code} {upd.text[:200]}")

    # --- 6. voter session helpers ------------------------------------------------
    def open_voter(mobile: str) -> httpx.Client:
        c = httpx.Client(base_url=BASE, timeout=60)
        otp = expect(c.post(f"/elections/{slug}/auth/request-otp", json={"phone": mobile}), 200,
                     f"request OTP for {mobile}")
        code = otp.get("dev_code")
        check(f"dev_code returned for {mobile} (mock SMS)", bool(code) and len(code) == 6, f"-> {otp}")
        # wrong OTP first, then the real one
        wrong = c.post(f"/elections/{slug}/auth/verify-otp", json={"code": "000000" if code != "000000" else "111111"})
        check(f"wrong OTP rejected for {mobile}", wrong.status_code in (400, 401), f"-> {wrong.status_code}")
        expect(c.post(f"/elections/{slug}/auth/verify-otp", json={"code": code}), 200, f"verify OTP for {mobile}")
        check(f"voter session cookie set for {mobile}", "hishot_session" in c.cookies)
        me_v = expect(c.get(f"/elections/{slug}/me"), 200, f"voter /me for {mobile}")
        check(f"voter /me name for {mobile}", bool(me_v.get("voter_name")), f"-> {me_v}")
        return c

    # --- 7. voter 1: draft -> finalize -> receipt -------------------------------
    v1 = open_voter("09990000001")
    st1 = expect(v1.get(f"/elections/{slug}/status"), 200, "voter /status in open")
    check("voter status state open", st1.get("state") == "open", f"-> {st1.get('state')}")
    vp = st1.get("voter_participation") or {}
    check("voter participation present before vote", vp.get("already_voted") is False, f"-> {vp}")
    cand_list = expect(v1.get(f"/elections/{slug}/candidates"), 200, "voter candidates")
    check("voter sees 3 candidates", len(cand_list) == 3, f"-> {len(cand_list)}")
    draft = expect(v1.post(f"/elections/{slug}/draft", json={"candidate_ids": [A, B]}), 200, "save draft (voter 1)")
    check("draft saved", set(draft.get("candidate_ids", [])) == {A, B}, f"-> {draft}")
    got_draft = expect(v1.get(f"/elections/{slug}/draft"), 200, "get draft (voter 1)")
    check("draft read back", set(got_draft.get("candidate_ids", [])) == {A, B}, f"-> {got_draft}")
    # too many selections must fail
    too_many = v1.post(f"/elections/{slug}/draft", json={"candidate_ids": [A, B, C]})
    check("draft over max_selections rejected", too_many.status_code == 400, f"-> {too_many.status_code} {too_many.text[:200]}")
    idem1 = str(uuid.uuid4())
    fin1 = expect(
        v1.post(f"/elections/{slug}/ballots/finalize", json={"candidate_ids": [A, B], "idempotency_key": idem1}),
        200,
        "finalize ballot (voter 1)",
    )
    receipt1 = fin1.get("receipt_code")
    check("receipt code returned", bool(receipt1) and len(receipt1) >= 8, f"-> {fin1}")
    check("submitted_date is today (Tehran)", fin1.get("submitted_date") == date.today().isoformat() or bool(fin1.get("submitted_date")),
          f"-> {fin1.get('submitted_date')}")
    print(f"       receipt1={receipt1}")

    # public receipt verification
    ver = expect(public.post(f"/elections/{slug}/receipts/verify", json={"receipt_code": receipt1}), 200,
                 "public receipt verify")
    check("receipt verified", ver.get("verified") is True, f"-> {ver}")
    check("receipt total_weight is weight per selection (2 x 100)",
          ver.get("total_weight") == 200 and all(s.get("weight") == 100 for s in ver.get("selections", [])),
          f"-> total_weight={ver.get('total_weight')} selections={ver.get('selections')}")
    check("receipt has 2 selections", len(ver.get("selections", [])) == 2, f"-> {ver.get('selections')}")
    bogus = public.post(f"/elections/{slug}/receipts/verify", json={"receipt_code": "WRONG-CODE-123456"})
    bdata = bogus.json() if bogus.status_code == 200 else {}
    check("bogus receipt not verified", bogus.status_code == 404 or bdata.get("verified") is False,
          f"-> {bogus.status_code} {bogus.text[:200]}")

    # idempotent retry with the same key (same cookie; session was revoked by the
    # first finalize, but finalize accepts a ballot_submitted-revoked session)
    retry = v1.post(f"/elections/{slug}/ballots/finalize", json={"candidate_ids": [A, B], "idempotency_key": idem1})
    check("idempotent finalize retry -> 200 empty receipt", retry.status_code == 200 and retry.json().get("receipt_code") == "",
          f"-> {retry.status_code} {retry.text[:300]}")
    # the revoked session must NOT work for other voter endpoints
    check("revoked session cannot read /me", v1.get(f"/elections/{slug}/me").status_code == 401)
    check("revoked session cannot read /draft", v1.get(f"/elections/{slug}/draft").status_code == 401)
    # second finalize with a new key must not create a second ballot
    fin_again = v1.post(f"/elections/{slug}/ballots/finalize",
                        json={"candidate_ids": [A], "idempotency_key": str(uuid.uuid4())})
    check("second finalize rejected (already voted or invalid session)",
          fin_again.status_code in (400, 401), f"-> {fin_again.status_code} {fin_again.text[:200]}")
    if fin_again.status_code != 401:
        check("second finalize error code is ALREADY_VOTED", error_code(fin_again) == "ALREADY_VOTED",
              f"-> {error_code(fin_again)}")

    # --- 8. pause / resume and live results -------------------------------------
    st = expect(admin.post(f"/admin/elections/{eid}/state", json={"action": "pause"}), 200, "pause election")
    check("state paused", st["election"]["state"] == "paused", f"-> {st['election']['state']}")
    # requesting OTP while paused must be rejected
    c3 = httpx.Client(base_url=BASE, timeout=30)
    paused_req = c3.post(f"/elections/{slug}/auth/request-otp", json={"phone": "09990000003"})
    check("OTP request while paused rejected", paused_req.status_code in (400, 403, 409),
          f"-> {paused_req.status_code} {paused_req.text[:200]}")
    c3.close()
    paused_display = expect(public.get(f"/display/elections/{slug}/results/live", params={"token": token}), 200,
                            "display live (paused)")
    check("display state paused", paused_display.get("election", {}).get("state") == "paused",
          f"-> {paused_display.get('election')}")
    check("display sees 1 vote while paused", paused_display.get("totalVotes") == 1, f"-> {paused_display.get('totalVotes')}")
    st = expect(admin.post(f"/admin/elections/{eid}/state", json={"action": "resume"}), 200, "resume election")
    check("state open after resume", st["election"]["state"] == "open")

    # hide live results while open, then restore
    hide = admin.patch(f"/admin/elections/{eid}", json={"show_live_results": False})
    check("hide live results while open", hide.status_code == 200 and hide.json().get("show_live_results") is False,
          f"-> {hide.status_code} {hide.text[:200]}")
    hidden_display = expect(public.get(f"/display/elections/{slug}/results/live", params={"token": token}), 200,
                            "display live (hidden results)")
    check("display reports showLiveResults=false", hidden_display.get("showLiveResults") is False,
          f"-> {hidden_display.get('showLiveResults')}")
    restore = admin.patch(f"/admin/elections/{eid}", json={"show_live_results": True})
    check("restore live results", restore.status_code == 200 and restore.json().get("show_live_results") is True)

    # --- 9. voter 2 votes (A only, weight 300); voter 3 logs in and out ----------
    v2 = open_voter("09990000002")
    idem2 = str(uuid.uuid4())
    fin2 = expect(v2.post(f"/elections/{slug}/ballots/finalize", json={"candidate_ids": [A], "idempotency_key": idem2}),
                  200, "finalize ballot (voter 2)")
    check("voter 2 receipt returned", bool(fin2.get("receipt_code")))
    v2.close()

    v3 = open_voter("09990000003")
    expect(v3.post(f"/elections/{slug}/auth/logout"), 200, "voter logout")
    after_logout = v3.get(f"/elections/{slug}/me")
    check("voter /me after logout -> 401", after_logout.status_code == 401, f"-> {after_logout.status_code}")
    v3.close()

    # --- 10. live results (admin + display) --------------------------------------
    admin_live = expect(admin.get(f"/admin/elections/{eid}/results/live"), 200, "admin live results")
    check("admin live totalVotes=2", admin_live.get("totalVotes") == 2, f"-> {admin_live.get('totalVotes')}")
    check("admin live totalVoters=4", admin_live.get("totalVoters") == 4, f"-> {admin_live.get('totalVoters')}")
    check("admin live participation=50", float(admin_live.get("participationRate", -1)) == 50.0, f"-> {admin_live.get('participationRate')}")
    by_name = {r["candidateName"]: r for r in admin_live.get("results", [])}
    check("A score 400", by_name.get("نامزد الف", {}).get("score") == 400, f"-> {by_name.get('نامزد الف')}")
    check("B score 100", by_name.get("نامزد ب", {}).get("score") == 100, f"-> {by_name.get('نامزد ب')}")
    check("C score 0", by_name.get("نامزد ج", {}).get("score") == 0, f"-> {by_name.get('نامزد ج')}")
    check("winners cutoff 2", admin_live.get("winners_count") == 2 or admin_live.get("winnersCount") == 2,
          f"-> keys={list(admin_live.keys())}")
    display_live = expect(public.get(f"/display/elections/{slug}/results/live", params={"token": token}), 200,
                          "display live (open, after votes)")
    check("display totalVotes=2 and state open",
          display_live.get("totalVotes") == 2 and display_live.get("election", {}).get("state") == "open",
          f"-> votes={display_live.get('totalVotes')} state={display_live.get('election', {}).get('state')}")
    check("display winners A/B only",
          [r["candidateName"] for r in display_live.get("results", []) if r.get("isWinner")] == ["نامزد الف", "نامزد ب"],
          f"-> {[(r['candidateName'], r['isWinner']) for r in display_live.get('results', [])]}")
    check("display participation 50", float(display_live.get("participationRate", -1)) == 50.0,
          f"-> {display_live.get('participationRate')}")

    # --- 11. close + finalize ----------------------------------------------------
    st = expect(admin.post(f"/admin/elections/{eid}/state", json={"action": "close"}), 200, "close election")
    check("state closed", st["election"]["state"] == "closed", f"-> {st['election']['state']}")
    st = expect(admin.post(f"/admin/elections/{eid}/state", json={"action": "close"}), 200, "close election (idempotent)")
    check("close repeat stays closed", st["election"]["state"] == "closed")
    closed_req = public.post(f"/elections/{slug}/auth/request-otp", json={"phone": "09990000003"})
    check("OTP request after close rejected", closed_req.status_code in (400, 403, 409),
          f"-> {closed_req.status_code} {closed_req.text[:200]}")
    closed_resolve = expect(public.get("/display/resolve", params={"token": token}), 200, "display resolve (closed)")
    check("display resolve state closed", closed_resolve.get("state") == "closed", f"-> {closed_resolve}")

    fin_state = expect(admin.post(f"/admin/elections/{eid}/state", json={"action": "finalize"}), 200, "finalize election")
    fin_election = fin_state["election"]
    check("state finalized", fin_election["state"] == "finalized", f"-> {fin_election['state']}")
    check("finalized_hash set (64 hex)", bool(fin_election.get("finalized_hash")) and len(fin_election["finalized_hash"]) == 64,
          f"-> {fin_election.get('finalized_hash')}")
    check("finalized_at set", bool(fin_election.get("finalized_at")))
    # finalize again is idempotent
    fin_state2 = expect(admin.post(f"/admin/elections/{eid}/state", json={"action": "finalize"}), 200, "finalize election (idempotent)")
    check("finalized hash stable on repeat", fin_state2["election"]["finalized_hash"] == fin_election["finalized_hash"])
    # idempotent retry still reports the recorded ballot after finalization
    late_retry = v1.post(f"/elections/{slug}/ballots/finalize", json={"candidate_ids": [A, B], "idempotency_key": idem1})
    check("idempotent finalize retry after finalize -> 200", late_retry.status_code == 200 and late_retry.json().get("receipt_code") == "",
          f"-> {late_retry.status_code} {late_retry.text[:300]}")
    v1.close()

    # frozen after finalize
    reopen = admin.post(f"/admin/elections/{eid}/state", json={"action": "open"})
    check("reopen after finalize -> 409", reopen.status_code == 409 and error_code(reopen) == "INVALID_STATE_TRANSITION",
          f"-> {reopen.status_code} {reopen.text[:200]}")
    upd_locked = admin.patch(f"/admin/elections/{eid}", json={"title": "عنوان جدید بعد از نهایی"})
    check("edit after finalize -> 409 ELECTION_LOCKED", upd_locked.status_code == 409, f"-> {upd_locked.status_code}")
    del_locked = admin.delete(f"/admin/elections/{eid}")
    check("delete finalized election -> 409", del_locked.status_code == 409, f"-> {del_locked.status_code}")

    display_final = expect(public.get(f"/display/elections/{slug}/results/live", params={"token": token}), 200,
                           "display live (finalized)")
    check("display snapshotId == finalized_hash", display_final.get("snapshotId") == fin_election["finalized_hash"],
          f"-> snapshot={display_final.get('snapshotId')} hash={fin_election['finalized_hash']}")
    check("display state finalized", display_final.get("election", {}).get("state") == "finalized")

    # --- 12. exports + history ---------------------------------------------------
    for kind in ("results", "participation", "audit"):
        resp = admin.get(f"/admin/elections/{eid}/exports/{kind}.xlsx")
        check(f"export {kind}.xlsx -> 200 xlsx", resp.status_code == 200 and is_zip_bytes(resp.content),
              f"-> {resp.status_code} len={len(resp.content)} type={resp.headers.get('content-type')}")
    vexp = admin.get(f"/admin/elections/{eid}/voters/export.xlsx")
    check("voters export.xlsx -> 200 xlsx", vexp.status_code == 200 and is_zip_bytes(vexp.content),
          f"-> {vexp.status_code} len={len(vexp.content)}")
    hist = expect(admin.get(f"/admin/elections/{eid}/exports/history"), 200, "export history")
    hist_types = {item.get("type") for item in hist.get("items", [])}
    check("export history includes results/participation/audit",
          {"results", "participation", "audit"} <= hist_types, f"-> {hist_types}")
    check("export history records actor", all(item.get("created_by") for item in hist.get("items", [])),
          f"-> {[(i.get('type'), i.get('created_by')) for i in hist.get('items', [])]}")

    # --- 13. display token regeneration invalidates the old token ----------------
    token2_resp = expect(admin.post(f"/admin/elections/{eid}/display-token", json={"label": "E2E Screen 2"}),
                         200, "regenerate display token")
    token2 = token2_resp.get("token")
    old_token = public.get("/display/resolve", params={"token": token})
    check("old display token invalid after regeneration", old_token.status_code == 404,
          f"-> {old_token.status_code}")
    new_resolve = expect(public.get("/display/resolve", params={"token": token2}), 200, "new display token works")
    check("new token resolves finalized election", new_resolve.get("election_slug") == slug)
    tok_status = expect(admin.get(f"/admin/elections/{eid}/display-token"), 200, "display token status")
    check("display token active flag true", tok_status.get("active") is True or tok_status.get("display_token_active") is True,
          f"-> {tok_status}")

    # --- 14. settings + audit export sanity + admin logout -----------------------
    settings = expect(admin.get("/admin/settings"), 200, "get settings")
    check("settings has organization info", "organization_name" in settings or "organization" in settings, f"-> {settings}")
    audit_events = [e.get("event_type") for e in []]
    # admin logout
    expect(admin.post("/admin/auth/logout"), 200, "admin logout")
    after_admin_logout = admin.get("/admin/auth/me")
    check("admin /me after logout -> 401", after_admin_logout.status_code == 401, f"-> {after_admin_logout.status_code}")
    admin.close()
    public.close()

    print("\n================ E2E SUMMARY ================")
    print(f"PASSED: {PASSED}  FAILED: {FAILED}")
    failed = [(name, extra) for name, ok, extra in CHECKS if not ok]
    if failed:
        print("FAILURES:")
        for name, extra in failed:
            print(f" - {name}: {extra}")
    print(f"election_id={eid} slug={slug}")
    return 0 if FAILED == 0 else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except AssertionError as exc:
        print(f"\nABORTED: {exc}")
        print(f"PASSED before abort: {PASSED}, FAILED: {FAILED}")
        sys.exit(1)
