# Working on Wiblet

Start with the [specification](docs/specification.md) and [current gate](docs/roadmap.md). At G0 the repository contains plans, not a runtime. Read the Markdown locally or on GitHub. No installation, secrets or cloud accounts are needed.

1. Work on a branch and keep each change to one decision or workflow. Use synthetic examples. Keep private site briefs and credentials out of the repository.
2. Distinguish agreed product requirements from proposed mechanisms. For a technical choice, use the [decision register](docs/decisions/README.md). State the competing options and how someone else can reproduce the evidence.
3. Run `git diff --check`, open changed Markdown in preview and follow its links. Describe the outcome and any unchecked claims in the review.

When implementation starts, add source directories with working code and documented setup commands. Ship editor instructions and developer contracts alongside each feature. Include a reproducible example, permissions, failure recovery and actual test results. Document how to restore a clean environment. A preview is not a production deployment.
