#!/usr/bin/env python3
"""Fetch the optional OCR engine used to read a VIN plate photograph.

Automatic reading needs Tesseract: about 5.4 MB of engine and language data.
That fits on a laptop or phone running the Python station, but not on the ESP32,
whose application partition has roughly 1 MB free once the website is embedded.
The ESP32 build therefore keeps the manual path, with the plate shown large.

Run once:  python3 fetch-ocr.py
Remove:    delete station/dist/vendor/ocr/
Nothing else in the station depends on these files; without them the VIN workflow
still runs and the technician types the number from the photograph.
"""
import hashlib, json, sys, urllib.request
from pathlib import Path

OUT = Path(__file__).with_name('dist') / 'vendor' / 'ocr'
FILES = [
 ('tesseract.min.js', 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js'),
 ('worker.min.js',    'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js'),
 ('tesseract-core-simd.wasm.js',
                      'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.0/tesseract-core-simd.wasm.js'),
 ('eng.traineddata.gz',
                      'https://cdn.jsdelivr.net/gh/naptha/tessdata@gh-pages/4.0.0_fast/eng.traineddata.gz'),
]

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    manifest = {}
    total = 0
    for name, url in FILES:
        print(f'fetching {name} ... ', end='', flush=True)
        try:
            with urllib.request.urlopen(url, timeout=120) as r:
                data = r.read()
        except Exception as e:
            print(f'FAILED: {e}')
            print('\nNo files were installed. The VIN workflow still runs manually.')
            return 1
        (OUT / name).write_bytes(data)
        digest = hashlib.sha256(data).hexdigest()
        manifest[name] = {'url': url, 'bytes': len(data), 'sha256': digest}
        total += len(data)
        print(f'{len(data):,} bytes  sha256 {digest[:16]}...')
    (OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2))
    print(f'\n{total:,} bytes installed in {OUT}')
    print('Restart station.py. The VIN plate button will now read the number automatically;')
    print('the technician still confirms it before anything is saved.')
    return 0

if __name__ == '__main__':
    sys.exit(main())
