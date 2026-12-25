import copy
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import acceptance as gate


class Review(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.dir = Path(folder.name)
        self.make("piece", ["TOOL", "G1A"])

    def make(self, mode, topics):
        with patch.object(gate, "git", side_effect=[
            "", "a"*40, "b"*40, "b"*40, "author\nOther <other@example.org>", "c"*40
        ]):
            self.expected = gate.template("base", mode, topics)
        self.record = copy.deepcopy(self.expected)
        self.rows = self.record["reviews"]
        for key, row in self.rows.items():
            reviewer = key.lower()
            row.update(status="pass", reviewer=reviewer, finding="Verified synthetic check",
                       revision="a"*40, file=key+".txt")
            self.report(key)

    def report(self, key, first=None, body="Test evidence"):
        row = self.rows[key]
        if first is None:
            first = json.dumps(gate.header(self.record, key))
        data = (first + "\n" + body).encode()
        (self.dir / row["file"]).write_bytes(data)
        row["sha256"] = hashlib.sha256(data).hexdigest()

    def check(self):
        gate.validate(self.record, self.expected, self.dir)

    def test_piece(self):
        self.rows["G1A"].update(status="na", finding="No authoring workflow changes")
        self.report("G1A")
        self.check()
        self.rows["TOOL"]["status"] = "na"
        self.report("TOOL")
        self.assertRaisesRegex(ValueError, "No applicable", self.check)

    def test_release(self):
        self.make("release", [])
        self.check()
        for key, row in self.rows.items():
            with self.subTest(key=key), patch.dict(row, status="na"):
                self.assertRaises(ValueError, self.check)

    def test_mandatory(self):
        for key in gate.ALWAYS:
            for state in ("blocked", "incomplete", "na", "unknown"):
                with self.subTest(key=key, state=state), patch.dict(self.rows[key], status=state):
                    self.assertRaises(ValueError, self.check)
        del self.rows["MCP"]
        self.assertRaises(ValueError, self.check)

    def test_roles(self):
        for who in (" AUTHOR ", "Other@example.org", "docs", ""):
            with patch.dict(self.rows["MCP"], reviewer=who):
                self.assertRaisesRegex(ValueError, "reviewer", self.check)
        self.record["authors"].remove("author")
        self.assertRaisesRegex(ValueError, "Missing Git author", self.check)

    def test_binding(self):
        for key in ("revision", "tree", "base", "mode"):
            with patch.dict(self.record, {key: "wrong"}):
                self.assertRaises(ValueError, self.check)
        for key in ("revision", "finding", "sha256", "file"):
            with patch.dict(self.rows["TOOL"], {key: ""}):
                self.assertRaises(ValueError, self.check)
        (self.dir / "TOOL.txt").write_text("changed")
        self.assertRaisesRegex(ValueError, "changed", self.check)

    def test_swap_with_matching_digests(self):
        self.rows["TOOL"]["reviewer"] = self.rows["CI"]["reviewer"]
        self.report("TOOL")
        for field in ("file", "sha256"):
            ci, tool = self.rows["CI"], self.rows["TOOL"]
            ci[field], tool[field] = tool[field], ci[field]
        self.assertRaisesRegex(ValueError, "metadata", self.check)

    def test_closed_header(self):
        original = gate.header(self.record, "MCP")
        for field, value in dict(gate="CI", mode="release", base="c"*40, revision="b"*40,
                                 tree="a"*40, reviewer="ci", disposition="blocked",
                                 scope=["SPEC"], finding="pending", file="ci.txt", extra="").items():
            with self.subTest(field=field):
                self.report("MCP", json.dumps({**original, field: value}))
                self.assertRaisesRegex(ValueError, "metadata", self.check)
        self.report("MCP", '{"gate":"CI",' + json.dumps(original)[1:])
        self.assertRaisesRegex(ValueError, "Duplicate", self.check)
        self.report("MCP", "a"*40 + "\nmcp", "CI pending")
        self.assertRaises(ValueError, self.check)
        self.report("MCP", body="   ")
        self.assertRaisesRegex(ValueError, "empty", self.check)

    def test_exclusion_cannot_be_promoted(self):
        self.rows["G1A"]["status"] = "na"
        self.report("G1A")
        self.check()
        self.rows["G1A"]["status"] = "pass"
        self.assertRaisesRegex(ValueError, "metadata", self.check)

    def test_dedicated_files(self):
        self.rows["TOOL"]["file"] = "ci.txt"
        self.assertRaisesRegex(ValueError, "filename", self.check)
        self.rows["TOOL"]["file"] = "TOOL.txt"
        self.report("TOOL", json.dumps(gate.header(self.record, "CI")))
        self.assertRaisesRegex(ValueError, "reused report", self.check)

    def test_wrong_scope(self):
        for mode, topics in (("piece", []), ("release", ["TOOL"]), ("piece", ["INVALID"])):
            self.assertRaises(ValueError, gate.scope, mode, topics)
        self.assertRaises(ValueError, json.loads, '{"a":1,"a":2}', object_pairs_hook=gate.unique)
        with patch.object(gate, "git", return_value=" M work"):
            self.assertRaisesRegex(ValueError, "clean", gate.template, "base", "release", [])
