"""Numerical regression checks for the bundled steady air duct only."""
import math
import re


def history(log):
    values = []
    for token in re.findall(r'Solving for p, Initial residual = ([^,\n]+),', log):
        try:
            value = float(token)
        except ValueError:
            continue
        if math.isfinite(value) and value >= 0:
            values.append(value)
    return values


def assess(log, inlet, outlet, speed, frame, lines):
    residuals = history(log)
    imbalance = abs(inlet-outlet)/inlet if inlet > 0 else None
    checks = {
        '500 steady iterations': frame == 500 and len(residuals) == 500,
        'Last 20 pressure residuals below 0.001':
            len(residuals) >= 20 and max(residuals[-20:]) < .001,
        'Forward flow and mass imbalance below 1%':
            inlet > 0 and outlet > 0 and imbalance < .01,
        'Peak outlet speed within 5% of 33.87 m/s': abs(speed-33.87) <= .05*33.87,
        'Inlet streamlines present': lines > 0,
    }
    return dict(passed=all(checks.values()), checks=checks, inletKgS=inlet,
                outletKgS=outlet, imbalance=imbalance, residuals=residuals)
