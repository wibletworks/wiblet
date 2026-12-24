import { createContext } from 'react';
import type { Body, Field, Json } from '../contracts.ts';

/** What a field’s control gets. `typed` is text that isn’t the stored value yet, and `hold` keeps it, or drops it with null. */
export interface ControlProps {
  field: Field; value: Json | undefined; locked: boolean; typed: string | undefined;
  common: { 'aria-labelledby': string; 'aria-describedby'?: string | undefined; onKeyDown(e: React.KeyboardEvent): void };
  set(value: Json): void; hold(text: string | null): void; /** What was typed has become this value. It asks first if someone else replaced the one it began from. */ finish(value: Json, begun?: Json): void;
  /** Why what was typed can’t be used, for the sign beside the field, or null. */
  onWrong(why: string | null): void;
}
/** What the host knows of the whole site, for the fields that need it. */
export interface FieldTools {
  /** A control of the host’s own for a field, by its ID. */
  controls: { [fieldId: string]: React.ComponentType<ControlProps> };
  /** Where a menu can lead, in groups. */
  targets: { label: string; of: { value: string; label: string }[] }[];
  /** The rest of the site couldn’t be read yet, so nothing is known of what isn’t in `targets`. */
  unread?: boolean;
  /** Something worth knowing about a value that is saved all the same, for the sign beside the field. */
  warn(fieldId: string, body: Body): string | null;
  /** Someone emptied an address, which takes the page off the site. Without it the address is simply emptied. */
  onEmpty?: ((fieldId: string) => void) | undefined;
}
export const FieldToolsContext = createContext<FieldTools>({ controls: {}, targets: [], warn: () => null });
