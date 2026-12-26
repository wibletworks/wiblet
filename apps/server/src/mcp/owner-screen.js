// Served only from the installed origin. Never put credentials into navigation or storage.
const byId = id => document.getElementById(id);
const approve = byId('approve');
let busy = false;
const selected = () => document.querySelector('input[name=grant]:checked')?.value;
document.addEventListener('change', () => {
  if (approve) approve.disabled = busy || !selected();
});

async function submit(action) {
  if (busy) return;
  const login = action === 'login', accept = action === 'approve';
  if (login && !['email','password','authenticator'].every(key => byId(key).reportValidity())) return;
  if (accept && !selected()) return;
  busy = true;
  const alert = document.querySelector('[role=alert]');
  alert.textContent = '';
  try {
    const body = login ? { email: byId('email').value, password: byId('password').value,
      authenticator: byId('authenticator').value } : { accept, oauth_query: location.search.slice(1),
      grantId: accept ? selected() : undefined };
    if (login) byId('password').value = byId('authenticator').value = '';
    const response = await fetch(login ? '/api/auth/sign-in/email' : '/api/auth/oauth2/consent', {
      method: 'POST', mode: 'same-origin', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!response.ok) throw Error();
    if (login) return location.reload();
    const reply = await response.json();
    const expected = new URL(byId('callback').textContent), target = new URL(reply.url);
    const state = new URLSearchParams(location.search).get('state');
    const params = target.searchParams;
    if (reply.redirect !== true || target.username || target.password || target.hash ||
        target.origin !== expected.origin || target.pathname !== expected.pathname ||
        params.get('iss') !== location.origin + '/api/auth' || params.get('state') !== state ||
        (accept ? !params.get('code') : params.get('error') !== 'access_denied')) throw Error();
    const fields = accept ? ['code','state','iss'] : ['error','error_description','state','iss'];
    for (const key of fields) {
      if (params.getAll(key).length > 1 || expected.searchParams.has(key)) throw Error();
      params.delete(key);
    }
    if (params.toString() !== expected.searchParams.toString()) throw Error();
    location.replace(reply.url);
  } catch {
    alert.textContent = login ? 'Sign-in failed. Check your details and try a fresh code.' :
      'The request could not be completed. Start again from your client.';
    busy = false;
    if (approve) approve.disabled = !selected();
  }
}
for (const action of ['login','approve','deny']) byId(action)?.addEventListener('click', () => submit(action));
