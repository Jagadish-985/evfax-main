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

Rewrote the guided-check engine (`Check` class, both languages):

- Each control now declares a list of **candidate CAN sources** (V6 reference position +
  positions confirmed against this real capture + anything saved via the mapping tool),
  not a single hardcoded bit.
- Each step has a `kind`: `steady` (held — still needs the strict two-frame/200 ms
  dwell) or `momentary` (blink/press — accepted on **one fresh activation frame** after a
  strictly-confirmed resting state).
- The report now names which source fired (`0x102/b2.0` etc.) and how (`pulse` vs.
  `dwell`), so a technician can see the actual evidence, not just "Observed".

**Replayed the real 99,247-frame capture through the new logic:** left, right and horn
now pass; the five checks that already worked are unaffected; boot correctly reports "no
confirmed position" instead of failing as if the technician erred. Saved the trimmed
real-session replay as a permanent regression fixture
(`esp32/tests/fixtures/session-VC-20261220-Q7P4LY43.json`) so this specific bug can never
silently come back.

## 4. The 12-point PDF brief

Worked through it against the real captured report:

1. QR caption → "Scan to verify".
2. "Tested by" → "Tested at" (dynamic, from intake).
3. "Mileage" → "Odometer Reading".
4. Battery capacity label split: **nameplate variant** (2.9 kWh) shown separately from
   **measured usable energy** (only populated when actually measured).
5. Warranty moved to page 1 (ordered as specified), removed from the old page-4 location,
   wired to the real warranty data model instead of hardcoded "Not verified".
6. Footer stripped to just the station name and page count on every page.
7. Cell-voltage chart rebuilt: zoomed axis (not 0-based, so a ~1.5 mV spread is visible),
   every bar labelled with its actual 4-decimal value, missing channels shown empty
   (never interpolated).
8. "About This Assessment" replaced with the supplied copy.
9. All timestamps switched to 12-hour AM/PM at display time only (stored values
   untouched).
10. VIN plate: photograph → OCR suggestion → manual review/edit → explicit confirm →
    save (detailed below).
11. Page-3 heading "Data quality" → "Technician notes", showing the technician's actual
    notes.
12. Page 4 tightened after the warranty move; later split further (see below).

Regenerated the PDF from the **real** report data each time and read every page at full
size to check for overlaps — caught and fixed several real layout bugs this way (not
just assumed it looked right from the code):
- Page 1 capacity caption overlapping "State of health".
- Page 2 axis note running under the next heading.
- The assessment statement overlapping its own heading and running off the bottom of the
  page (gave it a wider chart/shorter layout to fit, rather than a separate page, per
  your preference to keep the graph large and keep page count down).
- A legend added for the chart, initially colliding with the "Cell channel" axis label —
  relocated above the chart, then changed to right-aligned with a proper gap below the
  heading rule per your feedback.
- "About This Assessment" given visible space below its heading rule (was 3 pt, now
  ~13 pt) while confirming it still fits on the same page.
- Page 4 "Battery health assessment" rebuilt from a cramped right-aligned
  label/value row into a proper table (header row + rule, consistent columns), with
  everything after it positioned dynamically from the actual content height instead of
  fixed y-coordinates (previously left a large dead gap before "Usable capacity
  measurement").

## 5. The stated project objective: charge-level and health algorithms

> "To develop algorithm/s for estimating the battery's charge level and overall health
> condition."

Added two independent estimators (`estimateCharge`/`estimate_charge`,
`assessHealth`/`assess_health`), not a repeat of the BMS's own numbers:

- **Series count is derived**, not assumed — pack voltage ÷ mean fresh cell voltage,
  sanity-checked against a plausible cell count (resolved to 14S on the real vehicle).
- **Charge level** from resting open-circuit voltage against a generic cell OCV curve,
  only when the pack is actually at rest (`|current| ≤ 1 A`); otherwise it explicitly
  refuses and falls back to the BMS figure, labelled as such. Cross-checked against the
  BMS with an agreement verdict (consistent / minor divergence / significant divergence).
  On the real capture: **86.1% independently vs. 87.5% BMS-reported — "consistent"**.
- **Internal resistance** from `dV/dI` across real current steps (≥5 A, response above
  the measured noise floor — measured only from steady samples, not from the load steps
  themselves, which would set the threshold above the signal it's trying to measure).
  Correctly reports "not measurable" on a parked vehicle (current only moved
  −0.48…−0.06 A against a 10 mV voltage quantum on this capture).
- **Overall health** combines capacity-vs-nameplate and internal resistance as *primary*
  indicators, with cell-voltage spread, temperature spread and BMS-reported SoH as
  *screening* indicators kept separate. **No health percentage is ever invented** —
  grade is `insufficient_evidence` / `no_degradation_indicators` / `attention`, and the
  report names exactly which additional measurement would raise confidence.
- **Confidence** is how many of the two primary measurements actually completed (0/1/2 →
  low/moderate/high) — this fix corrected a real inconsistency: the first version gave a
  different confidence for the identical case of "one primary measurement" depending on
  which grade branch it fell into. A test now pins that scenario so it can't regress, and
  the PDF prints the confidence basis in plain words.

Both are wired into the report JSON, a new "Battery analysis" PDF page, and the on-screen
report (which previously lacked a charge/health section entirely — added for parity with
the PDF).

## 6. VIN plate: automatic reading

Tried the shipped OCR pipeline (Tesseract, fetched separately — see below) against your
actual plate photo as supplied: best confidence **30%**, no usable result. The plate is
laser-etched grey-on-black, photographed rotated and off-angle — a framing problem, not
an engine problem.

Built **guided capture**: a live camera preview with an alignment frame ("fit the number
inside this box"), a torch toggle when the device supports it, and OCR run only on the
framed crop at full sensor resolution. Verified by rendering the real VIN
(`MYHACADB7SBK51629`) sharp and framed exactly as the guide would capture it: **read
exactly, 92% confidence** — same engine, ten times the pixels per character once framed
correctly. Falls back to the file picker when no camera is available, and to manual entry
when OCR can't resolve a number; nothing is ever saved without an explicit confirm.

OCR (Tesseract + language data, ~6.9 MB) is fetched on demand via
`station/fetch-ocr.py` into `station/dist/vendor/ocr/` (git-ignored) — **station only**.
The ESP32's application partition has ~1 MB free once the website is embedded, nowhere
near enough; that build keeps the manual-entry/file-picker path with no OCR.

Guided capture itself needs a **secure context** (camera API restriction), so it works on
the localhost station but not on the ESP32's plain-HTTP `192.168.4.1` address, which
falls back to the file picker (still opens the phone's camera app, just without the
alignment frame).

## 7. Current status

- **Firmware flashed and verified** on `/dev/cu.usbserial-0001`: boots clean
  (`CAN receiver: ready`, ~150 KB free heap, no resets), hash-verified on write. This is
  the **current** build — every item above is on the board now.
- **79 tests pass** (42 JavaScript, 37 Python) across both deployments, including the
  permanent real-session regression fixture.
- Both deployments' shared files (`engine.mjs`/`certificate.mjs` and their Python
  equivalents) are byte-for-byte or logic-for-logic in sync; the station bundle
  (`VoltCheck-Station.zip`) is regenerated.
- `docs/CAN-FINDINGS-VC-20261220-Q7P4LY43.md` has the full bit-level analysis;
  `docs/sample-report-VC-20261220-Q7P4LY43.pdf` is the current PDF regenerated from the
  real session data, safe to open and check directly.

## 8. What's still unverified

- The signal sources confirmed against this capture (the `0x103` indicator/horn
  positions) come from **one vehicle on one day** — treated as corroborating evidence,
  always reported by name, never silently assumed to generalize.
- Charge-level, health and capacity estimators are validated mathematically against real
  captured data, but not yet exercised through a live ride/charge session.
- VIN guided capture has not been tried against a live camera on this vehicle's actual
  plate — only against the supplied photo and a sharp synthetic render.
- This is not a git repository, so there's no commit history backing any of this; the
  working tree itself is the record.
