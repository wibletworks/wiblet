import { useEffect, useRef, useState } from 'react';

type Review = { authority: 'test-owner'; installation: string; workspace: 'main'; site: string;
  stage: 'test'; clientId: string; resource: string; callback: string; generation: number; release: string };
const path = '/api/agents/test-connection';
const headers = { 'X-Wiblet-Review': 'test-owner', 'Content-Type': 'application/json' };
const denied = 'Sign in again with your authenticator and check that you still own the site and have approved this Test client.';
const unknown = 'The result is uncertain. Check Agents before trying again.';

// Separate from the token form. This component is only for the private Test host.
export function TestOwnerEnrolment({ onCreated }: { onCreated: () => void }) {
  const [review,setReview] = useState<Review>();
  const [term,setTerm] = useState('');
  const [message,setMessage] = useState('');
  const [end,setEnd] = useState('');
  const busy = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const r = await fetch(path,{ headers, signal: controller.signal, redirect: 'error' });
        if (!r.ok) throw Error();
        const v = await r.json();
        if (v?.authority !== 'test-owner' || v.stage !== 'test' || v.workspace !== 'main' ||
            new URL(v.resource).protocol !== 'https:' || v.resource !== new URL(v.resource).origin + '/mcp' ||
            !Number.isSafeInteger(v.generation) || v.generation < 1 || !/^[a-f0-9]{64}$/.test(v.release) ||
            ![v.installation,v.site,v.clientId,v.callback].every(s => typeof s === 'string' && s.length)) throw Error();
        if (!controller.signal.aborted) setReview(v);
      } catch { if (!controller.signal.aborted) setMessage(denied); }
    })();
    return () => controller.abort();
  },[]);
  async function create() {
    if (!review || !term || busy.current) return;
    busy.current = true;
    setMessage('Creating the connection…');
    try {
      const response = await fetch(path,{ method: 'POST', headers, redirect: 'error', body: JSON.stringify({
        review, confirm: true, hours: term === 'never' ? term : Number(term), operationId: crypto.randomUUID(),
      }) });
      if ([401,403,422].includes(response.status)) return setMessage(denied);
      if (response.status !== 201) throw Error();
      const result = await response.json();
      if (result.resource !== review.resource || typeof result.grant !== 'string' || !result.grant ||
          (term === 'never' ? result.expiresAt !== 'never' : !Number.isFinite(Date.parse(result.expiresAt)))) throw Error();
      setEnd(result.expiresAt);
      onCreated();
      setMessage('');
    } catch { setMessage(unknown); }
  }
  return <section aria-label="Test client access">
    <h2>Connect an approved client to Test</h2>
    {review && <>
      <p>{review.clientId} · {review.site} · Test · {review.workspace}</p>
      <p>Installation <bdi>{review.installation}</bdi>. Release {review.generation}. MCP address <bdi>{review.resource}</bdi>. Sign-in returns to <bdi>{review.callback}</bdi>.</p>
      <p>This client acts with your owner authority through the tools available in Test, including future Test tools.
        It cannot use Production. Revoking access or losing ownership ends the grant permanently.</p>
      {end ? <>
        <p>{end === 'never' ? 'Never expires' : 'Ends ' + end}. To connect, enter <code>{review.resource}</code> in {review.clientId},
          sign in and select the grant. No token needs copying.</p>
        <p>If the 30-day refresh window lapses, sign in again to reconnect to the same live grant.</p>
      </> : <>
        <label>How long should access last? <select disabled={busy.current} value={term} onChange={e => setTerm(e.target.value)}>
          <option value="">Choose a lifetime</option><option value="1">One hour</option>
          <option value="24">One day</option><option value="720">30 days</option><option value="never">Never expires</option>
        </select></label>
        <button type="button" disabled={!term || busy.current} onClick={create}>Approve owner access in Test</button>
      </>}
    </>}
    <p role="status">{message || (!review ? 'Checking owner access…' : '')}</p>
  </section>;
}
