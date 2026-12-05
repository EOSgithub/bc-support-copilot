"""Small-sample statistics for the eval results, standard library only.

With 13 test tickets every number in the results table is uncertain. These functions put an interval on each one:
- Wilson score interval for a share (k of n tickets passed a check): stays inside [0, 1] and behaves at 0/n and n/n,
  where the textbook normal interval collapses to zero width.
- Percentile bootstrap for a mean (key-fact recall per ticket): no normality assumption, fine for values in [0, 1].
- Paired comparison of two configurations on the same tickets: bootstrap over tickets of the mean difference, plus
  an exact two-sided sign test on wins and losses (ties dropped).
"""

from __future__ import annotations

import math
import random
from dataclasses import dataclass
from statistics import NormalDist, fmean
from typing import Sequence

Z95 = NormalDist().inv_cdf(0.975)  # 1.959...


@dataclass(frozen=True)
class Interval:
    estimate: float
    low: float
    high: float


def wilson(k: int, n: int, z: float = Z95) -> Interval:
    """Wilson score interval for k successes out of n."""
    if n <= 0 or not 0 <= k <= n:
        raise ValueError(f"need 0 <= k <= n and n > 0, got k={k}, n={n}")
    p = k / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    # At 0/n and n/n the bound is exactly 0 or 1 in theory; set it, instead of keeping floating-point dust.
    low = 0.0 if k == 0 else max(0.0, centre - half)
    high = 1.0 if k == n else min(1.0, centre + half)
    return Interval(p, low, high)


def _percentile(sorted_values: Sequence[float], q: float) -> float:
    """Linear-interpolated percentile of already sorted values, q in [0, 1]."""
    pos = q * (len(sorted_values) - 1)
    lo = math.floor(pos)
    hi = min(lo + 1, len(sorted_values) - 1)
    return sorted_values[lo] + (sorted_values[hi] - sorted_values[lo]) * (pos - lo)


def bootstrap_mean(values: Sequence[float], reps: int = 10_000, seed: int = 0) -> Interval:
    """Mean with a 95% percentile bootstrap interval. Seeded, so the report is reproducible."""
    if not values:
        raise ValueError("no values")
    rng = random.Random(seed)
    n = len(values)
    means = sorted(fmean(rng.choices(values, k=n)) for _ in range(reps))
    return Interval(fmean(values), _percentile(means, 0.025), _percentile(means, 0.975))


@dataclass(frozen=True)
class Paired:
    diff: Interval  # mean of (a - b) over tickets, with a bootstrap interval
    wins: int  # tickets where a > b
    losses: int  # tickets where a < b
    ties: int
    sign_p: float  # exact two-sided sign test on wins vs losses


def sign_test(wins: int, losses: int) -> float:
    """Exact two-sided binomial test of wins vs losses under p = 0.5. 1.0 when there is nothing to compare."""
    n = wins + losses
    if n == 0:
        return 1.0
    tail = sum(math.comb(n, i) for i in range(min(wins, losses) + 1)) / 2**n
    return min(1.0, 2 * tail)


def paired(a: Sequence[float], b: Sequence[float], reps: int = 10_000, seed: int = 0) -> Paired:
    """Compare two configurations ticket by ticket. a[i] and b[i] must be the same ticket."""
    if len(a) != len(b):
        raise ValueError(f"paired samples differ in length: {len(a)} vs {len(b)}")
    diffs = [x - y for x, y in zip(a, b)]
    wins = sum(d > 0 for d in diffs)
    losses = sum(d < 0 for d in diffs)
    return Paired(bootstrap_mean(diffs, reps, seed), wins, losses, len(diffs) - wins - losses, sign_test(wins, losses))
