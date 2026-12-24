"""Pins every calculated number against the pre-rebuild engine (commit 78d5765).

If this fails, a client's number changed. Do not regenerate the fixture to make
it pass; that is a tax decision, not a refactor.
"""
import hashlib
import json
from pathlib import Path

import pytest

from tests.golden_cases import CASES

GOLDEN = json.loads((Path(__file__).parent / "fixtures" / "golden_calculations.json").read_text())
SUMMARY = ("total_excess_dist", "additional_tax", "total_interest", "ordinary_income", "grand_total")
# Keys that existed in full_result at capture time; additive keys are allowed.
RUNS = [(n, ty, end) for n, (_, _, runs) in CASES.items() for ty, end in runs]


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


@pytest.mark.parametrize("name,tax_year,end", RUNS, ids=lambda v: str(v))
def test_numbers_match_golden(holdings, name, tax_year, end):
    tc, ids = holdings
    want = GOLDEN[f"{name}|{tax_year}|{end or 'default'}"]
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
