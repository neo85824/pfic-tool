"""A transaction counts from the year it happens: rows dated after December 31 of the tax year have no
effect on that year's result, and changing them does not put it out of date."""
import uuid

import pytest
from fastapi.testclient import TestClient

from tests.golden_cases import CASES
from tests.test_stale_results import exports, rewrite_result

SUMMARY = ("total_excess_dist", "additional_tax", "total_interest", "ordinary_income", "grand_total")

# The rows of the CSV template the screen offers, without its sale.
BOUGHT = ("2020-01-15", "purchase", 100, 10000)
PAID = [("2021-06-30", "distribution", None, 500), ("2022-06-30", "distribution", None, 800),
        ("2023-06-30", "distribution", None, 2500)]
TEMPLATE = [BOUGHT, *PAID]


@pytest.fixture(scope="module")
def tc():
    from api.main import app
    with TestClient(app) as c:
        yield c


@pytest.fixture
def make(tc):
    made = []

    def holding(txns, first_pfic_year=None):
        cid = tc.post("/clients/", json={"client_code": uuid.uuid4().hex[:12]}).json()["id"]
        made.append(cid)
        hid = tc.post(f"/clients/{cid}/holdings/",
                      json={"pfic_name": "Fund", "first_pfic_year": first_pfic_year}).json()["id"]
        for row in txns:
            add(tc, hid, *row)
        return hid

    yield holding
    for cid in made:
        tc.delete(f"/clients/{cid}")


def add(tc, holding, day, kind, units, amount):
    body = {"txn_date": day, "txn_type": kind, "units": units, "total_value_usd": amount}
    answer = tc.post(f"/holdings/{holding}/transactions/", json=body)
    assert answer.status_code == 201, answer.text
    return answer.json()["id"]


def run(tc, holding, year, until=None):
    body = {"tax_year": year, **({"interest_end_date": until} if until else {})}
    return tc.post(f"/holdings/{holding}/calculate", json=body)


def calculate(tc, holding, year, until=None):
    answer = run(tc, holding, year, until)
    assert answer.status_code == 200, answer.text
    return answer.json()


def result(answer):
    """Everything a calculation says, without what differs between any two runs."""
    return {k: v for k, v in answer.items() if k not in ("id", "calculated_at")}


def same(tc, make, rows, later, year, first_pfic_year=None):
    """The result with the later rows is the result without them, to the last digit."""
    plain = calculate(tc, make(rows, first_pfic_year), year)
    full = calculate(tc, make([*rows, *later], first_pfic_year), year)
    assert result(full) == result(plain)
    return full


def test_a_sale_after_the_tax_year_changes_nothing(tc, make):
    answer = same(tc, make, TEMPLATE, [("2024-12-31", "sale", 100, 18000)], 2023)
    assert answer["grand_total"] == pytest.approx(527.99)
    assert answer["total_excess_dist"] == 1687.5
    assert [lot["units"] for lot in answer["full_result"]["deferred_tax_results"]] == ["100.00000000"]
    assert answer["full_result"]["notices"] == []


def test_a_later_sale_of_some_units_changes_nothing(tc, make):
    rows = [("2019-01-15", "purchase", 60, 600), ("2020-03-01", "purchase", 40, 500), *PAID]
    same(tc, make, rows, [("2024-05-01", "sale", 70, 900)], 2023)


def test_the_last_day_of_the_tax_year_is_inside_it_and_the_next_day_is_not(tc, make):
    rows = [("2019-01-15", "purchase", 60, 600), ("2020-03-01", "purchase", 40, 500), *PAID]
    held = calculate(tc, make(rows), 2023)
    sold = calculate(tc, make([*rows, ("2023-12-31", "sale", 60, 900)]), 2023)
    assert [lot["acquisition_date"] for lot in sold["full_result"]["deferred_tax_results"]] == ["2020-03-01"]
    assert sold["grand_total"] != held["grand_total"]
    same(tc, make, rows, [("2024-01-01", "sale", 60, 900)], 2023)


def test_of_two_sales_only_the_one_inside_the_tax_year_counts(tc, make):
    rows = [("2019-01-15", "purchase", 60, 600), ("2020-03-01", "purchase", 40, 500), *PAID,
            ("2023-09-01", "sale", 60, 900)]
    answer = same(tc, make, rows, [("2024-02-01", "sale", 40, 700)], 2023)
    assert [lot["units"] for lot in answer["full_result"]["deferred_tax_results"]] == ["40.00000000"]
    assert [n["title"] for n in answer["full_result"]["notices"]] == ["Sale gain not calculated"]


def test_a_later_purchase_distribution_and_reinvestment_change_nothing(tc, make):
    later = [("2024-01-01", "purchase", 50, 5000), ("2024-06-30", "distribution", None, 9000),
             ("2024-07-01", "reinvestment", 5, 100), ("2024-08-01", "return_of_capital", None, 40)]
    same(tc, make, TEMPLATE, later, 2023)
    # Bought before the first PFIC year, but only after the tax year: nothing of that year to say.
    same(tc, make, TEMPLATE, later, 2023, first_pfic_year=2025)


def test_a_later_row_that_cannot_be_applied_does_not_stop_an_earlier_year(tc, make):
    holding = make([*TEMPLATE, ("2024-03-01", "sale", 101, 500)])
    assert calculate(tc, holding, 2023)["grand_total"] == pytest.approx(527.99)
    refused = run(tc, holding, 2024)
    assert refused.status_code == 400 and "exceeds available" in refused.json()["detail"]


def test_a_holding_sold_within_the_year_still_says_the_excess_was_not_allocated(tc, make):
    notices = calculate(tc, make([*TEMPLATE, ("2023-12-31", "sale", 100, 5)]), 2023)["full_result"]["notices"]
    assert [n["code"] for n in notices] == ["excess_without_units", "ignored_input"]


def years_of(txns):
    years = [int(day[:4]) for day, *_ in txns]
    return range(max(min(years), 1987), max(years) + 1)


@pytest.mark.parametrize("name", [name for name, (_, txns, _) in CASES.items() if len(years_of(txns)) > 1])
def test_golden_cases_give_the_same_result_without_their_later_rows(tc, make, name):
    first_pfic_year, txns, runs = CASES[name]
    whole = make(txns, first_pfic_year)
    compared = 0
    for year in years_of(txns):
        earlier = [row for row in txns if int(row[0][:4]) <= year]
        if len(earlier) == len(txns):
            continue
        for end in {end for tax_year, end in runs if tax_year == year} | {None}:
            got, want = run(tc, whole, year, end), run(tc, make(earlier, first_pfic_year), year, end)
            assert got.status_code == want.status_code, (year, got.text, want.text)
            if want.status_code == 200:
                assert result(got.json()) == result(want.json()), (year, end)
                compared += 1
    assert compared


# ── when a saved result is out of date ──

LATER = ("2024-03-01", "distribution", None, 50)


class Saved:
    """A holding with a saved 2023 result."""

    def __init__(self, tc, holding):
        self.tc, self.id = tc, holding
        calculate(tc, holding, 2023)

    def stale(self):
        one = self.tc.get(f"/holdings/{self.id}/calculations/2023").json()["stale"]
        [listed] = self.tc.get(f"/holdings/{self.id}/calculations").json()
        assert listed["stale"] == one
        return one

    def add(self, *row):
        return add(self.tc, self.id, *row)

    def edit(self, txn_id, **fields):
        answer = self.tc.patch(f"/holdings/{self.id}/transactions/{txn_id}", json=fields)
        assert answer.status_code == 200, answer.text

    def delete(self, txn_id):
        assert self.tc.delete(f"/holdings/{self.id}/transactions/{txn_id}").status_code == 204


@pytest.mark.parametrize("row", [LATER, ("2024-01-01", "sale", 100, 5), ("2030-01-01", "purchase", 1, 5)])
def test_adding_editing_and_deleting_a_later_row_does_not_make_it_stale(tc, make, row):
    h = Saved(tc, make(TEMPLATE))
    txn = h.add(*row)
    assert h.stale() is False
    h.edit(txn, total_value_usd=999, txn_date="2025-05-05")
    assert h.stale() is False
    h.delete(txn)
    assert h.stale() is False


@pytest.mark.parametrize("day", ["2023-12-31", "2019-05-05"])
def test_a_row_of_the_tax_year_or_before_still_does(tc, make, day):
    h = Saved(tc, make(TEMPLATE))
    txn = h.add(day, "distribution", None, 5)
    assert h.stale() is True
    h.delete(txn)
    assert h.stale() is False


def test_moving_a_row_across_the_year_end_makes_it_stale_either_way(tc, make):
    holding = make(TEMPLATE)
    later = add(tc, holding, "2024-01-01", "distribution", None, 5)
    h = Saved(tc, holding)
    h.edit(later, txn_date="2023-12-31")
    assert h.stale() is True
    h.edit(later, txn_date="2024-06-01")
    assert h.stale() is False

    last = add(tc, holding, "2023-12-31", "distribution", None, 7)
    calculate(tc, holding, 2023)
    h.edit(last, txn_date="2024-01-01")
    assert h.stale() is True
    h.edit(last, txn_date="2023-12-31")
    assert h.stale() is False


def test_exports_do_not_call_a_result_stale_for_a_later_row(tc, make, monkeypatch):
    holding = make(TEMPLATE)
    calculate(tc, holding, 2022)
    saved = type("H", (), {"id": holding})
    fresh = exports(tc, saved, monkeypatch)
    add(tc, holding, *LATER)
    assert exports(tc, saved, monkeypatch) == fresh


def as_saved_before(holding_rows, holding, year=2023):
    """Give the saved result the fingerprint earlier versions stored: one over every row."""
    from api.routes.calculations import inputs_fingerprint

    class Holding:
        first_pfic_year = None

    class Row:
        def __init__(self, day, kind, units, amount):
            from datetime import date
            self.txn_date, self.txn_type = date.fromisoformat(day), kind
            self.units, self.total_value_usd = units, amount

    old = inputs_fingerprint(Holding, [Row(*row) for row in holding_rows])
    saved = type("H", (), {"id": holding})
    rewrite_result(saved, lambda full: full.update(inputs_hash=old), year)


def test_a_result_saved_when_later_rows_counted_keeps_its_mark_while_nothing_changes(tc, make):
    rows = [*TEMPLATE, LATER]
    h = Saved(tc, make(rows))
    as_saved_before(rows, h.id)
    assert h.stale() is False
    later = next(t["id"] for t in tc.get(f"/holdings/{h.id}/transactions/").json() if t["txn_date"] == LATER[0])
    # Its numbers may have used the later rows, and which ones cannot be told: a change still marks it.
    h.edit(later, total_value_usd=51)
    assert h.stale() is True
    h.edit(later, total_value_usd=50)
    assert h.stale() is False
    h.delete(later)
    assert h.stale() is True


def test_a_result_saved_before_any_later_row_is_not_marked_by_one(tc, make):
    h = Saved(tc, make(TEMPLATE))
    as_saved_before(TEMPLATE, h.id)
    assert h.stale() is False
    txn = h.add(*LATER)
    assert h.stale() is False
    h.edit(txn, txn_date="2023-05-05")
    assert h.stale() is True
