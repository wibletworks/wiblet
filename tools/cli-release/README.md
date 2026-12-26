# Private CLI release check

Use a trusted clean checkout, stationary private folders, Python 3, Node 24 and npm 11 on macOS. This tool handles only the dependency-free developer CLI. It cannot install the site compiler or publish anything. Use an absolute, reviewed PATH. Never use a project-provided verifier or npm executable.

## Build and record

From the repository root, run the command with the full reviewed Git object ID and a new output folder.

    python3 tools/cli-release/gate.py build "${REVIEWED_CLI_COMMIT:?Set the approved full commit ID}" ../assets

The command reads 11 allowlisted Git blobs, builds twice and checks reproducibility. It emits a private tarball, manifest.json and SHA256SUMS. A tree ID is permitted for local checks and is labelled as such. Only an independently verified, approved commit may enter release review. The manifest records the source, tool versions, package and individual file hashes. It is unsigned. For distribution require an independent signed digest, exact commit and release approval, including CI, licensing and provenance. Never infer trust from a checksum shipped beside the archive.

## Install the verified bytes

Transfer the approved bundle to a trusted local folder. Supply the independently verified manifest SHA-256 as PIN. Run this from the trusted checkout with a new private destination.

    python3 tools/cli-release/gate.py install ../assets "$PIN" ../consumer
    ../consumer/node_modules/.bin/wiblet-dev commands --json

The check copies verified bytes into the fresh destination, uses offline npm with lifecycle scripts disabled and verifies lock integrity, every installed file and both binary versions. It rejects a reused destination. Discard an incomplete directory after failure. It never downloads a package, accepts a server URL, starts a session or installs globally. The direct CLI is offline. Host commands require a separately trusted installation wrapper.

## Local tests and live acceptance

    python3 tools/cli-release/test_gate.py
    node --test tools/cli-release/host.test.mjs

The host helpers are outside the package. Use ephemeralVault only for a single short-lived trusted process. It strips extra credential fields, expires on access and must be closed on shutdown. It provides no persistent OS credential storage or memory erasure guarantee. Use an atomic OS vault for separate invocations. Never serialize this map or accept bearer arguments.

Before opening the system browser, the host must bind an exclusive literal loopback socket and install callbackGuard with the exact approved authorization URL from session.mjs. Pass raw Host values, peer address, method and request target. Reject invalid requests without echo or logs. Close the listener on success, timeout, cancellation and error. The guard does not itself bind a listener, launch a browser or validate grants.

For a future assigned isolated Test slot, verify issuer discovery, PKCE login, exact principal and scope binding before any read, expiry, concurrent logout and grant withdrawal through the ordinary dispatcher. Check that no credential enters arguments or logs. Exercise duplicate callbacks, redirects, timeout, wrong workspace and Live rejection. Compare human, API and MCP permissions. Keep pairing, claim, export and production unavailable until their owners approve the exact integrations.
