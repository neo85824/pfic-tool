"""A saved result says when the data behind it has changed since it was calculated."""
import io
import uuid

import openpyxl
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified
from sqlalchemy.orm.exc import StaleDataError

from api.db.models import Calculation, Transaction

STALE = "Transactions changed after this calculation. Recalculate before use."
BUY = ("2019-01-15", "purchase", 100, 1000)
PAID = ("2022-06-30", "distribution", None, 900)
CSV = "date,type,units,amount_usd,notes\n" + "".join(
    f"{d},{t},{'' if u is None else u},{a},\n" for d, t, u, a in (BUY, PAID, ("2022-06-30", "distribution", None, 50)))


@pytest.fixture(scope="module")
def tc():
    from api.main import app
    with TestClient(app, raise_server_exceptions=False) as c:
        yield c


class Holding:
    def __init__(self, tc, client_id, holding_id):
        self.tc, self.client_id, self.id = tc, client_id, holding_id

    def add(self, day, kind, units, amount):
        body = {"txn_date": day, "txn_type": kind, "units": units, "total_value_usd": amount}
        answer = self.tc.post(f"/holdings/{self.id}/transactions/", json=body)
        assert answer.status_code == 201, answer.text
        return answer.json()["id"]

    def rows(self):
        return self.tc.get(f"/holdings/{self.id}/transactions/").json()

    def row(self, kind):
        return next(t["id"] for t in self.rows() if t["txn_type"] == kind)

    def edit(self, txn_id, **fields):
        answer = self.tc.patch(f"/holdings/{self.id}/transactions/{txn_id}", json=fields)
        assert answer.status_code == 200, answer.text

    def calculate(self):
        answer = self.tc.post(f"/holdings/{self.id}/calculate", json={"tax_year": 2022})
        assert answer.status_code == 200, answer.text
        return answer.json()

    def saved(self):
        return self.tc.get(f"/holdings/{self.id}/calculations/2022").json()

    def stale(self):
        """What the saved result says, which the list of results must agree with."""
        one = self.saved()["stale"]
        [listed] = self.tc.get(f"/holdings/{self.id}/calculations").json()
        assert listed["stale"] == one
        return one


@pytest.fixture
def make(tc):
    made = []

    def holding(*txns, **fields):
        cid = tc.post("/clients/", json={"client_code": uuid.uuid4().hex[:12]}).json()["id"]
        made.append(cid)
        hid = tc.post(f"/clients/{cid}/holdings/", json={"pfic_name": "Fund", **fields}).json()["id"]
        h = Holding(tc, cid, hid)
        for t in txns:
            h.add(*t)
        return h

    yield holding
    for cid in made:
        tc.delete(f"/clients/{cid}")


@pytest.fixture
def at_save():
    """Run `action` each time a request is about to write a calculation."""
    hooks = []

    def install(action):
        def hook(session, _context, _instances):
            if any(isinstance(o, Calculation) for o in [*session.new, *session.dirty]) and not session.info.get("other"):
                action()

        event.listen(Session, "before_flush", hook)
        hooks.append(hook)

    yield install
    for hook in hooks:
        event.remove(Session, "before_flush", hook)


def set_amount(txn_id, amount):
    """An edit by someone else, in its own database session."""
    from api.deps import get_engine_once

    with Session(get_engine_once(), info={"other": True}) as other:
        other.get(Transaction, txn_id).total_value_usd = amount
        other.commit()


def rewrite_result(holding, change, tax_year=2022):
    from api.deps import get_engine_once

    with Session(get_engine_once(), info={"other": True}) as s:
        row = s.query(Calculation).filter_by(holding_id=holding.id, tax_year=tax_year).one()
        full = dict(row.full_result)
        change(full)
        row.full_result = full
        flag_modified(row, "full_result")
        s.commit()


def test_a_result_is_not_stale_while_nothing_changed(make):
    h = make(BUY, PAID)
    answer = h.calculate()
    assert answer["stale"] is False
    assert len(answer["full_result"]["inputs_hash"]) == 64
    assert h.stale() is False
    assert h.calculate()["full_result"]["inputs_hash"] == answer["full_result"]["inputs_hash"]


@pytest.mark.parametrize("field,value", [
    ("total_value_usd", 901), ("txn_date", "2022-07-01"), ("txn_type", "reinvestment"), ("units", 3)])
def test_an_edit_makes_it_stale_and_undoing_it_does_not(make, field, value):
    h = make(BUY, PAID)
    h.calculate()
    paid = h.row("distribution")
    before = next(t for t in h.rows() if t["id"] == paid)[field]
    h.edit(paid, **{field: value})
    assert h.stale() is True
    h.edit(paid, **{field: before})
    assert h.stale() is False


def test_adding_and_deleting_make_it_stale(make, tc):
    h = make(BUY, PAID)
    h.calculate()
    extra = h.add("2021-06-30", "distribution", None, 10)
    assert h.stale() is True
    assert tc.delete(f"/holdings/{h.id}/transactions/{extra}").status_code == 204
    assert h.stale() is False
    assert tc.delete(f"/holdings/{h.id}/transactions/{h.row('distribution')}").status_code == 204
    assert h.stale() is True


def test_a_note_is_not_an_input(make):
    h = make(BUY, PAID)
    h.calculate()
    h.edit(h.row("distribution"), notes="checked against the statement")
    assert h.stale() is False


def test_importing_the_same_rows_again_is_not_a_change(make, tc):
    h = make()

    def load(text):
        answer = tc.post(f"/holdings/{h.id}/transactions/csv-import", files={"file": ("t.csv", text, "text/csv")})
        assert answer.status_code == 200, answer.text

    load(CSV)
    h.calculate()
    for _ in range(8):  # every import gives the rows new ids, and two of them share a date and a type
        load(CSV)
        assert h.stale() is False
    load(CSV.replace(",900,", ",901,"))
    assert h.stale() is True


def test_the_first_pfic_year_is_an_input(make, tc):
    h = make(BUY, PAID, first_pfic_year=2019)
    h.calculate()
    assert tc.patch(f"/clients/{h.client_id}/holdings/{h.id}", json={"first_pfic_year": 2020}).status_code == 200
    assert h.stale() is True


def test_a_result_saved_by_an_earlier_version_is_neither(make):
    h = make(BUY, PAID)
    h.calculate()
    rewrite_result(h, lambda full: full.pop("inputs_hash"))
    h.edit(h.row("distribution"), total_value_usd=901)
    assert h.stale() is None


def test_an_edit_while_calculating_leaves_the_new_result_stale(make, at_save):
    h = make(BUY, PAID)
    paid = h.row("distribution")
    done = []
    at_save(lambda: done or (done.append(True), set_amount(paid, 1800)))

    answer = h.calculate()
    assert done and answer["total_excess_dist"] == 900  # calculated from the amount before the edit
    assert answer["stale"] is True
    assert h.stale() is True
    set_amount(paid, 900)
    assert h.stale() is False  # the fingerprint is of what was used, not of what was there at the save


def test_a_retried_save_keeps_the_fingerprint_of_what_was_used(make, at_save):
    h = make(BUY, PAID)
    paid = h.row("distribution")
    calls = []

    def edit_and_collide():
        calls.append(True)
        if len(calls) == 1:
            set_amount(paid, 1800)
            raise StaleDataError("row changed underneath")

    at_save(edit_and_collide)
    answer = h.calculate()
    assert len(calls) == 2 and answer["total_excess_dist"] == 900 and answer["stale"] is True
    assert h.stale() is True


def exports(tc, holding, monkeypatch):
    """The text of each export, keyed by name. The PDFs are read as the paragraphs they are made of."""
    import pfic_engine.output.line16a_statement as line16a
    import pfic_engine.output.pdf_generator as workpaper

    base = f"/holdings/{holding.id}/calculations/2022/export"
    out = {}
    for name, module in (("pdf", workpaper), ("line16a", line16a)):
        seen = []
        with monkeypatch.context() as m:
            real = module.Paragraph
            m.setattr(module, "Paragraph", lambda text, *a, **k: (seen.append(text), real(text, *a, **k))[1])
            assert tc.get(f"{base}/{name}").status_code == 200
        out[name] = seen
    answer = tc.get(f"{base}/excel")
    assert answer.status_code == 200
    sheet = openpyxl.load_workbook(io.BytesIO(answer.content)).worksheets[0]
    out["excel"] = [str(c.value) for row in sheet.iter_rows() for c in row if c.value is not None]
    return out


def test_exports_of_a_stale_result_say_so_first(tc, make, monkeypatch):
    h = make(BUY, PAID)
    h.calculate()
    fresh = exports(tc, h, monkeypatch)
    assert not any(STALE in line for lines in fresh.values() for line in lines)

    h.edit(h.row("distribution"), total_value_usd=901)
    for name, lines in exports(tc, h, monkeypatch).items():
        assert lines[0] == STALE, name
        assert lines[1:] == fresh[name], f"{name}: nothing else may change"

    rewrite_result(h, lambda full: full.pop("inputs_hash"))
    assert exports(tc, h, monkeypatch) == fresh
