// The browser's way back: a one-use HTTP listener on this computer's loopback address.
import { createServer } from 'node:http';
import { callbackGuard } from '../cli-release/host.mjs';

const hosts = { localhost: ['127.0.0.1', '::1'], '127.0.0.1': ['127.0.0.1'], '[::1]': ['::1'] };
const limit = 300_000;

function bind(address, port) {
  const server = createServer({ maxHeaderSize: 16_384, requestTimeout: 10_000, headersTimeout: 5_000,
    connectionsCheckingInterval: 1_000 });
  server.maxConnections = 16;
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen({ host: address, port, exclusive: true, ipv6Only: address === '::1' }, () => {
      server.removeListener('error', reject);
      server.on('error', () => {});
      resolve(server);
    });
  });
}

function stop(server) {
  return new Promise(done => { server.close(done); server.closeAllConnections(); });
}

// localhost can mean either family. Hold the same port on both, or another program could wait on the other one.
async function hold(addresses) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const first = await bind(addresses[0], 0);
    const { port } = first.address();
    if (addresses.length === 1) return { port, servers: [first] };
    try {
      return { port, servers: [first, await bind(addresses[1], port)] };
    } catch (error) {
      // This computer has no such address, so nothing else can listen there either.
      if (['EADDRNOTAVAIL', 'EAFNOSUPPORT'].includes(error.code)) return { port, servers: [first] };
      await stop(first);
      if (error.code !== 'EADDRINUSE') throw error;
    }
  }
  throw Error('No free port');
}

const page = text => '<!doctype html><html lang="en"><meta charset="utf-8"><title>Wiblet</title><p>' + text + '</p></html>';

// An error from the issuer carries no code, so the guard ignores it. Accept only this sign-in's own state.
function refusal(authorization, origin, callback, { method, hosts, path }) {
  const target = new URL(callback);
  if (method !== 'GET' || hosts.length !== 1 || hosts[0] !== target.host || !/^\/callback\?[!-~]{1,8192}$/.test(path)) return null;
  const q = new URL(target.origin + path).searchParams;
  return new Set(q.keys()).size === q.size && !q.has('code') && q.get('iss') === origin + '/api/auth' &&
    q.get('state') === new URL(authorization).searchParams.get('state') ? q.get('error') : null;
}

/** present(url, { port }) shows the address to the person. An aborted signal or a refusal gives null, never a code. */
export function reserver({ origin, present, signal, timeout = limit }) {
  return async registered => {
    const addresses = hosts[/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])\/callback$/.exec(registered)?.[1]];
    if (!addresses) throw Error('Unsupported callback');
    const { port, servers } = await hold(addresses);
    const url = registered.replace('/callback', ':' + port + '/callback');
    let closing, used = false;
    const close = () => closing ??= Promise.all(servers.map(stop)).then(() => {});
    return {
      port, url, close,
      async authorize(authorization) {
        if (used || closing) throw Error('Already used');
        used = true;
        const guard = callbackGuard(authorization, origin, url);
        let timer, cancel;
        try {
          return await new Promise((resolve, reject) => {
            let settled = false;
            const answer = (request, response) => {
              const raw = request.rawHeaders;
              const seen = { method: request.method, peer: request.socket.remoteAddress, path: request.url,
                hosts: raw.filter((_, i) => i % 2 === 1 && raw[i - 1].toLowerCase() === 'host') };
              const accepted = settled ? null : guard(seen);
              const no = settled || accepted ? null : refusal(authorization, origin, url, seen);
              const text = accepted ? 'You can close this page and go back to your terminal.'
                : no ? 'Sign-in stopped. You can close this page and go back to your terminal.' : 'This address is only for finishing sign-in.';
              response.writeHead(accepted || no ? 200 : 400, { 'content-type': 'text/html; charset=utf-8',
                'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff',
                'content-security-policy': "default-src 'none'; frame-ancestors 'none'", connection: 'close' });
              if (accepted || no) settled = true;
              // Finish the page before the listener closes, but don't let a stalled browser hold the sign-in.
              const done = () => { if (accepted) resolve(accepted); else if (no === 'access_denied') resolve(null); else if (no) reject(Error('Sign-in refused')); };
              response.once('close', done);
              response.end(page(text));
              request.resume();
            };
            for (const server of servers) server.on('request', answer);
            timer = setTimeout(() => reject(Error('Timed out')), timeout);
            cancel = () => resolve(null);
            if (signal?.aborted) return cancel();
            signal?.addEventListener('abort', cancel, { once: true });
            Promise.resolve(present(authorization, { port })).catch(reject);
          });
        } finally {
          clearTimeout(timer);
          signal?.removeEventListener('abort', cancel);
          await close();
        }
      },
    };
  };
}
