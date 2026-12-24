"""Parse a transactions CSV into rows the user can review before anything is saved.

One parser serves both the preview and the import, so what the user approved is
exactly what gets stored. Nothing here touches the database.
"""
import csv
import io
import re
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal, InvalidOperation
from typing import Optional

from api.transaction_rules import TYPE_LABELS, VALID_TYPES, check_transaction

MAX_BYTES = 5 * 1024 * 1024
MAX_ROWS = 20_000

COLUMN_ALIASES = {
    "date": "txn_date", "txn_date": "txn_date", "transaction_date": "txn_date", "trade_date": "txn_date",
    "type": "txn_type", "txn_type": "txn_type", "transaction_type": "txn_type",
    "units": "units", "shares": "units", "quantity": "units",
    "amount": "total_value_usd", "amount_usd": "total_value_usd",
    "total_value_usd": "total_value_usd", "value": "total_value_usd",
    "notes": "notes", "note": "notes", "description": "notes",
}
REQUIRED = {"txn_date": "date", "txn_type": "type", "total_value_usd": "amount_usd"}

TYPE_ALIASES = {
    "buy": "purchase", "bought": "purchase", "purchases": "purchase",
    "sell": "sale", "sold": "sale", "sales": "sale",
    "dividend": "distribution", "dividends": "distribution", "distributions": "distribution",
    "reinvest": "reinvestment", "drip": "reinvestment", "dividend_reinvestment": "reinvestment",
    "roc": "return_of_capital",
}


class CSVFileError(ValueError):
    """The file as a whole cannot be read; the message is shown to the user."""


@dataclass
class ParsedRow:
    row: int                                  # line number as a spreadsheet shows it (header = 1)
    txn_date: Optional[date] = None
    txn_type: Optional[str] = None
    units: Optional[Decimal] = None
    total_value_usd: Optional[Decimal] = None
    notes: Optional[str] = None
    raw: dict = field(default_factory=dict)   # what the file actually said, by field
    errors: list[dict] = field(default_factory=list)    # {"field", "message"}
    warnings: list[dict] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return not self.errors


@dataclass
class ParsedFile:
    rows: list[ParsedRow]
    detected_columns: dict[str, str]
    ignored_columns: list[str]
    encoding: str
    file_notes: list[str]

    @property
    def valid_rows(self) -> list[ParsedRow]:
        return [r for r in self.rows if r.ok]


def _decode(content: bytes) -> tuple[str, str]:
    if content.startswith((b"\xff\xfe", b"\xfe\xff")):
        try:
            return content.decode("utf-16"), "UTF-16"
        except UnicodeDecodeError as e:
            raise CSVFileError("This file starts like UTF-16 text but is damaged. Save it again as “CSV UTF-8”.") from e
    for codec, label in (("utf-8-sig", "UTF-8"), ("cp950", "Big5"), ("cp1252", "Windows-1252")):
        try:
            return content.decode(codec), label
        except UnicodeDecodeError:
            continue
    raise CSVFileError("The text encoding of this file could not be read. Save it again as “CSV UTF-8”.")


def _map_header(headers: list[str]) -> dict[int, str]:
    out = {}
    for i, h in enumerate(headers):
        key = re.sub(r"[\s\-]+", "_", h.strip().lower()).strip("_")
        key = key.replace("(usd)", "").strip("_") if key not in COLUMN_ALIASES else key
        if key in COLUMN_ALIASES:
            out[i] = COLUMN_ALIASES[key]
    return out


def parse_date(text: str) -> tuple[date, bool]:
    """Return (date, read_as_month_first). Never guesses a two-digit year."""
    s = text.strip()
    try:
        return date.fromisoformat(s), False
    except ValueError:
        pass
    m = re.fullmatch(r"(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?", s)
    if m:
        y, mo, d = map(int, m.groups())
        return date(y, mo, d), False
    m = re.fullmatch(r"(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?", s)
    if m:
        mo, d, y = map(int, m.groups())
        return date(y, mo, d), True
    raise ValueError(s)


_PLAIN = re.compile(r"\d*\.?\d+|\d+\.")
_THOUSANDS_TAIL = re.compile(r"\d{3}(?:\.\d+)?")
_GROUPED = re.compile(r"\d{1,3}(?:,\d{3})+(?:\.\d*)?")


def parse_number(text: str) -> Decimal:
    """Accepts 1234.5, 1,234.50, $1,234.50, USD 5, -5 and (5). Rejects 1.234,50."""
    s = text.strip().replace("\u00a0", "").replace("\u2212", "-")
    s = re.sub(r"(?i)^(-?)\s*(?:us\$|usd|\$)\s*", r"\1", s)
    s = re.sub(r"(?i)\s*usd$", "", s)
    negative = False
    if s.startswith("(") and s.endswith(")"):
        negative, s = True, re.sub(r"^(?:us\$|\$)\s*", "", s[1:-1].strip())
    if s[:1] in "+-" and s:
        negative ^= s[0] == "-"
        s = re.sub(r"^\$\s*", "", s[1:].strip())
    if _GROUPED.fullmatch(s):
        s = s.replace(",", "")
    elif not _PLAIN.fullmatch(s):
        try:                                   # 1.5E3, as spreadsheets write long numbers
            value = Decimal(s) if re.fullmatch(r"\d+(\.\d+)?[eE][+-]?\d{1,2}", s) else None
        except InvalidOperation:
            value = None
        if value is None:
            raise ValueError(text)
        return -value if negative else value
    value = Decimal(s)
    return -value if negative else value


def _parse_row(line: int, raw: dict[str, str]) -> tuple[ParsedRow, bool]:
    r = ParsedRow(row=line, raw=raw, notes=(raw.get("notes") or "").replace("\x00", "") or None)
    month_first = False

    d = raw.get("txn_date", "")
    if not d:
        r.errors.append({"field": "txn_date", "message": "The date is empty."})
    else:
        try:
            r.txn_date, month_first = parse_date(d)
        except ValueError:
            r.errors.append({"field": "txn_date",
                             "message": f"“{d}” is not a date this tool can read. Use YYYY-MM-DD, for example 2020-03-15."})

    t = re.sub(r"[\s\-]+", "_", raw.get("txn_type", "").strip().lower())
    t = TYPE_ALIASES.get(t, t)
    if not t:
        r.errors.append({"field": "txn_type", "message": "The type is empty."})
    elif t not in VALID_TYPES:
        r.errors.append({"field": "txn_type",
                         "message": f"unknown type “{raw['txn_type']}”. Use {', '.join(TYPE_LABELS)}."})
    else:
        r.txn_type = t

    for fld, label in (("units", "Units"), ("total_value_usd", "The amount")):
        s = raw.get(fld, "")
        if not s or s in ("-", "—"):
            if fld == "total_value_usd":
                r.errors.append({"field": fld, "message": "The amount is empty."})
            continue
        try:
            setattr(r, fld, parse_number(s))
        except ValueError:
            r.errors.append({"field": fld, "message": f"{label} “{s}” is not a number. Write it like 1234.56."})

    failed = {e["field"] for e in r.errors}
    errors, warnings = check_transaction(r.txn_date, r.txn_type, r.units, r.total_value_usd)
    r.errors += [e for e in errors if e["field"] not in failed]
    r.warnings += [w for w in warnings if w["field"] not in failed]
    return r, month_first


def parse_transactions_csv(content: bytes) -> ParsedFile:
    if len(content) > MAX_BYTES:
        raise CSVFileError("This file is larger than 5 MB. Split it into smaller files.")
    if content[:4] in (b"PK\x03\x04", b"\xd0\xcf\x11\xe0"):
        raise CSVFileError("This is an Excel workbook, not a CSV file. In Excel choose Save As, then “CSV UTF-8”.")
    text, encoding = _decode(content)
    if not text.strip():
        raise CSVFileError("CSV is empty")

    first = next(line for line in text.splitlines() if line.strip())
    delimiter = max(",;\t", key=lambda d: len(_map_header(next(csv.reader([first], delimiter=d)))))
    reader = csv.reader(io.StringIO(text, newline=""), delimiter=delimiter)

    headers: list[str] = []
    rows: list[ParsedRow] = []
    any_month_first = False
    col_map: dict[int, str] = {}
    try:
        for values in reader:
            line = reader.line_num
            if not any(v.strip() for v in values):
                continue
            if not headers:
                headers = values
                col_map = _map_header(headers)
                missing = [name for f, name in REQUIRED.items() if f not in col_map.values()]
                if missing:
                    raise CSVFileError(
                        f"The first row has no column named {' or '.join(missing) if len(missing) == 1 else ', '.join(missing)}. "
                        f"Expected: date, type, units, amount_usd, notes. Found: {', '.join(h.strip() or '(blank)' for h in headers)}."
                    )
                continue
            if len(rows) >= MAX_ROWS:
                raise CSVFileError(f"This file has more than {MAX_ROWS:,} rows. Split it into smaller files.")
            raw = {f: values[i].strip() for i, f in col_map.items() if i < len(values)}
            has_overflow = any(v.strip() for v in values[len(headers):])
            # Older exports of this tool wrote notes without quotes, so a comma in
            # a note spills into extra columns. Put it back, unless the spill looks
            # like the tail of an unquoted 10,000.00: that would change an amount.
            joined = (has_overflow and col_map.get(len(headers) - 1) == "notes"
                      and not _THOUSANDS_TAIL.fullmatch(raw["notes"]))
            if joined:
                raw["notes"] = ",".join(values[len(headers) - 1:]).strip()
            parsed, month_first = _parse_row(line, raw)
            if joined:
                parsed.warnings.append({"field": "notes", "message": "The note contains a comma without quotes. It was read as one note."})
            elif has_overflow:
                parsed.errors.append({"field": "row", "message":
                                      "This row has more columns than the header. An amount with a comma needs quotes, like \"1,234.56\"."})
            any_month_first |= month_first
            rows.append(parsed)
    except csv.Error as e:
        raise CSVFileError(f"The file could not be read as CSV near line {reader.line_num}: {e}") from e

    seen: dict[tuple, int] = {}
    for r in rows:
        if not r.ok:
            continue
        key = (r.txn_date, r.txn_type, r.units, r.total_value_usd, r.notes)
        if key in seen:
            r.warnings.append({"field": "row", "message": f"Identical to row {seen[key]}."})
        else:
            seen[key] = r.row

    notes = []
    if any_month_first:
        notes.append("Dates written like 3/4/2020 were read as month/day/year (March 4).")
    if encoding != "UTF-8":
        notes.append(f"The file is not UTF-8. It was read as {encoding}; check that the notes look right.")
    mapped = list(col_map.values())
    for f in dict.fromkeys(mapped):
        if mapped.count(f) > 1:
            names = [headers[i].strip() for i, m in col_map.items() if m == f]
            notes.append(f"Columns {' and '.join(names)} mean the same thing. The last one, {names[-1]}, was used.")
    return ParsedFile(
        rows=rows,
        detected_columns={headers[i]: f for i, f in col_map.items()},
        ignored_columns=[h.strip() for i, h in enumerate(headers) if i not in col_map and h.strip()],
        encoding=encoding,
        file_notes=notes,
    )
