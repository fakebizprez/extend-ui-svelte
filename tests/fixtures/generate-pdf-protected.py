# MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
# Writes protected.pdf: sample.pdf encrypted (RC4 128-bit) with the user
# password "extend". pdf-lib cannot encrypt, so this one fixture uses pypdf:
#   uv run --no-project --with pypdf python tests/fixtures/generate-pdf-protected.py
from pathlib import Path

from pypdf import PdfReader, PdfWriter

here = Path(__file__).parent
writer = PdfWriter(clone_from=PdfReader(here / "sample.pdf"))
writer.encrypt(user_password="extend", owner_password="extend-owner")
for target in (here / "protected.pdf", here.parent.parent / "static" / "fixtures" / "protected.pdf"):
    with open(target, "wb") as handle:
        writer.write(handle)
