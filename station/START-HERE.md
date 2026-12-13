# VoltCheck inspection station

A website for an EV resale desk: vehicle selection, owner intake, guided passive CAN switch observations, manual observations, a reference-style battery certificate PDF and CSV/evidence exports.

## Supported vehicle

Ather -> Rizta -> 2.9 kWh, using the supplied CAN reference mapping (see ../THIRD_PARTY_NOTICES.md). Other manufacturers/models/variants are marked mapping required. The application does not infer another manufacturer's CAN signals.

This is an inspection-recording tool, not a complete OEM diagnostic suite. Switch observations are distinct from physical brake/lighting performance. Passive CAN does not establish usable capacity, internal resistance, comprehensive fault status, manufacturer warranty eligibility or roadworthiness.

## 1. Program the bridge once

Back up the current ESP32 sketch. Disconnect the vehicle diagnostic connector before USB programming.

Open firmware/StationBridge/StationBridge.ino in Arduino IDE. Select the appropriate ESP32-WROOM board (usually ESP32 Dev Module), Espressif Arduino ESP32 3.x and your USB port. Verify, then upload. This bridge sketch has not been target-compiled or validated against the vehicle in this repository. The separately packaged standalone firmware has its own build report.

The bridge is fixed at 500 kbps, TX GPIO23 / RX GPIO22, TWAI_MODE_LISTEN_ONLY, accept-all filtering. No CAN transmit function is called. It streams standard and extended classic CAN frames, including remote frames. It is not CAN FD capable.

Disconnect programming USB and reconnect your verified existing vehicle wiring/power arrangement. Do not change connector pin identification or add termination based on this software.

Wi-Fi: VoltCheck-CAN
Password: VoltCheck29
Bridge: http://192.168.4.1/

## 2. Run the website at the station

Install Python 3.10+ on a laptop/desktop. Extract VoltCheck-Station.zip and open a terminal inside the extracted VoltCheck-Station folder:

```sh
python3 station.py
```

On Windows use python instead of python3 if needed. The software uses Python standard library modules only; no pip installation is required. Certificate generation runs in the browser using bundled fonts and JavaScript libraries, without Internet.

Connect this same computer to VoltCheck-CAN Wi-Fi. Open:

http://127.0.0.1:8765/

Keep the terminal open. The browser must show ESP32 connected before running live checks. If another local service uses port 8765, stop that service or run `python3 station.py --port 8767`, then open the printed URL.

The hosted website is the workflow preview, downloadable package and exported-report viewer. It does not directly read the ESP32's private HTTP address. Real inspections take place in the local website on the same device as station.py. No cloud inspection data sync or staff account system is included in this version.

## Android option (phone GPS, no laptop during capture)

Install Termux from an installation source linked by https://github.com/termux/termux-app#installation . Save VoltCheck-Station.zip in phone Downloads. In Termux:

```sh
termux-setup-storage
pkg update
pkg install python unzip
unzip -n ~/storage/downloads/VoltCheck-Station.zip -d ~/
cd ~/VoltCheck-Station
termux-wake-lock
python station.py
```

Allow storage access when prompted. Connect the phone to VoltCheck-CAN Wi-Fi. In Chrome on this SAME phone open http://127.0.0.1:8765/ . Keep Termux running and exclude Termux/Chrome from battery optimization. Do not mix this service with the previous ride recorder on the same port.

Localhost is a trustworthy browser origin, allowing Chrome to request GPS. The ESP32's http://192.168.4.1 page cannot normally request it. Allow precise location when you enable GPS. Keep Chrome visible and the screen awake; background/screen-lock GPS is not guaranteed.

## 3. Run an inspection

1. Select manufacturer, model and battery variant. The reference profile is shown explicitly.
2. Enter owner, registration, optional VIN/contact/first-registration date, centre, technician, intended route type and optional carried load. Copy the manufacturer battery warranty terms from the owner's paperwork (provider, start date, term in months, distance limit, document reference) so the report can work out remaining cover. Record owner consent.
3. Create the inspection. All accessible raw CAN frames are captured during the active inspection.
4. Begin the first guided check. Follow the displayed INITIAL-state instruction first. When it is observed, the screen changes to the requested ACTION.
5. The checker requires at least two new matching frames spanning 200 ms in each state, after the check began, on the CAN identifier that step declares. Stale/previous frames are not accepted. A missing key-OFF frame is not interpreted as OFF; if the network sleeps, record the check as not observed with that reason.
   Checks 1-8 read switch bits on 0x102 and require a stated direction. Check 9, **Boot lock and open**, reads the boot/seat lock bit on 0x103 and accepts a change in either direction, because the resting polarity of that bit has not been confirmed on a vehicle.
6. Complete the nine checks, or use Record as not observed and enter a reason. A timeout becomes not observed. Retry is available.
7. Record the five manual observations. Acceptable, needs attention and not inspected remain separate in the report. These are technician judgements, not automated findings.
8. Optionally photograph the vehicle from the Review step. Ten slots are offered (VIN plate, front, left, right, rear, odometer, battery casing, charging port, boot, damage). Images are downscaled to 1600 px JPEG in the browser, hashed with SHA-256 and stored in the station database; the camera original is not kept. The report lists which views were and were not captured.
9. Optionally collect normal riding data in ROAD mode; end road recording after parking. Do not touch the website while riding.
10. Finalize. Report results and the snapshot are frozen with a SHA-256 integrity digest.
11. Download certificate PDF, report JSON and the CSV/evidence ZIP. Back up exports before deleting/moving local records.

Key/stand/brake/indicator/high-beam/horn mappings are from the reference source, not independently proven for all Rizta firmware versions. If a check never completes, open **Settings > Signal mapping check** before concluding the switch is faulty: record the resting state, operate and hold the control, then capture. It lists every CAN byte and bit that changed and whether this build already names it, so an unexpected mapping can be located on the vehicle instead of guessed. Unexpected mappings should still be recorded as not observed, not worked around with CAN commands. Throttle, propulsion, charger intervention and active fault requests are intentionally not part of this stationary sequence.

## Certificate layout

The certificate mirrors the supplied reference's Montserrat typography, A4 size, blue date/centre band, vehicle information, battery health gauge, warranty section, range table and cell-voltage chart. It uses VoltCheck/your centre identity, not Generational branding or issuer claims.

The first two pages are the battery report. Page three is the diagnostic appendix, containing switch observations, manual findings, owner/technician details and quality information. Page four carries the warranty terms, the usable-capacity measurement, the manufacturer fault register and charger behaviour. Any photographs follow, four to a page, each with its SHA-256. The QR encodes assessment identity and its digest; it is an offline record fingerprint, NOT a live verification website or digital signature.

A missing measurement stays Not assessed. Warranty terms are the owner's paperwork as typed in, and the report says so; they are not verified with the manufacturer. A BMS-reported SoH is labelled as such and is not a measured capacity test. No range model is attached, so city/highway/mixed/seasonal ranges are not populated with invented values.

The downloadable layout sample has conspicuous SAMPLE/SYNTHETIC DATA labels. It is not an actual vehicle certificate.

## CSV/evidence ZIP

- photos/ and photos.json: operator photographs as JPEG, with slot, capture time, size and SHA-256. The same hashes appear in report.json, so the report digest covers the images.
- report.json: finalized certificate data, embedded canonical payload and SHA-256 digest, including warranty terms, the usable-capacity result, the fault register, charger observations, bus identifiers and photo coverage.
- intake.json: owner/station/vehicle metadata. Contains personal details; range_training.csv omits owner names/contact/registration.
- raw_can.jsonl: original received CAN identifiers, sequence numbers, ESP boot, timestamps, standard/extended/remote flags, DLC and payload bytes.
- telemetry.csv: decoded snapshots throughout the session, signal ages/freshness, CAN counters, phase and optional matched GPS.
- range_training.csv: ROAD phase only. It is empty if no road recording was performed. No energy-consumption or range target is fabricated.
- gps.json: original phone fixes with timestamps and reported accuracy.
- events.json: inspection actions, phase changes, gaps and completed check evidence.
- DATA-NOTES.txt: interpretation and quality restrictions.

The intent is roughly 10 Hz snapshots when connected; actual timing is in CSV and may be slower during delayed network requests. Values update at the CAN message rate, which is not necessarily 10 Hz. Freshness uses 1500 ms; check per-signal ages, particularly odometer update rates, before training or integrating energy.

Reference formulas: SoC 0x131 d4/d5 /100%; pack V 0x141 d0/d1 /100 V; signed pack I 0x135 d6/d7 /100 A; odometer 0x212 d0..d3 /1000 km; temperatures signed /100 C; cells 0x132..0x135 /10000 V. Verify current polarity, units and distance before creating energy labels.

Software CAN timestamps are dequeue times, not hardware arrival times. Phone alignment uses HTTP timing estimates. GPS matches the nearest fix within 2 seconds with horizontal accuracy <=50 m; original fixes/accuracy are preserved and unavailable GPS speed stays blank. Repeated joined GPS fields are not separate fixes.

The bridge has a 1024-frame RAM buffer and bounded HTTP batches. Network delays/high bus traffic may lose frames; losses and reception counters are retained. Zero reported loss is not proof of lossless acquisition. Counter changes are compared at finalization. ESP restart clears cached readings and invalidates an active transition check.

## Usable capacity, faults and charger health

The report gives a usable capacity only when the inspection observed charge moving. The station integrates BMS-reported pack current over the recording and divides by the state-of-charge change between the endpoints. It needs at least 60 seconds of fresh current and state of charge and at least a 5 % change; recorder gaps longer than 5 seconds are excluded rather than integrated across. Below those thresholds the report says **not measured** and gives the reason instead of printing a number that was never measured. The result depends on the BMS current scale and SoC accuracy, is not an OEM capacity test, and is reported separately from BMS-reported SoH.

Fault frame 0x104 is decoded into the 22 reference fault labels, collected across the whole session rather than only the closing snapshot, with first and last seen times. A report with any active fault bit cannot read as observations complete. If 0x104 is never received the report says so rather than reporting zero faults.

Charger fields (0x190, 0x201, 0x203, 0x206, 0x208, 0x420-0x422, 0x460) are summarised as peak output power, current and voltage, input voltage, handshake presence and any stop or NACK value. A charging session that never happened is reported as not observed, not as a pass. Plug the charger in during the inspection to exercise it.

## Storage and recovery

records/station.sqlite3 and its live SQLite WAL files hold local records. Export using the website while running; for a raw database backup, stop the service first and copy the entire records directory. The server listens on 127.0.0.1 only. No staff authentication or remote network exposure is configured.

If station.py restarts during inspection, that session is marked interrupted; its recorded data remains exportable. A normal browser refresh can resume a still-running inspection from the same service. Manual inputs not yet finalized must be re-entered after a refresh. Do not start another inspection until the current one is finalized.

## Verification and remaining limits

Passed automated checks: initial+target state requirement, duplicate/stale/pre-prompt-frame rejection, missing-message timeout, restart handling, short-frame rejection, unsupported-profile blocking, incomplete-finalization blocking, signed current, report digest, raw export, and road-only training CSV.

