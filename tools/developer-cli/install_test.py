"""Deterministic filesystem boundary tests in disposable directories only."""

import errno
import importlib.util
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("installer", Path(__file__).with_name("install.py"))
installer = importlib.util.module_from_spec(spec)
spec.loader.exec_module(installer)


class AtomicInstall(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name).resolve()
        self.parent = self.base / "parent"
        self.outside = self.base / "other"
        self.parent.mkdir()
        self.outside.mkdir()
        (self.outside / "marker").write_bytes(b"unchanged")
        cwd = os.getcwd()
        os.chdir(self.parent)
        self.addCleanup(os.chdir, cwd)
        self.fd = os.open(".", installer.DIRECTORY)
        self.addCleanup(os.close, self.fd)
        self.target = self.parent / "project"
        self.files = {"index": b"one", "docs/info": b"two", "template/pages/home": b"three"}

    def attempt(self, before=None, after=None):
        rename = installer.exclusive_rename()
        private = []
        mkdir = os.mkdir

        def track(name, *args, **kwargs):
            mkdir(name, *args, **kwargs)
            if isinstance(name, str) and name.startswith(".wiblet-init-"):
                private.append((os.dup(kwargs["dir_fd"]), name))
                self.addCleanup(os.close, private[-1][0])

        def publish(source, destination, target):
            self.assertFalse(os.path.lexists(self.target))
            if before:
                before()
            rename(source, destination, target)
            if after:
                after()

        with patch.object(installer, "exclusive_rename", return_value=publish), patch.object(os, "mkdir", track):
            result = installer.install(self.fd, str(self.parent), "project", self.files)
        self.assertEqual(len(private), 1)
        for directory, name in private:
            with self.assertRaises(FileNotFoundError):
                os.stat(name, dir_fd=directory, follow_symlinks=False)
        self.assertEqual(list(self.outside.iterdir()), [self.outside / "marker"])
        self.assertEqual((self.outside / "marker").read_bytes(), b"unchanged")
        return result

    def test_destination_link_before_install(self):
        self.assertEqual(self.attempt(before=lambda: self.target.symlink_to(self.outside)), 4)
        self.assertTrue(self.target.is_symlink())

    def test_existing_empty_directory_keeps_identity(self):
        identity = []

        def occupy():
            self.target.mkdir()
            identity.append(self.target.stat().st_ino)

        self.assertEqual(self.attempt(before=occupy), 4)
        self.assertEqual(self.target.stat().st_ino, identity[0])
        self.assertFalse(list(self.target.iterdir()))

    def test_destination_changed_after_install(self):
        moved = self.base / "moved"

        def change():
            self.target.rename(moved)
            self.target.symlink_to(self.outside)

        self.assertEqual(self.attempt(after=change), 6)
        self.assertTrue(self.target.is_symlink())
        for path, content in self.files.items():
            self.assertEqual((moved / path).read_bytes(), content)

    def test_parent_name_changed_at_install(self):
        moved = self.base / "moved"

        def change():
            self.parent.rename(moved)
            self.parent.symlink_to(self.outside)

        self.assertEqual(self.attempt(before=change), 6)
        self.assertTrue(self.parent.is_symlink())
        self.assertEqual((moved / "project/index").read_bytes(), b"one")

    def test_incomplete_stage_is_discarded(self):
        with patch.object(os, "write", side_effect=OSError(errno.ENOSPC, "full")):
            self.assertEqual(self.attempt(), 1)
        self.assertFalse(os.path.lexists(self.target))

    def test_failed_readback_is_discarded(self):
        with patch.object(os, "pread", return_value=b"wrong"):
            self.assertEqual(self.attempt(), 1)
        self.assertFalse(os.path.lexists(self.target))

    def test_unsupported_rename_stops(self):
        def unsupported():
            raise OSError(errno.ENOTSUP, "unavailable")

        self.assertEqual(self.attempt(before=unsupported), 2)
        self.assertFalse(os.path.lexists(self.target))


if __name__ == "__main__":
    unittest.main()
