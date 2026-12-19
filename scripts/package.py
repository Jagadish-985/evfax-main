"""Generate optional downloadable station bundles from repository source."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
root = Path(__file__).resolve().parents[1]
station = root / 'station'
cat = station / 'dist/catalogue'
with ZipFile(cat / 'AtherCatalogue-2026-11-06.zip', 'w', ZIP_DEFLATED) as z:
    for p in sorted(cat.iterdir()):
        if p.is_file() and p.suffix != '.zip':
            z.write(p, p.name)
target = station / 'dist/VoltCheck-Station.zip'
with ZipFile(target, 'w', ZIP_DEFLATED) as z:
    for p in sorted(station.rglob('*')):
        if not p.is_file() or p == target:
            continue
        rel = p.relative_to(station)
        if any(x in rel.parts for x in ('records', '__pycache__', '.git', '.openai')) or p.suffix == '.pyc':
            continue
        z.write(p, str(Path('VoltCheck-Station') / rel))
    z.write(root / 'THIRD_PARTY_NOTICES.md', 'VoltCheck-Station/THIRD_PARTY_NOTICES.md')
    for p in (root / 'licenses').iterdir():
        z.write(p, str(Path('VoltCheck-Station/licenses') / p.name))
print(target)
