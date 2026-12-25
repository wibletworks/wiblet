"""Offline regression checks for the Forms examples, never a package loader."""

import datetime
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STATES = ["new", "open", "handled", "spam"]


def unique(pairs):
    if len(dict(pairs)) != len(pairs):
        raise ValueError("Duplicate JSON key")
    return dict(pairs)


def read(path):
    return json.loads((ROOT / path).read_text(encoding="utf8"), object_pairs_hook=unique)


class Package(unittest.TestCase):
    def setUp(self):
        self.plugin = read("plugin.json")

    def test_scope(self):
        p = self.plugin
        self.assertEqual(set(p), set("id publisher version contract name says needs "
                                     "tables operations rights site guides".split()))
        self.assertEqual((p["id"], p["publisher"], p["contract"], p["version"], p["needs"]),
                         ("forms", "wiblet-works", 1, "1.0.1", []))
        self.assertEqual(p["site"], "site/")
        self.assertEqual(p["guides"], ["guides/use.md", "guides/build.md"])
        for guide in p["guides"]:
            path = ROOT / guide
            body = path.read_text(encoding="utf8")
            self.assertIn("Forms", body)
            for link in re.findall(r'\]\(([^)]+)\)', body):
                dest = (path.parent / link).resolve()
                self.assertIn(ROOT, dest.parents)
                self.assertTrue(dest.is_file(), link)

    def test_table(self):
        self.assertEqual(set(self.plugin["tables"]), {"enquiry"})
        table = self.plugin["tables"]["enquiry"]
        self.assertEqual(table["columns"], {
            "form": "form", "name": "text?", "from": "email?", "message": "long?",
            "more": "answers", "state": STATES, "note": "long?", "like": "enquiry?",
        })
        self.assertCountEqual(table["personal"], ["name", "from", "message", "more", "note"])
        self.assertEqual(table["list"], ["name", "message", "form"])
        self.assertCountEqual(table["keep"], [
            {"in": "handled", "days": 365}, {"in": ["new", "open"], "days": 730},
            {"in": "spam", "days": 30},  # proposed only
        ])

    def test_authority(self):
        self.assertEqual(set(self.plugin["rights"]), {"read", "handle", "export", "delete"})
        self.assertEqual(self.plugin["operations"], {
            "send": {"by": "visitor", "do": "add", "to": "enquiry", "from": "form",
                     "spam": {"trap": True, "then": {"state": "spam"}},
                     "same": {"days": 1, "as": "like"}},
            "read": {"by": "read", "do": "list", "of": "enquiry"},
            "sort": {"by": "handle", "do": "move", "in": "enquiry", "to": STATES},
            "note": {"by": "handle", "do": "set", "in": "enquiry", "columns": ["note"]},
            "export": {"by": "export", "do": "export", "of": "enquiry"},
            "delete": {"by": "delete", "do": "delete", "from": "enquiry"},
        })

    def binding(self, source):
        # Only the two example layouts. Reject every unrecognised line.
        match = re.fullmatch(
            r"// Display beside Send before accepting entries\.\n"
            r"const privacy = '([^'\n]+)'\n\n"
            r"const (\w+) = form\('\2', \{\n  to: 'forms\.send',\n"
            r"  fields: \{\n(.+)  \},\n\}\)\n", source, re.S)
        self.assertIsNotNone(match)
        privacy, name, fields = match.groups()
        self.assertTrue(privacy.strip())
        if name == "question":
            self.assertIn("your email and question", privacy)
        labels = {}
        for line in fields.splitlines():
            field = re.fullmatch(r"    (\w+): (\w+)\('([^']+)'\),", line)
            self.assertIsNotNone(field)
            key, kind, label = field.groups()
            self.assertNotIn(key, labels)
            self.assertEqual(kind, {"name": "line", "from": "email",
                                    "message": "long", "day": "date"}.get(key))
            labels[key] = label
        return name, labels

    def test_examples(self):
        bindings = {}
        for path in (ROOT / "site").iterdir():
            name, labels = self.binding(path.read_text(encoding="utf8"))
            self.assertEqual(path.name, name + ".ts.example")
            bindings[name] = labels
        self.assertEqual(set(bindings), {"enquiry", "question"})
        rows = read("checks/enquiries.json")
        self.assertCountEqual([row["state"] for row in rows], STATES)
        self.assertEqual({row["form"] for row in rows}, set(bindings))
        for row in rows:
            labels = bindings[row["form"]]
            self.assertEqual(set(row) - {"form", "state", "more", "note"},
                             set(labels) - {"day"})
            self.assertRegex(row["from"], r"^[a-z]+@example\.invalid$")
            self.assertTrue(row["message"].strip())
            self.assertEqual(set(row["more"]), set(labels) & {"day"})
            if "day" in labels:
                answer = row["more"]["day"]
                self.assertEqual(answer["question"], labels["day"])
                datetime.date.fromisoformat(answer["answer"])

    def test_bad_examples(self):
        source = (ROOT / "site/enquiry.ts.example").read_text(encoding="utf8")
        for old, new in [("date(", "file("), ("forms.send", "forms.read"),
                         ("email(", "line("), ("const privacy", "const missing")]:
            with self.subTest(change=new), self.assertRaises(AssertionError):
                self.binding(source.replace(old, new))


if __name__ == "__main__":
    unittest.main()
