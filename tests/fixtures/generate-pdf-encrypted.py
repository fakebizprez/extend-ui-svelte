# MIT License — Svelte 5 port of Extend UI. Upstream: extend-hq/ui (MIT).
# Writes sample.pdf under each standard security handler the editor decrypts,
# all with the user password "extend" and the owner password "extend-owner":
#   encrypted-rc4-40.pdf   RC4 40-bit (V 1 R 2)
#   encrypted-aes128.pdf   AES-128 (V 4 R 4)
#   encrypted-aes256.pdf   AES-256 (V 5 R 6) in object streams, readers may
#                          only print and copy, so the owner password matters
#   encrypted-owner-only.pdf  AES-256 with an empty open password: it opens
#                          without a prompt, with the same print and copy limits
# (protected.pdf, RC4 128-bit V 2 R 3, comes from generate-pdf-protected.py.)
# Pass file names to write only those (each run gets new random IDs and keys):
#   uv run --no-project --with pikepdf python tests/fixtures/generate-pdf-encrypted.py [names...]
import sys
from pathlib import Path

import pikepdf

here = Path(__file__).parent
locked = pikepdf.Permissions(
    accessibility=True,
    extract=True,
    modify_annotation=False,
    modify_assembly=False,
    modify_form=False,
    modify_other=False,
    print_lowres=True,
    print_highres=True,
)
variants = {
    "encrypted-rc4-40.pdf": (pikepdf.Encryption(user="extend", owner="extend-owner", R=2, aes=False, metadata=False), False),
    "encrypted-aes128.pdf": (pikepdf.Encryption(user="extend", owner="extend-owner", R=4, aes=True), False),
    "encrypted-aes256.pdf": (pikepdf.Encryption(user="extend", owner="extend-owner", R=6, allow=locked), True),
    "encrypted-owner-only.pdf": (pikepdf.Encryption(user="", owner="extend-owner", R=6, allow=locked), False),
}
for name, (encryption, object_streams) in variants.items():
    if sys.argv[1:] and name not in sys.argv[1:]:
        continue
    with pikepdf.open(here / "sample.pdf") as pdf:
        pdf.save(
            here / name,
            encryption=encryption,
            object_stream_mode=pikepdf.ObjectStreamMode.generate if object_streams else pikepdf.ObjectStreamMode.disable,
        )
