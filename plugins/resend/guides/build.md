# Inspect Resend 0.2.1

Offer only email.transactional major 1 for submission.notice. Use the consumer’s office reference and submission.notice.v1 template. Reject any extra fields. An owner decides separately per stage. There is no default provider or fallback. Never run package files in the host. A site or agent cannot supply a binding, destination or key.

From a trusted source checkout with Node 24, run the synthetic checks from the package root (the folder containing plugin.json) with `node --test adapter.test.ts`. They exercise a fake transport, including denial, duplicate attempts and suppression after reconnecting. Exiting discards the adapter’s state. No dependencies or network are needed.

Require a new, stage-specific mail-key reference. The earlier offline mail.key name is incompatible. No automatic migration. The host must enforce Sending access restricted to the sender domain, POST to https://api.resend.com/emails only and no redirects. Contract 1 cannot enforce all these restrictions. Keep disabled until the host verifies them. No value enters the package.

Persist the original no-send decision or intent with the event. Pin the generation, immutable request and idempotency key. Never retry an uncertain result automatically. Stop on expiry, revocation or changed settings. A replacement package needs a fresh reviewed pin.

[Owner guide](use.md)
