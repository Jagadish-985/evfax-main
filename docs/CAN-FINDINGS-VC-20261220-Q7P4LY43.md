# Guided-check failure analysis — session VC-20261220-Q7P4LY43

Source: `raw_can.jsonl` (99,247 frames, 360 s, 109 distinct CAN ids), `events.json`,
`report.json`. ESP microsecond timestamps were aligned to phone epoch using the ten
evidence frames of the checks that passed (offset spread 141 ms).

## Root cause

**`0x102` is broadcast at 1.08 Hz — one frame per second.** `0x103` and `0x101` are the
same. The guided check required *two distinct frames carrying the same value, spanning at
least 200 ms*. At 1 Hz that means the state must be held for **two consecutive frames,
about one second**.

| Signal | High runs in its window | Frames per run | Span of longest run | Met the 2-frame + 200 ms rule |
| --- | --- | --- | --- | --- |
| front_brake | 3 | 2 | 1000 ms | 3 ✅ |
| rear_brake | 4 | 5 | 1170 ms | 4 ✅ |
| key_on | 3 | 86 | 189 s | 3 ✅ |
| side_stand | 2 | 347 | 320 s | 2 ✅ |
| indicator_left | 2 | **1** | **0 ms** | **0 ❌** |
| indicator_right | 1 | **1** | **0 ms** | **0 ❌** |
| horn | 2 | **1** | **0 ms** | **0 ❌** |

Held controls (key, stand, brakes) survive two frames. A **blinking indicator** (~0.4 s on,
~0.4 s off, measured from `0x103` transitions at 89.3–95.6 s) and a **brief horn press** are
shorter than the 1 s frame period, so each activation is caught by **exactly one frame**,
giving a 0 ms span. The rule could never be satisfied, no matter how correctly the
technician operated the switch.

The mapping was never wrong. The report records `reason: "Observed"` on all three failed
checks — the technician watched the indicator blink and the horn sound, and had to mark the
check skipped by hand.

## Verified bit positions

Duty cycle per guided-check window. Every candidate is silent in every window but its own.

| Signal | Source | \_rest | left | right | horn | pulses |
| --- | --- | --- | --- | --- | --- | --- |
| left | `0x102` byte 2 bit 0 (V6) | 0% | **10%** | 0% | 0% | 2 |
| left | `0x103` byte 0 bit 5 | 0% | **24%** | 0% | 0% | 5 |
| left | `0x103` byte 6 bit 1 | 0% | **24%** | 0% | 0% | 5 |
| right | `0x102` byte 2 bit 1 (V6) | 0% | 0% | **6%** | 0% | 1 |
| right | `0x103` byte 0 bit 6 | 0% | 0% | **11%** | 0% | 2 |
| right | `0x103` byte 6 bit 2 | 0% | 0% | **11%** | 0% | 2 |
| horn | `0x102` byte 1 bit 1 (V6) | 0% | 0% | 0% | **1%** | 2 |
| horn | `0x103` byte 1 bit 6 | 0% | 0% | 0% | **1%** | 2 |

The V6 positions are correct. The `0x103` positions carry the same events at roughly twice
the duty, so they capture more of the blink and are better evidence at a 1 Hz sample rate.
Both are retained: a check accepts whichever source fires and the report names it.

## Boot lock: no observable signal

V6 maps `seat_lock` to `0x103` byte 1 bit 1. In this capture **`0x103` byte 1 only ever
holds 34 or 98, and bit 1 is set in both** — the V6 seat-lock bit is a constant and can
never indicate a transition. The bit that does move in that byte is bit 6, and it pulses at
129.9 s and 136.2 s, inside the **horn** window, matching the two horn presses on
`0x102` byte 1 bit 1. It is the horn, not the boot.

The boot was opened at 338.6 s to photograph it (`photo boot`). **No `0x103` byte changed at
that time.** The guided boot check was never started, so there is no window to attribute
anything to either.

Conclusion: **this vehicle does not report a boot/seat lock state on the monitored bus**, or
it is not in the V6 map. The boot step therefore declares no confirmed source and reports
that it cannot be observed, rather than failing as though the technician did something
wrong. A confirmed position can be recorded on the vehicle with the signal mapping check and
saved as a learned override.

## Other observations

- `0x102` byte 0 bit 2 (`high_beam`) reads **high at rest and through most of the session**,
  dropping during the beam window. The polarity of this bit is the reverse of what the name
  suggests. The beam check passed because it saw low then high, so the mapping is left as
  the reference defines it, flagged unconfirmed.
- `0x102` byte 2 bit 2 (`indicator_center`) follows both indicators, consistent with a
  combined telltale rather than a hazard switch.
- `0x102` bytes 3, 5, 7 and `0x104` bytes 1–7 are constant for the whole session.

## Report layout

Eight pages: summary; cell voltage balance with the assessment statement; the
diagnostic inspection record; battery analysis; diagnostic detail; then photographs
four to a page in capture-slot order.

The assessment statement sits on page 2 with the cell chart reduced to 132 pt to make
room. Battery analysis and diagnostic detail are two pages because charge level,
health, capacity, faults, charger and data quality together need about 770 pt against
632 pt of usable height.

## Cell voltage display

The cell channels decode to 0.1 mV. Printing three decimals showed fourteen bars all
labelled 4.061 V at visibly different heights, because the real values run 4.0606 to
4.0621 V. The labels now carry four decimals and the spread is reported to 0.1 mV
(1.5 mV here, previously rounded to 2 mV). The chart's vertical axis is zoomed to the
readings with at least 2 mV of headroom and says so, since a 1.5 mV spread is invisible
