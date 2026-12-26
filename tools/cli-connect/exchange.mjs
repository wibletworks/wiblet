// The only way out to the network: one HTTPS origin, checked certificates, no proxy, cookies or redirects.
import { Agent, request as send } from 'node:https';
import { rootCertificates } from 'node:tls';

export function exchanger(origin, { ca, signal, timeout = 30_000, limit = 4 * 1024 * 1024 } = {}) {
  if (new URL(origin).origin !== origin || !origin.startsWith('https://')) throw Error('Unsupported origin');
  // Named here so that NODE_TLS_REJECT_UNAUTHORIZED, NODE_EXTRA_CA_CERTS and proxy settings can't change them.
  const agent = new Agent({ keepAlive: false, rejectUnauthorized: true, minVersion: 'TLSv1.2',
    ca: ca ? [...rootCertificates, ca] : [...rootCertificates] });
  return async request => {
    const url = new URL(request.url);
    if (url.origin !== origin || url.username || url.password || request.headers.has('cookie')) throw Error('Refused address');
    const body = request.body ? Buffer.from(await request.arrayBuffer()) : undefined;
    const headers = { ...Object.fromEntries(request.headers), 'accept-encoding': 'identity' };
    if (body) headers['content-length'] = String(body.length);
    const stop = AbortSignal.any([AbortSignal.timeout(timeout), request.signal, ...signal ? [signal] : []]);
    return new Promise((resolve, reject) => {
      const outgoing = send(url, { agent, method: request.method, headers, signal: stop }, incoming => {
        const parts = [];
        let size = 0;
        incoming.on('error', reject);
        incoming.on('data', part => {
          size += part.length;
          if (size <= limit) return parts.push(part);
          reject(Error('Answer too large'));
          outgoing.destroy();
        });
        incoming.on('end', () => {
          try {
            if (!incoming.complete || incoming.headers['content-encoding']) throw Error('Unreadable answer');
            const kept = new Headers();
            for (const [name, values] of Object.entries(incoming.headersDistinct))
              if (name !== 'set-cookie') for (const value of values) kept.append(name, value);
            const empty = [204, 205, 304].includes(incoming.statusCode);
            resolve(new Response(empty ? null : Buffer.concat(parts), { status: incoming.statusCode, headers: kept }));
          } catch (error) { reject(error); }
        });
      });
      outgoing.on('error', reject);
      outgoing.on('upgrade', (_, socket) => { socket.destroy(); reject(Error('Unreadable answer')); });
      outgoing.on('close', () => reject(Error('No answer'))); // Does nothing once settled
      outgoing.end(body);
    });
  };
}
