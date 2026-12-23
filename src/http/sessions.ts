/**
 * Who is logged in to this server. Each session is opened by a token
 * `<id>.<secret>`, which the web app carries in a cookie and scripts and MCP
 * clients send as a bearer. Sessions live in memory and end after 12 hours
 * without use. Remembered ones ("Lembrar de mim") are also saved for 30 days,
 * with the credentials encrypted by their own token, and come back from the
 * file when the token is used again (docs/HOSTING.md).
 *
 * An app the person connects (Claude, ChatGPT) gets a remembered session of
 * its own. It reads the same data, but only a session opened with the
 * password can connect, list or disconnect apps.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { isPortalError, type Credentials, type PortalSession, type SessionState } from '../core/index.js';
import { seal, unseal, type SavedSession, type SessionFile } from './session-file.js';

export const IDLE_MS = 12 * 60 * 60 * 1000;
export const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;

/** Creates a portal session that logs in with these credentials, and again after the portal expires it. */
export type OpenSession = (credentials: Credentials) => PortalSession;

export interface SessionsOptions {
  open: OpenSession;
  /** Where remembered sessions are saved. Read once, here. */
  file: SessionFile;
  /** For tests. */
  now?: () => number;
}

/** An app connected to the account, as shown to the person. */
export interface ConnectedApp {
  id: string;
  name: string;
  /** When it was connected and when it ends, in milliseconds since the epoch. */
  since: number;
  expires: number;
}

interface LiveSession {
  session: PortalSession;
  /** Null for a session that was handed over already open (`add`). */
  credentials: Credentials | null;
  digest: Buffer;
  lastUsed: number;
}

const digestOf = (secret: Buffer) => createHash('sha256').update(secret).digest();
/** Ties an app's session to a portal user without writing who it is. */
const ownerOf = (id: string, user: string) => createHash('sha256').update(`${id}:${user}`).digest('base64url');
const same = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

function newToken(): { id: string; secret: Buffer; token: string } {
  const id = randomBytes(16).toString('base64url');
  const secret = randomBytes(32);
  return { id, secret, token: `${id}.${secret.toString('base64url')}` };
}

/** The id and secret of a token, or null when it has another shape. */
function parseToken(token: string | null | undefined): { id: string; secret: Buffer } | null {
  const match = /^([\w-]{22})\.([\w-]{43})$/.exec(token ?? '');
  return match ? { id: match[1]!, secret: Buffer.from(match[2]!, 'base64url') } : null;
}

export class Sessions {
  readonly #open: OpenSession;
  readonly #file: SessionFile;
  readonly #now: () => number;
  readonly #live = new Map<string, LiveSession>();
  readonly #saved: Map<string, SavedSession>;

  constructor(options: SessionsOptions) {
    this.#open = options.open;
    this.#file = options.file;
    this.#now = options.now ?? Date.now;
    this.#saved = this.#file.read();
  }

  /**
   * Logs in to the portal and opens a session; with `remember`, also saves it.
   * Nothing changes when the login fails. `expires` is set for remembered
   * sessions only; the others end after 12 hours without use.
   */
  async login(credentials: Credentials, remember = false): Promise<{ token: string; state: SessionState; expires: number | null }> {
    const session = this.#open(credentials);
    let state: SessionState;
    try {
      state = await session.login();
    } catch (error) {
      session.forget();
      throw error;
    }

    const created = newToken();
    const { id, secret, token } = created;
    let expires: number | null = null;
    if (remember) {
      try {
        expires = this.#save(created, credentials);
      } catch (error) {
        session.forget();
        throw error;
      }
    } else {
      this.#sweep(false);
    }
    this.#live.set(id, { session, credentials, digest: digestOf(secret), lastUsed: this.#now() });
    return { token, state, expires };
  }

  /**
   * Opens a remembered session for an app, on behalf of the person whose
   * session `token` opens. Null when it opens none, or an app's. It logs in to
   * the portal on first use.
   */
  connectApp(token: string, name: string): { token: string; expires: number } | null {
    const credentials = this.#person(token);
    if (!credentials) return null;
    const created = newToken();
    const app = { name, owner: ownerOf(created.id, credentials.user), since: this.#now() };
    return { token: created.token, expires: this.#save(created, credentials, app) };
  }

  /** The apps connected to the account of this session, newest first. Null when it is not a person's. */
  apps(token: string | null | undefined): ConnectedApp[] | null {
    const user = this.#person(token)?.user;
    if (user === undefined) return null;
    const now = this.#now();
    const apps: ConnectedApp[] = [];
    for (const [id, { app, expires }] of this.#saved) {
      if (app?.owner === ownerOf(id, user) && expires > now) apps.push({ id, name: app.name, since: app.since, expires });
    }
    return apps.sort((a, b) => b.since - a.since);
  }

  /** Ends the session of an app connected to the account of this session. False when it has no such app. */
  disconnectApp(token: string | null | undefined, id: string): boolean {
    if (!this.apps(token)?.some((app) => app.id === id)) return false;
    this.#end(id);
    return true;
  }

  /** Opens a session, in memory only, for a portal session that already exists. */
  add(session: PortalSession): string {
    const { id, secret, token } = newToken();
    this.#live.set(id, { session, credentials: null, digest: digestOf(secret), lastUsed: this.#now() });
    return token;
  }

  /** Whether this token opens a session. Never contacts the portal. */
  has(token: string | null | undefined): boolean {
    return this.#find(token) !== null;
  }

  /**
   * The portal session this token opens, logged in; null when it opens none
   * (unknown, wrong, expired or ended). When the portal refuses the
   * credentials, the session ends, so they are never sent again; that error
   * and any other from the portal pass through.
   */
  async resolve(token: string | null | undefined): Promise<PortalSession | null> {
    const found = this.#find(token);
    if (!found) return null;
    try {
      await found.session.ensureSession();
    } catch (error) {
      if (isPortalError(error, 'login_falhou')) this.#end(found.id);
      throw error;
    }
    return found.session;
  }

  /** Ends the session this token opens. False when it opens none. */
  logout(token: string | null | undefined): boolean {
    const found = this.#find(token);
    if (!found) return false;
    this.#end(found.id);
    return true;
  }

  /** The session of a valid token, from memory or, when remembered, from the file. Marks it as used. */
  #find(token: string | null | undefined): { id: string; session: PortalSession; credentials: Credentials | null } | null {
    const parsed = parseToken(token);
    if (!parsed) return null;
    const { id, secret } = parsed;
    const digest = digestOf(secret);
    const now = this.#now();

    const saved = this.#saved.get(id);
    if (saved && saved.expires <= now) {
      this.#end(id);
      return null;
    }
    let live = this.#live.get(id);
    if (live && now - live.lastUsed > IDLE_MS) {
      live.session.forget();
      this.#live.delete(id);
      live = undefined;
    }

    if (live) {
      if (!same(live.digest, digest)) return null;
    } else {
      if (!saved || !same(Buffer.from(saved.digest, 'base64url'), digest)) return null;
      const credentials = unseal(id, secret, saved.credentials);
      if (!credentials) return null;
      live = { session: this.#open(credentials), credentials, digest, lastUsed: now };
      this.#live.set(id, live);
    }
    live.lastUsed = now;
    return { id, session: live.session, credentials: live.credentials };
  }

  /** The credentials behind a session a person opened with the password; null for an app's. */
  #person(token: string | null | undefined): Credentials | null {
    const found = this.#find(token);
    return found && !this.#saved.get(found.id)?.app ? found.credentials : null;
  }

  /** Saves a session for 30 days, its credentials encrypted by its token. Returns when it ends. */
  #save({ id, secret }: { id: string; secret: Buffer }, credentials: Credentials, app?: SavedSession['app']): number {
    const expires = this.#now() + REMEMBER_MS;
    const digest = digestOf(secret).toString('base64url');
    this.#saved.set(id, { digest, credentials: seal(id, secret, credentials), expires, ...(app ? { app } : {}) });
    try {
      this.#sweep(true);
    } catch (error) {
      this.#saved.delete(id);
      throw error;
    }
    return expires;
  }

  #end(id: string): void {
    this.#live.get(id)?.session.forget();
    this.#live.delete(id);
    if (this.#saved.delete(id)) this.#file.write(this.#saved);
  }

  /** Lets go of idle sessions and expired saved ones, and saves the file when it changed or `write` asks. */
  #sweep(write: boolean): void {
    const now = this.#now();
    for (const [id, live] of this.#live) {
      if (now - live.lastUsed > IDLE_MS) {
        live.session.forget();
        this.#live.delete(id);
      }
    }
    for (const [id, saved] of this.#saved) {
      if (saved.expires <= now && this.#saved.delete(id)) write = true;
    }
    if (write) this.#file.write(this.#saved);
  }
}
