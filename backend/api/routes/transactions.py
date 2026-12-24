"""
Transaction CRUD + CSV bulk import.
The CSV rules live in api/csv_transactions.py, the value rules in api/transaction_rules.py.
"""
from collections import Counter
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from pydantic import BaseModel, Field
from typing import Annotated
from api._types import Text_
from api.csv_transactions import MAX_BYTES, CSVFileError, ParsedFile, ParsedRow, parse_transactions_csv
from api.transaction_rules import TYPE_LABELS, VALID_TYPES, check_transaction
from sqlalchemy import select
from sqlalchemy.orm import Session

from api.db.models import Transaction, PFICHolding, Client, User
from api.deps import get_db, get_current_user

router = APIRouter(prefix="/holdings/{holding_id}/transactions", tags=["transactions"])


def _check(txn_date: date, txn_type: str, units: Optional[float], amount: float) -> None:
    """400 with a sentence the user can act on, or nothing."""
    if txn_type not in VALID_TYPES:
        raise HTTPException(400, f"Unknown type “{txn_type}”. Use {', '.join(TYPE_LABELS)}.")
    errors, _warnings = check_transaction(
        txn_date, txn_type, None if units is None else Decimal(str(units)), Decimal(str(amount)))
    if errors:
        raise HTTPException(400, " ".join(e["message"] for e in errors))


class TxnCreate(BaseModel):
    txn_date: date
    txn_type: str
    units: Optional[Annotated[float, Field(allow_inf_nan=False, gt=-1e12, lt=1e12)]] = None
    total_value_usd: Annotated[float, Field(allow_inf_nan=False, gt=-1e14, lt=1e14)]
    notes: Optional[Text_(100000)] = None


class TxnUpdate(BaseModel):
    """Only the fields that are sent change. Send null to clear units or notes."""
    txn_date: Optional[date] = None
    txn_type: Optional[str] = None
    units: Optional[Annotated[float, Field(allow_inf_nan=False, gt=-1e12, lt=1e12)]] = None
    total_value_usd: Optional[Annotated[float, Field(allow_inf_nan=False, gt=-1e14, lt=1e14)]] = None
    notes: Optional[Text_(100000)] = None


class TxnOut(BaseModel):
    id: str
    txn_date: date
    txn_type: str
    units: Optional[float]
    total_value_usd: float
    notes: Optional[str]

    class Config:
        from_attributes = True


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


@router.get("/", response_model=list[TxnOut])
def list_transactions(holding_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _get_holding(holding_id, user, db)
    return db.query(Transaction).filter_by(holding_id=holding_id).order_by(Transaction.txn_date, Transaction.imported_at, Transaction.id).all()


@router.post("/", response_model=TxnOut, status_code=201)
def create_transaction(holding_id: str, req: TxnCreate, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _get_holding(holding_id, user, db)
    _check(req.txn_date, req.txn_type, req.units, req.total_value_usd)
    t = Transaction(holding_id=holding_id, **req.model_dump())
    db.add(t)
    db.commit()
    db.refresh(t)
    return t


@router.patch("/{txn_id}", response_model=TxnOut)
def update_transaction(holding_id: str, txn_id: str, req: TxnUpdate, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _get_holding(holding_id, user, db)
    t = db.query(Transaction).filter_by(id=txn_id, holding_id=holding_id).first()
    if not t:
        raise HTTPException(404, "Transaction not found")
    new = {f: getattr(t, f) for f in TxnUpdate.model_fields}
    for f in req.model_fields_set:
        value = getattr(req, f)
        if value is None and f not in ("units", "notes"):
            raise HTTPException(400, f"{f} cannot be empty.")
        new[f] = value
    _check(new["txn_date"], new["txn_type"], new["units"], new["total_value_usd"])
    for f in req.model_fields_set:
        setattr(t, f, new[f])
    db.commit()
    db.refresh(t)
    return t


@router.delete("/{txn_id}", status_code=204)
def delete_transaction(holding_id: str, txn_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _get_holding(holding_id, user, db)
    t = db.query(Transaction).filter_by(id=txn_id, holding_id=holding_id).first()
    if not t:
        raise HTTPException(404, "Transaction not found")
    db.delete(t)
    db.commit()


@router.delete("/", status_code=204)
def clear_transactions(holding_id: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    _get_holding(holding_id, user, db)
    db.query(Transaction).filter_by(holding_id=holding_id).delete()
    db.commit()


# ── CSV import ───────────────────────────────────────────────────────────────

async def _read_csv(file: UploadFile) -> ParsedFile:
    try:
        return parse_transactions_csv(await file.read(MAX_BYTES + 1))
    except CSVFileError as e:
        raise HTTPException(400, str(e))


def _row_errors(parsed: ParsedFile) -> list[str]:
    return [f"Row {r.row}: " + " ".join(e["message"] for e in r.errors) for r in parsed.rows if not r.ok]


def _key(txn_date: date, txn_type: str, units, amount) -> tuple:
    """What makes two rows look like the same transaction: date, type, units and amount, as stored."""
    def stored(value, places):
        return None if value is None else Decimal(str(value)).quantize(Decimal(1).scaleb(-places), ROUND_HALF_UP)

    return (txn_date, txn_type, stored(units, 8), stored(amount, 6))


def _already_there(rows: list[ParsedRow], holding_id: str, db: Session) -> set[int]:
    """The file rows that the holding has already. One stored row accounts for one row of the file."""
    stored = Counter(
        _key(*t) for t in db.execute(select(
            Transaction.txn_date, Transaction.txn_type, Transaction.units, Transaction.total_value_usd,
        ).where(Transaction.holding_id == holding_id))
    )
    found = set()
    for r in rows:
        key = _key(r.txn_date, r.txn_type, r.units, r.total_value_usd)
        if stored[key] > 0:
            stored[key] -= 1
            found.add(r.row)
    return found


class CSVRow(BaseModel):
    row: int                        # line number in the file (header = 1)
    txn_date: Optional[date]        # what was understood; null where it could not be
    txn_type: Optional[str]
    units: Optional[str]            # decimal strings, exactly as read
    total_value_usd: Optional[str]
    notes: Optional[str]
    raw: dict[str, str]             # what the file said, by field
    errors: list[dict]              # {"field", "message"}: the row would be left out
    warnings: list[dict]
    exists: bool                    # the holding has a row with this date, type, units and amount


class CSVPreview(BaseModel):
    preview_rows: list[dict]        # the first 10 rows as the file wrote them
    total_rows: int
    detected_columns: dict
    errors: list[str]               # one line for every row that would be left out
    valid_rows: int
    existing_rows: int              # rows an import would replace
    notes: list[str]                # how the file was read, for example its encoding
    rows: list[CSVRow]              # every row of the file


@router.post("/csv-preview", response_model=CSVPreview)
async def csv_preview(
    holding_id: str,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Say what an import of this file would do. Saves nothing."""
    _get_holding(holding_id, user, db)
    parsed = await _read_csv(file)
    there = _already_there(parsed.valid_rows, holding_id, db)
    return CSVPreview(
        preview_rows=[r.raw for r in parsed.rows[:10]],
        total_rows=len(parsed.rows),
        detected_columns=parsed.detected_columns,
        errors=_row_errors(parsed),
        valid_rows=len(parsed.valid_rows),
        existing_rows=db.query(Transaction).filter_by(holding_id=holding_id).count(),
        notes=parsed.file_notes,
        rows=[
            CSVRow(
                row=r.row, txn_date=r.txn_date, txn_type=r.txn_type,
                units=None if r.units is None else str(r.units),
                total_value_usd=None if r.total_value_usd is None else str(r.total_value_usd),
                notes=r.notes, raw=r.raw, errors=r.errors, warnings=r.warnings, exists=r.row in there,
            )
            for r in parsed.rows
        ],
    )


class CSVImportResult(BaseModel):
    imported: int
    skipped: int
    errors: list[str]
    duplicates: Optional[int] = None  # append only: file rows the holding had already


@router.post("/csv-import", response_model=CSVImportResult, response_model_exclude_none=True)
async def csv_import(
    holding_id: str,
    file: UploadFile = File(...),
    mode: Literal["replace", "append"] = "replace",
    duplicates: Optional[Literal["add", "skip"]] = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """Replace this holding's transactions with the usable rows of the file, or add them.

    The whole file is read first. With no usable row nothing is changed. When adding, rows the
    holding has already are neither added nor left out until `duplicates` says which.
    """
    _get_holding(holding_id, user, db)
    parsed = await _read_csv(file)
    errors = _row_errors(parsed)
    if not parsed.valid_rows:
        raise HTTPException(400, "No usable rows, so nothing was changed. " + " ".join(errors[:5]))
    # One import at a time per holding: two at once would both delete the old rows and both add theirs.
    db.execute(select(PFICHolding.id).where(PFICHolding.id == holding_id).with_for_update())
    rows = parsed.valid_rows
    there: set[int] = set()
    if mode == "replace":
        db.query(Transaction).filter_by(holding_id=holding_id).delete()
    else:
        there = _already_there(rows, holding_id, db)  # under the lock: another import cannot add in between
        if there and duplicates is None:
            raise HTTPException(409, f"{len(there)} of these rows are already entered. Choose whether to add them "
                                     "again or to leave them out. Nothing was changed.")
        if duplicates == "skip":
            rows = [r for r in rows if r.row not in there]
    db.add_all([
        Transaction(
            holding_id=holding_id, txn_date=r.txn_date, txn_type=r.txn_type,
            units=r.units, total_value_usd=r.total_value_usd, notes=r.notes,
        )
        for r in rows
    ])
    db.commit()
    return CSVImportResult(imported=len(rows), skipped=len(errors), errors=errors,
                           duplicates=len(there) if mode == "append" else None)
