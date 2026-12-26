import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {execFileSync} from 'node:child_process';
import { uptime } from 'node:os';

// How long ago something was, for a computer that may sleep, start again or have its clock put back. In doubt it is too long ago.

export interface Instant { /** By the clock on the wall. */ wall: number; /** Since the computer started, also while it slept. */ up: number; /** Which start that was, where the system says. */ boot: string }
const boot = (() => {
  try {
    const value=process.platform==='darwin'
      ? execFileSync('/usr/sbin/sysctl',['-n','kern.bootsessionuuid'],{
          encoding:'utf8',env:{},timeout:1500,maxBuffer:128,stdio:['ignore','pipe','ignore']})
      : readFileSync('/proc/sys/kernel/random/boot_id','utf8');
    const id=value.trim().toLowerCase();
    return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) ? id : '';
  } catch { return ''; }
})();
export const instant = (): Instant => ({ wall: Date.now(), up: Math.round(uptime() * 1000), boot });
export type Clock = typeof instant;

/** In milliseconds. The longer of the two clocks counts. `Infinity` after another start, or if the clock was put back since. */
export function ageOf(then: Instant, now: Instant): number {
  const wall = now.wall - then.wall, up = now.up - then.up;
  // `up` has whole hundredths of a second on some systems.
  return now.boot !== then.boot || up < -20 || wall < 0 ? Infinity : Math.max(wall, up, 0);
}

/**
 * Moments that this process gives out and takes back once each. The admin puts one into what it asks, so its own clock never counts.
 * They end with the process, so nothing that was asked of an earlier one can be repeated.
 */
export function moments(clock: Clock = instant, last = 60_000) {
  const key = randomBytes(32), used = new Map<string, number>();
  const mac = (text: string) => createHmac('sha256', key).update(text).digest();
  return {
    give(): string { const text = Buffer.from(JSON.stringify(clock())).toString('base64url'); return `${text}.${mac(text).toString('base64url')}`; },
    /** When it was given out, or null if that is too long ago or it isn't from here. `once` may be used one time as long as the moment lasts. */
    take(moment: string, once: string): Instant | null {
      const [text = '', seal = ''] = moment.split('.'), given = Buffer.from(seal, 'base64url'), wants = mac(text), now = clock();
      if (given.length !== wants.length || !timingSafeEqual(given, wants)) return null;
      const then = JSON.parse(Buffer.from(text, 'base64url').toString()) as Instant;
      if (ageOf(then, now) > last || used.has(once)) return null;
      // No moment that could carry it still counts after this long.
      for (const [old, up] of used) if (now.up - up > last * 2) used.delete(old);
      used.set(once, now.up);
      return then;
    },
  };
}
