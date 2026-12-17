import unittest
from benchmark import assess, history


class BenchmarkTests(unittest.TestCase):
    def assess(self, **changes):
        inputs = dict(log='Solving for p, Initial residual = 1e-4, Final residual = 0\n'*500,
                      inlet=.008, outlet=.008, speed=33.87, frame=500, lines=1)
        return assess(**(inputs | changes))

    def test_reference(self):
        self.assertTrue(self.assess()['passed'])

    def test_incomplete_or_unstable(self):
        for change in [dict(log=''),dict(frame=499),dict(lines=0),dict(inlet=0),
                       dict(outlet=-.008),dict(outlet=.009),dict(speed=40),
                       dict(log='Solving for p, Initial residual = 0.002,\n'*500)]:
            with self.subTest(change=list(change)):
                self.assertFalse(self.assess(**change)['passed'])

    def test_live_partial_log(self):
        self.assertEqual(history('Solving for p, Initial residual = nan,\n'
                                 'Solving for Ux, Initial residual = 0.1,\n'
                                 'Solving for p, Initial residual = 0.2,\n'
                                 'Solving for p, Initial residual = 0.'),[.2])
