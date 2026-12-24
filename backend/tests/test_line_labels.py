"""Line numbers on the screen and in the exports are those of Form 8621 (Rev. December 2025).

15a the year's distributions, 15b the total of the 3 preceding years, 15c that total divided, 15d 125% of it,
15e(1) and 15e(2) the excess distribution (in foreign currency and in U.S. dollars), 16a the allocation
statement, 16b the excess of the current and pre-PFIC years, 16c the increases in tax before credits,
16d the foreign tax credit, 16e 16c less 16d, 16f the interest.
A figure that combines lines, or has no line, carries no number.
"""
import io
import re
import uuid
from pathlib import Path

import openpyxl
import pytest
from fastapi.testclient import TestClient

SCREEN = {"current": "15a", "average": "15c", "benchmark": "15d", "ordinary": None, "excess": "15e(2)",
          "statement": "16a", "tax": "16c", "interest": "16f", "total": None}
FORM_LINES = Path(__file__).parents[2] / "frontend" / "src" / "lib" / "formLines.ts"


def test_the_screen_numbers_its_figures_as_the_form_does():
    found = re.findall(r"^  (\w+): \{ no: (?:'([^']*)'|null), label:", FORM_LINES.read_text(), re.M)
    assert {key: no or None for key, no in found} == SCREEN


@pytest.fixture(scope="module")
def made():
    """A 2022 result with an ordinary part and an excess, and its exports' Part V figures."""
    from api.main import app
    import pfic_engine.output.pdf_generator as pdf

    with TestClient(app) as tc:
        cid = tc.post("/clients/", json={"client_code": uuid.uuid4().hex[:12]}).json()["id"]
        hid = tc.post(f"/clients/{cid}/holdings/", json={"pfic_name": "Fund"}).json()["id"]
        for day, kind, units, amount in (("2019-01-15", "purchase", 100, 1000), ("2021-06-30", "distribution", None, 100),
                                         ("2022-06-30", "distribution", None, 900)):
            body = {"txn_date": day, "txn_type": kind, "units": units, "total_value_usd": amount}
            assert tc.post(f"/holdings/{hid}/transactions/", json=body).status_code == 201
        result = tc.post(f"/holdings/{hid}/calculate", json={"tax_year": 2022}).json()
        base = f"/holdings/{hid}/calculations/2022/export"

        tables, real = [], pdf.Table
        with pytest.MonkeyPatch.context() as m:
            m.setattr(pdf, "Table", lambda data, *a, **k: (tables.append(data), real(data, *a, **k))[1])
            assert tc.get(f"{base}/pdf").status_code == 200
        sheet = openpyxl.load_workbook(io.BytesIO(tc.get(f"{base}/excel").content))["Summary"]
        rows = [(a.value, b.value) for a, b in sheet.iter_rows(min_col=1, max_col=2) if isinstance(b.value, (int, float))]
        yield result, tables, rows
        tc.delete(f"/clients/{cid}")


def figures(result):
    full = result["full_result"]
    average = float(full["prior_3yr_average"])
    return {"now": float(full["current_year_distribution"]), "average": average, "benchmark": average * 1.25,
            "excess": float(full["excess_distribution"]), "not_excess": float(full["non_excess_ordinary"]),
            "tax": float(full["total_deferred_tax"]), "interest": float(full["total_interest"]),
            "total": float(full["grand_total"]), "ordinary": float(full["total_ordinary_income"])}


def test_the_excel_summary_numbers_its_figures_as_the_form_does(made):
    result, _, rows = made
    f = figures(result)
    assert f["not_excess"] and f["excess"] and f["tax"]
    want = [
        ("Current year distribution (15a)", f["now"]),
        ("Prior 3-year average (15c)", f["average"]),
        ("Benchmark — 125% threshold (15d)", f["benchmark"]),
        ("Excess distribution (15e(2))", f["excess"]),
        ("Non-excess ordinary income (no Part V line)", f["not_excess"]),
        ("Non-excess ordinary income (no Part V line)", f["not_excess"]),
        ("15e(2) — Excess distribution", f["excess"]),
        ("16c — Increase in tax before credits (prior PFIC years)", f["tax"]),
        ("16f — §6621 interest", f["interest"]),
        ("Grand total additional liability (tax plus interest)", f["total"]),
        ("Total ordinary income (non-excess, current year, pre-PFIC)", f["ordinary"]),
    ]
    assert [label for label, _ in rows] == [label for label, _ in want]
    assert [value for _, value in rows] == pytest.approx([value for _, value in want])


def test_the_workpaper_pdf_numbers_its_figures_as_the_form_does(made):
    result, tables, _ = made
    f = {name: f"${value:,.2f}" for name, value in figures(result).items()}
    assert tables[0][1:] == [
        ["15a — Current year distribution", f["now"]],
        ["15c — Prior 3-year average", f["average"]],
        ["15d — Benchmark — 125% threshold", f["benchmark"]],
        ["15e(2) — Excess distribution", f["excess"]],
        ["Non-excess ordinary income (no Part V line)", f["not_excess"]],
    ]
    assert tables[-1] == [
        ["Line", "Description", "Amount"],
        ["—", "Non-excess ordinary income", f["not_excess"]],
        ["15e(2)", "Excess distribution", f["excess"]],
        ["16c", "Increase in tax before credits — prior PFIC years", f["tax"]],
        ["16f", "§6621 interest", f["interest"]],
        ["—", "Grand total additional liability (tax plus interest)", f["total"]],
        ["—", "Total ordinary income (non-excess, current year, pre-PFIC)", f["ordinary"]],
    ]
