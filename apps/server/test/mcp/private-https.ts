// Standalone review fixture. Never imported by the app or the automated test entrypoint.
import { createServer, request } from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { exerciseClient, type Exchange } from './oauth-client.ts';

function disposableCertificate() {
  const dir = mkdtempSync(join(tmpdir(), 'wiblet-mcp-'));
  const key = join(dir, 'localhost.key');
  const cert = join(dir, 'localhost.pem');
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
      '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', key, '-out', cert],
    { cwd: dir, env: { PATH: process.env.PATH, HOME: dir }, stdio: 'ignore', timeout: 10000 });
    return { key: readFileSync(key), cert: readFileSync(cert) };
  } finally {
    for (const path of [key, cert]) {
      try { unlinkSync(path); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
    }
    rmdirSync(dir);
  }
}

async function run() {
  console.log('fixture certificate');
  const tls = disposableCertificate();
  const guard = crypto.randomUUID();
  const host = '127.0.0.1';
  let origin = '';
  let active: Exchange | undefined;
  const server = createServer(tls, async (req, res) => {
    try {
      if (!active || req.headers['x-fixture'] !== guard || 'https://' + req.headers.host !== origin ||
          !req.url?.startsWith('/') || req.url.startsWith('//')) {
        res.writeHead(404).end();
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (key !== 'x-fixture' && typeof value === 'string') headers.set(key, value);
      }
      const response = await active(new Request(origin + req.url, { method: req.method!, headers,
        ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) }));
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch { res.destroy(); }
  });
  console.log('fixture loopback');
  server.listen(0, host);
  try {
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string' || address.address !== host) throw new Error('Expected loopback');
    origin = 'https://' + host + ':' + address.port;
    const send: Exchange = async input => {
      if (new URL(input.url).origin !== origin) throw new Error('Unexpected origin');
      const body = Buffer.from(await input.arrayBuffer());
      return new Promise((resolve, reject) => {
        const outbound = request(input.url, { method: input.method, ca: tls.cert, agent: false,
          rejectUnauthorized: true, headers: { ...Object.fromEntries(input.headers), 'x-fixture': guard } }, async response => {
          try {
            const chunks: Buffer[] = [];
            for await (const chunk of response) chunks.push(chunk);
            const headers = new Headers();
            for (const [key, value] of Object.entries(response.headers)) {
              if (value) headers.set(key, Array.isArray(value) ? value[0]! : value);
            }
            resolve(new Response(chunks.length ? Buffer.concat(chunks) : null, { status: response.statusCode!, headers }));
          } catch (e) { reject(e); }
        });
        outbound.on('error', reject);
        outbound.setTimeout(5000, () => outbound.destroy(new Error('Loopback timeout')));
        outbound.end(body);
      });
    };
    for (const mode of ['existing', 'document', 'dynamic'] as const) {
      // Both fields come only from fixed test literals. Never include errors, URLs or request data.
      await exerciseClient(origin, local => { active = local; return send; }, mode,
        stage => console.log(`fixture ${mode} ${stage}`));
      active = undefined;
    }
  } finally {
    active = undefined;
    server.close();
    server.closeAllConnections();
  }
}

if (import.meta.main) {
  if (process.argv.length !== 3 || process.argv[2] !== '--private-loopback') {
    console.error('Review and allocate a private loopback run first.');
    process.exitCode = 2;
  } else {
    try {
      await run();
      console.log('Synthetic HTTPS client checks passed.');
    } catch {
      console.error('Synthetic HTTPS client checks failed at the last reported stage.');
      process.exitCode = 1;
    }
  }
}
