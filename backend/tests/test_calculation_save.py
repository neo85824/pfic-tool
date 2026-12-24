"""Saving a calculation: one row per holding and year, also when runs collide."""
import threading
import uuid
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import StaleDataError

from api.db.models import Calculation

NUMBERS = ("total_excess_dist", "additional_tax", "total_interest", "ordinary_income", "grand_total")


@pytest.fixture(scope="module")
def tc():
    from api.main import app
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c


@pytest.fixture
def holding(tc):
    cid = tc.post("/clients/", json={"client_code": uuid.uuid4().hex[:12]}).json()["id"]
    hid = tc.post(f"/clients/{cid}/holdings/", json={"pfic_name": "Fund"}).json()["id"]
    for day, kind, units, amount in (("2019-01-15", "purchase", 100, 1000), ("2022-06-30", "distribution", None, 900)):
        body = {"txn_date": day, "txn_type": kind, "units": units, "total_value_usd": amount}
        assert tc.post(f"/holdings/{hid}/transactions/", json=body).status_code == 201
    yield hid
    tc.delete(f"/clients/{cid}")


def run(tc, holding, until):
    return tc.post(f"/holdings/{holding}/calculate", json={"tax_year": 2022, "interest_end_date": until})


def stored(tc, holding):
    return tc.get(f"/holdings/{holding}/calculations/2022").json()


@pytest.fixture
def before_save():
    """Run `action` each time a request is about to write a calculation."""
    hooks = []

    def install(action):
        def hook(session, _context, _instances):
            touched = [*session.new, *session.dirty, *session.deleted]
            if any(isinstance(o, Calculation) for o in touched) and not session.info.get("other"):
                action()

        event.listen(Session, "before_flush", hook)
        hooks.append(hook)

    yield install
    for hook in hooks:
        event.remove(Session, "before_flush", hook)


def test_a_run_in_between_does_not_leave_mixed_numbers(tc, holding, before_save):
    from api.deps import get_engine_once

    mine = run(tc, holding, "2023-04-18").json()
    done = []

    def someone_else_saves():
        if done:
            return
        done.append(True)
        with Session(get_engine_once(), info={"other": True}) as other:
            row = other.query(Calculation).filter_by(holding_id=holding, tax_year=2022).one()
            for name in NUMBERS:
                setattr(row, name, 1)
            row.full_result = {"someone": "else"}
            other.commit()

    before_save(someone_else_saves)
    again = run(tc, holding, "2023-04-18")
    assert done and again.status_code == 200

    kept = stored(tc, holding)
    for answer in (again.json(), kept):
        assert {n: answer[n] for n in NUMBERS} == {n: mine[n] for n in NUMBERS}
        assert answer["full_result"] == mine["full_result"]


def test_one_collision_is_retried(tc, holding, before_save):
    calls = []

    def collide_once():
        calls.append(True)
        if len(calls) == 1:
            raise StaleDataError("row changed underneath")

    before_save(collide_once)
    assert run(tc, holding, "2023-04-18").status_code == 200
    assert stored(tc, holding)["full_result"]["interest_end_date"] == "2023-04-18"


def test_endless_collisions_are_a_409_and_are_logged(tc, holding, before_save, caplog):
    def collide():
        raise StaleDataError("row changed underneath")

    before_save(collide)
    answer = run(tc, holding, "2023-04-18")
    assert answer.status_code == 409
    assert "run it again" in answer.json()["detail"]
    assert "row changed underneath" in caplog.text


def test_a_broken_database_is_an_error_not_a_collision(tc, holding, before_save, caplog):
    first = run(tc, holding, "2023-04-18").json()

    def broken():
        raise OperationalError("INSERT", {}, Exception("disk is full"))

    before_save(broken)
    answer = run(tc, holding, "2024-04-15")
    assert answer.status_code == 500
    assert "disk is full" in caplog.text
    assert stored(tc, holding)["full_result"] == first["full_result"]


def test_a_new_run_replaces_the_row_and_its_time(tc, holding):
    from api.deps import get_engine_once

    def saved_at():
        with Session(get_engine_once()) as s:
            rows = s.query(Calculation).filter_by(holding_id=holding, tax_year=2022).all()
            assert len(rows) == 1
            return rows[0].created_at

    run(tc, holding, "2023-04-18")
    first = saved_at()
    run(tc, holding, "2024-04-15")
    assert saved_at() > first


def test_a_retry_does_not_overwrite_a_run_saved_meanwhile(tc, holding, before_save):
    """A failed save gives up the row lock, so a later run can save before the retry."""
    from api.deps import get_engine_once

    run(tc, holding, "2023-04-18")
    failed, saved = [], []

    def lose_the_connection_once():
        if not failed:
            failed.append(True)
            raise OperationalError("UPDATE", {}, Exception("connection lost"))

    def a_newer_run_saves(session):
        if saved or session.info.get("other"):
            return
        saved.append(True)
        with Session(get_engine_once(), info={"other": True}) as other:
            row = other.query(Calculation).filter_by(holding_id=holding, tax_year=2022).one()
            row.full_result = {"someone": "newer"}
            row.created_at = datetime.now(timezone.utc)
            other.commit()

    before_save(lose_the_connection_once)
    event.listen(Session, "after_rollback", a_newer_run_saves)
    try:
        answer = run(tc, holding, "2024-04-15")
    finally:
        event.remove(Session, "after_rollback", a_newer_run_saves)

    assert saved and answer.status_code == 409
    assert stored(tc, holding)["full_result"] == {"someone": "newer"}


def test_overlapping_runs_on_different_transactions_keep_the_later_one(tc, holding, before_save):
    from api.deps import get_engine_once

    if get_engine_once().dialect.name != "postgresql":
        pytest.skip("needs row locks: Postgres only")

    first_is_saving, go_on = threading.Event(), threading.Event()

    def hold_the_first_save():
        if not first_is_saving.is_set():
            first_is_saving.set()
            go_on.wait(20)

    before_save(hold_the_first_save)
    answers = {}
    first = threading.Thread(target=lambda: answers.update(first=run(tc, holding, "2023-04-18")))
    later = threading.Thread(target=lambda: answers.update(later=run(tc, holding, "2023-04-18")))
    first.start()
    assert first_is_saving.wait(20)

    rows = tc.get(f"/holdings/{holding}/transactions/").json()
    paid = next(t for t in rows if t["txn_type"] == "distribution")
    assert tc.patch(f"/holdings/{holding}/transactions/{paid['id']}", json={"total_value_usd": 1800}).status_code == 200
    later.start()
    later.join(1)
    assert later.is_alive(), "the later run should wait for the first"
    go_on.set()
    first.join(20)
    later.join(20)

    old, new = answers["first"].json(), answers["later"].json()
    assert (old["total_excess_dist"], new["total_excess_dist"]) == (900, 1800)
    kept = stored(tc, holding)
    assert {n: kept[n] for n in NUMBERS} == {n: new[n] for n in NUMBERS}
    assert kept["full_result"] == new["full_result"]

