import pytest

from evalstats.stats import bootstrap_mean, paired, sign_test, wilson


def test_wilson_matches_reference_values():
    # 5/10 at 95%: the commonly tabulated Wilson interval is 0.2366-0.7634.
    i = wilson(5, 10)
    assert i.estimate == 0.5
    assert i.low == pytest.approx(0.2366, abs=1e-4)
    assert i.high == pytest.approx(0.7634, abs=1e-4)


def test_wilson_at_the_edges_has_width():
    # 0/n and n/n: the normal interval would be [0, 0] and [1, 1]; Wilson gives z^2 / (n + z^2) of room.
    zero, full = wilson(0, 13), wilson(13, 13)
    assert zero.low == 0.0 and zero.high == pytest.approx(0.2281, abs=1e-4)
    assert full.high == 1.0 and full.low == pytest.approx(1 - 0.2281, abs=1e-4)


@pytest.mark.parametrize("k,n", [(-1, 5), (6, 5), (0, 0)])
def test_wilson_rejects_impossible_counts(k, n):
    with pytest.raises(ValueError):
        wilson(k, n)


def test_bootstrap_is_reproducible_and_contains_the_mean():
    values = [0.0, 0.5, 1.0, 1.0, 0.67, 0.33, 1.0, 0.0, 0.5, 1.0, 0.75, 1.0, 0.5]
    a, b = bootstrap_mean(values, seed=1), bootstrap_mean(values, seed=1)
    assert a == b
    assert a.low < a.estimate < a.high
    assert 0.0 <= a.low and a.high <= 1.0


def test_bootstrap_of_constant_values_is_a_point():
    i = bootstrap_mean([0.8] * 13)
    assert (i.low, i.estimate, i.high) == pytest.approx((0.8, 0.8, 0.8))


@pytest.mark.parametrize(
    "wins,losses,p",
    [(10, 0, 2 / 1024), (7, 3, 0.34375), (5, 5, 1.0), (0, 0, 1.0), (3, 7, 0.34375)],
)
def test_sign_test_exact_values(wins, losses, p):
    assert sign_test(wins, losses) == pytest.approx(p)


def test_paired_counts_wins_losses_ties():
    p = paired([1.0, 0.5, 1.0, 0.0], [0.5, 0.5, 0.0, 1.0])
    assert (p.wins, p.losses, p.ties) == (2, 1, 1)
    assert p.diff.estimate == pytest.approx(0.125)


def test_paired_needs_the_same_tickets():
    with pytest.raises(ValueError):
        paired([1.0, 0.5], [1.0])
