import { LINE } from '../lib/formLines'
export type Lang = 'en' | 'zh'

export interface Section {
  id: string
  heading: string
  body: string
}

export interface FAQ {
  q: string
  a: string
}

export interface ManualContent {
  title: string
  subtitle: string
  backLabel: string
  toggleLabel: string
  tocLabel: string
  sections: Section[]
  faq: Section & { items: FAQ[] }
}

export const content: Record<Lang, ManualContent> = {
  en: {
    title: 'PFIC §1291 Calculator — User Manual',
    subtitle: 'Form 8621 Excess Distribution Method',
    backLabel: '← Back',
    toggleLabel: '繁體中文',
    tocLabel: 'Contents',
    sections: [
      {
        id: 'overview',
        heading: '1. Overview',
        body: `This tool computes U.S. tax liability for Passive Foreign Investment Companies (PFICs) under the Excess Distribution method (IRC §1291). It produces the figures needed to complete Form 8621 Part V and generates three export documents:

• Excel Workpaper — full calculation detail for CPA review
• PDF Workpaper — printable Form 8621 Part V summary
• Line ${LINE.statement.no} Attachment — required §6501(c)(8) statement

The calculation follows the IRS Form 8621 instructions and applies historical maximum marginal rates, §6621 underpayment interest rates (compounded daily per §6622), and §7503 filing deadline rules including COVID extensions (Notice 2020-23, Notice 2021-21).

**Corrected on 25 December 2026.** A transaction dated after the tax year no longer affects that year. §6621 rates: 1994 Q4 9% and 1995 Q2 10% (tax years 1994 onwards, units bought in 1994 or earlier), 2011 Q1 3% (2010 onwards, bought 2009 or earlier), 2020 Q2 5% (2019 onwards, bought 2018 or earlier). Top rates: 1987 38.5% (1988 onwards), 2001 39.1% (2002 onwards), for units held in that year. Filing due dates for tax years 1987, 1988, 1989 and 1999 (holdings bought in those years or earlier). Line numbers now follow Form 8621 (Rev. December 2025), for every tax year. Calculate affected saved results again before filing.`,
      },
      {
        id: 'step1',
        heading: '2. Step 1 — Add a Client & PFIC Holding',
        body: `**Client**
A Client record represents one taxpayer. The Client Code is a short label you choose (e.g. "SMITH-2024"). It appears on all exported documents.

**PFIC Holding**
Each client can have one or more PFIC holdings. When creating a holding you supply:
• PFIC Name — the fund or company name (e.g. "Vanguard FTSE All-World")
• First PFIC Year — the first year the fund qualified as a PFIC (optional; stored, but not used by the calculation)
• IRS Reference ID — optional; stored, but not printed on exports

The holding stores all its transactions and the latest result of each tax year.`,
      },
      {
        id: 'step2',
        heading: '3. Step 2 — Upload Transactions',
        body: `Enter every transaction of all years: purchases, sales, distributions, reinvestments and returns of capital. 
Type one into the line above the list: Tab moves to the next box, Enter adds the row and returns to the date, and the type is kept. Rows copied from a spreadsheet can be pasted into that line. Or upload a CSV file.

**Editing**
Click Edit on a row, change it, then press Enter or Save. Escape cancels.

**Deleting**
The row goes at once and Undo is offered for ten seconds. The deletion is carried out after that, or sooner when you leave the page, calculate, import or export.

**CSV Format**
Download the template with Download Template. Columns:
• date — YYYY-MM-DD (e.g. 2020-03-15)
• type — purchase, sale, distribution, reinvestment or return_of_capital
• units — number of shares (required for purchase and sale)
• amount_usd — total USD amount of the transaction
• notes — optional

**Importing**
A chosen file is first shown row by row. A row that cannot be read is marked with the reason; put it right there or skip it. Replace all, the default, replaces the holding's transactions: when there are transactions already, or rows would be left out, you are asked to confirm. Add to existing keeps them; rows already entered (same date, type, units and amount) are counted, and you choose whether to leave them out or enter them again. A file with no usable row changes nothing.

**What is not calculated**
• Sales remove units, oldest first. Their gain is not calculated.
• Return of capital rows are ignored.
• Reinvested amounts count as distributions, but their units are not added to the holding.
The results say so when this could matter.

Use the Export CSV button to download the current list.`,
      },
      {
        id: 'step3',
        heading: '4. Step 3 — Run the Calculation',
        body: `Select the tax year (the year you received the distribution), check the date "Interest accrual through", and click Run Calculation.

The engine performs the following steps:
1. Reads the transactions dated up to December 31 of the tax year, and applies their sales to the purchase lots, oldest first (FIFO). Later sales, purchases and distributions have no effect on that year.
2. Averages the distributions of the last (up to 3) earlier years that had one, and takes 125% of it (§1291(b)(2)(A)).
3. Splits the current-year distribution into non-excess (ordinary income) and excess portions.
4. Allocates the excess ratably over each lot's days, from its purchase to December 31 of the tax year.
5. Classifies each year as pre-PFIC (before 1987), prior PFIC, or current year.
6. Applies the historical maximum marginal rate to each prior PFIC year's allocation.
7. Compounds §6621 interest daily from each year's filing deadline to the interest date.

**Interim interest**
The interest date is filled with April 15 of the following year. IRS rates are published one quarter at a time: when they do not reach April 15 yet, the date is set to the last published day and the result is marked "Interim interest". Recalculate when the next rate is out.

**Saved and outdated results**
The latest result of each tax year is saved and comes back when you open the holding again. If transactions dated in that tax year or before have changed since, the screen says so and offers Recalculate, and the exports print that the result is out of date.`,
      },
      {
        id: 'step4',
        heading: '5. Step 4 — Read the Results',
        body: `Read any notice at the top first: it names what the result leaves out or why it is not final. Below it:

**Total**
The amount added to the tax, its two parts and when it was calculated.

**Holding period**
Each year of the holding: what happened, and what the result puts on it.

**Part V, line by line**
The 125% test (current distribution, prior average, benchmark) and then the lines of the form. Any amount above the benchmark is the excess distribution. Open a line to see where its figure comes from, including the transactions behind it:
• ${LINE.current.no}, ${LINE.average.no}, ${LINE.benchmark.no} — the three figures of the 125% test
• ${LINE.excess.no} — excess distribution
• Ordinary income — the non-excess portion (no line in Part V) plus the current-year and pre-PFIC parts of the excess (line 16b)
• ${LINE.tax.no} — increase in tax before credits, year by year. Prior PFIC years show the top rate of that year; current-year and pre-PFIC years show "ordinary income". The tool does not figure a foreign tax credit (line 16d), so line 16e, the additional tax, is this figure less any credit.
• ${LINE.interest.no} — total §6621 interest, by year and by quarter, compounded daily from each year's filing deadline to the interest date
• Grand total — ${LINE.tax.no} + ${LINE.interest.no} (additional liability beyond regular tax)

**Excess Distribution by Lot**
Each purchase lot's proportional share of the excess, with its deferred tax, §6621 interest and total, and the daily rate.`,
      },
      {
        id: 'step5',
        heading: '6. Step 5 — Export',
        body: `Three export formats are available:

**Excel Workpaper (.xlsx)**
Five sheets mirroring the result page:
1. Summary — 125% Test + Form 8621 Part V summary
2. Lot Summary — per-lot excess, tax, interest
3. Year Allocation — year-by-year ratable allocation
4. Interest Detail — §6621 interest by year
5. Daily Allocation — full day-by-day breakdown

**PDF Workpaper**
A printable version of the calculation. Attach to your working file.

**Line ${LINE.statement.no} Attachment**
The required §6501(c)(8) statement. Must be attached to the filed Form 8621. Failure to attach leaves the PFIC items open to IRS examination indefinitely.

A workpaper or attachment made from interim or outdated figures says so: recalculate and export again before filing.`,
      },
      {
        id: 'concepts',
        heading: '7. Key Tax Concepts',
        body: `**§1291 Excess Distribution**
A distribution is "excess" if it exceeds 125% of the average distributions received in the prior 3 years. The excess portion is not taxed at the current year's ordinary rate — instead it is allocated back across the holding period. (The tool averages only years that had a distribution and runs the holding period to December 31 of the tax year.)

**Ratable Daily Allocation**
The excess is divided by the total number of holding-period days to get a daily rate. Each calendar year receives: days-in-that-year × daily-rate.

**Prior PFIC Years vs. Current Year**
• Prior PFIC years (1987 and later, before the distribution year) → deferred tax + §6621 interest
• Current year → ordinary income at the taxpayer's current rate (no interest)
• Pre-PFIC years (before 1987) → ordinary income (§1291 does not apply)

**Historical Maximum Marginal Rates**
The engine applies the top ordinary income rate it holds for each prior year:
• 1987: 38.5%   • 1988–1990: 28%   • 1991–1992: 31%
• 1993–2000: 39.6%   • 2001: 39.1%   • 2002: 38.6%   • 2003–2012: 35%
• 2013–2017: 39.6%   • 2018 onwards: 37%

**§6622 Daily Compound Interest**
Interest accrues from the filing deadline of the return for each prior year to the date "Interest accrual through" (April 15 after the tax year unless changed). The rate changes quarterly (IRS §6621 underpayment rate). Compounding is daily.

**COVID Filing Extensions**
• 2019 return: deadline extended from 2020-04-15 → 2020-07-15 (Notice 2020-23)
• 2020 return: deadline extended from 2021-04-15 → 2021-05-17 (Notice 2021-21)
These extensions reduce the interest accrual period for those years. The engine applies them automatically.

**§6501(c)(8) Statute of Limitations**
If you fail to attach the Line ${LINE.statement.no} daily allocation statement to a filed Form 8621, the IRS can assess tax on those PFIC items at any time — the normal 3-year statute does not run. Always attach the Line ${LINE.statement.no} export.`,
      },
    ],
    faq: {
      id: 'faq',
      heading: '8. FAQ',
      body: '',
      items: [
        {
          q: 'What if I have no distributions in one or more of the prior 3 years?',
          a: 'The tool averages only the years that had a distribution, taking the last 3 such years at most. The statute speaks of the 3 preceding years, which can be read to count a year without a distribution as zero and would give a larger excess. Check such a case with your preparer. With no earlier distribution at all, the whole amount is treated as excess.',
        },
        {
          q: 'The tool shows "ordinary income" for 2022 even though I owned the PFIC since 2015. Why?',
          a: 'The current tax year (the year you received the distribution) is always treated as ordinary income under §1291(a)(1)(B). Only prior PFIC years (1987 through the year before the distribution) bear deferred tax and §6621 interest.',
        },
        {
          q: 'Why does the interest look small compared to the deferred tax?',
          a: '§6621 interest is computed only on the deferred tax amount for each year — not on the full excess distribution. For example, a $37 deferred tax accruing interest for ~3 years at ~5% produces only about $6 of interest. Manual calculations that apply interest to the full distribution amount will be dramatically overstated.',
        },
        {
          q: 'Can I use this tool for dispositions (sales) instead of distributions?',
          a: 'No. The tool is designed for excess distributions only. A sale you enter removes units, but its gain is not calculated, although §1291 also applies to it. The results say so for a sale in the tax year.',
        },
        {
          q: 'How do I handle multiple lots with different acquisition dates?',
          a: 'Enter each purchase as a separate "purchase" transaction with its date and units. The engine tracks lots in FIFO order and allocates the excess by units across the lots left after the sales up to December 31 of the tax year. The Lot Summary section in the results shows the breakdown per lot.',
        },
      ],
    },
  },

  zh: {
    title: 'PFIC §1291 計算工具 — 使用說明',
    subtitle: 'Form 8621 超額分配計算方式',
    backLabel: '← 返回',
    toggleLabel: 'English',
    tocLabel: '目錄',
    sections: [
      {
        id: 'overview',
        heading: '1. 概述',
        body: `本工具依據 IRC §1291（超額分配法）計算被動外國投資公司（PFIC）的美國稅務負擔，產出完成 Form 8621 Part V 所需的數據，並提供三種匯出文件：

• Excel 工作底稿 — 完整計算細節，供 CPA 審閱
• PDF 工作底稿 — 可列印的 Form 8621 Part V 摘要
• Line ${LINE.statement.no} 附件 — §6501(c)(8) 要求的法定附件

計算程序依照 IRS Form 8621 說明，使用歷史最高邊際稅率、§6621 罰息率（依 §6622 每日複利），並應用 §7503 申報截止日規則（含新冠疫情延期：Notice 2020-23、Notice 2021-21）。

**2026 年 12 月 25 日更正。** 稅務年度之後日期的交易不再影響該年度。§6621 利率：1994 Q4 為 9%、1995 Q2 為 10%（稅務年度 1994 起，1994 年或之前買入者），2011 Q1 為 3%（2010 起，2009 年或之前買入者），2020 Q2 為 5%（2019 起，2018 年或之前買入者）。最高稅率：1987 年 38.5%（1988 起）、2001 年 39.1%（2002 起），適用於該年持有的股數。稅務年度 1987、1988、1989、1999 的申報截止日（該年或之前買入的持有）。行號現依 Form 8621（2025 年 12 月版），適用於所有稅務年度。受影響的已儲存結果，申報前請重新計算。`,
      },
      {
        id: 'step1',
        heading: '2. 第一步 — 新增客戶與 PFIC 持有',
        body: `**客戶（Client）**
一個客戶記錄代表一位納稅人。客戶代碼（Client Code）是您自訂的簡短標籤（例如「SMITH-2024」），會顯示在所有匯出文件上。

**PFIC 持有（Holding）**
每位客戶可有一個或多個 PFIC 持有。建立持有時需填寫：
• PFIC 名稱 — 基金或公司名稱（例如「Vanguard FTSE All-World」）
• 首個 PFIC 年份 — 該基金首次被認定為 PFIC 的年度（選填；僅儲存，計算時不使用）
• IRS 參考編號 — 選填；僅儲存，不會印在匯出文件上

持有記錄儲存其所有交易，以及每個稅務年度最新的一次計算結果。`,
      },
      {
        id: 'step2',
        heading: '3. 第二步 — 上傳交易記錄',
        body: `請輸入所有年度的每一筆交易：買入、賣出、分配、股利再投資及資本返還。
在清單上方的輸入列逐筆輸入：按 Tab 移到下一格，按 Enter 新增並回到日期欄，類型會保留。從試算表複製的多列資料可直接貼到該輸入列。也可上傳 CSV 檔案。

**修改**
按該列的「Edit」修改，再按 Enter 或「Save」儲存；按 Escape 取消。

**刪除**
該列立即移除，十秒內可按「Undo」復原。之後才真正刪除；若您離開頁面、執行計算、匯入或匯出，會立即刪除。

**CSV 格式**
請按「Download Template」下載範本。欄位：
• date — 日期格式 YYYY-MM-DD（例如 2020-03-15）
• type — purchase（買入）、sale（賣出）、distribution（分配）、reinvestment（再投資）或 return_of_capital（資本返還）
• units — 股數（買入與賣出時必填）
• amount_usd — 交易金額（美元）
• notes — 備註（選填）

**匯入**
選擇檔案後會先逐列顯示。無法讀取的列會標示原因，可當場更正或略過。「Replace all」（預設）會取代該持有的全部交易；若已有交易或有列會被略過，系統會先請您確認。「Add to existing」保留原有交易；已輸入過的列（日期、類型、股數、金額相同）會列出筆數，由您選擇略過或再次輸入。檔案若沒有任何可用的列，資料不會變動。

**不列入計算的項目**
• 賣出僅依先進先出扣除股數，不計算其利得。
• 資本返還（return_of_capital）不列入計算。
• 再投資金額計入分配總額，但其股數不會加入持有。
當這些可能影響結果時，結果頁面會提示。

可使用「Export CSV」按鈕下載目前的交易清單。`,
      },
      {
        id: 'step3',
        heading: '4. 第三步 — 執行計算',
        body: `選擇稅務年度（即收到分配的年度），確認「Interest accrual through」日期，然後點擊「Run Calculation」。

引擎執行以下步驟：
1. 僅讀取稅務年度 12 月 31 日（含）以前的交易，並依先進先出（FIFO）將其中的賣出自買入批次扣除。之後的賣出、買入與分配對該年度沒有任何影響。
2. 取最近（最多三個）有分配記錄的先前年度平均分配額，乘以 125%（§1291(b)(2)(A)）。
3. 將當年度分配拆分為非超額部分（普通所得）及超額部分。
4. 將超額部分按日分配至各批次自買入日至稅務年度 12 月 31 日的期間。
5. 將每年分類為：前 PFIC 年（1987 年前）、先前 PFIC 年、或當年度。
6. 對每個先前 PFIC 年分配額套用歷史最高邊際稅率。
7. 從每年申報截止日起至計息截止日，每日複利計算 §6621 利息。

**暫定利息**
計息截止日預設為次年 4 月 15 日。IRS 利率按季公布：若尚未公布至 4 月 15 日，日期會設為已公布利率的最後一天，結果標示「Interim interest」（暫定利息）。下一季利率公布後請重新計算。

**儲存與過期的結果**
每個稅務年度最新的結果會儲存，重新開啟持有時即可看到。若之後日期在該稅務年度年底以前的交易有變動，畫面會提示並提供「Recalculate」，匯出文件也會印明結果已過期。`,
      },
      {
        id: 'step4',
        heading: '5. 第四步 — 解讀結果',
        body: `請先閱讀頁面最上方的提示：它說明結果略過了什麼，或為何尚非定案。其下為：

**合計**
加計的稅負、其兩個組成部分，以及計算時間。

**持有期間**
持有期間的每一年：發生了哪些交易，以及結果分配到該年的金額。

**Part V 逐行說明（Part V, line by line）**
先是 125% 測試（當年度分配額、先前年度平均值、基準值），接著是表格各行。超出基準的部分即為超額分配。展開任一行可看到數字的來源，包括相關交易：
• ${LINE.current.no}、${LINE.average.no}、${LINE.benchmark.no} — 125% 測試的三個數字
• ${LINE.excess.no} — 超額分配
• 普通所得 — 非超額部分（Part V 沒有對應行），加上超額部分中屬當年度及前 PFIC 年者（line 16b）
• ${LINE.tax.no} — 扣抵前的增加稅額，逐年列示。先前 PFIC 年顯示該年度最高稅率；當年度及前 PFIC 年顯示「普通所得」。本工具不計算外國稅額扣抵（line 16d），因此 line 16e（additional tax）為此數字減去可扣抵額。
• ${LINE.interest.no} — §6621 利息合計，按年及按季列示，自每年申報截止日至計息截止日每日複利
• 總計 — ${LINE.tax.no} + ${LINE.interest.no}（超出一般申報的額外稅負）

**各批次超額分配明細**
每個買入批次在超額部分的比例分攤、其遞延稅款、§6621 利息與合計，以及每日分配率。`,
      },
      {
        id: 'step5',
        heading: '6. 第五步 — 匯出文件',
        body: `提供三種匯出格式：

**Excel 工作底稿（.xlsx）**
五個工作表，與結果頁面一一對應：
1. 摘要 — 125% 測試 + Form 8621 Part V 摘要
2. 批次摘要 — 各批次超額、稅款、利息
3. 逐年分配 — 每日比例的逐年分配
4. 利息明細 — 各年度 §6621 利息
5. 每日分配 — 完整的逐日明細

**PDF 工作底稿**
計算內容的可列印版本，附入工作文件備查。

**Line ${LINE.statement.no} 附件**
§6501(c)(8) 要求的法定申報附件，必須隨 Form 8621 一同申報。若未附上，IRS 可在任何時間評估 PFIC 相關稅款，正常三年追溯期限不適用。

以暫定利息或過期資料產生的工作底稿與附件會註明此情形：申報前請重新計算並重新匯出。`,
      },
      {
        id: 'concepts',
        heading: '7. 重要稅務概念',
        body: `**§1291 超額分配**
若分配額超過前三年平均值的 125%，超出部分即為「超額分配」。超額部分不以當年度普通所得稅率課稅，而是回溯分配至持有期間。（本工具僅以有分配記錄的年度計算平均，且持有期間計至稅務年度 12 月 31 日。）

**每日比例分配**
超額分配除以持有期間總天數，得到每日金額。每個日曆年分得：該年天數 × 每日金額。

**先前 PFIC 年 vs. 當年度**
• 先前 PFIC 年（1987 年及以後，早於分配年度）→ 遞延稅款 + §6621 利息
• 當年度 → 以納稅人當期稅率課徵普通所得（不計利息）
• 前 PFIC 年（1987 年前）→ 普通所得（§1291 不適用）

**歷史最高邊際稅率**
引擎對每個先前 PFIC 年套用其所載的最高普通所得稅率：
• 1987 年：38.5%  • 1988–1990：28%  • 1991–1992：31%
• 1993–2000：39.6%  • 2001 年：39.1%  • 2002 年：38.6%  • 2003–2012：35%
• 2013–2017：39.6%  • 2018 年起：37%

**§6622 每日複利**
從各先前年度申報截止日至「Interest accrual through」日期（除非變更，為稅務年度次年 4 月 15 日），依 §6621 拖欠利率每日複利計算。利率每季調整。

**新冠疫情延期**
• 2019 年申報截止日：由 2020-04-15 延至 2020-07-15（Notice 2020-23）
• 2020 年申報截止日：由 2021-04-15 延至 2021-05-17（Notice 2021-21）
延期縮短了這兩年的利息計算期間，引擎自動處理。

**§6501(c)(8) 追溯期限**
若未隨 Form 8621 附上 Line ${LINE.statement.no} 每日比例分配說明書，IRS 可在任何時間對 PFIC 項目補稅，一般三年追溯期限不適用。請務必附上 Line ${LINE.statement.no} 匯出文件。`,
      },
    ],
    faq: {
      id: 'faq',
      heading: '8. 常見問題',
      body: '',
      items: [
        {
          q: '如果前三年中有一年或數年沒有分配記錄，應如何處理？',
          a: '本工具僅以有分配記錄的年度計算平均，最多取最近三個。法條所稱為「前三個稅務年度」，可解讀為沒有分配的年度應以零計入，超額分配會因此較大。遇此情形請與申報人員確認。若先前完全沒有分配，全部金額視為超額分配。',
        },
        {
          q: '我從 2015 年起持有 PFIC，但 2022 年的分配顯示為「普通所得」，為什麼？',
          a: '依 §1291(a)(1)(B)，收到分配的年度（當年度）永遠以普通所得處理。只有先前 PFIC 年（1987 年至分配年度前一年）才需計算遞延稅款與 §6621 利息。',
        },
        {
          q: '為何利息金額比遞延稅款小很多？',
          a: '§6621 利息僅計算在各年度的遞延稅款上，而非整個超額分配金額。例如 $37 的遞延稅款，約 3 年以 5% 利率計算，利息約只有 $6。若將利息計算套用於整個分配金額，結果將大幅高估。',
        },
        {
          q: '本工具可用於出售 PFIC 的資本利得計算嗎？',
          a: '不可以。本工具僅計算超額分配。您輸入的賣出只會扣除股數，不計算利得，雖然該利得同樣適用 §1291。稅務年度內有賣出時，結果頁面會提示。',
        },
        {
          q: '持有多個不同買入日期的批次，如何處理？',
          a: '每筆買入以獨立的「purchase」交易輸入，填入日期與股數。引擎以 FIFO 順序追蹤各批次，並按股數將超額分配至扣除截至稅務年度年底的賣出後剩餘的批次。結果頁的「批次摘要」區塊顯示各批次明細。',
        },
      ],
    },
  },
}
