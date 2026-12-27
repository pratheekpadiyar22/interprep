/* One-time / repeatable seed script for Interview Boss Fights (project: interprep-c9ccf).
 * Uploads all 35 exact questions from the PDF question bank, opens the 5 launch sub-tracks,
 * removes old hard-coded/legacy question IDs, and migrates any existing student profile into `users`.
 *
 * Run: node server/seed.js
 */
require("dotenv").config();
const { getFirestore, isFirestoreEnabled } = require("./firebase");
const { getQuestionDifficulty, getMainQuestionSeconds } = require("./db");

const TRACKS = [
  {
    name: "Finance",
    subs: [
      { name: "Investment Banking", open: true },
      { name: "Valuation Analyst", open: false },
      { name: "FP&A", open: true },
      { name: "Equity Research", open: false }
    ]
  },
  {
    name: "Audit and Tax",
    subs: [
      { name: "Statutory Audit", open: true },
      { name: "Internal Audit and Risk", open: false },
      { name: "Taxation", open: false }
    ]
  },
  {
    name: "Banking",
    subs: [
      { name: "Credit Analyst", open: true },
      { name: "Retail and Corporate Banking", open: false }
    ]
  },
  {
    name: "Analytics",
    subs: [
      { name: "Financial Data Analyst", open: true },
      { name: "Risk Analytics", open: false }
    ]
  }
];

/* Exact 35 questions from "Interview Boss Fights: question bank and rubrics" (Dec 2026). */
const QUESTIONS_35 = [
  // ================= INVESTMENT BANKING (IB1 - IB7) =================
  {
    id: "IB1", subTrack: "Investment Banking", round: "HR", difficulty: "Easy", persona: "hr",
    question: "Why investment banking?",
    expectedPoints: [
      "specific interest in the work",
      "evidence from own experience",
      "awareness of long hours and detail",
      "link to career goal"
    ],
    coreError: "",
    modelAnswer: "I enjoy working out what a business is worth and why someone would buy it. In a college valuation project I built a three-statement model, and I liked seeing how one assumption changed the result. I know the role means long hours and checking details repeatedly. I want to start as an analyst and become strong at modelling and deal analysis.",
    followUps: ["Which recent deal interested you, and why?", "Why not equity research?"]
  },
  {
    id: "IB2", subTrack: "Investment Banking", round: "HR", difficulty: "Medium", persona: "hr",
    question: "Tell me about a deadline where accuracy mattered.",
    expectedPoints: [
      "situation and task",
      "own actions",
      "a checking method",
      "a concrete result and lesson"
    ],
    coreError: "",
    modelAnswer: "Our team had one day to submit a budget for a college event, and two sheets did not match. I took ownership of reconciling them, traced each line to its bill and found a duplicated vendor cost. I corrected it, asked a teammate to recheck the totals and we submitted on time. I now build check totals in from the start.",
    followUps: ["What exactly did you do yourself?", "What would you change?"]
  },
  {
    id: "IB3", subTrack: "Investment Banking", round: "Technical", difficulty: "Medium", persona: "banker",
    question: "Depreciation rises by ₹100 and tax is 30%. Walk through the three statements.",
    expectedPoints: [
      "net income down 70",
      "add back 100, cash up 30",
      "PP&E down 100 and cash up 30, assets down 70",
      "retained earnings down 70",
      "assumes the same depreciation for tax"
    ],
    coreError: "saying cash falls, or that the balance sheet need not balance.",
    modelAnswer: "Pre-tax profit falls ₹100, tax falls ₹30 and net income falls ₹70. In the cash flow statement, start at minus ₹70 and add back ₹100 of non-cash depreciation, so cash rises ₹30. On the balance sheet, cash is up ₹30 and PP&E down ₹100, so assets fall ₹70, matching the ₹70 fall in retained earnings.",
    followUps: ["Why does cash rise?", "What if the depreciation were not tax deductible?"]
  },
  {
    id: "IB4", subTrack: "Investment Banking", round: "Technical", difficulty: "Medium", persona: "banker",
    question: "Why is EV paired with EBITDA but equity value with net income?",
    expectedPoints: [
      "match the claim holders",
      "EV covers debt and equity",
      "EBITDA is before interest",
      "net income belongs to shareholders after interest"
    ],
    coreError: "dividing EV by net income without noticing the mismatch.",
    modelAnswer: "The numerator and denominator must belong to the same investors. Enterprise value is the value of operations to all capital providers, and EBITDA is earned before paying lenders. Net income is what remains after interest, so it pairs with equity value. EV/EBITDA also helps compare firms with different debt levels.",
    followUps: ["When is EV/EBITDA misleading?", "How do you get from EV to equity value?"]
  },
  {
    id: "IB5", subTrack: "Investment Banking", round: "Technical", difficulty: "Hard", persona: "banker",
    question: "Free cash flow next year is ₹100 crore, growing 5% for ever. WACC is 12%, net debt ₹300 crore, shares 10 crore. Find value per share.",
    expectedPoints: [
      "EV = 100 / (0.12 - 0.05) = ₹1,429 crore",
      "equity ₹1,129 crore",
      "about ₹113 per share",
      "mentions sensitivity"
    ],
    coreError: "dividing by WACC alone, or not deducting net debt.",
    modelAnswer: "Using the growing perpetuity formula, enterprise value is 100 divided by 7%, about ₹1,429 crore. Less net debt of ₹300 crore gives equity of ₹1,129 crore, or about ₹113 a share. The answer is very sensitive to WACC and growth, so I would show a range.",
    followUps: ["What happens if growth is 6%?", "Why can growth not exceed WACC here?"]
  },
  {
    id: "IB6", subTrack: "Investment Banking", round: "Case", difficulty: "Hard", persona: "banker",
    question: "A buyer with net profit ₹200 crore, 10 crore shares and a ₹400 share price buys a target earning ₹40 crore for ₹1,000 crore in shares. Accretive or dilutive?",
    expectedPoints: [
      "old EPS ₹20",
      "2.5 crore new shares",
      "new EPS ₹19.20",
      "4% dilutive",
      "synergies or deal terms needed"
    ],
    coreError: "",
    modelAnswer: "The buyer’s EPS is ₹20. It issues 2.5 crore shares, so combined profit of ₹240 crore is spread over 12.5 crore shares, giving ₹19.20. The deal is 4% dilutive because the buyer pays 25 times earnings while its own P/E is 20. Breaking even needs ₹10 crore of after-tax synergies, about ₹13.3 crore before tax at 25%. I would proceed only if those are credible.",
    followUps: ["Would cash funding change the answer?", "Is EPS accretion enough to justify a deal?"]
  },
  {
    id: "IB7", subTrack: "Investment Banking", round: "Case", difficulty: "Medium", persona: "banker",
    question: "An FMCG firm (revenue ₹500 crore, EBITDA margin 14%) wants a D2C brand growing 40% but losing money. Advise.",
    expectedPoints: [
      "strategic fit",
      "valuation by revenue multiple or DCF",
      "path to profit",
      "funding and effect on earnings",
      "risks",
      "clear recommendation"
    ],
    coreError: "",
    modelAnswer: "I would support it conditionally. The buyer offers distribution and the target offers growth and online customers. I would check unit economics and acquisition cost, value it on EV/Sales cross-checked with a DCF, and put part of the price in an earn-out tied to margins. Key risks are cash burn, founder exit and overpayment.",
    followUps: ["How would you fund it?", "What would make you walk away?"]
  },

  // ================= FP&A (FP1 - FP7) =================
  {
    id: "FP1", subTrack: "FP&A", round: "HR", difficulty: "Medium", persona: "hr",
    question: "Tell me about persuading someone using numbers.",
    expectedPoints: [
      "context",
      "the data used",
      "how it was explained simply",
      "outcome"
    ],
    coreError: "",
    modelAnswer: "For a college fest, a teammate wanted to spend more on printed posters. I compared sign-ups by source and showed that most came from social media. We moved part of the budget there and kept a small print run. Showing one simple comparison worked better than arguing.",
    followUps: ["What if they had disagreed?", "How reliable was your data?"]
  },
  {
    id: "FP2", subTrack: "FP&A", round: "HR", difficulty: "Easy", persona: "hr",
    question: "Why FP&A rather than accounting?",
    expectedPoints: [
      "understands planning and decision support",
      "forward-looking",
      "works across teams",
      "evidence of interest"
    ],
    coreError: "",
    modelAnswer: "Accounting records what happened accurately. FP&A uses that to explain why and to plan what comes next. I enjoy that, especially working with sales and operations to test assumptions. A budgeting project showed me I like turning numbers into decisions.",
    followUps: ["How would you handle a manager who inflates forecasts?", "Which skill are you still building?"]
  },
  {
    id: "FP3", subTrack: "FP&A", round: "Technical", difficulty: "Medium", persona: "banker",
    question: "Budget was 10,000 units at ₹500. Actual was 11,000 units at ₹470. Analyse revenue variance.",
    expectedPoints: [
      "total ₹1.7 lakh favourable",
      "volume ₹5 lakh favourable",
      "price ₹3.3 lakh adverse",
      "asks if the price cut drove volume"
    ],
    coreError: "calling the price effect favourable.",
    modelAnswer: "Revenue rose from ₹50 lakh to ₹51.7 lakh, ₹1.7 lakh favourable. Volume added ₹5 lakh (1,000 × ₹500), while the lower price cost ₹3.3 lakh (11,000 × ₹30). I would check whether discounts drove the extra units and what happened to margin.",
    followUps: ["If unit cost is ₹350, did gross profit improve?", "What would you tell sales?"]
  },
  {
    id: "FP4", subTrack: "FP&A", round: "Technical", difficulty: "Medium", persona: "banker",
    question: "Revenue ₹365 crore, COGS ₹219 crore, receivables ₹60 crore, inventory ₹36 crore, payables ₹30 crore. Find the cash conversion cycle.",
    expectedPoints: [
      "DSO 60",
      "DIO 60",
      "DPO 50",
      "cycle 70 days",
      "improvement actions",
      "closing balances are used"
    ],
    coreError: "adding payable days instead of subtracting.",
    modelAnswer: "Receivable days are 60, inventory days 60 and payable days 50, so the cycle is 60 + 60 − 50 = 70 days. Cash is tied up for about ten weeks. I would tighten collections and reduce slow stock without damaging supplier relationships.",
    followUps: ["How much cash does a 10-day cut in receivables release?", "Can a negative cycle be good?"]
  },
  {
    id: "FP5", subTrack: "FP&A", round: "Technical", difficulty: "Easy", persona: "banker",
    question: "Budget, forecast and rolling forecast: what differs?",
    expectedPoints: [
      "budget is an approved target",
      "forecast is the latest expectation",
      "rolling forecast keeps a fixed horizon ahead",
      "drivers"
    ],
    coreError: "treating them as the same thing.",
    modelAnswer: "A budget is the approved plan, usually for a year. A forecast updates what we now expect. A rolling forecast keeps adding periods, so there is always, say, twelve months ahead. I would build it on drivers such as units, price and headcount.",
    followUps: ["When would you not change the budget?", "How do you measure forecast accuracy?"]
  },
  {
    id: "FP6", subTrack: "FP&A", round: "Case", difficulty: "Hard", persona: "banker",
    question: "On revenue of ₹100 crore as budgeted, EBITDA margin was 14% against 18%. Gross margin was 38% against 40%, and marketing 12% against 10%. Explain and act.",
    expectedPoints: [
      "₹4 crore shortfall",
      "₹2 crore from gross margin, ₹2 crore from marketing",
      "root causes",
      "actions and owners"
    ],
    coreError: "",
    modelAnswer: "EBITDA is ₹4 crore short, split equally between gross margin and marketing. For margin I would examine price, mix and input cost. For marketing I would check whether spend was timing or permanent and what return it gave. I would assign owners, stop weak campaigns and reforecast the year.",
    followUps: ["Revenue was on target despite extra marketing. What does that suggest?", "What goes to the CFO on one page?"]
  },
  {
    id: "FP7", subTrack: "FP&A", round: "Case", difficulty: "Hard", persona: "banker",
    question: "A ₹10 crore machine returns ₹3 crore a year for five years. The discount rate is 12%. Should we buy?",
    expectedPoints: [
      "PV about ₹10.81 crore",
      "NPV about ₹0.81 crore",
      "payback 3.3 years",
      "sensitivity",
      "recommendation"
    ],
    coreError: "",
    modelAnswer: "The annuity factor is about 3.605, giving a present value of ₹10.81 crore and NPV of ₹0.81 crore. I would accept, but the cushion is thin: a 10% fall in cash flows makes NPV about minus ₹0.27 crore. I would test the sales assumptions first.",
    followUps: ["What is excluded from your cash flows?", "Why not decide on payback alone?"]
  },

  // ================= STATUTORY AUDIT (AU1 - AU7) =================
  {
    id: "AU1", subTrack: "Statutory Audit", round: "HR", difficulty: "Medium", persona: "hr",
    question: "Tell me about a time you questioned something that looked wrong.",
    expectedPoints: [
      "situation",
      "evidence gathered",
      "respectful escalation",
      "outcome"
    ],
    coreError: "",
    modelAnswer: "While checking club expenses I found two bills with the same number. I confirmed the details, then asked the treasurer privately without accusing anyone. One was a duplicate claim entered by mistake. It was reversed, and we added a bill-number check.",
    followUps: ["What if the treasurer told you to ignore it?", "Who would you tell next?"]
  },
  {
    id: "AU2", subTrack: "Statutory Audit", round: "HR", difficulty: "Easy", persona: "hr",
    question: "Why audit?",
    expectedPoints: [
      "interest in assurance and business processes",
      "scepticism and ethics",
      "awareness of busy season",
      "goal"
    ],
    coreError: "",
    modelAnswer: "Audit lets me learn how businesses really work while helping people trust their financial statements. I like verifying claims with evidence. I know busy season is demanding. I want to build judgement across industries and grow into leading engagements.",
    followUps: ["What does independence mean to you?", "How would you handle a client who is also a friend?"]
  },
  {
    id: "AU3", subTrack: "Statutory Audit", round: "Technical", difficulty: "Medium", persona: "audit",
    question: "Which assertions would you test for trade receivables, and how?",
    expectedPoints: [
      "existence",
      "rights",
      "valuation",
      "completeness and cut-off",
      "confirmations, later receipts, ageing, dispatch records"
    ],
    coreError: "saying a management list alone proves existence.",
    modelAnswer: "For existence I would send external confirmations and trace later receipts. For rights I would check for factoring or pledges. For valuation I would review ageing and the expected credit loss allowance. For completeness and cut-off I would match dispatch records around year end to invoices.",
    followUps: ["A customer does not reply. What next?", "Does a confirmation prove they will pay?"]
  },
  {
    id: "AU4", subTrack: "Statutory Audit", round: "Technical", difficulty: "Easy", persona: "audit",
    question: "Explain materiality and performance materiality.",
    expectedPoints: [
      "misstatements that could influence users’ decisions",
      "benchmark and judgement",
      "performance materiality set lower",
      "qualitative factors"
    ],
    coreError: "calling materiality a fixed legal percentage.",
    modelAnswer: "A misstatement is material if it could reasonably influence users’ decisions. The auditor applies judgement to a benchmark such as profit before tax or revenue. Performance materiality is set lower, so that small errors together are unlikely to exceed overall materiality. Nature matters too, such as fraud or a covenant breach.",
    followUps: ["Which benchmark suits a loss-making company?", "Can a small error be material?"]
  },
  {
    id: "AU5", subTrack: "Statutory Audit", round: "Technical", difficulty: "Medium", persona: "audit",
    question: "Differentiate qualified, adverse and disclaimer of opinion.",
    expectedPoints: [
      "qualified for material but not pervasive",
      "adverse for material and pervasive misstatement",
      "disclaimer when evidence is unavailable and effects may be pervasive"
    ],
    coreError: "swapping adverse and disclaimer.",
    modelAnswer: "A qualified opinion applies when a problem is material but contained. An adverse opinion applies when misstatements are material and pervasive. A disclaimer applies when the auditor cannot obtain enough appropriate evidence and the possible effects are material and pervasive.",
    followUps: ["Where does emphasis of matter fit?", "Give an example of a pervasive problem."]
  },
  {
    id: "AU6", subTrack: "Statutory Audit", round: "Case", difficulty: "Hard", persona: "audit",
    question: "A ₹12 crore sale is booked at year end to a new distributor on 180-day terms, with a verbal buy-back promise. Materiality is ₹4 crore. What do you do?",
    expectedPoints: [
      "fraud risk",
      "revenue recognition under Ind AS 115 (control, repurchase terms)",
      "contracts, dispatch, confirmation of terms",
      "adjustment",
      "governance and opinion"
    ],
    coreError: "",
    modelAnswer: "I would treat this as a significant fraud risk. The buy-back may mean control has not passed. I would inspect the contract and dispatch records, check returns after year end, confirm terms including side agreements and speak to those charged with governance. If revenue is not justified, I would ask for reversal. If refused, the amount is three times materiality, so I would modify the opinion: qualified if not pervasive, adverse if pervasive.",
    followUps: ["Management says the promise is not binding. Is that enough?", "What else in the accounts changes if the sale is reversed?"]
  },
  {
    id: "AU7", subTrack: "Statutory Audit", round: "Case", difficulty: "Medium", persona: "audit",
    question: "You could not attend the year-end stock count, and inventory is material. What now?",
    expectedPoints: [
      "count on another date",
      "roll back or forward",
      "test intervening movements",
      "alternative evidence",
      "modify if still insufficient"
    ],
    coreError: "",
    modelAnswer: "I would observe a count on another date and reconcile it to year end by testing purchases and sales in between. If attendance is impracticable, I would use other evidence, such as later sales of specific items. Inconvenience alone is not enough reason. If I still lack sufficient evidence, I would modify the opinion.",
    followUps: ["Stock is held by a third party. What changes?", "Controls over movements are weak. Does roll-back still work?"]
  },

  // ================= CREDIT ANALYST (CR1 - CR7) =================
  {
    id: "CR1", subTrack: "Credit Analyst", round: "HR", difficulty: "Easy", persona: "hr",
    question: "Why credit analysis?",
    expectedPoints: [
      "interest in judging repayment ability",
      "evidence from own work",
      "balance of growth and caution",
      "goal"
    ],
    coreError: "",
    modelAnswer: "I like working out whether a business can really repay, not only whether it looks profitable. In a college ratio analysis I found a company with rising profit but weak cash flow, and that made me curious. Credit work combines numbers with judgement, and I want to build both.",
    followUps: ["Which industry would worry you as a lender?", "Why not equity research?"]
  },
  {
    id: "CR2", subTrack: "Credit Analyst", round: "HR", difficulty: "Medium", persona: "hr",
    question: "Tell me about saying no to someone.",
    expectedPoints: [
      "situation",
      "reason based on facts",
      "respectful delivery",
      "alternative and outcome"
    ],
    coreError: "",
    modelAnswer: "As an event volunteer, I was asked to release money without a bill. I explained that our rule protected both of us, and offered to process it the same day once the bill arrived. They sent it, and we kept a clean record.",
    followUps: ["What if a senior had insisted?", "How would you tell a relationship manager you cannot support a loan?"]
  },
  {
    id: "CR3", subTrack: "Credit Analyst", round: "Technical", difficulty: "Medium", persona: "banker",
    question: "Profit after tax ₹4 crore, depreciation ₹3 crore, interest ₹3 crore, principal due ₹5 crore. Find the DSCR and interpret it.",
    expectedPoints: [
      "(4 + 3 + 3) / (3 + 5) = 1.25",
      "meaning of the cushion",
      "need for trend and cash flow quality"
    ],
    coreError: "leaving principal out of debt service.",
    modelAnswer: "Cash available is profit plus depreciation and interest, ₹10 crore. Debt service is interest plus principal, ₹8 crore. DSCR is 1.25, so there is a 25% cushion. I would check it over the loan’s life and confirm that profit turns into cash.",
    followUps: ["What fall in cash available takes DSCR to 1?", "How could the loan be restructured to improve it?"]
  },
  {
    id: "CR4", subTrack: "Credit Analyst", round: "Technical", difficulty: "Easy", persona: "banker",
    question: "Current assets ₹60 crore including inventory ₹25 crore, current liabilities ₹40 crore, debt ₹90 crore, equity ₹60 crore. Assess.",
    expectedPoints: [
      "current ratio 1.5",
      "quick ratio about 0.88",
      "debt to equity 1.5",
      "industry comparison"
    ],
    coreError: "including inventory in the quick ratio.",
    modelAnswer: "The current ratio is 1.5 but the quick ratio is about 0.88, so meeting short-term dues depends partly on selling stock. Debt to equity is 1.5. Whether that is acceptable depends on the industry, the trend and the stability of cash flows.",
    followUps: ["How can a high current ratio be a bad sign?", "Which further ratio would you ask for?"]
  },
  {
    id: "CR5", subTrack: "Credit Analyst", round: "Technical", difficulty: "Medium", persona: "banker",
    question: "Exposure ₹10 crore, probability of default 2%, loss given default 45%. What is the expected loss?",
    expectedPoints: [
      "PD × LGD × exposure = ₹9 lakh",
      "meaning of each",
      "effect of collateral",
      "pricing"
    ],
    coreError: "using recovery rate in place of loss given default.",
    modelAnswer: "Expected loss is 2% × 45% × ₹10 crore, which is ₹9 lakh, or 0.9% of exposure. Probability of default is the chance of failure and loss given default is the share not recovered. Loan pricing should at least cover this, along with funding and operating costs.",
    followUps: ["How does stronger collateral change the figure?", "How does expected loss differ from unexpected loss?"]
  },
  {
    id: "CR6", subTrack: "Credit Analyst", round: "Case", difficulty: "Hard", persona: "banker",
    question: "A manufacturer wants a ₹20 crore term loan. Sales are up 30%, but receivable days rose from 60 to 110 and operating cash flow is negative. Advise.",
    expectedPoints: [
      "quality of growth",
      "receivable ageing and concentration",
      "purpose and repayment source",
      "conditions",
      "clear decision"
    ],
    coreError: "",
    modelAnswer: "I would not approve it as proposed yet. Growth seems to be funded by looser credit. I would review receivable ageing, major customers, related parties and collections after year end, and test repayment from cash flow. If satisfactory, I would lend in stages with security, a DSCR covenant and receivable monitoring.",
    followUps: ["The promoter offers property as security. Does that settle it?", "Would working capital finance suit better than a term loan?"]
  },
  {
    id: "CR7", subTrack: "Credit Analyst", round: "Case", difficulty: "Hard", persona: "banker",
    question: "A borrower’s cash credit is always at its limit, stock statements are late and one instalment is 45 days overdue. What do you do?",
    expectedPoints: [
      "early warning signs",
      "urgent review and visit",
      "check drawing power and fund diversion",
      "remedial plan",
      "escalation",
      "90-day non-performing risk"
    ],
    coreError: "",
    modelAnswer: "These are early signs of stress, so I would escalate now. I would visit the unit, verify stock and drawing power, review account movements for diversion and get a cash flow plan. Depending on the cause, I would stop further exposure, recover overdues or consider restructuring under bank policy, before the account crosses 90 days.",
    followUps: ["The delay is due to one large customer. What changes?", "When is restructuring the wrong choice?"]
  },

  // ================= FINANCIAL DATA ANALYST (DA1 - DA7) =================
  {
    id: "DA1", subTrack: "Financial Data Analyst", round: "HR", difficulty: "Easy", persona: "hr",
    question: "Why data analysis in finance?",
    expectedPoints: [
      "interest in decisions from data",
      "a project",
      "tools",
      "goal"
    ],
    coreError: "",
    modelAnswer: "I enjoy finding what the numbers explain that a summary hides. In a coursework project I cleaned sales data in Excel and found that a few products drove most of the margin. I am building my SQL and dashboard skills to do this at a larger scale.",
    followUps: ["What was the hardest part of that project?", "Which skill are you weakest in?"]
  },
  {
    id: "DA2", subTrack: "Financial Data Analyst", round: "HR", difficulty: "Medium", persona: "hr",
    question: "Tell me about explaining an analysis to a non-technical person.",
    expectedPoints: [
      "audience",
      "simple message",
      "visual or example",
      "decision or outcome"
    ],
    coreError: "",
    modelAnswer: "I had to explain a budget gap to event volunteers. I skipped the spreadsheet and showed one chart of planned against actual spend, then named the two items causing the gap. They agreed to cut one the same day.",
    followUps: ["What did you leave out, and why?", "What if they doubted your numbers?"]
  },
  {
    id: "DA3", subTrack: "Financial Data Analyst", round: "Technical", difficulty: "Easy", persona: "banker",
    question: "What is the difference between an inner join and a left join?",
    expectedPoints: [
      "inner keeps matches only",
      "left keeps all left rows with blanks for no match",
      "example",
      "duplicate keys multiply rows"
    ],
    coreError: "saying an inner join keeps all rows.",
    modelAnswer: "An inner join returns only rows that match in both tables. A left join keeps every row from the left table and shows nulls where there is no match. To list all customers, including those with no orders, I would use a left join from customers to orders.",
    followUps: ["How would you find customers with no orders?", "Why might totals double after a join?"]
  },
  {
    id: "DA4", subTrack: "Financial Data Analyst", round: "Technical", difficulty: "Easy", persona: "banker",
    question: "Salaries are 4, 5, 5, 6 and 30 lakh. Which average would you report?",
    expectedPoints: [
      "mean 10",
      "median 5",
      "outlier effect",
      "choose median and explain"
    ],
    coreError: "calling the mean the middle value.",
    modelAnswer: "The mean is 10 lakh, but the median is 5 lakh. One salary of 30 lakh pulls the mean up, so the median better describes a typical employee. I would show both and mention the outlier.",
    followUps: ["When is the mean the better choice?", "How would you detect outliers in a large dataset?"]
  },
  {
    id: "DA5", subTrack: "Financial Data Analyst", round: "Technical", difficulty: "Medium", persona: "banker",
    question: "How do WHERE and HAVING differ in SQL?",
    expectedPoints: [
      "WHERE filters rows before grouping",
      "HAVING filters groups after",
      "aggregate example"
    ],
    coreError: "saying they are interchangeable for totals.",
    modelAnswer: "WHERE filters individual rows before grouping, and HAVING filters the grouped results. To find branches with 2026 sales above ₹1 crore, I would use WHERE for the year, group by branch, then use HAVING for the total.",
    followUps: ["Why filter with WHERE when possible?", "How would you get the top five branches?"]
  },
  {
    id: "DA6", subTrack: "Financial Data Analyst", round: "Case", difficulty: "Hard", persona: "banker",
    question: "A dashboard shows revenue up from ₹100 crore to ₹112 crore, but gross margin down from 40% to 34%. Investigate.",
    expectedPoints: [
      "gross profit from ₹40 crore to about ₹38.1 crore",
      "split by product, region, price, volume, cost",
      "data check",
      "recommendation"
    ],
    coreError: "",
    modelAnswer: "Gross profit fell from ₹40 crore to about ₹38.1 crore despite higher sales. I would first confirm the data and definitions, then break the change down by product and region into price, volume, mix and cost. I would act on the biggest driver, such as deep discounts on low-margin items.",
    followUps: ["Which chart would you show the CFO?", "The fall is in one region only. What next?"]
  },
  {
    id: "DA7", subTrack: "Financial Data Analyst", round: "Case", difficulty: "Medium", persona: "banker",
    question: "Sales and finance report different monthly revenue from the same business. Resolve it.",
    expectedPoints: [
      "compare definitions and timing",
      "reconcile at transaction level",
      "duplicates, returns, tax",
      "one agreed source and owner"
    ],
    coreError: "",
    modelAnswer: "I would compare definitions first: orders booked or revenue recognised, with or without tax and returns. Then I would reconcile transaction by transaction for timing differences and duplicates. I would document one definition, name a data owner and add an automatic monthly check.",
    followUps: ["Both teams insist they are right. What do you do?", "Which check would you automate first?"]
  }
];

function slugify(name) {
  return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

async function runSeed() {
  if (!isFirestoreEnabled()) {
    throw new Error("Firestore is not configured. Check .env and serviceAccountKey.json.");
  }

  const db = getFirestore();
  const nowIso = new Date().toISOString();
  const validIds = new Set(QUESTIONS_35.map(q => q.id));

  // 1. Delete old/legacy question IDs not in the canonical 35-question PDF bank
  const existingQSnap = await db.collection("questions").get();
  const delBatch = db.batch();
  let deletedOld = 0;
  existingQSnap.docs.forEach(doc => {
    if (!validIds.has(doc.id)) {
      delBatch.delete(doc.ref);
      deletedOld += 1;
    }
  });
  if (deletedOld > 0) await delBatch.commit();

  // 2. Write all 35 exact questions & all 4 tracks (5 open sub-tracks)
  const batch = db.batch();
  QUESTIONS_35.forEach(q => {
    const difficulty = getQuestionDifficulty(q);
    const mainTimeSeconds = getMainQuestionSeconds({ ...q, difficulty });
    batch.set(db.collection("questions").doc(q.id), {
      ...q,
      difficulty,
      mainTimeSeconds,
      updatedAt: nowIso
    });
  });

  TRACKS.forEach((t, idx) => {
    const slug = slugify(t.name);
    batch.set(db.collection("tracks").doc(slug), {
      id: slug,
      name: t.name,
      order: idx,
      subs: t.subs,
      updatedAt: nowIso
    });
  });

  await batch.commit();

  // 3. Migrate any existing student profiles from legacy `students` into `users`
  let migratedUsers = 0;
  const studentsSnap = await db.collection("students").get();
  if (!studentsSnap.empty) {
    const uBatch = db.batch();
    studentsSnap.docs.forEach(doc => {
      uBatch.set(db.collection("users").doc(doc.id), { ...doc.data(), id: doc.id, uid: doc.id }, { merge: true });
      migratedUsers += 1;
    });
    await uBatch.commit();
  }

  console.log("SEED_35_COMPLETE:", JSON.stringify({
    questionsUploaded: QUESTIONS_35.length,
    oldQuestionsRemoved: deletedOld,
    openSubTracks: TRACKS.flatMap(t => t.subs.filter(s => s.open).map(s => s.name)),
    migratedUsers
  }, null, 2));
}

if (require.main === module) {
  runSeed().catch(err => {
    console.error("SEED_FAILED:", err.message);
    process.exit(1);
  });
}

module.exports = { TRACKS, QUESTIONS_35, runSeed };
