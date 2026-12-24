"""Notices: interim interest and unallocated excess, in results and exports."""
import io
import uuid

import openpyxl
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

BUY = ("2019-01-15", "purchase", 100, 1000)


@pytest.fixture(scope="module")
def tc():
    from api.main import app
    with TestClient(app) as c:
        yield c


@pytest.fixture
def make(tc):
    made = []

    def holding(*txns, **fields):
        cid = tc.post("/clients/", json={"client_code": uuid.uuid4().hex[:12]}).json()["id"]
        made.append(cid)
        hid = tc.post(f"/clients/{cid}/holdings/", json={"pfic_name": "Fund", **fields}).json()["id"]
        for day, kind, units, amount in txns:
            body = {"txn_date": day, "txn_type": kind, "units": units, "total_value_usd": amount}
            assert tc.post(f"/holdings/{hid}/transactions/", json=body).status_code == 201
        return hid

    yield holding
    for cid in made:
        tc.delete(f"/clients/{cid}")


def paid(year):
    return (f"{year}-03-01", "distribution", None, 900)


def calculate(tc, holding, year, until=None):
    body = {"tax_year": year, **({"interest_end_date": until} if until else {})}
    answer = tc.post(f"/holdings/{holding}/calculate", json=body)
    assert answer.status_code == 200, answer.text
    return answer.json()


def codes(result):
    return [n["code"] for n in result["full_result"]["notices"]]


def pdf_lines(tc, monkeypatch, holding, year):
    import pfic_engine.output.pdf_generator as pdf

    seen = []
    real = pdf.Paragraph
    monkeypatch.setattr(pdf, "Paragraph", lambda text, *a, **k: (seen.append(text), real(text, *a, **k))[1])
    assert tc.get(f"/holdings/{holding}/calculations/{year}/export/pdf").status_code == 200
    return "\n".join(seen)


def summary_sheet(tc, holding, year):
    answer = tc.get(f"/holdings/{holding}/calculations/{year}/export/excel")
    assert answer.status_code == 200
    book = openpyxl.load_workbook(io.BytesIO(answer.content))
    return "\n".join(str(c.value) for row in book.worksheets[0].iter_rows() for c in row if c.value is not None)


def test_interest_cut_short_is_marked_interim(tc, make):
    result = calculate(tc, make(BUY, paid(2026)), 2026, "2027-03-31")
    assert result["full_result"]["notices"] == [{
        "code": "interim_interest",
        "severity": "warning",
        "title": "Interim interest",
        "text": "Interest is calculated only through March 31, 2027. IRS rates are published through "
                "March 31, 2027. Recalculate before filing.",
    }]
    assert result["warnings"] == []


def test_default_date_is_not_interim(tc, make):
    assert codes(calculate(tc, make(BUY, paid(2023)), 2023)) == []


def test_april_15_is_not_interim_when_the_deadline_is_later(tc, make):
    # The 2022 return was due April 18, 2023; the screen's default is April 15.
    assert codes(calculate(tc, make(BUY, paid(2022)), 2022, "2023-04-15")) == []


def test_no_excess_no_interim_notice(tc, make):
    assert codes(calculate(tc, make(BUY), 2026, "2027-03-31")) == []


def test_a_year_without_a_configured_deadline_still_calculates(tc, make):
    result = calculate(tc, make(BUY, paid(2027)), 2027, "2027-03-31")
    assert codes(result) == ["interim_interest"]


def test_unallocated_excess_is_an_object(tc, make):
    sold = ("2020-01-01", "sale", 100, 5)
    notices = calculate(tc, make(BUY, sold, paid(2022)), 2022)["full_result"]["notices"]
    assert notices == [{
        "code": "excess_without_units",
        "severity": "error",
        "title": "Excess distribution not allocated",
        # A sale counts from the year it happens, so the sentence names the date (decided 2026-12-25).
        "text": "Excess distribution found but no units are held after the sales up to December 31, 2022, "
                "so it was not allocated. Check purchases and sales.",
    }]


def test_info_says_how_far_rates_go(tc, make):
    assert tc.get(f"/holdings/{make()}/info").json()["rates_through"] == "2027-03-31"


def test_exports_print_the_notice(tc, make, monkeypatch):
    holding = make(BUY, paid(2026))
    calculate(tc, holding, 2026, "2027-03-31")
    line = "Interim interest: Interest is calculated only through March 31, 2027."
    assert line in pdf_lines(tc, monkeypatch, holding, 2026)
    assert line in summary_sheet(tc, holding, 2026)


def test_a_result_saved_without_notices_still_exports(tc, make, monkeypatch):
    from api.db.models import Calculation
    from api.deps import get_engine_once

    holding = make(BUY, paid(2026))
    calculate(tc, holding, 2026, "2027-03-31")
    with Session(get_engine_once()) as s:
        row = s.query(Calculation).filter_by(holding_id=holding, tax_year=2026).one()
        del row.full_result["notices"]
        flag_modified(row, "full_result")
        s.commit()
    assert "Interim interest" not in pdf_lines(tc, monkeypatch, holding, 2026)
    assert "Interim interest" not in summary_sheet(tc, holding, 2026)


# ── what a result leaves out ──

def left_out(result):
    return {n["title"]: n["text"] for n in result["full_result"]["notices"] if n["code"] == "ignored_input"}


def test_a_sale_in_the_tax_year_says_its_gain_is_not_calculated(tc, make):
    holding = make(BUY, ("2022-05-02", "sale", 10, 500), ("2022-09-01", "sale", 10, 500), paid(2022))
    assert left_out(calculate(tc, holding, 2022)) == {
        "Sale gain not calculated":
            "Sold on May 2, 2022; September 1, 2022. No gain or loss is figured. A gain is treated as an excess "
            "distribution and is not in these numbers.",
    }


def test_sales_of_other_years_belong_to_other_returns(tc, make):
    holding = make(BUY, ("2021-05-02", "sale", 10, 500), paid(2022), ("2023-09-01", "sale", 10, 500))
    assert left_out(calculate(tc, holding, 2022)) == {}


def test_a_return_of_capital_that_the_test_would_read_is_named(tc, make):
    holding = make(BUY, ("2018-06-01", "return_of_capital", None, 1), ("2020-06-01", "return_of_capital", None, 80),
                   ("2022-06-01", "return_of_capital", None, 1000.5), ("2023-06-01", "return_of_capital", None, 2), paid(2022))
    assert left_out(calculate(tc, holding, 2022)) == {
        "Return of capital left out":
            "Not counted as a distribution: June 1, 2020 ($80.00); June 1, 2022 ($1,000.50).",
    }


def test_reinvested_units_are_named_when_there_is_an_excess_to_share(tc, make):
    again = [(f"2021-0{m}-01", "reinvestment", 1, 10) for m in range(1, 6)]
    holding = make(BUY, *again, ("2022-06-01", "reinvestment", None, 5), paid(2022))
    assert left_out(calculate(tc, holding, 2022)) == {
        "Reinvested units left out":
            "Reinvested on January 1, 2021; February 1, 2021; March 1, 2021 and 2 more. The amounts count as "
            "distributions, but the units are not added to the holding: they get no share of the excess distribution "
            "and no holding period of their own.",
    }
    # No excess distribution: nothing to share out.
    assert left_out(calculate(tc, make(BUY, ("2021-01-01", "reinvestment", 1, 900), paid(2022)), 2022)) == {}


@pytest.mark.parametrize("first_year,excess,told", [(2021, 900, True), (2019, 900, False), (None, 900, False),
                                                   (2021, 0, False)])
def test_a_first_pfic_year_that_would_matter_is_said_not_to_be_used(tc, make, first_year, excess, told):
    earlier = [] if excess else [("2021-03-01", "distribution", None, 900)]
    holding = make(BUY, *earlier, paid(2022), first_pfic_year=first_year)
    notes = left_out(calculate(tc, holding, 2022))
    assert notes == ({
        "First PFIC year not used":
            "First PFIC year 2021 is entered for this holding, but the calculation does not use it: the days before "
            "2021 are taxed like other PFIC years, not as ordinary income.",
    } if told else {})


def test_leaving_something_out_changes_no_number(tc, make):
    extra = [("2022-02-01", "return_of_capital", None, 50)]
    plain = calculate(tc, make(BUY, paid(2022)), 2022)
    noted = calculate(tc, make(BUY, paid(2022), *extra), 2022)
    for name in ("total_excess_dist", "additional_tax", "total_interest", "ordinary_income", "grand_total", "warnings"):
        assert noted[name] == plain[name]
