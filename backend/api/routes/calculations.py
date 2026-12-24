"""
Calculation trigger and retrieval.
POST /holdings/{id}/calculate  → runs §1291 engine, stores result
GET  /holdings/{id}/calculations/{tax_year} → retrieve stored result

A tax year is calculated from the transactions dated up to December 31 of that
year (`rows_through`): what happens later belongs to later returns.

A stored result carries a fingerprint of its inputs, so that it can say when
they have changed since (`stale`).
"""
import hashlib
import json
import logging
import os
import subprocess
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from typing import Annotated
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified
from sqlalchemy.orm.exc import StaleDataError

from api.db.models import Calculation, PFICHolding, Transaction, Client, User
from api.deps import get_db, get_current_user
from pfic_engine.section_1291.excess_dist import (
    compute_prior_3yr_average,
    split_distribution,
)
from pfic_engine.section_1291.lot_shares import compute_lot_shares
from pfic_engine.section_1291.daily_allocation import allocate_excess_distribution
from pfic_engine.section_1291.deferred_tax import compute_deferred_tax_with_interest
from pfic_engine.lot.lot_tracker import LotTracker
from pfic_engine.verification.cross_check import run_all_checks
from pfic_engine.core.date_utils import interest_end_date as _ied_default
from pfic_engine.core.rate_coverage import long_date, rates_through

router = APIRouter(prefix="/holdings/{holding_id}", tags=["calculations"])
logger = logging.getLogger(__name__)


class HoldingContext(BaseModel):
    pfic_name: str
    client_id: str
    client_code: str
    rates_through: date  # last day with a published IRS interest rate


@router.get("/info", response_model=HoldingContext)
def get_holding_info(
    holding_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    h = _get_holding(holding_id, user, db)
    return HoldingContext(pfic_name=h.pfic_name, client_id=h.client_id, client_code=h.client.client_code,
                          rates_through=rates_through())


def _get_holding(holding_id: str, user: User, db: Session) -> PFICHolding:
    h = (
        db.query(PFICHolding)
        .join(Client)
        .filter(PFICHolding.id == holding_id, Client.user_id == user.id)
        .first()
    )
    if not h:
        raise HTTPException(404, "Holding not found")
    return h


def _engine_version() -> str:
    v = os.getenv("APP_VERSION", "")
    if v:
        return v
    try:
        return subprocess.check_output(
            ["git", "describe", "--tags", "--always"], stderr=subprocess.DEVNULL
        ).decode().strip()
    except Exception:
        return "dev"


def inputs_fingerprint(holding, txns) -> str:
    """One hash of everything a calculation reads from the database. Notes and ids are not inputs.

    Rows are ordered by what they say: a CSV import gives the same rows new ids.
    """
    def number(value):
        return None if value is None else format(Decimal(str(value)).normalize(), "f")

    rows = sorted(
        ([t.txn_date.isoformat(), t.txn_type, number(t.units), number(t.total_value_usd)] for t in txns),
        key=lambda row: [value or "" for value in row],
    )
    return hashlib.sha256(json.dumps([holding.first_pfic_year, rows]).encode()).hexdigest()


def rows_through(txns, tax_year: int) -> list:
    """The transactions a calculation of this tax year reads: none dated after it."""
    return [t for t in txns if t.txn_date <= date(tax_year, 12, 31)]


def current_inputs(db: Session, holding_id: str):
    """The holding and transactions the database holds now, read past any objects already loaded."""
    holding = db.execute(select(PFICHolding.first_pfic_year).where(PFICHolding.id == holding_id)).one()
    txns = db.execute(select(
        Transaction.txn_date, Transaction.txn_type, Transaction.units, Transaction.total_value_usd,
    ).where(Transaction.holding_id == holding_id)).all()
    return holding, txns


def is_stale(full_result: Optional[dict], inputs, tax_year: int) -> Optional[bool]:
    """Have the inputs changed since? `inputs` is what `current_inputs` returns.

    None for a result saved before fingerprints: nobody can tell.
    """
    used = (full_result or {}).get("inputs_hash")
    if used is None:
        return None
    holding, txns = inputs
    if used == inputs_fingerprint(holding, rows_through(txns, tax_year)):
        return False
    # Earlier versions fingerprinted every row, later years included, and calculated with them:
    # such a result is current only while all of those rows are as they were.
    return used != inputs_fingerprint(holding, txns)


def _in_utc(stored: Optional[datetime]) -> Optional[datetime]:
    """The column holds UTC without saying so."""
    return stored if stored is None or stored.tzinfo else stored.replace(tzinfo=timezone.utc)


def _listed(items: list[str]) -> str:
    shown = "; ".join(items[:3])
    return shown if len(items) <= 3 else f"{shown} and {len(items) - 3} more"


def left_out_notices(txns, lots, tax_year: int, excess: Decimal, first_pfic_year: int) -> list[dict]:
    """Name the inputs the calculation does not use, where using them could change the result.

    Changes no number.
    """
    found = []

    def note(title, text):
        found.append({"code": "ignored_input", "severity": "warning", "title": title, "text": text})

    sales = [long_date(t.txn_date) for t in txns if t.txn_type == "sale" and t.txn_date.year == tax_year]
    if sales:
        note("Sale gain not calculated",
             f"Sold on {_listed(sales)}. No gain or loss is figured. A gain is treated as an excess distribution "
             "and is not in these numbers.")
    # The years the 125% test reads: the tax year and the three before it.
    returned = [f"{long_date(t.txn_date)} (${t.total_value_usd:,.2f})" for t in txns
                if t.txn_type == "return_of_capital" and tax_year - 3 <= t.txn_date.year <= tax_year]
    if returned:
        note("Return of capital left out", f"Not counted as a distribution: {_listed(returned)}.")
    if excess <= 0:
        return found
    reinvested = [long_date(t.txn_date) for t in txns
                  if t.txn_type == "reinvestment" and (t.units or 0) > 0 and t.txn_date.year <= tax_year]
    if reinvested:
        note("Reinvested units left out",
             f"Reinvested on {_listed(reinvested)}. The amounts count as distributions, but the units are not added "
             "to the holding: they get no share of the excess distribution and no holding period of their own.")
    if first_pfic_year > 1987 and any(lot.acquisition_date.year < first_pfic_year for lot in lots):
        note("First PFIC year not used",
             f"First PFIC year {first_pfic_year} is entered for this holding, but the calculation does not use it: "
             f"the days before {first_pfic_year} are taxed like other PFIC years, not as ordinary income.")
    return found


class CalculateRequest(BaseModel):
    tax_year: Annotated[int, Field(ge=1987, le=2100)]
    marginal_rate_override: Optional[float] = None  # Not used in MVP (engine uses max rate)
    interest_end_date: Optional[date] = None  # defaults to filing deadline of tax_year


class CalculationSummary(BaseModel):
    id: str
    tax_year: int
    method: str
    status: str
    engine_version: Optional[str]
    total_excess_dist: Optional[float]
    additional_tax: Optional[float]
    total_interest: Optional[float]
    ordinary_income: Optional[float]
    grand_total: Optional[float]
    warnings: list[str]
    stale: Optional[bool] = None  # the inputs have changed since; None if it cannot be told
    calculated_at: Optional[datetime] = None  # when this result was calculated, in UTC

    class Config:
        from_attributes = True


class CalculationDetail(CalculationSummary):
    full_result: dict


@router.post("/calculate", response_model=CalculationDetail)
def run_calculation(
    holding_id: str,
    req: CalculateRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    holding = _get_holding(holding_id, user, db)
    lock = select(PFICHolding.id).where(PFICHolding.id == holding.id).with_for_update()  # one run at a time per holding
    db.execute(lock)
    tax_year = req.tax_year
    saved_before = db.scalar(select(Calculation.created_at).where(
        Calculation.holding_id == holding_id, Calculation.tax_year == tax_year))
    first_pfic_year = holding.first_pfic_year or 1987

    txns = (
        db.query(Transaction)
        .filter_by(holding_id=holding_id)
        .order_by(Transaction.txn_date, Transaction.imported_at, Transaction.id)
        .all()
    )
    if not txns:
        raise HTTPException(400, "No transactions found for this holding")
    txns = rows_through(txns, tax_year)  # nothing below may see a later row
    # Of the rows read here, which are the ones calculated with: they can change before the save.
    inputs_hash = inputs_fingerprint(holding, txns)

    # Separate distributions and build lot tracker
    tracker = LotTracker(first_pfic_year=first_pfic_year)
    distributions_by_year: dict[int, Decimal] = {}
    dispositions = []

    try:
        for t in txns:
            if t.txn_type == "purchase":
                tracker.process_purchase(
                    t.txn_date,
                    Decimal(str(t.units or 0)),
                    Decimal(str(t.total_value_usd)),
                )
            elif t.txn_type == "sale":
                sale_event = tracker.process_sale(
                    t.txn_date,
                    Decimal(str(t.units or 0)),
                    Decimal(str(t.total_value_usd)),
                )
                dispositions.append((t, sale_event))
            elif t.txn_type in ("distribution", "reinvestment"):
                yr = t.txn_date.year
                distributions_by_year[yr] = (
                    distributions_by_year.get(yr, Decimal("0"))
                    + Decimal(str(t.total_value_usd))
                )
        effective_interest_end = req.interest_end_date or _ied_default(tax_year)
    except (ValueError, ArithmeticError) as e:
        raise HTTPException(400, f"Calculation failed: {e if isinstance(e, ValueError) else 'every purchase and sale needs units greater than zero'}")

    current_year_dist = distributions_by_year.get(tax_year, Decimal("0"))

    # Build prior 3-year list (years before current tax year, sorted)
    prior_years = sorted(y for y in distributions_by_year if y < tax_year)
    prior_distributions = [distributions_by_year[y] for y in prior_years[-3:]]
    holding_years_before = len(prior_years)

    prior_avg = compute_prior_3yr_average(prior_distributions, holding_years_before)
    non_excess, excess = split_distribution(current_year_dist, prior_avg)

    all_year_buckets: dict = {}
    all_deferred_results = []
    warnings: list[str] = []

    try:
        # Process each lot that was held during this distribution / sale
        if excess > Decimal("0"):
            eligible_lots = [l for l in tracker.lots if l.acquisition_date.year <= tax_year]
            total_units = sum(l.units for l in eligible_lots)

            lot_excess_amounts = compute_lot_shares(
                excess, [l.units for l in eligible_lots]
            )

            for lot, lot_excess in zip(eligible_lots, lot_excess_amounts):
                disposition_date = date(tax_year, 12, 31)
                alloc = allocate_excess_distribution(
                    excess_amount=lot_excess,
                    acquisition_date=lot.acquisition_date,
                    disposition_date=disposition_date,
                    current_tax_year=tax_year,
                )
                deferred = compute_deferred_tax_with_interest(
                    alloc["year_buckets"],
                    current_tax_year=tax_year,
                    interest_end_override=req.interest_end_date,
                )
                try:
                    check_warnings = run_all_checks(
                        alloc["year_buckets"], lot_excess, deferred
                    )
                    warnings.extend(check_warnings)
                except Exception as e:
                    warnings.append(f"Cross-check failed: {e}")

                for yr, bucket in alloc["year_buckets"].items():
                    if yr in all_year_buckets:
                        all_year_buckets[yr]["days"] += bucket["days"]
                        all_year_buckets[yr]["amount"] += bucket["amount"]
                    else:
                        all_year_buckets[yr] = dict(bucket)
                all_deferred_results.append({
                    "acquisition_date": str(lot.acquisition_date),
                    "units": str(lot.units),
                    "lot_excess": str(lot_excess),
                    "year_results": deferred["year_results"],
                    "ordinary_income": deferred["ordinary_income"],
                    "total_deferred_tax": deferred["total_deferred_tax"],
                    "total_interest": deferred["total_interest"],
                    "grand_total": deferred["grand_total"],
                })
    except ValueError as e:
        raise HTTPException(400, f"Calculation failed: {e}")

    notices = []
    if excess > 0 and not all_deferred_results:
        notices.append({"code": "excess_without_units", "severity": "error", "title": "Excess distribution not allocated",
                        "text": f"Excess distribution found but no units are held after the sales up to December 31, {tax_year}, so it was not allocated. Check purchases and sales."})
    # Interest that stops before the return is due (April 15, or an earlier filing deadline) is interim.
    due = date(tax_year + 1, 4, 15)
    try:
        due = min(_ied_default(tax_year), due)
    except ValueError:
        pass  # no filing deadline configured for this year yet
    if excess > 0 and effective_interest_end < due:
        notices.append({"code": "interim_interest", "severity": "warning", "title": "Interim interest",
                        "text": f"Interest is calculated only through {long_date(effective_interest_end)}. IRS rates are published through {long_date(rates_through())}. Recalculate before filing."})
    notices += left_out_notices(txns, tracker.lots, tax_year, excess, first_pfic_year)

    # Aggregate totals
    total_tax = sum(Decimal(d["total_deferred_tax"]) for d in all_deferred_results)
    total_interest = sum(Decimal(d["total_interest"]) for d in all_deferred_results)
    total_ordinary = non_excess + sum(Decimal(d["ordinary_income"]) for d in all_deferred_results)
    grand_total = total_tax + total_interest

    full_result = {
        "tax_year": tax_year,
        "interest_end_date": effective_interest_end.isoformat(),
        "current_year_distribution": str(current_year_dist),
        "prior_3yr_average": str(prior_avg),
        "non_excess_ordinary": str(non_excess),
        "excess_distribution": str(excess),
        "year_buckets": {
            str(k): {
                "days": v["days"],
                "amount": str(v["amount"]),
                "classification": v["classification"],
            }
            for k, v in all_year_buckets.items()
        },
        "deferred_tax_results": all_deferred_results,
        "total_deferred_tax": str(total_tax),
        "total_interest": str(total_interest),
        "total_ordinary_income": str(total_ordinary),
        "grand_total": str(grand_total),
        "warnings": warnings,
        "notices": notices,
        "inputs_hash": inputs_hash,
    }

    # One row per holding and year: update it in place, and retry when another
    # request got there first.
    values = dict(method="1291", status="draft", engine_version=_engine_version(), total_excess_dist=float(excess),
                  additional_tax=float(total_tax), total_interest=float(total_interest), ordinary_income=float(total_ordinary),
                  grand_total=float(grand_total), full_result=full_result,
                  created_at=datetime.now(timezone.utc).replace(tzinfo=None))  # UTC in any database time zone
    database_failed = False
    for attempt in range(3):
        try:
            if attempt:
                db.execute(lock)  # the rollback gave the lock up
            calc = db.query(Calculation).filter_by(holding_id=holding_id, tax_year=tax_year).first()
            if database_failed and calc is not None and calc.created_at != saved_before:
                # Another run saved while this one was failing: its transactions are newer.
                # (A collision, the other kind of retry, is between runs that overlapped.)
                raise HTTPException(409, "Another calculation for this holding was running. Please run it again.")
            if calc is None:
                calc = Calculation(holding_id=holding_id, tax_year=tax_year)
                db.add(calc)
            for name, value in values.items():
                setattr(calc, name, value)
                flag_modified(calc, name)  # write every column, so a row never mixes two runs
            db.flush()
            db.refresh(calc)  # read back while the row is still ours, then build the answer
            saved = CalculationDetail(
                id=calc.id,
                tax_year=calc.tax_year,
                method=calc.method,
                status=calc.status,
                engine_version=calc.engine_version,
                total_excess_dist=calc.total_excess_dist,
                additional_tax=calc.additional_tax,
                total_interest=calc.total_interest,
                ordinary_income=calc.ordinary_income,
                grand_total=calc.grand_total,
                warnings=warnings,
                stale=is_stale(full_result, current_inputs(db, holding_id), tax_year),
                calculated_at=_in_utc(calc.created_at),
                full_result=full_result,
            )
            db.commit()
            return saved
        except (IntegrityError, StaleDataError, OperationalError) as e:
            db.rollback()
            database_failed = database_failed or isinstance(e, OperationalError)
            logger.warning("Saving a calculation failed (attempt %d of 3)", attempt + 1, exc_info=True)
            if attempt == 2:
                if isinstance(e, OperationalError):
                    raise  # the database itself is failing: answer 500, not "please try again"
                raise HTTPException(409, "Another calculation for this holding was running. Please run it again.")


@router.get("/calculations", response_model=list[CalculationSummary])
def list_calculations(
    holding_id: str,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    _get_holding(holding_id, user, db)
    calcs = db.query(Calculation).filter_by(holding_id=holding_id).order_by(Calculation.tax_year).all()
    inputs = current_inputs(db, holding_id)
    return [
        CalculationSummary(
            id=c.id, tax_year=c.tax_year, method=c.method, status=c.status,
            engine_version=c.engine_version, total_excess_dist=c.total_excess_dist,
            additional_tax=c.additional_tax, total_interest=c.total_interest,
            ordinary_income=c.ordinary_income, grand_total=c.grand_total,
            warnings=c.full_result.get("warnings", []) if c.full_result else [],
            stale=is_stale(c.full_result, inputs, c.tax_year),
            calculated_at=_in_utc(c.created_at),
        )
        for c in calcs
    ]


@router.get("/calculations/{tax_year}", response_model=CalculationDetail)
def get_calculation(
    holding_id: str,
    tax_year: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    _get_holding(holding_id, user, db)
    c = db.query(Calculation).filter_by(holding_id=holding_id, tax_year=tax_year).first()
    if not c:
        raise HTTPException(404, "Calculation not found for this year")
    return CalculationDetail(
        id=c.id, tax_year=c.tax_year, method=c.method, status=c.status,
        engine_version=c.engine_version, total_excess_dist=c.total_excess_dist,
        additional_tax=c.additional_tax, total_interest=c.total_interest,
        ordinary_income=c.ordinary_income, grand_total=c.grand_total,
        warnings=c.full_result.get("warnings", []) if c.full_result else [],
        stale=is_stale(c.full_result, current_inputs(db, holding_id), c.tax_year),
        calculated_at=_in_utc(c.created_at),
        full_result=c.full_result or {},
    )
