"""Which quarters the §6621 rate table covers, and what to say when one is missing.

The IRS sets the underpayment rate one quarter at a time, about a month before
the quarter begins. A calculation that reaches past the last published quarter
has no lawful rate to use, so it stops. It never substitutes a rate.

    python -m pfic_engine.core.rate_coverage          exit 1 if a rate is due and absent
"""
import sys
from datetime import date, timedelta

from pfic_engine.core.tax_constants import IRS_6621_RATES, quarter_for_date

# Rate rulings appear in the last month before the quarter. From this many days
# before a quarter starts, its absence means someone needs to look.
NOTICE_DAYS = 14

_KNOWN = {(e.year, e.quarter) for e in IRS_6621_RATES}


def rates_through() -> date:
    """Last day covered by the table."""
    return max(e.effective_to for e in IRS_6621_RATES)


def quarter_span(year: int, quarter: int) -> tuple[date, date]:
    start = date(year, 3 * quarter - 2, 1)
    end = (date(year + 1, 1, 1) if quarter == 4 else date(year, 3 * quarter + 1, 1)) - timedelta(days=1)
    return start, end


def first_missing_quarter(start: date, end: date) -> tuple[int, int] | None:
    """The first quarter in [start, end] with no rate."""
    y, q = start.year, quarter_for_date(start)
    while quarter_span(y, q)[0] <= end:
        if (y, q) not in _KNOWN:
            return y, q
        y, q = (y + 1, 1) if q == 4 else (y, q + 1)
    return None


def long_date(d: date) -> str:
    return f"{d:%B} {d.day}, {d.year}"


def missing_rate_message(year: int, quarter: int) -> str:
    start, end = quarter_span(year, quarter)
    return (
        f"No IRS interest rate is loaded for {year} Q{quarter} ({long_date(start)} to {long_date(end)}), "
        f"so interest was not calculated and nothing was saved. Rates are loaded through {long_date(rates_through())}. "
        f"The IRS publishes each quarter's §6621 rate about a month before the quarter begins. "
        f"For an interim figure, set “Interest accrues through” to {rates_through().isoformat()} or earlier. "
        f"For the final figure, wait until the {year} Q{quarter} rate is added. No rate was assumed."
    )


def overdue_quarter(today: date) -> tuple[int, int] | None:
    """A quarter whose rate should be public by now but is not in the table."""
    return first_missing_quarter(today, today + timedelta(days=NOTICE_DAYS))


if __name__ == "__main__":
    gap = overdue_quarter(date.today())
    if gap:
        print(f"The §6621 rate for {gap[0]} Q{gap[1]} is missing. Rates end {rates_through()}.\n"
              "Find the Revenue Ruling for that quarter on irs.gov and add its rate to _RAW_6621 in "
              "backend/pfic_engine/core/tax_constants.py. Do not infer the rate.")
        sys.exit(1)
    print(f"§6621 rates are complete through {rates_through()}.")
