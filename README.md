# PFIC Tool

A web-based §1291 excess distribution calculator for tax professionals (CPAs and accounting firms).
It computes the Form 8621 Part V figures with §6622 daily compound interest and FIFO lot tracking, and produces a workpaper (PDF and Excel) and the line 16a statement.

> **Scope:** USD-denominated PFICs, §1291 excess distribution method only.
> Mark-to-market (§1296) and QEF elections are not covered.

## What it does not calculate

Read this before relying on a result, and have a tax professional review it.

- **Gain on a sale** is not figured. A sale only removes units (oldest first).
- **Return of capital** rows are not counted.
- **Reinvested** amounts count as distributions, but their units are not added to the holding.
- **First PFIC Year** and **IRS Reference ID** can be stored for a holding but are not used in the calculation or printed.

A tax year is calculated from the transactions dated up to December 31 of that year. Later sales, purchases and distributions have no effect on it.

When a sale in the tax year, a return of capital, reinvested units or the First PFIC Year could matter, the result says so, on screen and in the workpapers.

## Requirements

| Tool | Version |
|------|---------|
| Python | 3.11 |
| Node.js | 20.19+ or 22.12+ |

No database server is needed: the backend uses SQLite on your machine.

## Setup

```bash
cd backend
pip install -r requirements.txt

cd ../frontend
npm install
```

## Start

```bash
./start.sh
```

or in two terminals:

```bash
cd backend && python -m uvicorn api.main:app --reload --port 8000
cd frontend && npm run dev
```

| Service | URL |
|---------|-----|
| App | http://localhost:5173 |
| API | http://localhost:8000 |
| API documentation | http://localhost:8000/docs |

On first start the backend creates `backend/pfic_tool_dev.db` and loads the §6621 interest rates.

## Using it

The in-app **User Manual** (English and Traditional Chinese) describes every screen. In short:

1. **+ New Client**, then **+ New PFIC** under that client.
2. Open the holding. The workspace has five steps: PFIC Info, Transactions, Parameters, Results, Export.

### Transactions

Enter **every** purchase, sale and distribution of all years, not only the tax year: the 125% test reads the earlier years.

- Type them one by one, or upload a CSV file.
- **Edit** changes a row in place. Enter saves, Escape cancels.
- **A CSV import replaces the holding's transactions; it does not add to them.** When the holding already has rows, or some rows of the file cannot be read, the app first says how many rows will be replaced and which will be left out, and asks you to confirm.

| Column | Required | Description |
|--------|----------|-------------|
| `date` | yes | `2020-03-15` (month/day/year is also read) |
| `type` | yes | `purchase`, `sale`, `distribution`, `reinvestment`, `return_of_capital` |
| `units` | for purchase and sale | Number of units |
| `amount_usd` | yes | USD amount |
| `notes` | no | Free text |

```csv
date,type,units,amount_usd,notes
2020-01-15,purchase,100,10000.00,Initial purchase
2021-06-30,distribution,,500.00,Annual distribution
2022-06-30,distribution,,800.00,Annual distribution
2023-06-30,distribution,,2500.00,Current year distribution
```

### Calculating

Choose the tax year, check **Interest accrual through**, and click **Run Calculation**.

- The date is filled with April 15 of the following year.
- **Interim interest:** the IRS publishes the §6621 rate one quarter at a time. When rates do not yet reach April 15, the date is set to the last published day, and the result and the workpapers are marked **Interim interest**. Recalculate when the next rate is out. A missing rate is never guessed.

### Saved and outdated results

The latest result of each tax year is saved and comes back when you open the holding again. If transactions dated in that tax year or before have changed since it was calculated, the screen says so and offers **Recalculate**, and the workpapers and the line 16a statement print that they are out of date. A result saved by an earlier version is marked only after a change made on the same screen.

### Export

| Document | Description |
|----------|-------------|
| Form 8621 Workpaper (PDF) | 125% test, allocation, tax, interest and Part V summary |
| Line 16a Attachment (PDF) | Allocation statement to attach to Form 8621 |
| Excel Workpapers (XLSX) | Sheets: Summary, Lot Summary, Year Allocation, Interest Detail, Daily Allocation |

Line numbers are those of Form 8621 (Rev. December 2025). The tax figure is line 16c, before the foreign tax credit (line 16d), which the tool does not figure. Ordinary income and the grand total combine amounts and carry no line number.

## Tests

```bash
cd backend
pip install -r requirements-dev.txt
python -m pytest -q
```

To run them against PostgreSQL, set `TEST_DATABASE_URL` to an **empty, throwaway** database.

Browser tests (they start their own servers with a temporary database):

```bash
cd frontend
npx playwright install chromium
PFIC_PYTHON=/path/to/python npm run e2e    # a Python with backend/requirements.txt installed
```

`npm run build` type-checks and builds; `npm run lint` runs ESLint.

`python -m pfic_engine.core.rate_coverage` (in `backend/`) fails when a quarter that starts within 14 days has no §6621 rate. Add new rates in `pfic_engine/core/tax_constants.py`.

## Deployment

`render.yaml` describes the backend (Render, PostgreSQL through `DATABASE_URL`). The frontend is a static Vite build (`frontend/vercel.json`); set `VITE_API_URL` to the backend's address when building. Extra allowed origins go in `CORS_ORIGINS`. Tables are created and reference data is loaded at startup.

## Project layout

```
backend/
  api/                 FastAPI app: routes/, CSV reading, transaction rules, database models
  pfic_engine/
    core/              rates and filing deadlines, dates, decimals
    section_1291/      125% test, lot shares, daily allocation, deferred tax, interest
    lot/               FIFO lot tracking
    output/            workpaper PDF, line 16a PDF, Excel
    verification/      internal cross-checks
  tests/
frontend/
  src/                 React app (pages/, components/, i18n/ for the manual)
  e2e/                 Playwright tests
plans/                 method guide and open method questions
```

## Disclaimer

This tool assists with tax calculations and is not tax advice. A qualified tax professional must review every figure before filing. The taxpayer and the signing preparer remain responsible for the accuracy of filed returns.
