import '../src/ui/admin.css';
import '../connected/connected.css';
import { mountAttentionQueue } from '../connected/attention-queue.tsx';

/** For attention.check.ts only: the slot a Workbench would give, without its menu or sign-in form. */
const close = mountAttentionQueue(document.getElementById('slot')!, 'one-session');
addEventListener('signing-out', close);
