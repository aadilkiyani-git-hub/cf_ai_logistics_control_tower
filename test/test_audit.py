import json
import unittest
import subprocess
from pathlib import Path
from copy import deepcopy
from tools.audit_snapshot import audit, calculate


class TestAudit(unittest.TestCase):
    def setUp(self):
        self.data = json.loads((Path(__file__).resolve().parents[1] / 'docs/sample-snapshot.json').read_text(encoding='utf-8'))

    def test_matches_worker_fixture(self):
        result = audit(self.data)
        self.assertEqual([r['id'] for r in result['shipments'] if r['risk'] == 'high'], ['SHP-101', 'SHP-103'])

    def test_detects_corrupted_metric(self):
        changed = deepcopy(self.data)
        changed['computed']['metrics']['stockAlerts'] = 0
        with self.assertRaises(ValueError):
            audit(changed)

    def test_no_completed_shipments(self):
        source = deepcopy(self.data['source'])
        source['shipments'] = [r for r in source['shipments'] if r['status'] != 'delivered']
        self.assertIsNone(calculate(source, self.data['asOf'])['metrics']['onTimePct'])

    def test_detects_corruption_in_every_dashboard_section(self):
        # A correct aggregate can conceal a bad per-record or vendor calculation.
        mutations = [('shipments', 0, 'lateDays', 999), ('shipments', 0, 'projectedLateDays', 999), ('shipments', 0, 'reason', 'On track'),
                     ('inventory', 0, 'available', 999), ('inventory', 0, 'position', 999),
                     ('inventory', 0, 'target', 999), ('inventory', 0, 'suggestedOrder', 999),
                     ('inventory', 0, 'risk', 'normal'), ('returns', 0, 'risk', 'closed'),
                     ('vendors', 0, 'open', 999), ('vendors', 1, 'onTimePct', 999)]
        for section, index, key, value in mutations:
            with self.subTest(section=section, key=key):
                changed = deepcopy(self.data)
                changed['computed'][section][index][key] = value
                with self.assertRaisesRegex(ValueError, section):
                    audit(changed)

    def test_boundary_cases(self):
        source = deepcopy(self.data['source'])
        shipment = source['shipments'][1]
        shipment.update(eta='2026-12-03', required='2026-12-03')
        stock = source['inventory'][0]
        stock.update(onHand=20, reserved=0, inbound=100, reorderPoint=20, dailyDemand=0, leadDays=7)
        ret = source['returns'][0]
        ret.update(due='2026-12-02', status='closed')
        calculated = calculate(source, '2026-12-03')
        self.assertEqual(calculated['shipments'][1]['risk'], 'watch')
        self.assertEqual(calculated['inventory'][0]['risk'], 'watch')
        self.assertEqual(calculated['inventory'][0]['suggestedOrder'], 0)
        self.assertEqual(calculated['returns'][0]['risk'], 'closed')

    def test_projected_and_elapsed_lateness_are_distinct(self):
        source = deepcopy(self.data['source'])
        future = calculate(source, '2026-12-03')['shipments'][2]
        self.assertEqual((future['lateDays'], future['projectedLateDays']), (0, 3))
        overdue = calculate(source, '2026-12-08')['shipments'][2]
        self.assertEqual((overdue['lateDays'], overdue['projectedLateDays']), (2, 3))
        delivered = calculate(source, '2026-12-03')['shipments'][5]
        self.assertEqual((delivered['lateDays'], delivered['projectedLateDays']), (2, None))

    def test_independent_audit_of_changed_worker_scenarios(self):
        # Compare independently calculated values with fresh JS output, not only
        # the checked-in baseline. Cover overdue, closed, zero denominators,
        # inventory boundaries, and changed delivery/vendor denominators.
        script = """
import {seed, snapshot} from './src/domain.mjs';
const date = '2026-12-03';
const scenarios = [];
for (let n = 0; n < 4; n++) {
  const s = seed(date);
  if (n === 1) {
    s.shipments[1].required = '2026-12-01';
    s.inventory[0].onHand = 28; s.inventory[0].inbound = 100;
    s.returns[0].status = 'closed';
  } else if (n === 2) {
    s.shipments = s.shipments.filter(r => r.status !== 'delivered');
    s.inventory[2].onHand = 5; s.inventory[2].reserved = 5;
  } else if (n === 3) {
    s.shipments[0].status = 'delivered'; s.shipments[0].actual = date;
    s.shipments[6].required = date; s.shipments[6].eta = date;
    s.returns[1].due = date;
  }
  scenarios.push({asOf: date, source: s, computed: snapshot(s, date)});
}
process.stdout.write(JSON.stringify(scenarios));
"""
        root = Path(__file__).resolve().parents[1]
        output = subprocess.check_output(['node', '--input-type=module', '-e', script], cwd=root, text=True, encoding='utf-8')
        for scenario in json.loads(output):
            audit(scenario)
