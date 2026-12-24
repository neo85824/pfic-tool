"""What makes a transaction usable. Shared by manual entry, editing and CSV import."""
from datetime import date
from decimal import Decimal
from typing import Optional

TYPE_LABELS = ("purchase", "sale", "distribution", "reinvestment", "return_of_capital")
VALID_TYPES = set(TYPE_LABELS)

EARLIEST = date(1900, 1, 1)
UNIT_LIMIT = Decimal(10) ** 12      # Numeric(20, 8)
AMOUNT_LIMIT = Decimal(10) ** 14    # Numeric(20, 6)


def check_transaction(
    txn_date: Optional[date],
    txn_type: Optional[str],
    units: Optional[Decimal],
    amount: Optional[Decimal],
    today: Optional[date] = None,
) -> tuple[list[dict], list[dict]]:
    """Return (errors, warnings), each a list of {"field", "message"}.

    Only values that would crash or corrupt a calculation are errors. Values
    that are unusual but possible are warnings.
    """
    errors: list[dict] = []
    warnings: list[dict] = []
    today = today or date.today()

    def err(f, m): errors.append({"field": f, "message": m})
    def warn(f, m): warnings.append({"field": f, "message": m})

    if txn_date is not None:
        if txn_date < EARLIEST:
            err("txn_date", f"The year {txn_date.year} is too early. Check the date.")
        elif txn_date > today:
            warn("txn_date", "This date is in the future.")

    if units is not None and not units.is_finite():
        err("units", "Units must be a number.")
        units = None
    elif units is not None and abs(units) >= UNIT_LIMIT:
        err("units", "Units are too large to store.")
    elif txn_type in ("purchase", "sale"):
        if units is None:
            err("units", f"A {txn_type} needs the number of units.")
        elif units <= 0:
            err("units", f"Units of a {txn_type} must be more than zero.")
    elif units is not None and units < 0:
        warn("units", "Units are negative.")

    if amount is not None and not amount.is_finite():
        err("total_value_usd", "The amount must be a number.")
    elif amount is not None and abs(amount) >= AMOUNT_LIMIT:
        err("total_value_usd", "The amount is too large to store.")
    elif amount is not None and amount < 0:
        if txn_type in ("purchase", "sale"):
            err("total_value_usd", f"The amount of a {txn_type} cannot be negative. Enter it as a positive number.")
        else:
            warn("total_value_usd", "A negative amount reduces the total for its year.")
    return errors, warnings
