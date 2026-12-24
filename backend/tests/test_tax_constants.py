"""Tests for §6621 rate table, max tax rates, and filing deadlines."""
import pytest
from datetime import date
from decimal import Decimal

from pfic_engine.core.tax_constants import (
    get_6621_rate,
    get_max_tax_rate,
    get_filing_deadline,
    IRS_6621_RATES,
    quarter_for_date,
)


def test_rate_table_has_161_entries():
    assert len(IRS_6621_RATES) == 161


def test_rate_table_starts_1987_q1():
    assert IRS_6621_RATES[0].year == 1987
    assert IRS_6621_RATES[0].quarter == 1


def test_rate_table_ends_2027_q1():
    last = IRS_6621_RATES[-1]
    assert last.year == 2027
    assert last.quarter == 1


def test_rate_lookup_known_values():
    # Low-rate era: 2022 Q1 = 3%
    assert get_6621_rate(2022, 1) == Decimal("0.03")
    # Post-hike: 2023 Q4 = 8%
    assert get_6621_rate(2023, 4) == Decimal("0.08")
    # COVID era: 2020 Q2 = 3%
    assert get_6621_rate(2020, 2) == Decimal("0.03")
    # High-rate era: 1989 Q2 = 12%
    assert get_6621_rate(1989, 2) == Decimal("0.12")


def test_rate_lookup_missing_raises():
    with pytest.raises(ValueError, match="No IRS interest rate is loaded for 2030 Q1"):
        get_6621_rate(2030, 1)


def test_rate_2026_q3_present():
    # Regression: calculations with dates on/after 2026-07-01 (Q3) previously
    # raised "No §6621 rate found for 2026 Q3" because the table stopped at Q2.
    # Rate per Rev. Rul. 2026-10 (underpayment, non-corporate).
    assert get_6621_rate(2026, 3) == Decimal("0.07")
    assert quarter_for_date(date(2026, 7, 1)) == 3


def test_rate_2026_q4_present():
    # Regression: calculations with dates on/after 2026-10-01 (Q4) previously
    # raised "No §6621 rate found for 2026 Q4" because the table stopped at Q3.
    # Rate per Rev. Rul. 2026-15, IRB 2026-36 (underpayment, non-corporate).
    assert get_6621_rate(2026, 4) == Decimal("0.07")
    assert quarter_for_date(date(2026, 10, 14)) == 4


def test_max_tax_rates():
    assert get_max_tax_rate(1987) == Decimal("0.386")
    assert get_max_tax_rate(1993) == Decimal("0.396")
    assert get_max_tax_rate(2018) == Decimal("0.370")
    assert get_max_tax_rate(2025) == Decimal("0.370")


def test_max_tax_rate_missing_raises():
    with pytest.raises(ValueError):
        get_max_tax_rate(1800)


def test_filing_deadline_normal():
    assert get_filing_deadline(2018) == date(2019, 4, 15)
    assert get_filing_deadline(2023) == date(2024, 4, 15)


def test_filing_deadline_covid_2019():
    assert get_filing_deadline(2019) == date(2020, 7, 15)


def test_filing_deadline_covid_2020():
    assert get_filing_deadline(2020) == date(2021, 5, 17)


def test_filing_deadline_weekend_shifts():
    assert get_filing_deadline(1987) == date(1988, 4, 18)
    assert get_filing_deadline(2021) == date(2022, 4, 18)
    assert get_filing_deadline(2022) == date(2023, 4, 18)


def test_quarter_for_date():
    assert quarter_for_date(date(2022, 1, 1)) == 1
    assert quarter_for_date(date(2022, 3, 31)) == 1
    assert quarter_for_date(date(2022, 4, 1)) == 2
    assert quarter_for_date(date(2022, 6, 30)) == 2
    assert quarter_for_date(date(2022, 7, 1)) == 3
    assert quarter_for_date(date(2022, 9, 30)) == 3
    assert quarter_for_date(date(2022, 10, 1)) == 4
    assert quarter_for_date(date(2022, 12, 31)) == 4


def test_rate_table_covers_current_quarter():
    # Staleness guard: this test goes red the moment a new calendar quarter
    # starts without a published §6621 rate in _RAW_6621, instead of a user
    # hitting "Calculation failed" in the UI (this has happened three times:
    # 2026 Q2, 2026 Q3, 2026 Q4). Next expected trip: 2027-04-01.
    today = date.today()
    year = today.year
    quarter = quarter_for_date(today)
    try:
        get_6621_rate(year, quarter)
    except ValueError:
        pytest.fail(
            f"No §6621 rate configured for the current quarter ({year} Q{quarter}). "
            f"Look up the Revenue Ruling for this quarter's underpayment rate "
            f"(published quarterly in the Internal Revenue Bulletin) and add a "
            f"({year}, {quarter}, \"<rate>\") entry to _RAW_6621 in tax_constants.py."
        )
