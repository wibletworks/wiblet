"""Combine exact local Git snapshots for a disposable offline compatibility check."""
from pathlib import Path
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parents[2]
inputs = {
    "1db2afb02880704e90eb9c13677fa5ae123641c4": ["internal/plugin/validate.mts", "internal/plugin/declarations.mts"],
    "95bbf0e9d7fff89ce3eb5c794ed61a132da87535": ["internal/plugin/providers.mts"],
    "f9c17ef1fa8d2325c1c417561555745d5d9ceb9a": ["plugins/forms"],
}


def git(*args):
    return subprocess.check_output(["git", "--no-lazy-fetch", *args], cwd=root)


with tempfile.TemporaryDirectory(prefix="wiblet-email-") as folder:
    work = Path(folder)
    for revision, paths in inputs.items():
        for path in git("ls-tree", "-r", "--name-only", revision, "--", *paths).decode().splitlines():
            target = work / path
            target.parent.mkdir(exist_ok=True, parents=True)
            target.write_bytes(git("show", revision + ":" + path))
    shutil.copytree(root / "plugins/resend", work / "plugins/resend", symlinks=True)
    for name in ["check.mjs", "admission.mjs", "trial.sql"]:
        shutil.copyfile(root / "tools/email-check" / name, work / name)
    subprocess.run(["node", "--test", "check.mjs"], cwd=work, check=True)
