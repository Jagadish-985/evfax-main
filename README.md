# EVFAX

**Non-Invasive and Certifiable Battery Health Assessment System for Pre-Owned Electric Vehicles**

Student project implementing an EV resale inspection workflow: vehicle and battery selection, owner consent, passive CAN monitoring, guided control-state observations, manual findings, PDF inspection records, and CSV/raw-evidence exports. The current interface uses the VoltCheck name.

## Run locally

Choose one deployment:

| Deployment | Start here | Processing and storage |
| --- | --- | --- |
| Laptop or Android localhost station | [Station setup](station/START-HERE.md) | Python standard-library service and SQLite; photographs stored in SQLite; PDF generated in the browser |
| ESP32-WROOM, 4 MB flash | [ESP32 setup](esp32/START-HERE.md) | ESP32 serves assets and CAN frames; browser processes and stores records in IndexedDB |

### Python station

```sh
cd station
python3 station.py
```

Open `http://127.0.0.1:8765/`. Live capture requires the ESP32 bridge described in the station guide. Python 3.10 or later is required; no pip packages are needed. Downloadable source bundles can be generated with `python3 scripts/package.py` from the repository root.

### Direct ESP32 deployment

Open `esp32/VoltCheckESP32/VoltCheckESP32.ino` in Arduino IDE. Use Espressif ESP32 core 3.3.2, ESP32 Dev Module, 4 MB flash, and **Huge APP (3MB No OTA/1MB SPIFFS)**. The generated `WebAssets.h` is included. After editing web assets, regenerate it with:

```sh
cd esp32
python3 build_assets.py
```

The sketch uses classic CAN at 500 kbps, RX GPIO22 and TX GPIO23, in listen-only mode. Follow the setup guide for transceiver wiring and your verified vehicle connector arrangement. Join the configured Wi-Fi and open `http://192.168.4.1/`.

## Current scope

- The Ather Rizta 2.9 kWh profile now includes reference mappings adapted from the upstream V6 reader: pack and 14 cell channels, cell SOH/SOC fields, charger and motor telemetry, fault bits, identifiers, motion and controls. The inspection screen exposes these with freshness indicators; raw CAN remains available in evidence exports. Other catalogue entries do not imply diagnostic support.
- Nine guided checks require initial and changed states from fresh, distinct CAN frames. Missing evidence produces an incomplete observation. Checks 1-8 read switch bits on 0x102 with a stated direction; check 9 reads the boot/seat lock on 0x103 and accepts a change in either direction because that bit's resting polarity is unconfirmed.
- Guided checks distinguish held controls from momentary ones. `0x102` and `0x103` are broadcast at about 1 Hz, so a blinking indicator or a brief horn press is caught by a single frame and can never span the 200 ms dwell the old rule demanded; those three checks failed for that reason alone, not because the mapping was wrong. Held states (key, stand, brakes, beam) still require two distinct frames at least 200 ms apart. See [the analysis](docs/CAN-FINDINGS-VC-20261220-Q7P4LY43.md).
- Each check reads from a list of declared CAN positions: the V6 reference position plus positions confirmed against a real capture, and any position the operator has saved from the signal mapping check. The report names which position actually fired.
- The boot/seat lock declares no confirmed position: the reference bit is a constant on the analysed vehicle. That check reports that it has no mapped signal rather than failing as though the technician did something wrong, and the signal mapping check can save a real position to enable it.
- A signal mapping check in Settings records which CAN byte and bit actually change when a control is operated, and can save the result as the mapping for that control.
- Manufacturer battery warranty terms are entered at intake and the report works out remaining term and distance against the odometer. The terms are a transcription of the owner's paperwork and are not verified with the manufacturer.
- Usable capacity is measured by trapezoidal integration of BMS pack current and power, scaled by the state of charge traversed, keeping charge and discharge apart. It needs at least 60 s, 120 usable samples and a 5 % state-of-charge change; otherwise the report states insufficient measurement data, lists which thresholds were not met, and says how far the measurement would have had to be scaled. It depends on BMS current scaling, is not an OEM capacity test, and is reported separately from BMS-reported SoH.
- Fault frame 0x104 is collected across the whole session into the 22 reference labels with first and last seen times; any active fault keeps the report out of "observations complete".
- Charger health is an optional guided test with its own start and stop. Not running it reports "Not tested", never a failure, and it has no bearing on the battery result.
- The VIN plate can be photographed and the chassis number reviewed and confirmed before it is saved. Automatic reading runs only when an OCR engine is bundled; otherwise the plate is shown large for transcription. Nothing is saved without the technician confirming it.
- Up to ten vehicle photographs (VIN plate, front, left, right, rear, odometer, battery casing, charging port, boot, damage) are captured in the browser, downscaled, SHA-256 hashed, shown in the PDF and written to the evidence ZIP. Capture is optional; the report lists which views are missing.
- Both deployments carry all of the above. The ESP32 build keeps records and photographs in browser IndexedDB; the Python station keeps them in its SQLite database. The analysis helpers are implemented twice, in `esp32/VoltCheckESP32/web/engine.mjs` and `station/inspection.py`, and are covered by tests on both sides that assert the same numbers; keep the two in step when editing.
- Manual checks record tyre, brake, lighting, battery-casing and wiring observations.
- Exports retain raw CAN, decoded telemetry, inspection events, road-phase CSV rows and photographs with their hashes. Missing signals remain unavailable.
- V6 field labels/scales are reference interpretations and require vehicle-specific validation. BMS-reported values remain observations; the dashboard range is a vehicle-reported estimate. Independent battery SOH, usable capacity and city/highway range prediction have not been validated or supplied as working models. CAN VIN and device identifiers may appear in local records and evidence exports.
- Reports are inspection records; they are not accredited certification or a roadworthiness determination. The evidence checksum detects changes but is not a trusted issuer signature.
- Direct ESP32 HTTP hosting does not provide Android browser GPS. The localhost station workflow supports phone GPS where permission is granted.
- Firebase/cloud synchronization is not implemented.

## Validation status

V6 CAN mappings have been integrated into both the local station and ESP32-hosted browser decoder; the ESP32 decoder covers every CAN identifier the V6 reference sketch decodes. This integration has not been validated against a live scooter; new fields are explicitly marked as reference observations. ESP32 capture remains listen-only.

Switch bit positions for the indicators, horn, brakes, stand and key are the V6 reference positions and were not changed, because the reference has no alternative mapping to adopt. If a control does not move the expected bit on a particular vehicle, that is a property of the vehicle or of the reference map, not a transcription error here; the signal mapping check exists to locate the real bit on that vehicle. The warranty, capacity, fault, charger and photograph features added in this change were exercised against a synthetic CAN fixture in a browser, not against a scooter.

## Tests

```sh
python3 -m unittest discover -s station/tests -v
node --test esp32/tests/test_engine.mjs esp32/tests/test_station.mjs
```

The suite contains 29 Python tests and 34 JavaScript tests, including a replay of a real captured session (`esp32/tests/fixtures/session-VC-20261220-Q7P4LY43.json`) that asserts the indicator and horn checks now pass on the same frames that previously failed, and that the five checks which already worked do not regress. The remaining tests use synthetic inputs, covering the boot-lock transition check, warranty arithmetic, capacity thresholds and gap exclusion, fault and charger summaries, photo storage and hashing, and the raw-frame capture behind the signal mapping check. ESP32 target compilation was checked; see [build report](esp32/BUILD-REPORT.txt). Automated tests do not establish on-vehicle measurement accuracy or physical hardware validation.

## Data and source handling

Runtime databases, inspection exports, credentials and private research documents are excluded from version control. Test fixtures use synthetic records. Vehicle catalogue data is a dated snapshot; source notes are included with the bundles.

See [third-party notices](THIRD_PARTY_NOTICES.md) for CAN references, libraries, fonts and manufacturer assets. Commit and co-author credit should reflect actual contributions; collaborator access alone does not establish authorship.
