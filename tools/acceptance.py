"""Validate independent review records for the current checkout. See docs/release-acceptance.md."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
GUIDE = ROOT / "docs/release-acceptance.md"
AUDITS = ("SPEC", "DOCS", "MCP")
ALWAYS = (*AUDITS, "CI")
TOPICS = "TOOL G1A G1B G2 G3 KEYS SDK MANUAL PARITY AUTH RESTORE SOURCE G4 G5".split()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def git(*args):
    return subprocess.check_output(["git", "--no-replace-objects", *args], cwd=ROOT, text=True).strip()


def scope(mode, topics):
    rows = re.findall(r"^\| ([A-Z0-9]+) \| ", GUIDE.read_text(), re.M)
    require(rows == [*ALWAYS, *TOPICS], "Matrix and checker disagree")
    if mode == "release":
        require(not topics, "Release must include the full matrix")
        return rows
    require(mode == "piece" and topics and set(topics) <= set(TOPICS)
            and len(set(topics)) == len(topics), "Select one or more distinct topic IDs")
    return [*ALWAYS, *topics]


def template(base, mode, topics):
    rows = scope(mode, topics)
    require(not git("status", "--porcelain", "--untracked-files=all"), "Use a clean checkout")
    head = git("rev-parse", "HEAD")
    start = git("rev-parse", "--verify", "--end-of-options", base + "^{commit}")
    require(start != head and git("merge-base", start, head) == start, "Need a distinct ancestor")
    people = git("log", "--format=%ae%n%aE%n%(trailers:key=Co-authored-by,valueonly)", start + ".." + head)
    authors = sorted({x.strip().casefold() for x in people.splitlines() if x.strip()} |
                     {x.casefold() for x in re.findall(r"<([^<>]+)>", people)})
    return dict(mode=mode, base=start, revision=head, tree=git("rev-parse", "HEAD^{tree}"),
                authors=authors, reviews={k: dict(status="incomplete", reviewer="", finding="",
                                                revision="", file="", sha256="") for k in rows})


def unique(pairs):
    require(len(dict(pairs)) == len(pairs), "Duplicate JSON key")
    return dict(pairs)


def header(record, key):
    row = record["reviews"][key]
    return dict(gate=key, mode=record["mode"], base=record["base"],
                revision=record["revision"], tree=record["tree"],
                scope=sorted(record["reviews"]), reviewer=row["reviewer"],
                disposition=row["status"], finding=row["finding"], file=row["file"])


def validate(record, expected, folder):
    require(isinstance(record, dict) and record.keys() == expected.keys(), "Wrong record fields")
    for field in ("mode", "base", "revision", "tree"):
        require(record[field] == expected[field], "Mismatch in " + field)
    authors = record["authors"]
    require(isinstance(authors, list) and authors and all(isinstance(a, str) and a.strip() for a in authors),
            "List implementation identities")
    ids = {a.strip().casefold() for a in authors}
    require(set(expected["authors"]) <= ids, "Missing Git author")
    rows = record["reviews"]
    require(isinstance(rows, dict) and rows.keys() == expected["reviews"].keys(), "Wrong review scope")
    audits, reports, filenames, failures = set(), set(), set(), []
    for key, row in rows.items():
        require(isinstance(row, dict) and row.keys() == expected["reviews"][key].keys()
                and all(isinstance(v, str) for v in row.values()), key + " malformed")
        if row["status"] in ("incomplete", "blocked"):
            failures.append(f"{key} {row['status']} {row['finding']}".strip())
            continue
        excluded = row["status"] == "na" and key not in ALWAYS and record["mode"] == "piece"
        require(row["status"] == "pass" or excluded, key + " invalid disposition")
        reviewer = row["reviewer"].strip().casefold()
        require(reviewer and reviewer not in ids, key + " needs independent reviewer")
        if key in AUDITS:
            require(reviewer not in audits, key + " needs a different reviewer")
            audits.add(reviewer)
        require(row["finding"].strip() and row["revision"] == record["revision"], key + " needs current finding")
        name = row["file"]
        require(re.fullmatch(r"[A-Za-z0-9_-]+\.txt", name), key + " needs a report filename")
        require(name.casefold() not in filenames, key + " reused report filename")
        filenames.add(name.casefold())
        path = folder / name
        require(not path.is_symlink() and path.is_file(), key + " missing local report")
        data = path.read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        require(digest == row["sha256"] and digest not in reports, key + " changed or reused report")
        reports.add(digest)
        first, _, body = data.decode("utf-8").partition("\n")
        require(json.loads(first, object_pairs_hook=unique) == header(record, key),
                key + " mismatched report metadata")
        require(body.strip(), key + " empty report body")
    require(not failures, "\n".join(failures))
    require(any(row["status"] == "pass" for key, row in rows.items() if key in TOPICS), "No applicable topic")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["init", "check"])
    parser.add_argument("base")
    parser.add_argument("mode", choices=["piece", "release"])
    parser.add_argument("topics", nargs="*")
    parser.add_argument("--record", type=Path)
    args = parser.parse_args()
    expected = template(args.base, args.mode, args.topics)
    if args.action == "init":
        require(not args.record, "Redirect stdout to a new record outside the checkout")
        print(json.dumps(expected, indent=2))
    else:
        require(args.record, "Supply --record")
        record = json.loads(args.record.read_text(), object_pairs_hook=unique)
        validate(record, expected, args.record.parent)
        print("Evidence structure verified", args.mode, expected["revision"], *expected["reviews"])


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        sys.exit("Review held: " + str(error))
