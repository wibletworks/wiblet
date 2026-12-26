import type {OwnerRuntime} from './owner-host.ts';
import type {Deployment} from './registered-client.ts';
type Option=Parameters<OwnerRuntime['render']>[1][number];
const escape = (s: string) => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  .replaceAll('"','&quot;').replaceAll("'",'&#39;');

function grant(option: Option) {
  const duration = option.expires === 'never' ? 'Never expires' : 'Expires ' + new Date(option.expires).toISOString();
  return `<p><label><input type="radio" name="grant" required value="${escape(option.id)}">
    <bdi>${escape(option.label)}</bdi> · ${option.preset === 'Full Owner' ? 'Test-only owner access' : 'Scoped Test access'} · ${duration} · <code>${escape(option.id)}</code></label></p>`;
}

export function consentPage(target:Deployment):OwnerRuntime['render']{
  const {installation,workspace,site,stage}=target;
  return async(page,choices)=>{
      const start = `<!doctype html><html lang="en"><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1"><title>Connect to Wiblet</title>
        <script type="module" src="/mcp/consent.js"></script><main>
        <h1>Connect to Wiblet</h1><p id="destination">${[installation,workspace,site,stage].map(escape).join(' / ')}</p>
        <p role="alert"></p><noscript>Turn on JavaScript to continue.</noscript>`;
      if (page.page === 'login') return start + `<h2>Sign in</h2>
        <p><label>Email <input id="email" type="email" autocomplete="username" required></label></p>
        <p><label>Password <input id="password" type="password" autocomplete="current-password" required></label></p>
        <p><label>Authenticator code <input id="authenticator" inputmode="numeric" autocomplete="one-time-code" required></label></p>
        <button id="login">Sign in</button></main></html>`;
      return start + `<h2>Review access</h2><dl>
        <dt>Signed in as</dt><dd id="account">${escape(page.creatorId)}</dd>
        <dt>Client ID</dt><dd id="client">${escape(page.clientId)}</dd>
        <dt>Return address</dt><dd id="callback">${escape(page.redirectUri)}</dd>
        ${page.loopback?'<dt>Local client</dt><dd>Continue only if you started this client on this device.</dd>':''}
        <dt>Management server</dt><dd id="resource">${escape(page.resource)}</dd>
        <dt>Requested scopes</dt><dd id="scopes">${page.scopes.map(escape).join(' ')}</dd></dl>
        <p>Access applies only to Test, including future Test tools. Production is excluded.
        The client can only use tools allowed by your current permissions, this grant and the requested scopes. This does not change the grant or its expiry. Access tokens expire.${page.scopes.includes('offline_access')
          ? ' The client can renew access while the grant remains active.' : ''}</p>
        ${choices?.length ? `<fieldset><legend>Choose one existing grant</legend>${choices.map(grant).join('')}</fieldset>
        <button id="approve" disabled>Allow access</button>` : '<p>No eligible Test grant is available for this client.</p>'}
        <button id="deny">Cancel</button></main></html>`;
  };
}
