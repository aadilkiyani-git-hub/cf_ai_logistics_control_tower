"""Independently recompute dashboard values from raw records, without Node or a model."""
import argparse
import json
from datetime import date
from math import ceil, floor
from pathlib import Path


def percent(numerator, denominator):
    # Values are nonnegative; floor(x + .5) matches JavaScript's rounding.
    return floor(100 * numerator / denominator + .5) if denominator else None


def calculate(source, as_of):
    today = date.fromisoformat(as_of)
    shipments = []
    for row in source['shipments']:
        required = date.fromisoformat(row['required'])
        if row['status'] == 'delivered':
            late_days = max(0, (date.fromisoformat(row['actual']) - required).days)
            projected_late_days = None
            risk, reason = 'closed', 'Delivered'
        else:
            late_days = max(0, (today - required).days)
            projected_late_days = max(0, (date.fromisoformat(row['eta']) - required).days)
            risk = ('high' if row['status'] == 'customs_hold' or late_days > 0 or projected_late_days > 0
                    else 'watch' if (required - today).days <= 1 else 'normal')
            reason = ('Customs hold' if row['status'] == 'customs_hold'
                      else 'Required date passed' if today > required
                      else 'ETA exceeds required date' if projected_late_days > 0
                      else 'Due within one day' if risk == 'watch' else 'On track')
        shipments.append({**row, 'risk': risk, 'lateDays': late_days,
                          'projectedLateDays': projected_late_days, 'reason': reason})

    inventory = []
    for row in source['inventory']:
        available = row['onHand'] - row['reserved']
        position = available + row['inbound']
        target = max(row['reorderPoint'], ceil(row['dailyDemand'] * row['leadDays']))
        risk = 'high' if available < row['reorderPoint'] else 'watch' if available == row['reorderPoint'] else 'normal'
        inventory.append({**row, 'available': available, 'position': position, 'target': target,
                          'suggestedOrder': max(0, target - position), 'risk': risk})

    returns = []
    for row in source['returns']:
        days = (date.fromisoformat(row['due']) - today).days
        risk = 'closed' if row['status'] == 'closed' else 'high' if days < 0 else 'watch' if days <= 1 else 'normal'
        returns.append({**row, 'risk': risk})

    vendors = []
    for name in sorted({row['vendor'] for row in shipments}):
        rows = [row for row in shipments if row['vendor'] == name]
        delivered = [row for row in rows if row['status'] == 'delivered']
        on_time = sum(row['actual'] <= row['required'] for row in delivered)
        vendors.append({'vendor': name, 'open': len(rows) - len(delivered),
                        'highRisk': sum(row['risk'] == 'high' for row in rows),
                        'delivered': len(delivered), 'onTime': on_time,
                        'onTimePct': percent(on_time, len(delivered))})

    delivered = [row for row in shipments if row['status'] == 'delivered']
    on_time = sum(row['actual'] <= row['required'] for row in delivered)
    metrics = {'openShipments': len(shipments) - len(delivered),
               'highRiskShipments': sum(row['risk'] == 'high' for row in shipments),
               'stockAlerts': sum(row['risk'] == 'high' for row in inventory),
               'openReturns': sum(row['status'] != 'closed' for row in returns),
               'overdueReturns': sum(row['risk'] == 'high' for row in returns),
               'onTimePct': percent(on_time, len(delivered)), 'deliveryCount': len(delivered)}
    return {'asOf': as_of, 'shipments': shipments, 'inventory': inventory,
            'returns': returns, 'vendors': vendors, 'metrics': metrics}


def audit(data):
    result = calculate(data['source'], data['asOf'])
    for section, expected in result.items():
        if data['computed'].get(section) != expected:
            raise ValueError(f'{section} mismatch')
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('file', type=Path)
    args = parser.parse_args()
    checked = audit(json.loads(args.file.read_text(encoding='utf-8')))
    print(json.dumps({'status': 'PASS', 'asOf': checked['asOf'], 'metrics': checked['metrics'],
                      'sectionsChecked': ['shipments', 'inventory', 'returns', 'vendors', 'metrics']}, indent=2))
