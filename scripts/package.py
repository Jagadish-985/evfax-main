"""Generate optional downloadable station bundles from repository source."""
from pathlib import Path
from tarfile import ZipFile, ZIP_DEFLATED
root = Path(__file__).resolve().parents[1]
station = root / 'station'
cat = station / 'dist/catalogue'
with ZipFile(cat / 'AtherCatalogue-2026-11-06.zip', 'w', ZIP_DEFLATED) as z:
    for p in sorted(cat.iterdir()):
        if p.is_file() and p.suffix != '.zip':
            z.write(p, p.name)
target = station / 'dist/VoltCheck-Station.zip'
