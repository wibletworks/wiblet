"""Check every new commit, not the combined pull request diff."""
import argparse
import subprocess
import sys


def git(*args):
    return subprocess.check_output(["git", *args], text=True).rstrip("\n")


def trailers(rev, key):
    fmt = f"--format=%(trailers:key={key},valueonly)"
    return [v.strip() for v in git("show", "-s", fmt, rev).splitlines() if v.strip()]


def problems(rev):
    if len(git("rev-list", "--parents", "-1", rev).split()) != 2:
        yield "non-linear commit: review a linear topic branch before integration"
        return
    paths = git("diff", "--no-renames", "--name-only", "--diff-filter=AM", "-z",
                rev + "^", rev, "--").split("\0")
    docs = trailers(rev, "Docs")
    if not docs:
        yield "missing Docs trailer"
    for path in docs:
        if path not in paths or not path.endswith((".md", ".mdx")):
            yield f"not an added or modified guide: {path!r}"
            continue
        entry = git("ls-tree", rev, "--", ":(literal)" + path)
        if not entry.startswith("100") or not git("show", rev + ":" + path).strip():
            yield f"not a non-empty regular file: {path!r}"
    if not trailers(rev, "Checks"):
        yield "missing Checks trailer"


def main(base):
    base = git("rev-parse", "--verify", "--end-of-options", base + "^{commit}")
    git("merge-base", "--is-ancestor", base, "HEAD")
    commits = git("rev-list", "--reverse", base + "..HEAD").splitlines()
    if not commits:
        sys.exit("No new commits to check; supply the pre-change base.")
    failed = False
    for rev in commits:
        for reason in problems(rev):
            print(rev[:10], reason, file=sys.stderr)
            failed = True
    print(f"Checked {len(commits)} commit(s). Review scope and accuracy separately.")
    return int(failed)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("base", help="last commit before the work under review")
    try:
        sys.exit(main(parser.parse_args().base))
    except subprocess.CalledProcessError:
        sys.exit("Git check failed; verify the base, ancestry and available history.")
