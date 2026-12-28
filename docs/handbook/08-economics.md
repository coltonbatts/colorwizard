# 08 · Founder economics
[Handbook](README.md) / Illustrative USD cash scenarios

**Operating limit** [D2](decisions.md) caps current project spending at $200 per month. The scenarios below explore a future commercial operation. They do not change the cap or establish a founder salary.

**Decision** Can a realistic stream of first-time purchasers support the time this product demands? No verified sales, personal draw, traffic, tax, operating cost or retention figures were supplied. The $39 price is the D5 planning choice. Other inputs are hypothetical. Subscription rows are comparisons only. No upgrade revenue is assumed. No personal financial data should enter this repository.

## D7 · Translate ambition into demand

At $39 per new license, reaching $5,000–$10,000 gross in a month takes 129–257 sales. At an illustrative 5% conversion rate, that means 2,580–5,140 qualified prospects per month. The longer-term $25,000–$100,000 range would require 642–2,565 sales per month at the same price. These are arithmetic scenarios before refunds and costs, with no upgrade revenue. Compare actual acquisition and support hours with the 20-hour week before expanding.

## Run and change the model

From docs/handbook run the following. Only Python's standard library is needed. Use a private copy of [inputs.json](inputs.json) outside the repository for actual figures. Give its path to [model.py](model.py) as the first argument. The 108 month-by-case rows go to standard output. Required monthly acquisition goes to standard error.

```sh
python3 model.py > /tmp/colorwizard-scenarios.csv
```

Inputs assume zero opening customers, $6,000 opening cash, $150 monthly overhead, $3,000 monthly draw, $3 acquisition per buyer, $0.25 support per supported account per month, 5% fee plus $0.30 per charge, a 5% refund reserve, and 6% monthly churn on the monthly plan only. These are planning inputs, not quotes from a payment processor. Replace support with observed time × hourly cost where appropriate. Avoid counting founder labor twice.

| Case | Distinct qualified people per month | Paid share | New buyers/month |
|---|---:|---:|---:|
| Low | 100 | 2% | 2 |
| Base illustration | 400 | 5% | 20 |
| High | 1,200 | 8% | 96 |

## Calculated first-year scenarios

| Plan | Low / base / high gross | Base cash contribution before draw | Base ending cash after draw | New buyers/month to cover draw and costs |
|---|---:|---:|---:|---:|
| $39 once | $936 / $9,360 / $44,928 | $5,442 | −$24,558 | 105 |
| $25 annual | $600 / $6,000 / $28,800 | $2,418 | −$27,582 | 180 |
| $6.99 monthly | $883 / $8,829 / $42,381 | $4,732 | −$25,268 | 116 |

Rounded annual figures. At 5% conversion the one-time case requires 2,100 qualified prospects per month. At 2% it requires 5,250. The monthly model benefits from ongoing collections, but assumes equal acquisition across formats and retention that we have not seen. Do not choose a subscription from this table alone. Even the high monthly case ends about $448 below zero after the hypothetical draw and initial cash.

**Mechanics** New buyers = reach × conversion. Monthly accounts = prior accounts × (1 − churn) + new buyers. Monthly gross charges all active accounts. Annual and one-time charge only new buyers and retain support costs through year one. Refunds reduce revenue without reducing the support population. Contribution subtracts fees, refund reserve, acquisition, support and fixed costs. Closing cash adds contribution and subtracts draw. Break-even divides total overhead plus draw by the period contribution of one new buyer per month before overhead, rounding up. Opening cash is excluded from break-even.

**Limitations** Negative balances indicate a funding gap. Check the first negative month even when the period breaks even. Annual renewals, lifetime support after year one, tax, deferred revenue, failed charges, unpredictable workloads and seasonality are excluded. This is cash planning, not accounts or a forecast. Replace inputs monthly, vary a single assumption at a time and keep a downside case. Before a primary-income decision, reconcile actual cash, support, liabilities and three consecutive months of receipts. Set a personal runway floor privately.
