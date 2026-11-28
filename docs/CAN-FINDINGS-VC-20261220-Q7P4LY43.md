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
on a zero-based axis.

## Identity on the bus

`0x091`, `0x092`, `0x093` and `0x07a` never appeared in this capture, so the VIN could
not be read from CAN. Only `0x163` and `0x164` were present, giving a battery
identifier of `01187636`. The VIN therefore has to come from the plate.

## Reading the VIN plate

The plate in this session reads `MYHACADB7SBK51629`. It is laser-etched grey on a black
moulding, photographed rotated 90 degrees, slightly soft and partly shadowed.

Tesseract was installed and tried against it: as shot, then contrast-stretched, then
cropped tightly to the number strip, at four rotations and both polarities. The best
confidence was 30 % and no attempt produced a plausible number. This is a property of
the photograph, not of the wiring: etched grey-on-black at that scale and focus is
beyond a general-purpose OCR engine.

The fix is framing, not post-processing. The VIN button now opens a live preview with
an alignment frame and the number is read from that framed region only, at full sensor
resolution. Framing the number across the box gives the engine roughly ten times the
pixels per character of a whole-vehicle snapshot.

Measured on the same number rendered sharp and framed: **MYHACADB7SBK51629 read exactly,
at 92 % confidence**. The same engine on the original snapshot peaked at 30 % and
produced nothing usable. The bottleneck was pixels per character, not the engine.

A framed capture is already upright, so only 0 and 180 degrees are tried; a file-picked
photograph still gets all four rotations and both polarities. Candidates are scored
against the 17-character VIN pattern and the confidence is shown. When reading fails the
plate is displayed large and the technician types the number. Nothing is saved without an
explicit confirmation either way.

Guided capture needs a secure context. The localhost station qualifies. The ESP32 serves
plain HTTP on 192.168.4.1, where the browser blocks camera access for the same reason it
blocks geolocation, so that build falls back to the file picker, which on a phone still
opens the camera app.

The engine is 6.9 MB and is fetched by `station/fetch-ocr.py` into
`station/dist/vendor/ocr/`, which is git-ignored. It cannot ship on the ESP32: the
application partition has about 1 MB free once the website is embedded.

## Charge level and health estimation

Two estimators were added that do not simply repeat the BMS.

**Charge level** uses the resting open-circuit voltage. The series count is derived from
the pack voltage divided by the mean fresh cell voltage rather than assumed (14 here).
A generic 4.2 V cell OCV curve maps mean cell voltage to charge. On this session:
4.0614 V per cell gives 86.1 %, against the BMS figure of 87.5 % - a 1.4 point
agreement from an independent route. Under load the open-circuit route refuses and the
report falls back to the BMS value, labelled as such.

**Health** combines what was actually measurable. Usable capacity against nameplate and
pack internal resistance are the primary indicators; cell spread, temperature spread and
the BMS-reported figure are screening indicators recorded separately. No single health
percentage is produced unless it was measured.

Internal resistance needs a real load step. This session was parked: current moved only
between -0.48 and -0.06 A while the voltage channel resolves to 10 mV, so every
candidate step was dominated by rounding. The estimator requires a step of at least 5 A
and a voltage change of at least three times the measured noise floor, and reports
"not measurable" with the largest step seen. The noise floor is measured only from
samples where the current is steady; measuring it from the load steps themselves would
set the threshold above the signal and reject every usable step.

The result for this session is therefore `insufficient_evidence` at low confidence, with
a cell spread of 1.5 mV described as tight, and two named measurements that would raise
it.
