# VoltCheck ESP32 standalone

This package serves the existing VoltCheck interface directly from an ESP32-WROOM with **4 MB flash**. No Python service, Internet connection, filesystem upload or external JavaScript library installation is required for normal use.

## What runs where

- ESP32: Wi-Fi access point, website/assets in flash, listen-only classic CAN reception, bounded RAM frame buffer and HTTP batches.
- Phone/laptop browser: decoding, inspection state machine, persistent IndexedDB records, report checksum, PDF generation and CSV/evidence ZIP download.
- The original hosted site and original Python station package are unchanged.

The inspection sequence, vehicle catalogue/images, owner intake, nine guided control checks, manual findings, report viewer, PDF and evidence export are retained. Only the generic Rizta 2.9 kWh reference profile has live diagnostic mappings. Selecting a catalogue variant does not assign it a decoder. Independent SOH and real-world range models are not included.

## 1. Flash the sketch

1. Back up your existing sketch. Disconnect the vehicle diagnostic wiring while uploading.
2. Install Espressif **esp32** board support in Arduino IDE. This package is checked against version 3.3.2.
3. Extract the ZIP. Open **VoltCheckESP32/VoltCheckESP32.ino**. Keep WebAssets.h beside it.
4. Select **ESP32 Dev Module**, **Flash Size: 4MB**, and **Partition Scheme: Huge APP (3MB No OTA/1MB SPIFFS)**. The large app partition is needed because the complete website, fonts, images and PDF libraries are embedded. Do not use the default small app partition.
5. Select the correct USB port. Verify, then Upload. Serial Monitor speed is 115200 baud.
6. Reconnect only your previously verified CAN wiring and power arrangement.

Firmware uses TX GPIO23 to transceiver CTX, RX GPIO22 from transceiver CRX, 3.3 V transceiver power and common reference as required by the verified wiring. It listens at 500 kbps using TWAI_MODE_LISTEN_ONLY with no CAN transmit function. It cannot receive CAN FD. This software does not verify the vehicle connector pinout or provide galvanic isolation.

## 2. Open the website

1. On Android, join Wi-Fi **VoltCheck-CAN**, password **VoltCheck29**.
2. If Android says the network has no Internet, choose to stay connected.
3. In Chrome, enter **http://192.168.4.1/** directly. Use the same address every time to access the same browser records.
4. Allow the page to finish loading before beginning capture. The ESP32 receiver may be ready before any CAN measurements arrive. Verify actual battery values and fresh signals.

One Wi-Fi client and one recording tab are supported. Keep the browser visible and screen awake during recording. Backgrounding or closing the page interrupts capture; the ESP32 buffer is temporary and may overwrite frames. This is not an unattended logger.

## 3. Complete an inspection

1. Choose **Ather > Rizta > 2.9 kWh** (the generic reference profile).
2. Enter owner, registration, centre and technician. Copy the manufacturer battery warranty terms from the owner's paperwork (provider, start date, term in months, distance limit, document reference) so the report can work out remaining cover. Record consent.
3. Start inspection. The browser stores raw frames and decoded samples as batches arrive.
4. Begin each check, follow its initial-state instruction, then perform the prompted action. Each state requires at least two distinct fresh matching frames spanning 200 ms. A missing key-OFF message is not treated as proof of OFF.
   Checks 1-8 read switch bits on CAN 0x102 and require a stated direction. Check 9, **Boot lock and open**, reads the boot/seat lock bit on 0x103 and accepts a change in either direction, because the resting polarity of that bit has not been confirmed on a vehicle. If a check never completes, see "Signal mapping check" below before assuming the switch is faulty.
5. Complete all nine checks or mark an unavailable check as not observed with a reason. Complete the five manual observations.
6. Optional: photograph the vehicle from the Review step. Ten slots are offered (VIN plate, front, left, right, rear, odometer, battery casing, charging port, boot, damage). Images are downscaled to 1600 px JPEG in the browser, hashed with SHA-256 and stored with the inspection; the camera original is not kept. The report lists which views were and were not captured.
7. Optional: record a road phase only while operating safely; start/stop while parked. GPS limitation is explained below.
8. Finalize, download the PDF, Report JSON and evidence ZIP. Reopen finalized reports from Records on the same browser.

A report remains attention/incomplete if required signals are unavailable, a check is not observed, a manual item needs attention or capture quality is insufficient. The report is an inspection record, not OEM or accredited battery certification. Displayed BMS SOH is labelled separately from a measured usable-capacity result.

## Signal mapping check

The V6 reference map places the switch bits on CAN 0x102: front brake, rear brake and high beam in byte 0; horn in byte 1 bit 1; left, right and centre indicators in byte 2 bits 0-2; side stand and key in byte 4 bits 0 and 3. This build uses exactly those positions. They are a reference interpretation and have not been confirmed against every vehicle and firmware version.

If the indicator, horn or boot check never completes, open **Settings > Signal mapping check** before concluding the switch is faulty:

1. Choose the control.
2. Press **Record resting state**. Every CAN identifier currently on the bus is captured.
3. Operate the control and hold it, then press **Capture while held**.
4. The table lists every byte and bit that changed, the identifier it changed on, and whether this build already names it.

Read it as follows. A row whose last column names the control means the mapping here is correct and the switch is reaching the bus, so the check is failing for another reason (freshness, dwell, or lost frames). A row marked *unmapped* is where the signal actually lives on this vehicle, and the decoder in `web/engine.mjs` needs that position. No rows at all means the control is not reported on the segment being tapped. Values that change on their own, such as the odometer and pack counters, will appear in the table too, so hold the control steady while capturing.

## Usable capacity

The report gives a usable capacity only when the inspection actually observed charge moving. The browser integrates BMS-reported pack current over the recording and divides by the state-of-charge change between the endpoints. It needs at least 60 seconds of fresh current and state of charge and at least a 5 % change; recorder gaps longer than 5 seconds are excluded rather than integrated across. Below those thresholds the report says **not measured** and gives the reason, instead of printing a number that was never measured.

This result depends on the BMS current scale and on the accuracy of its state-of-charge estimate. It is not an OEM capacity test, and it is reported separately from BMS-reported SoH so the two are never confused. Validate the current sign and scaling on your vehicle before quoting the figure to a buyer.

## Faults and charger health

Fault frame 0x104 is decoded into the 22 reference fault labels, collected across the whole session rather than only the closing snapshot, with first and last seen times. A report with any active fault bit cannot read as "observations complete". If 0x104 is never received, the report says so rather than reporting zero faults.

Charger fields (0x190, 0x201, 0x203, 0x206, 0x208, 0x420-0x422, 0x460) are summarised as peak output power, current and voltage, input voltage, handshake presence and any stop or NACK value. A charging session that never happened is reported as **not observed**, not as a pass. To exercise it, plug the charger in during the inspection.

## 4. Important differences from the laptop station

**Records live on the phone/browser**, not in ESP32 permanent storage. Refresh resumes an inspection from IndexedDB but fails any in-progress transition check so it must be retried. Records do not follow the ESP32 to another phone. Clearing browser data, changing browser/origin, private mode or browser eviction may remove records. Export after each inspection and retain backups.

The recorder limits an inspection to approximately 64 MB of serialized evidence. At that limit it stops the session as interrupted and retains saved evidence for export. Exporting large sessions requires phone memory. No flash writes per CAN frame occur.

**Phone GPS:** Android Chrome normally denies geolocation on http://192.168.4.1 because it is not HTTPS or localhost. The GPS button explains this rather than fabricating fixes. The rest of the inspection works without GPS; GPS CSV columns stay blank. For live phone GPS use the existing Android localhost/Termux station workflow. This release does not weaken Chrome security settings or install certificates. A future trusted HTTPS/app approach would be a separate implementation.

**Range predictions:** No model has been trained or validated in this package. City/highway/mixed report values remain not assessed. Road-phase CSV preserves measurements for subsequent modelling.

## 5. Export contents

- photos/ and photos.json: operator photographs as JPEG, with slot, capture time, size and SHA-256. The same hashes appear in report.json, so the report checksum covers the images.
- intake.json and report.json: inspection details and frozen report, including warranty terms, the capacity result, the fault register, charger observations and photo coverage.
- raw_can.jsonl: received identifiers, payloads, software receive times, sequence and boot IDs.
- telemetry.csv: decoded snapshots with per-signal age/freshness, transport counters and optional matched GPS.
- range_training.csv: road-phase rows only; empty when no road phase was captured.
- events.json: inspection events, gaps and restart/pause observations.
- gps.json: actual fixes only; normally empty on direct ESP32 HTTP.
- DATA-NOTES.txt: interpretation limits.

CSV timing is measured, not assumed. Target snapshots are at most four per second; each underlying signal updates at its own CAN rate. The 2048-frame buffer and 128-frame batches can overflow under high traffic or long HTTP asset requests; losses remain visible. Validate current polarity, scaling and odometer before computing energy labels. Software receive timestamps are not CAN hardware arrival timestamps. GPS matching, when available on a secure origin, uses <=2 seconds and <=50 m reported horizontal accuracy.

## 6. Editing and rebuilding

The web/ directory contains editable copies of the existing interface and standalone backend modules. After changing assets, run `python3 build_assets.py` from this package's root to regenerate WebAssets.h, then compile/upload the sketch again. The website is embedded in that header; editing web/ alone does not update a flashed ESP32. Runtime needs no Python, but rebuilding assets uses the Python standard library.

Fonts and bundled vendor library licence notices are retained. The same report checksum detects report changes; it is not a trusted issuer signature. No cloud sync is included.

## Verification boundary

Automated logic and browser tests use synthetic CAN frames. Target compilation and exact flash/RAM usage are recorded in BUILD-REPORT.txt. On-vehicle CAN throughput, physical passivity, power stability and phone screen-lock behaviour require testing on your actual hardware. Do a short stationary inspection first and inspect its exported evidence before relying on a resale assessment.
