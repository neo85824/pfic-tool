"""What the screens need around a result: whose holding it is, and when it was calculated."""
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from api.db.models import Calculation, get_engine


@pytest.fixture(scope="module")
def tc():
    from api.main import app
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c


@pytest.fixture
def holding(tc):
    client = tc.post("/clients/", json={"client_code": uuid.uuid4().hex[:12]}).json()
    hid = tc.post(f"/clients/{client['id']}/holdings/", json={"pfic_name": "Fund"}).json()["id"]
    for day, kind, units, amount in (("2019-01-15", "purchase", 100, 1000), ("2022-06-30", "distribution", None, 900)):
        tc.post(f"/holdings/{hid}/transactions/",
                json={"txn_date": day, "txn_type": kind, "units": units, "total_value_usd": amount})
    yield client["id"], client["client_code"], hid
    tc.delete(f"/clients/{client['id']}")


def test_the_holding_says_which_client_it_is_of(tc, holding):
    client_id, code, hid = holding
    info = tc.get(f"/holdings/{hid}/info").json()
    assert (info["client_id"], info["client_code"], info["pfic_name"]) == (client_id, code, "Fund")


def _all_three(tc, hid, calculated):
    saved = tc.get(f"/holdings/{hid}/calculations/2022").json()
    [listed] = tc.get(f"/holdings/{hid}/calculations").json()
    assert calculated["calculated_at"] == saved["calculated_at"] == listed["calculated_at"]
    return datetime.fromisoformat(saved["calculated_at"].replace("Z", "+00:00"))


def test_a_result_carries_the_date_of_its_last_calculation(tc, holding):
    hid = holding[2]
    run = lambda: tc.post(f"/holdings/{hid}/calculate", json={"tax_year": 2022}).json()

    before = datetime.now(timezone.utc) - timedelta(seconds=1)
    first = _all_three(tc, hid, run())
    assert first.utcoffset() == timedelta(0)
    assert before <= first <= datetime.now(timezone.utc) + timedelta(seconds=1)

    time.sleep(0.05)
    second = _all_three(tc, hid, run())
    assert second > first  # the stored date is of the last run, not the first


def test_a_row_without_a_date_still_opens(tc, holding):
    hid = holding[2]
    tc.post(f"/holdings/{hid}/calculate", json={"tax_year": 2022})
    with Session(get_engine()) as db:
        db.query(Calculation).filter_by(holding_id=hid).update({"created_at": None})
        db.commit()
    assert tc.get(f"/holdings/{hid}/calculations/2022").json()["calculated_at"] is None
