# PFIC Tool — Calculation Method and Input Guide

**Updated:** 2026-12-23
**Method covered:** IRC §1291, excess distribution
**Engine:** Python `Decimal`, §6622 daily compounding, FIFO lots, §7503 filing deadlines

This guide describes **what the tool does**. Where that differs from a reading of the statute or the form, or the law leaves the point open, a tax professional should decide.

---

## Overview

When a U.S. taxpayer receives an **excess distribution** from a Passive Foreign Investment Company (PFIC), §1291 spreads the excess over the holding period, taxes the part that falls in each earlier year at the **highest rate of that year**, and adds **interest** from that year's filing deadline.

---

## Inputs

### Client and holding

| Field | Use |
|-------|-----|
| Client code | Identifies the workpaper |
| Tax year | Which year's distributions are tested; set in the workspace |
| PFIC name | Identifies the fund |
| First PFIC year | Stored, **not used** by the calculation |
| IRS reference ID | Stored, not printed |

Amounts are USD. There is no currency conversion.

### Transactions (every one, since the first purchase)

| Type | Needs | What the tool does with it |
|------|-------|----------------------------|
| `purchase` | date, units, amount | Creates a lot with that acquisition date |
| `sale` | date, units, amount | Removes units, oldest lot first. **The gain is not calculated.** Every sale up to December 31 of the tax year is applied, also one after the distribution |
| `distribution` | date, amount | Added to the total of its calendar year |
| `reinvestment` | date, amount (units optional) | The amount is added to the year's distributions. **No lot is created**, so the units are not counted as held |
| `return_of_capital` | date, amount | **Ignored** |

When a sale in the tax year, a return of capital, reinvested units or the First PFIC year could matter, the result carries a notice that says so.

Enter **every prior year's** distributions: the 125% test compares the tax year with the earlier years.

### Entering, importing and editing

- Rows can be typed, edited in place (Enter saves, Escape cancels), deleted, or imported from CSV.
- A CSV import **replaces** the holding's transactions. When the holding already has rows, or some rows of the file cannot be read, the tool says how many rows will be replaced and which will be left out, and asks first. A file with no usable row changes nothing.

---

## The calculation

### Step 0: lots

Only the transactions dated up to December 31 of the tax year are read: later sales, purchases and distributions have no effect on that year.

Purchases create lots; sales remove units from the oldest lot first. The lots that remain after those sales share the excess in proportion to their units.

### Step 1: the 125% test

```
average   = sum of the distributions of the last (up to 3) earlier years that had one
            ÷ the number of those years
benchmark = average × 1.25
excess    = distributions of the tax year − benchmark   (not below zero)
```

With no earlier distribution the average is 0 and the whole amount is excess. The statute speaks of the **3 preceding years**; the tool differs from that when a year had no distribution (open question 1).

The part up to the benchmark is ordinary income.

### Step 2: daily allocation

Each lot's share of the excess is divided by the days from its acquisition date up to, but not including, **December 31 of the tax year**, and each calendar year gets its days times that daily amount. (The statute ends the period on the date of the distribution: open question 4.)

- The tax year's part is ordinary income.
- Parts of years before 1987 are ordinary income.
- Each other earlier year is taxed and bears interest.

### Step 3: tax for each earlier year

```
tax = allocated amount × highest individual rate of that year
```

| Years | Rate used |
|-------|-----------|
| 1987 | 38.5% |
| 1988–1990 | 28% |
| 1991–1992 | 31% |
| 1993–2000 | 39.6% |
| 2001 | 39.1% |
| 2002 | 38.6% |
| 2003–2012 | 35% |
| 2013–2017 | 39.6% |
| 2018 onwards | 37% |

### Step 4: §6621 interest

- **Starts** on the filing deadline of the allocation year's return: April 15 of the next year, moved for weekends and holidays, and 2020-07-15 for 2019 and 2021-05-17 for 2020.
- **Ends** on the "Interest accrual through" date. The screen fills in April 15 of the year after the tax year (see open question 7).
- Compounded daily, at the underpayment rate of each quarter. Both end dates are counted and the year has 365 days (open question 5).

**Interim interest.** The IRS publishes the rate one quarter at a time. If rates do not reach April 15 yet, interest runs to the last published day, and the result and workpapers are marked *Interim interest*. A missing rate is never guessed: recalculate when it is published.

### Step 5: checks

The tool checks that the yearly amounts add up to each lot's excess and that the yearly taxes add up to the total, and notes when earlier years bear tax but no interest. A failed check is shown with the result as a warning; it does not stop the export.

### Saved and outdated results

The latest result of each tax year is saved and shown again. If the transactions change afterwards, the screen and the workpapers say the result is out of date until it is recalculated.

---

## Worked example (made up)

100 units bought **July 1, 2019** for $5,000. Distributions on June 30: $200 (2020), $250 (2021), $1,000 (2022). Tax year **2022**.

**125% test**

```
average   = (200 + 250) ÷ 2 = 225.00     (2019 had no distribution)
benchmark = 225.00 × 1.25   = 281.25
excess    = 1,000 − 281.25  = 718.75
```

**Allocation** over 1,279 days (July 1, 2019 to December 31, 2022, not counting the last day):

| Year | Days | Allocated | Rate | Tax | Interest from | Interest to April 15, 2023 |
|------|------|-----------|------|-----|---------------|----------|
| 2019 | 184 | $103.40 | 37% | $38.26 | 2020-07-15 | $4.41 |
| 2020 | 366 | $205.68 | 37% | $76.10 | 2021-05-17 | $6.67 |
| 2021 | 365 | $205.12 | 37% | $75.89 | 2022-04-18 | $4.37 |
| 2022 | 364 | $204.55 | current year: ordinary income | | | |

**Result**

| Figure | Amount |
|--------|--------|
| Excess distribution | $718.75 |
| Ordinary income (281.25 below the benchmark + 204.55 of the current year) | $485.80 |
| Additional tax | $190.25 |
| §6621 interest | $15.46 |
| **Total additional liability** | **$205.71** |

The same holding in other years: 2020 has an excess of $200.00 (no earlier distribution, additional tax and interest $25.37); 2021 has none (the $250 is exactly 125% of $200).

---

## Common input mistakes

| Mistake | Consequence |
|---------|-------------|
| Missing earlier-year distributions | The average, and so the excess, is wrong |
| Wrong number of units (996819 for 996.819) | Shares of the excess between lots are wrong |
| Wrong acquisition date | The days of each year are wrong |
| Entering a reinvestment only as `reinvestment` | The units are not held; they cannot be sold later and get no share of an excess distribution |

---

## Output documents

| Document | Content | Note |
|----------|---------|------|
| Form 8621 workpaper (PDF) | Test, allocation, tax, interest, Part V summary | Supporting workpaper |
| Line 16a attachment (PDF) | Allocation statement | To be attached to Form 8621 |
| Excel workpaper | 5 sheets: Summary, Lot Summary, Year Allocation, Interest Detail, Daily Allocation | For review |

Line numbers are those of Form 8621 (Rev. December 2025): 15a current distribution, 15c prior average, 15d 125% threshold, 15e(2) excess distribution, 16a attachment, 16c increase in tax before credits, 16f interest. The tool does not figure a foreign tax credit (16d). Ordinary income and the grand total combine amounts and carry no line number.
