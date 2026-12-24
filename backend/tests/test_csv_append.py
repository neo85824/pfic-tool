"""csv-import with mode=append, and the row details csv-preview gives for reviewing a file."""
import threading
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event

from api.db.models import Transaction, get_engine

H = "date,type,units,amount_usd,notes\n"
BUY = "2019-01-15,purchase,100,1000,first\n"
PAID = "2022-06-30,distribution,,900,\n"
OTHER = "2021-06-30,distribution,,50,\n"
ON_SQLITE = get_engine().dialect.name == "sqlite"


@pytest.fixture(scope="module")
def tc():
    from api.main import app
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c


class Holding:
    def __init__(self, tc):
        self.tc = tc
        self.client_id = tc.post("/clients/", json={"client_code": uuid.uuid4().hex[:12]}).json()["id"]
        self.id = tc.post(f"/clients/{self.client_id}/holdings/", json={"pfic_name": "Fund"}).json()["id"]

    def send(self, route, text, **params):
        return self.tc.post(f"/holdings/{self.id}/transactions/{route}", params=params,
                            files={"file": ("t.csv", text.encode(), "text/csv")})

    def add(self, text, **params):
        return self.send("csv-import", text, mode="append", **params)

    def rows(self):
        return [(t["txn_date"], t["txn_type"], t["units"], t["total_value_usd"], t["notes"])
                for t in self.tc.get(f"/holdings/{self.id}/transactions/").json()]


@pytest.fixture
def holding(tc):
    made = []

    def make(text=""):
        h = Holding(tc)
        made.append(h)
        if text:
            assert h.send("csv-import", H + text).status_code == 200
        return h

    yield make
    for h in made:
        tc.delete(f"/clients/{h.client_id}")


def test_appending_keeps_what_was_there(holding):
    h = holding(BUY)
    answer = h.add(H + PAID + OTHER)
    assert answer.json() == {"imported": 2, "skipped": 0, "errors": [], "duplicates": 0}
    assert [r[0] for r in h.rows()] == ["2019-01-15", "2021-06-30", "2022-06-30"]


def test_without_a_mode_an_import_still_replaces(holding):
    h = holding(BUY)
    assert h.send("csv-import", H + PAID).json() == {"imported": 1, "skipped": 0, "errors": []}
    assert [r[0] for r in h.rows()] == ["2022-06-30"]


def test_rows_already_there_are_not_added_until_the_user_says(holding):
    h = holding(BUY + PAID)
    before = h.rows()
    # Same date, type, units and amount; the note and the way the numbers are written do not matter.
    file = H + "2019-01-15,buy,100.000,1000.00,copied again\n" + OTHER
    answer = h.add(file)
    assert answer.status_code == 409
    assert answer.json()["detail"].startswith("1 of these rows are already entered.")
    assert h.rows() == before


def test_skip_leaves_them_out_and_add_takes_them(holding):
    file = H + BUY + OTHER
    skipping, adding = holding(BUY + PAID), holding(BUY + PAID)
    assert skipping.add(file, duplicates="skip").json() == {"imported": 1, "skipped": 0, "errors": [], "duplicates": 1}
    assert len(skipping.rows()) == 3
    assert adding.add(file, duplicates="add").json() == {"imported": 2, "skipped": 0, "errors": [], "duplicates": 1}
    assert len(adding.rows()) == 4


def test_one_stored_row_accounts_for_one_row_of_the_file(holding):
    h = holding(PAID)
    preview = h.send("csv-preview", H + PAID + PAID).json()
    assert [r["exists"] for r in preview["rows"]] == [True, False]
    assert h.add(H + PAID + PAID, duplicates="skip").json()["imported"] == 1
    assert len(h.rows()) == 2


def test_the_whole_file_is_checked_by_the_same_rules(holding):
    h = holding(BUY)
    answer = h.add(H + OTHER + "soon,distribution,,5,\n2022-01-01,sale,,5,\n").json()
    assert answer["imported"] == 1 and answer["skipped"] == 2
    assert answer["errors"][0].startswith("Row 3:") and answer["errors"][1].startswith("Row 4:")
    nothing = h.add(H + "soon,distribution,,5,\n")
    assert nothing.status_code == 400 and "No usable rows" in nothing.json()["detail"]
    assert len(h.rows()) == 2


def test_an_append_that_fails_halfway_adds_nothing(holding):
    h = holding(BUY)
    before = h.rows()
    seen = []

    def fail_on_the_second(*_):
        seen.append(1)
        if len(seen) == 2:
            raise RuntimeError("disk full")

    event.listen(Transaction, "before_insert", fail_on_the_second)
    try:
        answer = h.add(H + OTHER + PAID)
    finally:
        event.remove(Transaction, "before_insert", fail_on_the_second)
    assert answer.status_code == 500 and h.rows() == before


def test_an_unknown_mode_or_choice_changes_nothing(holding):
    h = holding(BUY)
    before = h.rows()
    assert h.send("csv-import", H + PAID, mode="merge").status_code == 422
    assert h.add(H + PAID, duplicates="maybe").status_code == 422
    assert h.rows() == before


@pytest.mark.skipif(ON_SQLITE, reason="needs row locks: Postgres only")
def test_two_appends_at_once_add_the_rows_once(holding):
    h = holding(BUY)
    both_parsed = threading.Barrier(2, timeout=20)
    answers = []

    def run():
        both_parsed.wait()
        answers.append(h.add(H + PAID + OTHER, duplicates="skip").json())

    threads = [threading.Thread(target=run) for _ in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(30)
    assert sorted(a["imported"] for a in answers) == [0, 2]
    assert len(h.rows()) == 3


def test_preview_describes_every_row(holding):
    h = holding(PAID)
    rows = "".join(f"2020-01-{day:02d},purchase,1,5,\n" for day in range(1, 13))
    preview = h.send("csv-preview", H + PAID + "6/30/2021,Dividend,,\"1,234.50\",note\nsoon,gift,x,,\n" + rows).json()

    assert len(preview["rows"]) == preview["total_rows"] == 15 and len(preview["preview_rows"]) == 10
    there, read, bad = preview["rows"][:3]
    assert there["exists"] and there["row"] == 2
    assert (read["row"], read["txn_date"], read["txn_type"], read["units"], read["total_value_usd"], read["notes"]) == (
        3, "2021-06-30", "distribution", None, "1234.50", "note")
    assert read["raw"]["txn_date"] == "6/30/2021" and not read["exists"] and not read["errors"]
    assert bad["row"] == 4 and bad["txn_date"] is None and bad["txn_type"] is None
    assert {e["field"] for e in bad["errors"]} == {"txn_date", "txn_type", "units", "total_value_usd"}
    assert not bad["exists"]
    assert len(h.rows()) == 1  # a preview saves nothing
