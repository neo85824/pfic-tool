"""Desired behaviour for the bugs found in api/ and pfic_engine/output/ (2026-12-23 hunt).
On commit 0a8aca7 the tests fail, except: GUARD tests (behaviour that is right today), those marked "Postgres only"
when run on SQLite, the 1e20 CSV cases on SQLite, NUL in csv-preview, and test_duplicate_client_code_race, which is a race.
Copy into backend/tests/ as is: it relies only on DATABASE_URL being set by conftest.py.
Asserts are loose on purpose (status < 500, data kept) so the fix may pick its own status code and wording."""
import io, json, threading, uuid
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event
from api.db.models import Transaction

ORIGIN = {"Origin": "http://localhost:5173"}
JS = {"content-type": "application/json", **ORIGIN}
B, D = ("2019-01-15", "purchase", 100, 1000), ("2022-06-30", "distribution", None, 900)
H = "date,type,units,amount_usd,notes\n"

@pytest.fixture(scope="module")
def tc():
    from api.main import app
    with TestClient(app, raise_server_exceptions=False) as c: yield c

@pytest.fixture
def mk(tc):
    made = []
    class Mk:
        def client(self, code=None, **k):
            r = tc.post("/clients/", json={"client_code": code or uuid.uuid4().hex[:12], **k}); assert r.status_code == 201, r.text
            made.append(r.json()["id"]); return made[-1]
        def holding(self, txns=(), name="Fund", cid=None, **k):
            r = tc.post(f"/clients/{cid or self.client()}/holdings/", json={"pfic_name": name, **k}); assert r.status_code == 201, r.text
            for d, t, u, a in txns: assert self.txn(r.json()["id"], d, t, u, a).status_code == 201
            return r.json()["id"]
        def txn(self, h, d, t, u, a, **k): return tc.post(f"/holdings/{h}/transactions/", content=json.dumps({"txn_date": d, "txn_type": t, "units": u, "total_value_usd": a, **k}), headers=JS)
        def rows(self, h):
            r = tc.get(f"/holdings/{h}/transactions/"); assert r.status_code == 200, "transaction list is broken"; return r.json()
        def csv(self, h, data, ep="csv-import"): return tc.post(f"/holdings/{h}/transactions/{ep}", files={"file": ("t.csv", data if isinstance(data, bytes) else data.encode(), "text/csv")}, headers=ORIGIN)
        def calc(self, h, y=2022, **k): return tc.post(f"/holdings/{h}/calculate", content=json.dumps({"tax_year": y, **k}), headers=JS)
    yield Mk()
    for c in made: tc.delete(f"/clients/{c}")

# ── CSV ──
@pytest.mark.parametrize("data", ["fecha;x\n1,2\n", H + "13/45/2020,purchase,1,1,\n", H, "type,units,amount_usd\npurchase,1,1\n", H.replace(",", ";") + "2020-01-15;oops;1;1;\n"], ids=["bad columns", "all rows bad", "header only", "no date column", "semicolons, bad type"])
def test_unusable_csv_keeps_existing_rows(mk, data):
    h = mk.holding([B, D]); r = mk.csv(h, data)
    assert len(mk.rows(h)) == 2 and r.status_code < 500
    assert r.status_code >= 400 or r.json()["errors"], "must not look like success"

def test_good_csv_still_replaces(mk):  # GUARD
    h = mk.holding([B, D]); assert mk.csv(h, H + "2020-01-15,purchase,5,50,x\n").json() == {"imported": 1, "skipped": 0, "errors": []}; assert len(mk.rows(h)) == 1

def test_an_import_that_fails_halfway_keeps_the_old_rows(mk):  # GUARD
    h = mk.holding([B, D]); before = mk.rows(h); seen = []
    def fail_on_the_second(*_):
        seen.append(1)
        if len(seen) == 2: raise RuntimeError("disk full")
    event.listen(Transaction, "before_insert", fail_on_the_second)
    try: r = mk.csv(h, H + "2020-01-15,purchase,5,50,\n2021-01-15,purchase,6,60,\n")
    finally: event.remove(Transaction, "before_insert", fail_on_the_second)
    assert r.status_code == 500 and seen == [1, 1] and mk.rows(h) == before

@pytest.mark.parametrize("cell", ["NaN", "Infinity", "-inf", "sNaN", "1e20"])
@pytest.mark.parametrize("col", ["units", "amount"])
def test_non_finite_csv_number_never_stored(mk, cell, col):
    h = mk.holding([B]); r = mk.csv(h, H + ("2020-01-15,purchase,%s,5,\n" if col == "units" else "2020-01-15,distribution,,%s,\n") % cell)
    assert r.status_code < 500; assert mk.rows(h); assert mk.calc(h).status_code < 500

@pytest.mark.parametrize("data", [(H + "2020-01-15,purchase,1,5,\u00e9t\u00e9\n").encode("cp1252"), (H + "2020-01-15,purchase,1,5,\u8cb7\u5165\n").encode("big5"), (H + "2020-01-15,purchase,1,5,x\n").replace(",", "\t").encode("utf-16"), b"PK\x03\x04\xff\xfe\x00", (H + "2020-01-15,purchase,1,5,x\n").replace("\n", "\r").encode(), (H + "2020-01-15,purchase,1,5," + "x" * 200000).encode(), (H + "2020-01-15,purchase,1,5,a\0b\n").encode()], ids=["cp1252", "big5", "utf16", "xlsx", "CR only", "huge field", "NUL"])
@pytest.mark.parametrize("ep", ["csv-preview", "csv-import"])
def test_odd_files_do_not_500(mk, data, ep): assert mk.csv(mk.holding(), data, ep).status_code < 500

def test_preview_counts_all_rows_and_reports_errors(mk):
    r = mk.csv(mk.holding(), H + "".join(f"2020-01-15,{'oops' if i == 39 else 'purchase'},1,5,\n" for i in range(60)), "csv-preview").json()
    assert r["total_rows"] == 60 and len(r["preview_rows"]) == 10 and r["errors"]

def test_csv_error_text_is_readable(mk):
    r = mk.csv(mk.holding(), H + "2020-01-15,purchase,abc,5,\n2020-01-15,purchase,1,5,\n"); assert "class" not in r.text

def test_manual_csv_format(mk):
    h = mk.holding(); assert mk.csv(h, "date,type,units,total_value_usd\n2020-01-15,buy,100,1000\n").json()["imported"] == 1; assert mk.rows(h)[0]["txn_type"] == "purchase"

def test_us_money_and_dates(mk):
    h = mk.holding(); assert mk.csv(h, H + '3/15/2020,purchase,"1,234","$1,234.56",\n').json()["imported"] == 1; t = mk.rows(h)[0]; assert (t["txn_date"], t["units"], t["total_value_usd"]) == ("2020-03-15", 1234, 1234.56)

# ── validation ──
@pytest.mark.parametrize("f", [{"total_value_usd": float("nan")}, {"total_value_usd": float("inf")}, {"units": float("nan")}, {"total_value_usd": 1e14}, {"units": 1e13}, {"notes": "a\0b"}, {"notes": "\ud800"}], ids=lambda f: str(f)[:40].encode("ascii", "replace").decode())
def test_bad_transaction_is_4xx_and_leaves_list_usable(tc, mk, f):
    h = mk.holding(); body = {"txn_date": "2020-01-01", "txn_type": "purchase", "units": 1, "total_value_usd": 1, **f}
    r = tc.post(f"/holdings/{h}/transactions/", content=json.dumps(body), headers=JS); assert 400 <= r.status_code < 500; assert mk.rows(h) == []

@pytest.mark.parametrize("f", [{"client_code": "x" * 51}, {"client_code": "a\0b"}, {"client_code": "   "}, {"client_code": ""}, {"client_code": "i32", "tax_year_start": 2**31}])
def test_bad_client_is_4xx(tc, f): assert 400 <= tc.post("/clients/", json=f).status_code < 500

@pytest.mark.parametrize("f", [{"pfic_name": "x" * 301}, {"pfic_name": " "}, {"reference_id": "x" * 51}, {"share_class": "x" * 101}, {"currency": "DOLLAR"}, {"method": "x" * 21}, {"first_pfic_year": 2**31}])
def test_bad_holding_is_4xx(tc, mk, f): assert 400 <= tc.post(f"/clients/{mk.client()}/holdings/", json={"pfic_name": "x", **f}).status_code < 500

@pytest.mark.parametrize("m,p", [("GET", "/clients/nope"), ("PATCH", "/clients/nope"), ("DELETE", "/clients/nope"), ("GET", "/clients/nope/holdings/"), ("GET", "/holdings/nope/info"), ("GET", "/holdings/nope/transactions/"), ("GET", "/holdings/nope/calculations"), ("GET", "/holdings/nope/calculations/2022/export/pdf")])
def test_malformed_uuid_is_404(tc, m, p):  # fails on Postgres only
    r = tc.request(m, p, json={} if m == "PATCH" else None); assert r.status_code in (404, 422) and "SELECT" not in r.text

# ── calculate ──
@pytest.mark.parametrize("txns", [[B, D, ("2022-07-01", "sale", 101, 5)], [("2018-01-01", "sale", 5, 5), B, D], [("2019-01-15", "purchase", None, 1000), D], [("2019-01-15", "purchase", 0, 1000), D], [B, D, ("2023-01-01", "sale", None, 5)]], ids=["oversold", "sale before purchase", "purchase no units", "purchase 0 units", "sale no units"])
def test_bad_ledger_gives_400_with_reason(mk, txns):
    h = mk.holding()
    if any(mk.txn(h, *t).status_code != 201 for t in txns): return  # refused on entry is fine too
    r = mk.calc(h); assert r.status_code == 400 and r.json()["detail"]; assert r.headers.get("access-control-allow-origin")

@pytest.mark.parametrize("year", [0, -1, 1986, 2027, 9999, 2**31, 2**63])
def test_unsupported_tax_year_is_4xx(mk, year): assert 400 <= mk.calc(mk.holding([B, D]), year).status_code < 500

def test_excess_without_lots_warns(mk):  # do not use full_result["warnings"]: the golden fixture pins it for template_csv
    r = mk.calc(mk.holding([B, ("2020-01-01", "sale", 100, 5), D])).json(); assert r["total_excess_dist"] == 900 and (r["warnings"] or r["full_result"].get("notices")), "$900 excess, $0 tax, $0 income and no warning"

def test_double_click_on_calculate(mk):
    h = mk.holding([B, D]); out = []; b = threading.Barrier(2)
    def go(): b.wait(); out.append(mk.calc(h).status_code)
    for _ in range(8):
        ts = [threading.Thread(target=go) for _ in range(2)]; [t.start() for t in ts]; [t.join() for t in ts]
    assert set(out) == {200}

def test_duplicate_client_code_race(tc):
    code = uuid.uuid4().hex[:10]; out = []; b = threading.Barrier(12)
    def go(): b.wait(); out.append(tc.post("/clients/", json={"client_code": code}))
    ts = [threading.Thread(target=go) for _ in range(12)]; [t.start() for t in ts]; [t.join() for t in ts]
    st = sorted(r.status_code for r in out); [tc.delete(f"/clients/{r.json()['id']}") for r in out if r.status_code == 201]; assert st == [201] + [400] * 11

# ── lists, PATCH ──
def test_patch_can_clear_optional_fields(tc, mk):
    c = mk.client(notes="n", tax_year_start=2020); r = tc.patch(f"/clients/{c}", json={"notes": None, "tax_year_start": None}).json(); assert r["notes"] is None and r["tax_year_start"] is None
    h = mk.holding(cid=c, first_pfic_year=2015, reference_id="R"); r = tc.patch(f"/clients/{c}/holdings/{h}", json={"first_pfic_year": None, "reference_id": None}).json(); assert r["first_pfic_year"] is None and r["reference_id"] is None

def test_patch_without_field_keeps_it(tc, mk):  # GUARD
    c = mk.client(notes="n"); assert tc.patch(f"/clients/{c}", json={"tax_year_start": 2020}).json()["notes"] == "n"

def test_editing_does_not_reorder_holdings(tc, mk):  # fails on Postgres only
    c = mk.client(); hs = [mk.holding(cid=c, name=n) for n in ("one", "two", "three")]; tc.patch(f"/clients/{c}/holdings/{hs[0]}", json={"reference_id": "R"})
    assert [x["pfic_name"] for x in tc.get(f"/clients/{c}/holdings/").json()] == ["one", "two", "three"]

# ── exports ──
@pytest.mark.parametrize("name", ["R&D Fund", "Growth <A> Shares", "Fund <Acc>", "Fund </para>", "x &copy; y"])
def test_pdf_header_escapes_names(monkeypatch, tc, mk, name):
    from xml.sax.saxutils import escape
    import pfic_engine.output.pdf_generator as pg, pfic_engine.output.line16a_statement as la
    for mod, ep in ((pg, "pdf"), (la, "line16a")):
        seen = []; real = mod.Paragraph; monkeypatch.setattr(mod, "Paragraph", lambda t, *a, **k: (seen.append(t), real(t, *a, **k))[1])
        h = mk.holding([B, D], name=name); mk.calc(h); assert tc.get(f"/holdings/{h}/calculations/2022/export/{ep}").status_code == 200; assert any(escape(name) in t for t in seen)

def test_fund_name_cannot_make_server_fetch(monkeypatch, tc, mk):
    import urllib.request; from reportlab.lib import utils
    calls = []; monkeypatch.setattr(utils, "rlUrlRead", lambda *a, **k: calls.append(a) or b"", raising=False); real = urllib.request.urlopen
    monkeypatch.setattr(urllib.request, "urlopen", lambda *a, **k: calls.append(a) or real("data:,"))
    h = mk.holding([B, D], name='<img src="http://127.0.0.1:9/x.png" width="5" height="5"/>'); mk.calc(h); r = tc.get(f"/holdings/{h}/calculations/2022/export/pdf"); assert not calls and r.status_code == 200

def test_control_character_in_name_exports(tc, mk):
    r = tc.post(f"/clients/{mk.client()}/holdings/", json={"pfic_name": "a\x01b"})
    if r.status_code == 201: h = r.json()["id"]; mk.txn(h, *B); mk.txn(h, *D); mk.calc(h); assert tc.get(f"/holdings/{h}/calculations/2022/export/excel").status_code == 200

@pytest.mark.parametrize("name", ["=1+1", "@SUM(1)", "+1", "-1"])
def test_excel_has_no_formula_from_names(tc, mk, name):  # GUARD
    import openpyxl
    h = mk.holding([B, D], name=name); mk.calc(h); wb = openpyxl.load_workbook(io.BytesIO(tc.get(f"/holdings/{h}/calculations/2022/export/excel").content)); assert not [c for ws in wb for row in ws.iter_rows() for c in row if c.data_type == "f"]

# ── auth, isolation, errors ──
def test_register_then_login(tc):
    e = uuid.uuid4().hex + "@example.com"; assert tc.post("/auth/register", json={"email": e, "password": "pw-123456"}).status_code == 200; assert tc.post("/auth/login", data={"username": e, "password": "pw-123456"}).status_code == 200

def test_login_as_shared_user_is_401(tc): tc.get("/clients/"); assert tc.post("/auth/login", data={"username": "default@pfictool.local", "password": "no-auth"}).status_code == 401

def test_cors_header_on_500(tc):
    from api.main import app; from api.deps import get_db
    def boom(): raise RuntimeError("x")
    app.dependency_overrides[get_db] = boom
    try: r = tc.get("/clients/", headers=ORIGIN)
    finally: app.dependency_overrides.pop(get_db)
    assert r.status_code == 500 and r.headers.get("access-control-allow-origin") == ORIGIN["Origin"]

def test_two_users_are_isolated(tc, mk):  # GUARD
    from fastapi import Depends; from sqlalchemy.orm import Session; from api.main import app; from api.deps import get_current_user, get_db; from api.db.models import User
    c = mk.client(); h = mk.holding([B, D], cid=c); mk.calc(h); t = mk.rows(h)[0]["id"]; mail = uuid.uuid4().hex
    def other(db: Session = Depends(get_db)):
        u = db.query(User).filter_by(email=mail).first()
        if not u: u = User(email=mail, hashed_password="x"); db.add(u); db.commit(); db.refresh(u)
        return u
    app.dependency_overrides[get_current_user] = other; T, Q = f"/holdings/{h}", {"client_code": "h", "pfic_name": "h", "txn_date": "2020-01-01", "txn_type": "purchase", "units": 1, "total_value_usd": 1, "tax_year": 2022}
    try:
        for m, p in [("GET", f"/clients/{c}"), ("PATCH", f"/clients/{c}"), ("DELETE", f"/clients/{c}"), ("GET", f"/clients/{c}/holdings/"), ("POST", f"/clients/{c}/holdings/"), ("GET", f"/clients/{c}/holdings/{h}"), ("PATCH", f"/clients/{c}/holdings/{h}"), ("DELETE", f"/clients/{c}/holdings/{h}"), ("GET", T + "/transactions/"), ("POST", T + "/transactions/"), ("DELETE", T + f"/transactions/{t}"), ("DELETE", T + "/transactions/"), ("GET", T + "/info"), ("POST", T + "/calculate"), ("GET", T + "/calculations"), ("GET", T + "/calculations/2022"), ("GET", T + "/calculations/2022/export/pdf"), ("GET", T + "/calculations/2022/export/line16a"), ("GET", T + "/calculations/2022/export/excel")]:
            assert tc.request(m, p, json=Q if m in ("POST", "PATCH") else None).status_code == 404, (m, p)
        for ep in ("csv-preview", "csv-import"): assert mk.csv(h, H, ep).status_code == 404
        assert tc.get("/clients/").json() == []
    finally: app.dependency_overrides.pop(get_current_user)
    assert len(mk.rows(h)) == 2

def test_dropped_db_connection_recovers(tc):  # fails on Postgres only
    from api.deps import get_engine_once; from sqlalchemy import create_engine, text
    e = get_engine_once()
    if e.dialect.name != "postgresql": pytest.skip("Postgres only")
    tc.get("/clients/"); o = create_engine(e.url, isolation_level="AUTOCOMMIT")
    with o.connect() as c: c.execute(text("select pg_terminate_backend(pid) from pg_stat_activity where datname=current_database() and pid<>pg_backend_pid()"))
    o.dispose(); assert tc.get("/clients/").status_code == 200
