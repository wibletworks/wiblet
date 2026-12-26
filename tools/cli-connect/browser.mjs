// Show the approval address. Others on this computer may see it in the opener's command line. It can't give them the
// sign-in, because the code only works with the verifier kept in this process. The guide has what they could do.
import { spawn } from 'node:child_process';

const openers = { darwin: '/usr/bin/open', linux: '/usr/bin/xdg-open' };

function forward(registered, port) {
  return registered.includes('[::1]') ? '[::1]:' + port + ':[::1]:' + port : port + ':127.0.0.1:' + port;
}

export function presenter({ open, registered, say, platform = process.platform, start = spawn }) {
  return (authorization, { port }) => {
    if (new URL(authorization).protocol !== 'https:') throw Error('Unsupported address');
    say((open ? 'Opening your browser. If it doesn’t open, go to:' : 'Open this address in your browser:') + '\n\n' + authorization + '\n');
    if (!open) {
      say('Is the browser on another computer? Run this there first, then open the address:\n\n  ssh -L ' +
        forward(registered, port) + ' <this computer>\n');
      return;
    }
    const child = openers[platform] && start(openers[platform], [authorization], { stdio: 'ignore', detached: true });
    child?.on('error', () => say('Couldn’t open a browser. Use the address above.'));
    child?.unref();
  };
}
