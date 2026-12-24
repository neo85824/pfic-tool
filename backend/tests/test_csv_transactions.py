"""CSV parsing: what the reviewer sees must be exactly what gets saved."""
from datetime import date
from decimal import Decimal

import pytest

from api.csv_transactions import CSVFileError, parse_date, parse_number, parse_transactions_csv

HEADER = "date,type,units,amount_usd,notes\n"


def parse(text, encoding="utf-8"):
    return parse_transactions_csv(text.encode(encoding))


def one(line):
    return parse(HEADER + line).rows[0]


def test_template_file_is_clean():
    p = parse(HEADER + "2020-01-15,purchase,100,10000.00,Initial purchase\n2021-06-30,distribution,,500.00,Annual\n"
                       "2024-12-31,sale,100,18000.00,Full exit\n")
    assert [r.ok for r in p.rows] == [True] * 3
    assert not any(r.warnings for r in p.rows) and not p.file_notes and not p.ignored_columns
    assert p.rows[0].total_value_usd == Decimal("10000.00") and p.rows[1].units is None


@pytest.mark.parametrize("text,value", [
    ("1234.5", "1234.5"), ("1,234.50", "1234.50"), ("$1,234.50", "1234.50"), ("-$5", "-5"), ("$-5", "-5"), ("(5.10)", "-5.10"),
    ("($5.10)", "-5.10"), ("USD 5", "5"), ("5 USD", "5"), (".5", "0.5"), ("5.", "5"), ("1.5E3", "1500"), ("+7", "7"), ("\u22125", "-5"),
])
def test_numbers_accepted(text, value):
    assert parse_number(text) == Decimal(value)


@pytest.mark.parametrize("text", ["1.234,50", "1,23", "12,34.5", "NaN", "Infinity", "abc", "1 2", "--5", "$", "()", "1e999999"])
def test_numbers_rejected(text):
    with pytest.raises(ValueError):
        parse_number(text)


@pytest.mark.parametrize("text,value,month_first", [
    ("2020-03-15", date(2020, 3, 15), False), ("2020/3/5", date(2020, 3, 5), False), ("2020-03-15 00:00:00", date(2020, 3, 15), False),
    ("3/15/2020", date(2020, 3, 15), True),
])
def test_dates_accepted(text, value, month_first):
    assert parse_date(text) == (value, month_first)


@pytest.mark.parametrize("text", ["2021-06-31", "15/3/2020", "3/15/20", "March 1", "0000-01-01"])
def test_dates_rejected(text):
    with pytest.raises(ValueError):
        parse_date(text)


def test_month_first_dates_are_announced():
    assert "month/day/year" in parse(HEADER + "3/4/2021,distribution,,5,\n").file_notes[0]


def test_manual_wording_is_accepted():
    """The user manual documented type "buy" and column total_value_usd."""
    p = parse("date,type,units,total_value_usd\n2020-01-01,buy,10,100\n2021-01-01,Dividend,,5\n")
    assert [r.txn_type for r in p.rows] == ["purchase", "distribution"] and all(r.ok for r in p.rows)


def test_every_problem_in_a_row_is_reported_with_its_line_number():
    p = parse(HEADER + "2020-01-01,purchase,1,1,\n\nbad,nope,x,,\n")
    r = p.rows[1]
    assert r.row == 4
    assert {e["field"] for e in r.errors} == {"txn_date", "txn_type", "units", "total_value_usd"}


@pytest.mark.parametrize("line,field", [
    ("2020-01-01,purchase,,100,", "units"), ("2020-01-01,sale,0,100,", "units"), ("2020-01-01,sale,-3,100,", "units"),
    ("2020-01-01,purchase,3,-100,", "total_value_usd"), ("0001-01-01,distribution,,5,", "txn_date"),
])
def test_values_that_break_a_calculation_are_errors(line, field):
    assert field in {e["field"] for e in one(line).errors}


def test_negative_distribution_is_allowed_with_a_warning():
    r = one("2020-01-01,distribution,,-5,reversal")
    assert r.ok and r.warnings[0]["field"] == "total_value_usd"


def test_unquoted_comma_in_note_is_rejoined():
    r = one("2020-01-15,purchase,100,10000.00,Initial, second tranche")
    assert r.ok and r.notes == "Initial, second tranche" and r.warnings


def test_unquoted_thousands_separator_is_never_read_as_a_small_amount():
    r = one("2020-01-15,purchase,100,10,000.00,Initial")
    assert not r.ok


def test_identical_rows_are_flagged_not_dropped():
    p = parse(HEADER + "2020-01-01,distribution,,5,a\n2020-01-01,distribution,,5,a\n")
    assert len(p.valid_rows) == 2 and "Identical to row 2" in p.rows[1].warnings[0]["message"]


@pytest.mark.parametrize("encoding,label", [("utf-8-sig", "UTF-8"), ("utf-16", "UTF-16"), ("cp950", "Big5")])
def test_spreadsheet_encodings(encoding, label):
    p = parse(HEADER + "2020-01-01,purchase,1,5,基金買入\n", encoding)
    assert p.encoding == label and p.rows[0].notes == "基金買入"


@pytest.mark.parametrize("sep", [";", "\t"])
def test_other_separators(sep):
    p = parse((HEADER + "2020-01-01,purchase,1,5,x\n").replace(",", sep))
    assert p.rows[0].ok and p.rows[0].units == 1


@pytest.mark.parametrize("content,hint", [
    (b"", "empty"), (b"foo,bar\n1,2\n", "Expected"), (b"PK\x03\x04rest", "Excel workbook"), (b"x" * (5 * 1024 * 1024 + 1), "5 MB"),
])
def test_unreadable_files_say_why(content, hint):
    with pytest.raises(CSVFileError, match=hint):
        parse_transactions_csv(content)


def test_unknown_columns_are_listed():
    assert parse("date,type,amount,broker\n2020-01-01,distribution,5,X\n").ignored_columns == ["broker"]
