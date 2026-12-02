"""Agent Relay | Representative Python source from a personal AI editing prototype

Run with Python 3:  python code_sample.py
No additional packages or credentials are required.

The vision model supplies timestamped observations. These functions turn the
observations into frame-aligned candidate cuts and avoid previously rejected
starts. The regression tests cover a required ending hold, a fresh retry and
a forbidden frame at the cut boundary.

The three functions and two tests are copied from app/teaser_model.py and
tests/test_teaser_windows.py. The frame constants come from app/teaser_media.py.
The small entry point below runs the original assertions in isolation.
"""

FPS = 25
FRAME_MS = 1000 // FPS


def bounded_starts(observations, duration, length, hold):
    """Require visible ongoing action at/after halfway and a visible ending before the hold."""
    ranges, ongoing = [], None
    for row in sorted(observations, key=lambda r: r["time_ms"]):
        if row.get("phase") == "ongoing":
            ongoing = row["time_ms"]
        elif row.get("phase") == "ended" and ongoing is not None:
            end = row["time_ms"]
            lo = max(0, end + hold - length)
            hi = min(duration - length, ongoing - (length + 1) // 2)
            lo = -(-lo // FRAME_MS) * FRAME_MS
            hi = hi // FRAME_MS * FRAME_MS
            if hi >= lo:
                ranges.append(
                    {"ongoing_ms": ongoing, "ended_ms": end, "min_start_ms": lo, "max_start_ms": hi}
                )
            ongoing = None
    return ranges


def candidate_starts(proposed, bounds, tried, duration, length):
    pool = list(proposed)
    if bounds:
        pool = [
            ms for ms in pool if any(b["min_start_ms"] <= ms <= b["max_start_ms"] for b in bounds)
        ]
        for b in bounds:
            lo, hi = b["min_start_ms"], b["max_start_ms"]
            pool.extend(
                round((lo + (hi - lo) * part) / FRAME_MS) * FRAME_MS
                for part in (0.5, 0, 1, 0.25, 0.75)
            )
    elif proposed or tried:
        anchors = proposed or sorted(tried)
        step = max(FRAME_MS, round(length / 6 / FRAME_MS) * FRAME_MS)
        # Near-identical proposals should not consume all the review slots.
        close = max(anchors) - min(anchors) < step
        spread = [anchors[0] + sign * step for sign in (-1, 1)]
        if close:
            pool = [anchors[0], *spread, *anchors[1:]]
        else:
            pool.extend(spread)
        if tried:
            pool.extend(anchor + sign * step for anchor in sorted(tried) for sign in (-1, 1))
    return [ms for ms in dict.fromkeys(pool) if 0 <= ms <= duration - length and ms not in tried][
        :3
    ]


def observed_starts(observations, duration, length):
    """Try actual opening frames that also include a later witnessed event."""
    marks = {key: set() for key in ("opening", "event", "ending", "excluded")}
    for row in observations:
        for mark in row.get("marks", []):
            marks[mark].add(row["time_ms"])
    ranked = []
    for start in marks["opening"]:
        stop = start + length
        if stop > duration or any(start <= t < stop for t in marks["excluded"]):
            continue
        events = [t for t in marks["event"] if start < t < stop]
        if events:
            has_ending = any(min(events) < t < stop for t in marks["ending"])
            distance = min(abs(t - (start + length / 2)) for t in events)
            ranked.append((not has_ending, distance, start))
    return [start for _, _, start in sorted(ranked)]


def test_second_half_bounds_support_ongoing_action_and_the_required_hold():
    observations = [
        {"time_ms": 2000, "phase": "ongoing"},
        {"time_ms": 8640, "phase": "ongoing"},
        {"time_ms": 9440, "phase": "ended"},
    ]
    ranges = bounded_starts(observations, 16000, 4000, 600)
    starts = candidate_starts([0, 12000], ranges, set(), 16000, 4000)
    assert len(set(starts)) == 3
    assert all(start + 2000 <= 8640 and start + 4000 - 600 >= 9440 for start in starts)
    retry = candidate_starts(starts, ranges, set(starts), 16000, 4000)
    assert retry and set(retry).isdisjoint(starts)
    assert candidate_starts([8000, 8000], [], {8000}, 14000, 6000) == [7000]


def test_observed_opening_can_rescue_clustered_windows_but_not_cross_a_forbidden_frame():
    rows = [
        {"time_ms": 1000, "marks": ["opening"]},
        {"time_ms": 1800, "marks": ["opening"]},
        {"time_ms": 2400, "marks": ["event"]},
        {"time_ms": 3240, "marks": ["ending"]},
        {"time_ms": 3800, "marks": ["excluded"]},
    ]
    assert observed_starts(rows, 6000, 2000) == [1800, 1000]
    rows[-1]["time_ms"] -= 40
    assert observed_starts(rows, 6000, 2000) == [1000]
    assert observed_starts(rows[:2], 6000, 2000) == []


if __name__ == "__main__":
    test_second_half_bounds_support_ongoing_action_and_the_required_hold()
    test_observed_opening_can_rescue_clustered_windows_but_not_cross_a_forbidden_frame()
    print("Passed both window-selection regression checks.")
