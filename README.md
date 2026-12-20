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
