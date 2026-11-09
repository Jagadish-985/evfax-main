# Session summary — VoltCheck ESP32 / Station work

This document records what was done to the VoltCheck project across this session, in
order, so the state of the code and the reasoning behind it can be picked up later
without re-deriving it. It covers two deployments that share most of their logic:

- **`esp32/VoltCheckESP32/`** — the standalone ESP32 build. Serves its own website from
  flash, decodes CAN in the browser, stores records in IndexedDB.
- **`station/`** — the Python localhost station. Same website and decoder logic, but
  records live in SQLite and the station process bridges to the ESP32 over `/frames`.

Shared logic (`engine.mjs` / `inspection.py`, `certificate.mjs`) is implemented twice —
once in JavaScript, once in Python — because the two deployments don't share a runtime.
Every change below was made in both, and tests exist in both languages asserting the
same numbers on the same inputs, so they can't quietly drift apart.

---

## 1. Initial ask: get the existing code onto the board

Compiled the as-shipped sketch (Espressif ESP32 core 3.3.12; docs called for 3.3.2 but it
built unchanged), verified it against a synthetic CAN fixture in the browser (full
inspection flow, PDF, evidence ZIP), then flashed and confirmed boot over serial
(`CAN receiver: ready`).

## 2. First feature round (synthetic data, no real vehicle yet)

Added, end to end (decode → report → PDF → UI) in both deployments:

- **Manufacturer battery warranty** — intake fields (provider, start date, term,
  distance limit, document reference); report computes remaining term/distance.
- **Measured usable capacity** — trapezoidal integration of BMS current/voltage,
  thresholded (needs real SoC movement) so it refuses rather than invents a number.
- **Boot lock check** replacing a duplicated side-stand step; accepts a state change in
  either direction, since the resting polarity of that bit was unconfirmed.
- **Manufacturer faults** (`0x104`, 22 reference labels) and **charger health** (`0x190`,
  `0x201/203/206/208`, `0x420-422`, `0x460`), both promoted into the report.
- **Vehicle photographs** — 10 slots, downscaled to JPEG, SHA-256 hashed, shown in the
  PDF and ZIP.
- **Signal mapping tool** (Settings) — records resting state vs. operated state for any
  control, diffs every CAN byte/bit, and can save a discovered position as a learned
  override.

All verified against a synthetic fixture server; 24 → 39 tests. Firmware flashed and
reflashed as these landed.

## 3. Real vehicle evidence arrives — the actual bug

You supplied a real inspection archive (session **VC-20261220-Q7P4LY43**): 99,247 raw CAN
frames, 360 s, from an Ather Rizta. In it, the **left indicator, right indicator and horn
checks had failed** despite the technician operating them correctly, and a **PDF
modification brief** came with it (12 numbered requirements).

### Root-cause analysis (not a quick guess — measured from the raw frames)

Built throwaway analysis scripts that:
- Aligned the ESP32's microsecond clock to the phone's epoch using the evidence frames
  of checks that *did* pass.
- Replayed every `0x102`/`0x103` frame inside each guided-check's time window.
- Measured duty cycle per CAN bit per window, isolating "high only in its own window,
  silent everywhere else" as the test for a real signal.

**Finding:** `0x102` (and `0x103`) broadcast at **~1.08 Hz** — about one frame per
second. The old rule required *two distinct frames* carrying the state, 200 ms apart. A
held control (brake, key, stand) easily spans two 1 Hz frames. A **blinking indicator**
(~0.4 s per phase) or a **brief horn press** is caught by exactly **one** frame — the
200 ms-span rule was mathematically unsatisfiable for those three controls, regardless of
how the technician operated them. The mapping (bit positions) was correct all along.

Also found: the reference `seat_lock` bit (`0x103` byte 1 bit 1) is a **constant** on
this vehicle — it can never indicate a transition. The bit that does move in that byte
(bit 6) turned out to be the horn, confirmed against the two horn presses' timestamps.
The boot/seat lock therefore has **no confirmed CAN position** on this vehicle; the step
now says so explicitly rather than failing silently.

Findings and the duty-cycle tables are in
[`docs/CAN-FINDINGS-VC-20261220-Q7P4LY43.md`](CAN-FINDINGS-VC-20261220-Q7P4LY43.md).

### The fix
