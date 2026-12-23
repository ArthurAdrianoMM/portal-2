/**
 * Slows down password guessing: only so many refused logins per portal user
 * and per address in 15 minutes. Counts live in memory and are never logged.
 * Open sessions are not affected.
 */
import { LocalError } from '../api/errors.js';
import { isPortalError } from '../core/index.js';
import { ERROR_DESCRIPTIONS } from './errors.js';

export const WINDOW_MS = 15 * 60 * 1000;
export const MAX_PER_USER = 5;
/** Higher, because a whole school can share one address. */
export const MAX_PER_ADDRESS = 30;

export class LoginLimit {
  readonly #refused = new Map<string, { count: number; until: number }>();
  readonly #now: () => number;

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  /**
   * Runs a login, unless this user or address had too many refused. An
   * attempt counts from its start, so many at once can't slip through, and
   * stops counting unless the portal refuses the password. Getting in clears
   * the user's count.
   */
  async run<T>(user: string, address: string | undefined, login: () => Promise<T>): Promise<T> {
    const now = this.#now();
    for (const [key, entry] of this.#refused) if (entry.until <= now) this.#refused.delete(key);

    const limits: [key: string, max: number][] = [[`user:${user.toLowerCase()}`, MAX_PER_USER]];
    if (address !== undefined) limits.push([`address:${address}`, MAX_PER_ADDRESS]);
    if (limits.some(([key, max]) => (this.#refused.get(key)?.count ?? 0) >= max)) {
      throw new LocalError('muitas_tentativas', ERROR_DESCRIPTIONS.muitas_tentativas);
    }

    const entries = limits.map(([key]) => {
      const entry = this.#refused.get(key) ?? { count: 0, until: now + WINDOW_MS };
      entry.count += 1;
      this.#refused.set(key, entry);
      return entry;
    });
    try {
      const result = await login();
      for (const entry of entries) entry.count -= 1;
      this.#refused.delete(limits[0]![0]);
      return result;
    } catch (error) {
      if (!isPortalError(error, 'login_falhou')) for (const entry of entries) entry.count -= 1;
      throw error;
    }
  }
}
