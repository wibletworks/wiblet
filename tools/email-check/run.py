"""Run the local compatibility check with disposable database files."""
from pathlib import Path
import subprocess
import tempfile

with tempfile.TemporaryDirectory(prefix="wiblet-email-") as folder:
    script = Path(__file__).resolve().with_name("check.mjs")
    subprocess.run(["node", "--test", str(script)], cwd=folder, check=True)
