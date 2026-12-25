"""Run the integrated contracts from a trusted checkout in a disposable folder."""
from pathlib import Path
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parents[2]

with tempfile.TemporaryDirectory(prefix="wiblet-email-") as folder:
    work = Path(folder)
    modules = Path("internal/plugin")
    (work / modules).mkdir(parents=True)
    for name in ["validate.mts", "declarations.mts", "providers.mts"]:
        shutil.copyfile(root / modules / name, work / modules / name)
    for package in ["forms", "resend"]:
        path = Path("plugins") / package
        shutil.copytree(root / path, work / path, symlinks=True)
    for name in ["check.mjs", "admission.mjs", "trial.sql"]:
        shutil.copyfile(root / "tools/email-check" / name, work / name)
    subprocess.run(["node", "--test", "check.mjs"], cwd=work, check=True)
