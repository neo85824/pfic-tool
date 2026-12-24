"""A missing IRS rate must stop the calculation, say why, and never be guessed."""
from datetime import date
from decimal import Decimal

import pytest

from pfic_engine.core.rate_coverage import first_missing_quarter, missing_rate_message, overdue_quarter, rates_through
from pfic_engine.core.tax_constants import IRS_6621_RATES, MissingRateError, get_6621_rate


def test_2027_q1_rate():
    """Rev. Rul. 2026-25, IRB 2026-50: 'an underpayment rate of 8 percent ... beginning January 1, 2027'."""
    assert get_6621_rate(2027, 1) == Decimal("0.08")


def test_table_has_no_gaps_or_duplicates():
    keys = [(e.year, e.quarter) for e in IRS_6621_RATES]
    assert keys == [(1987 + i // 4, i % 4 + 1) for i in range(len(keys))]


def test_missing_quarter_raises_a_message_a_cpa_can_act_on():
    with pytest.raises(MissingRateError) as e:
        get_6621_rate(2035, 2)
    text = str(e.value)
    for part in ("2035 Q2", "April 1, 2035 to June 30, 2035", rates_through().isoformat(), "No rate was assumed", "nothing was saved"):
        assert part in text
    assert "tax_constants" not in text


def test_first_missing_quarter():
    last = rates_through()
    assert first_missing_quarter(date(2015, 4, 15), last) is None
    after = date.fromordinal(last.toordinal() + 1)
    assert first_missing_quarter(date(2015, 4, 15), after) == (after.year, (after.month - 1) // 3 + 1)


def test_overdue_quarter_looks_two_weeks_ahead():
    last = rates_through()
    assert overdue_quarter(date.fromordinal(last.toordinal() - 30)) is None
    assert overdue_quarter(date.fromordinal(last.toordinal() - 13)) is not None


def test_message_for_the_fourth_quarter_ends_on_december_31():
    assert "October 1, 2027 to December 31, 2027" in missing_rate_message(2027, 4)
