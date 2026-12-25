"""Offline regression checks for the Forms examples, never a package loader."""

import datetime
import xml.etree.ElementTree as ET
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
                         ("forms", "wiblet-works", 1, "1.0.4", []))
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


class Workflows(unittest.TestCase):
    """Check expected outcomes against the design. No runtime calls."""

    def setUp(self):
        self.cases = read("checks/workflows.json")
        self.plugin = read("plugin.json")

    def test_optional_notice(self):
        shared = {"uses": "email.transactional", "major": 1, "purpose": "submission.notice"}
        self.assertEqual(read("checks/notice.json"), {
            "consumer": dict(shared, plugin=self.plugin["id"], requiredFor="notify"),
            "input": dict(shared, recipient="office", template="submission.notice.v1"),
        })

    def test_notice_availability(self):
        # An event's original outcome survives later setup and receipt retries.
        history = {}
        cases = read("checks/availability.json")
        self.assertEqual([case["event"] for case in cases], list("ABCACDD"))
        for case in cases:
            event = (case["stage"], case["event"])
            first = event not in history
            if first:
                if case["approvedFor"] != case["stage"]:
                    history[event] = "Alerts off"
                elif not case["ready"]:
                    history[event] = "Alerts unavailable"
                else:
                    history[event] = "Alert requested"
            self.assertIs(case["stored"], True)
            self.assertEqual(case["status"], history[event])
            self.assertIs(case["intent"], first and history[event] == "Alert requested")
        self.assertEqual([c["event"] for c in cases if c["intent"]], ["D"])

    def test_preview(self):
        source = (ROOT / "site/question.ts.example").read_text(encoding="utf8")
        expected = re.search(r"const privacy = '([^']+)'", source).group(1)
        html = (ROOT / "checks/question.html").read_text(encoding="utf8")
        main = ET.fromstring(html[html.index("<main>"):html.index("</main>") + 7])
        notice, button = main[-2:]
        self.assertEqual((notice.tag, notice.attrib, notice.text),
                         ("p", {"id": "privacy"}, expected))
        self.assertEqual((button.tag, button.text, button.get("aria-describedby")),
                         ("button", "Send", "privacy"))
        self.assertNotIn("<form", html)
        self.assertNotIn("<script", html)
        for tag in ["input", "textarea", "button"]:
            self.assertIn("disabled", main.find(".//" + tag).attrib)

    def test_access_matrix(self):
        rows = self.cases["access"]
        self.assertEqual(len(rows), 10)
        for row in rows:
            required = self.plugin["operations"][row["operation"]]["by"]
            rights = {"read"} if row["actor"] == "owner" else set(row["grants"])
            self.assertEqual(row["allow"], row["actor"] != "agent" and required in rights, row)

    def test_lost_reply(self):
        cases = self.cases["sameAnswersWithinOneMinute"]
        self.assertEqual([c["action"] for c in cases],
                         ["submit", "retry", "reload receipt", "submit"])
        self.assertEqual([c["answer"] for c in cases], ["unknown"] + ["received"] * 3)
        saved = set()
        for case in cases:
            if case["action"] == "submit":
                self.assertNotIn(case["attempt"], saved)
                saved.add(case["attempt"])
            self.assertIn(case["attempt"], saved)
            self.assertEqual(case["stored"], len(saved))
        self.assertEqual(cases[-1]["like"], cases[0]["attempt"])

    def test_rush_boundaries(self):
        cases = self.cases["rush"]
        self.assertEqual(len(cases), 6)
        for case in cases:
            rush = case["addressCount"] > 5 or case["formCount"] > 60
            expected = "set aside" if case["room"] else "unconfirmed"
            self.assertEqual(case["result"], expected if rush else "new", case)

    def test_retention_examples(self):
        unhandled, handled, reopened, leap = self.cases["retention"]
        for case, anchor, years in [(unhandled, "received", 2), (handled, "handled", 1)]:
            self.assertEqual((case["anchor"], case["years"]), (anchor, years))
            start = datetime.date.fromisoformat(case[anchor])
            self.assertEqual(case["anniversary"], start.replace(year=start.year + years).isoformat())
        self.assertLess(reopened["handled"], reopened["reopened"])
        self.assertEqual(reopened["unresolved"], "reopening")
        self.assertEqual(leap["unresolved"], "leap year")
        start = datetime.date.fromisoformat(leap["handled"])
        self.assertEqual(leap["fixedDays"], (start + datetime.timedelta(days=365)).isoformat())
        self.assertEqual(leap["calendarYear"], start.replace(year=start.year + 1).isoformat())
        self.assertNotEqual(leap["fixedDays"], leap["calendarYear"])
        for case in [reopened, leap]:
            self.assertNotIn("anniversary", case)


if __name__ == "__main__":
    unittest.main()
