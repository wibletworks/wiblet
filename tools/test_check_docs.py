"""Exercise the documentation gate in a disposable Git repository."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

CHECK = Path(__file__).with_name("check_docs.py").resolve()


class DocumentationGate(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.env = {"PATH": os.environ["PATH"], "HOME": tmp.name, "GIT_CONFIG_NOSYSTEM": "1"}
        self.git("init", "-q")
        self.git("config", "user.name", "Fixture")
        self.git("config", "user.email", "fixture@example.invalid")
        self.base = self.commit({"guide.md": "Original"}, "Before policy")

    def git(self, *args):
        return subprocess.check_output(["git", *args], cwd=self.root, env=self.env, text=True).strip()

    def commit(self, files, msg="Change example"):
        for name, text in files.items():
            (self.root / name).write_text(text, encoding="utf-8")
        self.git("add", "--", *files)
        self.git("commit", "-q", "-m", msg)
        return self.git("rev-parse", "HEAD")

    def check(self, base=None):
        return subprocess.run([sys.executable, str(CHECK), base or self.base],
                              cwd=self.root, env=self.env, text=True, capture_output=True)

    def test_late_guide_cannot_cover_earlier_code(self):
        first = self.commit({"app.py": "pass"})
        self.commit({"guide.md": "New behaviour"}, MESSAGE)
        result = self.check()
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertIn(first[:7], result.stderr)

    def test_same_commit_and_docs_only(self):
        self.commit({"app.py": "pass", "guide.md": "New behaviour"}, MESSAGE)
        self.commit({"guide.md": "Clarified"}, MESSAGE)
        self.assertEqual(self.check().returncode, 0)

    def test_unchanged_guide_is_not_evidence(self):
        self.commit({"app.py": "pass"}, MESSAGE)
        self.assertEqual(self.check().returncode, 1)

    def test_each_named_guide_must_change(self):
        self.commit({"guide.md": "Fixed"}, MESSAGE + "\nDocs: absent.md")
        self.assertEqual(self.check().returncode, 1)

    def test_missing_checks(self):
        self.commit({"guide.md": "Fixed"}, MESSAGE.split("Checks:")[0])
        self.assertEqual(self.check().returncode, 1)

    def test_invalid_or_empty_range(self):
        self.assertNotEqual(self.check("not-a-ref").returncode, 0)
        self.assertNotEqual(self.check().returncode, 0)


MESSAGE = "Explain retry\n\nKeep retries safe.\n\nDocs: guide.md\nChecks: retry passed"

if __name__ == "__main__":
    unittest.main()
