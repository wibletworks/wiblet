import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Pool } from 'pg';
import { getAuthTables } from 'better-auth/db';
import { identitySetupOptions } from '../../src/identity.ts';

test('Setup selects the provider schema only for a configured HTTPS installation', async () => {
  // A Pool is lazy. No migration or connection runs in this test.
  const pool = new Pool({ host: 'unused.invalid' });
  try {
    const secret = crypto.randomUUID();
    const before = getAuthTables(await identitySetupOptions(pool, secret));
    assert.ok(before.user && before.session && !before.oauthClient);
    await assert.rejects(identitySetupOptions(pool, secret, 'http://management.example'));
    const options = await identitySetupOptions(pool, secret, 'https://management.example');
    assert.ok(options.database === pool && options.emailAndPassword?.disableSignUp);
    const after = getAuthTables(options);
    for (const name of Object.keys(before)) assert.ok(after[name]);
    assert.ok(after.oauthResource && after.oauthClientResource && after.oauthClient);
    for (const name of ['oauthConsent', 'oauthAccessToken', 'oauthRefreshToken']) {
      for (const field of ['clientId', 'userId', 'referenceId', 'resources', 'scopes'])
        assert.ok(after[name]?.fields[field]);
    }
    assert.equal(pool.totalCount, 0);
  } finally { await pool.end(); }
});
