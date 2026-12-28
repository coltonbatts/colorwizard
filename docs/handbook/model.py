"""Illustrative USD cash model. Run python3 model.py [private-inputs.json]."""
import csv
import json
import math
import sys
from pathlib import Path

def project(c, case, plan):
    reach, conversion = c['cases'][case]
    price = c['prices'][plan]
    assert 0 <= conversion <= 1 and reach >= 0 and price > 0
    assert 1 <= c['months'] <= 12, "Renewals beyond year one are not modeled"
    for key in ('monthly_churn', 'variable_fee_fraction', 'refund_fraction'):
        assert 0 <= c[key] <= 1
    active = 0
    cash = c['starting_cash']
    for month in range(1, c['months']+1):
        new = reach * conversion
        if plan == 'monthly':
            active *= 1-c['monthly_churn']
        active += new
        charges = active if plan == 'monthly' else new
        gross = charges * price
        refunds = gross * c['refund_fraction']
        fees = gross * c['variable_fee_fraction'] + charges*c['fee_per_charge']
        acquisition = new*c['acquisition_per_new_buyer']
        support = active*c['support_per_active_month']
        net = gross-refunds-fees-acquisition-support-c['fixed_monthly']
        cash += net-c['founder_draw_monthly']
        yield [case, plan, month, new, active, gross, refunds, fees, acquisition,
               support, c['fixed_monthly'], net, c['founder_draw_monthly'], cash]

def break_even(c, plan):
    # Linear first-year economics for one additional new buyer every month.
    unit = dict(c, cases={'unit':[1,1]}, fixed_monthly=0)
    margin = sum(row[11] for row in project(unit,'unit',plan))
    cost = c['months']*(c['fixed_monthly']+c['founder_draw_monthly'])
    return math.ceil(cost/margin) if margin > 0 else 'unreachable'

if __name__ == '__main__':
    path = Path(sys.argv[1]) if len(sys.argv)>1 else Path(__file__).with_name('inputs.json')
    config = json.loads(path.read_text())
    writer = csv.writer(sys.stdout,lineterminator='\n')
    writer.writerow('case plan month new_buyers supported_accounts gross refunds fees acquisition support fixed net_before_draw draw cash'.split())
    for plan in config['prices']:
        print(plan, 'new buyers per month to cover period costs and draw:',break_even(config,plan),file=sys.stderr)
        for case in config['cases']:
            for row in project(config,case,plan):
                writer.writerow([round(x,2) if isinstance(x,float) else x for x in row])
