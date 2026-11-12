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
