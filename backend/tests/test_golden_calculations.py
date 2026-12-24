"""Pins every calculated number against the pre-rebuild engine (commit 78d5765).

If this fails, a client's number changed. Do not regenerate the fixture to make
it pass; that is a tax decision, not a refactor.

Such decisions are recorded in golden_corrections.json, never in the fixture: for each
run whose result was changed on purpose, the reason and every value that differs
(`changes` holds paths into full_result). Everything not listed there must still equal
the fixture to the last digit. Decided 2026-12-25:
  sale  a transaction counts from the year it happens (method question 3)
  "<year> Q<n> rate", "<year> top rate", "<tax year> deadline"
        published IRS data corrected (sources in tests/test_tax_constants.py)
"""
import copy
import hashlib
import json
from pathlib import Path

import pytest

from tests.golden_cases import CASES

FIXTURES = Path(__file__).parent / "fixtures"
GOLDEN = json.loads((FIXTURES / "golden_calculations.json").read_text())
CORRECTIONS = json.loads((FIXTURES / "golden_corrections.json").read_text())
REASONS = {"sale", "1994 Q4 rate", "1995 Q2 rate", "2011 Q1 rate", "2020 Q2 rate",
           "1987 top rate", "2001 top rate",
           "1987 deadline", "1988 deadline", "1989 deadline", "1999 deadline"}
SUMMARY = ("total_excess_dist", "additional_tax", "total_interest", "ordinary_income", "grand_total")
# Keys that existed in full_result at capture time; additive keys are allowed.
RUNS = [(n, ty, end) for n, (_, _, runs) in CASES.items() for ty, end in runs]


def node(tree, path):
    """The container holding the value at "a/0/b", and its key there."""
    *parents, last = path.split("/")
    for part in parents:
        tree = tree[int(part)] if isinstance(tree, list) else tree[part]
    return tree, int(last) if isinstance(tree, list) else last


def expected(key):
    """The recorded result, with the decided corrections applied to it."""
    want = copy.deepcopy(GOLDEN[key])
    fix = CORRECTIONS.get(key)
    if fix is None:
        return want
    want["full_result_sha256"] = fix["full_result_sha256"]
    want["summary"].update(fix.get("summary", {}))
    for path, value in fix["changes"].items():
        tree, last = node(want["full_result"], path)
        tree[last] = copy.deepcopy(value)
    return want


@pytest.fixture(scope="module")
def holdings():
    from fastapi.testclient import TestClient
    from api.main import app

    with TestClient(app) as tc:
        cid = tc.post("/clients/", json={"client_code": "GOLDEN-SNAPSHOT"}).json()["id"]
        ids = {}
        for name, (first_year, txns, _) in CASES.items():
            h = tc.post(f"/clients/{cid}/holdings/", json={"pfic_name": name, "first_pfic_year": first_year})
            ids[name] = h.json()["id"]
            for d, t, u, a in txns:
                r = tc.post(f"/holdings/{ids[name]}/transactions/",
                            json={"txn_date": d, "txn_type": t, "units": u, "total_value_usd": a})
                assert r.status_code == 201, r.text
        yield tc, ids
        tc.delete(f"/clients/{cid}")


def test_every_run_has_a_golden_record():
    assert {f"{n}|{ty}|{end or 'default'}" for n, ty, end in RUNS} == set(GOLDEN)


def test_every_correction_names_its_reason_and_changes_something():
    assert set(CORRECTIONS) <= set(GOLDEN)
    for key, fix in CORRECTIONS.items():
        assert fix["reason"] and set(fix["reason"]) <= REASONS, key
        assert fix["full_result_sha256"] != GOLDEN[key]["full_result_sha256"], key
        for name, value in fix.get("summary", {}).items():
            assert GOLDEN[key]["summary"][name] != value, (key, name)
        for path, value in fix["changes"].items():
            tree, last = node(GOLDEN[key]["full_result"], path)
            assert tree[last] != value, (key, path)


@pytest.mark.parametrize("name,tax_year,end", RUNS, ids=lambda v: str(v))
def test_numbers_match_golden(holdings, name, tax_year, end):
    tc, ids = holdings
    want = expected(f"{name}|{tax_year}|{end or 'default'}")
    body = {"tax_year": tax_year, **({"interest_end_date": end} if end else {})}
    r = tc.post(f"/holdings/{ids[name]}/calculate", json=body)
    assert r.status_code == want["status"], r.text
    if want["status"] != 200:
        return
    got = r.json()
    assert {k: got[k] for k in SUMMARY} == want["summary"]
    captured = {k: got["full_result"][k] for k in want["full_result"]}
    digest = hashlib.sha256(json.dumps(captured, sort_keys=True).encode()).hexdigest()
    if digest != want["full_result_sha256"]:
        for lot in captured["deferred_tax_results"]:
            for y in lot["year_results"].values():
                y.pop("interest_detail", None)
        assert captured == want["full_result"]  # readable diff
        pytest.fail("per-quarter interest detail differs from the golden snapshot")
