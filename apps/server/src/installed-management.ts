import { serve, type ServerSettings } from './serve.ts';

type Listener = Pick<ServerSettings, 'contained' | 'port' | 'listen' | 'publicPort'>;
type Installation = Omit<ServerSettings, keyof Listener | 'site' | 'testForms' | 'seo'>;
type TrustedTest = {signal:AbortSignal;testForms:NonNullable<ServerSettings['testForms']>;seo?:NonNullable<ServerSettings['seo']>};

// Only a supervisor using existing private installation state needs an ephemeral port.
// Drop the published port too, so the management origin follows the actual listener.
export function privateListener(settings: Listener, value?: string): Listener {
  if (!settings.contained || value === undefined) return settings;
  if (value !== '1') throw Error('Expected WIBLET_PRIVATE_LOOPBACK=1');
  const { publicPort: _port, ...local } = settings;
  return { ...local, port: 0, listen: '127.0.0.1' };
}

// Decide how to listen before the CLI opens installation state. Bind no plugin
// from a stored package, a settings object or an incoming request.
export function prepareInstalled(settings: Listener, loopback?: string) {
  const { contained, port, listen, publicPort } = privateListener(settings, loopback);
  if (listen !== undefined && listen !== '127.0.0.1' &&
      !(contained && listen === '0.0.0.0' && publicPort && Number.isInteger(publicPort) && publicPort > 0 && publicPort <= 65535))
    throw Error('Expected local management or a published container port');
  const listener: Listener = { port };
  if (contained !== undefined) listener.contained = contained;
  if (listen !== undefined) listener.listen = listen;
  if (publicPort !== undefined) listener.publicPort = publicPort;
  return function startInstalled(installation: Installation, test?:TrustedTest) {
    if ('adminPassword' in installation.database || 'site' in installation ||
        'testForms' in installation || 'seo' in installation || 'manual' in installation || 'forms' in installation ||
        'listen' in installation || 'port' in installation || 'publicPort' in installation || 'contained' in installation)
      throw Error('Expected installed management settings');
    if (test && (test.signal.aborted || !installation.installationId ||
        test.testForms.scope.installation!==installation.installationId || test.testForms.scope.stage!=='test' ||
        port!==0 || publicPort!==undefined || listen!=='127.0.0.1'))
      throw Error('Expected supervised private Test management');
    return serve({ ...installation, ...listener, ...(test?{testForms:test.testForms}:{}),
      ...(test?.seo?{seo:test.seo}:{}) });
  };
}
