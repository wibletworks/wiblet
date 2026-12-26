// For a separately approved disposable supervisor only. No launch or sockets at import.
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { browserRoot, compileBrowserPolicy } from '../test/release-test-browser-network.ts';
import { verifyBrowser } from '../test/release-test-browser.ts';
import { runOwnerPage } from '../browser/mcp-owner.ts';
import { privateCli } from 'wiblet-dev-rehearsal/oauth.mjs';
import * as sdk from '@modelcontextprotocol/client';

const callback = 'https://agent.example/synthetic-callback';
const profile = '(version 1)(allow default)(deny network*)';
const sandbox = '/usr/bin/sandbox-exec';
const check = ok => { if (!ok) throw Error('Private browser handoff refused'); };
const get = ['/api/auth/oauth2/authorize', '/mcp/login', '/mcp/consent', '/mcp/consent.js', '/api/auth/get-session'];
const post = ['/api/auth/sign-in/email', '/api/auth/oauth2/consent'];

function local(origin) {
  check(typeof origin === 'string' && /^https:\/\/127\.0\.0\.1:[1-9][0-9]{3,4}$/.test(origin) &&
    new URL(origin).origin === origin && Number(new URL(origin).port) >= 1024);
}

// Browser has NO network grant. The supervisor owns one private, certificate-pinned
// HTTPS transport. It must never follow redirects, look up a proxy or open another origin.
export function boundary(origin, request, recheck) {
  local(origin);
  return async (url, method, body, grant, accept) => {
    recheck();
    const parsed = new URL(url);
    check(parsed.origin === origin && !parsed.username && !parsed.password && !parsed.hash &&
      parsed.href === url && url.length <= 16384);
    const path = parsed.pathname;
    const headers = {};
    if (method === 'GET') check(get.includes(path) && !body);
    else {
      check(method === 'POST' && post.includes(path) && !parsed.search &&
        typeof body === 'string' && body.length <= 32768);
      const data = JSON.parse(body);
      if (path === post[1]) check(data.accept === accept && data.grantId === (accept ? grant : undefined));
      else check(typeof data.email === 'string' && data.email.endsWith('@example.invalid'));
      Object.assign(headers, { origin, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' });
    }
    const response = await request(new Request(url, { method, headers, body: body || undefined,
      redirect: 'manual', credentials: 'omit' }));
    check(!response.redirected && (!response.url || response.url === url));
    const location = response.headers.get('location');
    if (location) {
      const next = new URL(location, origin);
      check(next.origin === origin && !next.username && !next.password && !next.hash && get.includes(next.pathname));
    }
    recheck();
    return response;
  };
}

export function preflight() {
  verifyBrowser();
  compileBrowserPolicy(); // Verifies the shared system binary pin.
  execFileSync(sandbox, ['-p', profile, '/usr/bin/true'], { stdio: 'pipe', timeout: 5000, env: { PATH: '/bin' } });
}

// Called once by the allocation owner. The supervisor retains and clears the
// synthetic browser session, independently of the cookie-free SDK channel.
export async function supervisedDoctor(allocation) {
  const { origin, scratch, expected, accept, browserRequest, sdkRequest, recheck } = allocation;
  const relay = boundary(origin, browserRequest, recheck);
  check(typeof accept === 'boolean' && expected.client === 'registered' &&
    /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(expected.grant) &&
    expected.email.endsWith('@example.invalid'));
  check(/^\/private\/tmp\/wiblet-cli-[a-zA-Z0-9]{6}\/browser$/.test(scratch) &&
    scratch === process.env.TMPDIR + '/browser' && realpathSync(scratch) === scratch);
  const folder = lstatSync(scratch);
  check(folder.isDirectory() && folder.uid === process.getuid() && (folder.mode & 0o7777) === 0o700);
  recheck();
  preflight();
  const wrapper = scratch + '/confined-browser';
  const text = '#!/bin/sh\nexec ' + sandbox + " -p '" + profile + "' '" + browserRoot + '/shell/chrome-headless-shell\' "$@"\n';
  writeFileSync(wrapper, text, { flag: 'wx', mode: 0o500 });
  const original = lstatSync(wrapper);
  const verify = () => {
    recheck();
    const file = lstatSync(wrapper);
    check(realpathSync(wrapper) === wrapper && file.isFile() && file.ino === original.ino &&
      file.dev === original.dev && file.nlink === 1 && file.uid === process.getuid() &&
      (file.mode & 0o7777) === 0o500 && readFileSync(wrapper, 'utf8') === text);
    verifyBrowser();
  };
  const { chromium } = await import(pathToFileURL(browserRoot + '/playwright-core/index.mjs').href);
  const browser = async url => {
    verify();
    const authorization = new URL(url);
    check(authorization.origin === origin && authorization.searchParams.get('scope') === 'mcp');
    const instance = await chromium.launch({ headless: true, chromiumSandbox: true, executablePath: wrapper,
      timeout: 10000, env: { HOME: scratch, TMPDIR: scratch, PATH: '/usr/bin:/bin', LC_ALL: 'C' },
      args: ['--disable-background-networking', '--disable-component-update', '--no-proxy-server'] });
    try {
      check(instance.version() === '153.0.8010.12');
      const context = await instance.newContext({ acceptDownloads: false, permissions: [], serviceWorkers: 'block' });
      context.setDefaultTimeout(5000);
      let returned, blocked = false;
      await context.routeWebSocket('**/*', async socket => { blocked = true; await socket.close(); });
      const page = await context.newPage();
      const isolated = {
        close: () => context.close(),
        route: (pattern, handler) => context.route(pattern, route => handler({
          request: () => route.request(), abort: () => route.abort(),
          fulfill: args => route.fulfill(args),
          async continue() {
            const r = route.request();
            const response = await relay(r.url(), r.method(), r.postData(), expected.grant, accept);
            const headers = Object.fromEntries(response.headers);
            for (const key of ['set-cookie','content-encoding','transfer-encoding','content-length']) delete headers[key];
            await route.fulfill({ status: response.status, headers, body: Buffer.from(await response.arrayBuffer()) });
          },
        })),
      };
      const ok = await runOwnerPage(page, { context: isolated, origin, authorization,
        expectedState: authorization.searchParams.get('state'), accept, progress() {},
        async finishAuth(params) { returned = callback + '?' + params; },
      }, expected);
      check(ok && !blocked && Boolean(returned) === accept);
      return returned ?? null;
    } finally { await instance.close(); verify(); }
  };
  return privateCli(['doctor', '--target', 'test', '--json'], { kind: 'agent', callback, clientId: 'registered',
    origin, sdk, browser, exchange: req => { recheck(); return sdkRequest(req); } });
}
