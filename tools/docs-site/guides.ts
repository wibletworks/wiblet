import { globSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Which guide is for whom, and where it sits. The words stay in the guides: nothing here is copied from them.

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export type Reader = 'home' | 'use' | 'build' | 'agents' | 'maintain';
export type Guide = {
  /** From the repository root, with forward slashes. */
  file: string;
  reader: Reader;
  slug: string;
  /** In the side menu. Without one, the guide's own title. */
  label?: string;
  /** It says what is intended, not what Wiblet does. */
  plan?: boolean;
  /** A public offline contract, example or check, not an available runtime feature. */
  preview?: boolean;
};

// In reading order.
const PLACED: Guide[] = [
  { file: 'docs/README.md', reader: 'home', slug: '/' },

  { file: 'docs/user-guide.md', reader: 'use', slug: '/use/', label: 'Everyday tasks' },
  { file: 'docs/user-messages.md', reader: 'use', slug: '/use/messages/', label: 'What a message means' },
  { file: 'docs/authenticator.md', reader: 'use', slug: '/use/authenticator/', label: 'Signing in with an authenticator' },
  { file: 'docs/setup.md', reader: 'use', slug: '/use/setup/', label: 'Set up Wiblet' },
  { file: 'plugins/forms/guides/use.md', reader: 'use', slug: '/use/forms/', label: 'Forms (offline preview)', preview: true },
  { file: 'docs/plugins/resend.md', reader: 'use', slug: '/use/resend/', label: 'Resend notices (offline preview)', preview: true },
  { file: 'docs/plugins/offline-store.md', reader: 'use', slug: '/use/plugins/offline-store/', label: 'Inspect and keep a plugin off (offline preview)', preview: true },

  { file: 'starter/blank/docs/README.md', reader: 'build', slug: '/build/', label: 'Build a site' },
  { file: 'starter/blank/docs/1-start.md', reader: 'build', slug: '/build/start/' },
  { file: 'starter/blank/docs/2-pages.md', reader: 'build', slug: '/build/write-pages/' },
  { file: 'starter/blank/docs/3-fields.md', reader: 'build', slug: '/build/fields/' },
  { file: 'starter/blank/docs/4-collections.md', reader: 'build', slug: '/build/collections/' },
  { file: 'starter/blank/docs/5-errors.md', reader: 'build', slug: '/build/errors/' },
  { file: 'starter/blank/docs/6-into-wiblet.md', reader: 'build', slug: '/build/into-wiblet/' },
  { file: 'docs/react-pages.md', reader: 'build', slug: '/build/starter/', label: 'From the fuller example' },
  { file: 'docs/site-project.md', reader: 'build', slug: '/build/project/', label: 'An empty project' },
  { file: 'projects/gallery/README.md', reader: 'build', slug: '/build/plain/', label: 'A site without React' },
  { file: 'docs/editable-pages.md', reader: 'build', slug: '/build/pages/', label: 'Its editable pages' },
  { file: 'docs/change-a-site.md', reader: 'build', slug: '/build/change/', label: 'Change a site in use' },
  { file: 'docs/import.md', reader: 'build', slug: '/build/content/', label: 'Bring in content' },
  { file: 'apps/server/README.md', reader: 'build', slug: '/build/server/', label: 'Local server and HTTP' },
  { file: 'apps/admin/README.md', reader: 'build', slug: '/build/admin/', label: 'Admin' },
  { file: 'apps/admin/releases.md', reader: 'build', slug: '/build/admin/releases/', label: 'Release screens' },
  { file: 'apps/admin/ui-guide.md', reader: 'build', slug: '/build/admin/design/', label: 'How the admin looks' },
  { file: 'apps/admin/plugin-parts.md', reader: 'build', slug: '/build/admin/plugins/', label: 'Screens for plugins' },
  { file: 'internal/publishing/README.md', reader: 'build', slug: '/build/publishing/', label: 'Reviewed publishing' },
  { file: 'apps/site/README.md', reader: 'build', slug: '/build/test-site/', label: 'Test site' },
  { file: 'apps/bridge/README.md', reader: 'build', slug: '/build/bridge/', label: 'The Bridge’s live side' },
  { file: 'apps/intake/README.md', reader: 'build', slug: '/build/receipts/', label: 'Receipts' },
  { file: 'internal/persistence/README.md', reader: 'build', slug: '/build/storage/', label: 'Storage' },
  { file: 'docs/reference/commands.md', reader: 'build', slug: '/build/commands/', label: 'Every command' },
  { file: 'docs/reference/project-files.md', reader: 'build', slug: '/build/files/', label: 'What a site’s files take' },
  { file: 'docs/reference/limits.md', reader: 'build', slug: '/build/limits/', label: 'Limits' },
  { file: 'docs/plugins/declarations.md', reader: 'build', slug: '/build/plugins/declarations/', label: 'Plugin declarations (offline preview)', preview: true },
  { file: 'docs/plugins/operations.md', reader: 'build', slug: '/build/plugins/operations/', label: 'Plugin operations (offline preview)', preview: true },
  { file: 'docs/plugins/admin-pages.md', reader: 'build', slug: '/build/plugins/admin-pages/', label: 'Plugin admin pages (offline preview)', preview: true },
  { file: 'plugins/forms/guides/build.md', reader: 'build', slug: '/build/forms/', label: 'Build with Forms (offline preview)', preview: true },
  { file: 'docs/plugins/forms-dashboard.md', reader: 'build', slug: '/build/forms/dashboard/', label: 'Project enquiry dashboard (offline preview)', preview: true },
  { file: 'internal/publishing/form.md', reader: 'build', slug: '/build/forms/declaration/', label: 'Declare a form (offline preview)', preview: true },
  { file: 'internal/publishing/build.md', reader: 'build', slug: '/build/plugins/build-contract/', label: 'Build contract (offline preview)', preview: true },
  { file: 'docs/plugins/provider-registry.md', reader: 'build', slug: '/build/plugins/provider-registry/', label: 'Provider registry (offline preview)', preview: true },
  { file: 'docs/plugins/resend-api.md', reader: 'build', slug: '/build/plugins/resend-api/', label: 'Resend provider (offline preview)', preview: true },

  { file: 'docs/agents.md', reader: 'agents', slug: '/agents/coding/', label: 'With a coding agent' },
  { file: 'apps/server/src/mcp/README.md', reader: 'agents', slug: '/agents/', label: 'Connect it with MCP' },

  { file: 'README.md', reader: 'maintain', slug: '/maintain/', label: 'The repository' },
  { file: 'CONTRIBUTING.md', reader: 'maintain', slug: '/maintain/contributing/' },
  { file: 'AGENTS.md', reader: 'maintain', slug: '/maintain/agents/', label: 'Rules for coding agents' },
  { file: 'docs/plugins/email-admission.md', reader: 'maintain', slug: '/maintain/plugins/email-admission/', label: 'Notification admission (offline preview)', preview: true },
];

// Any other folder in projects/ is a site of someone's own.
const FOLDERS = ['*.md', '{docs,apps,internal,packages,tools}/**/*.md', 'projects/{gallery,quarry-steps}/**/*.md', 'starter/blank/docs/*.md'];
// Only these two built-in package guides. The installed-plugin tree is not part of the documentation site.
const BUILT_IN = ['plugins/forms/guides/use.md', 'plugins/forms/guides/build.md'];
const builtIn = (root: string, file: string): boolean => {
  // Don’t follow a replacement package, folder or guide through a symbolic link.
  const parts = file.split('/');
  for (let n = 1; n <= parts.length; n++) {
    try {
      const info = lstatSync(join(root, ...parts.slice(0, n)));
      if (n === parts.length ? !info.isFile() : !info.isDirectory()) return false;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }
  return true;
};
// It only points at AGENTS.md and CONTRIBUTING.md.
const LEFT_OUT = ['CLAUDE.md'];
const PLANS = /^docs\/(architecture|decisions|plugins)\/|^docs\/(architecture|specification|roadmap)\.md$/;

/** Every guide in the checkout. One that isn't placed above still appears, under Maintain. */
export function guides(root = ROOT): Guide[] {
  const found = [...globSync(FOLDERS, { cwd: root, exclude: name => /(^|[\\/])(node_modules|dist|\.[^\\/]+)$/.test(String(name)) }), ...BUILT_IN.filter(file => builtIn(root, file))]
    .map(file => file.replaceAll('\\', '/')).filter(file => !LEFT_OUT.includes(file)).sort();
  const placed = PLACED.filter(guide => found.includes(guide.file));
  const rest = found.filter(file => !placed.some(guide => guide.file === file)).map((file): Guide => ({
    file, reader: 'maintain', slug: `/maintain/${file.replace(/^docs\//, '').replace(/(^|\/)README\.md$/, '$1').replace(/\.md$/, '/')}`,
  }));
  return [...placed, ...rest].map(guide => !guide.preview && PLANS.test(guide.file) ? { ...guide, plan: true } : guide);
}
