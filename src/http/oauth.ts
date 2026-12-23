/**
 * OAuth for the apps that connect to /mcp with a login page instead of a
 * header: Claude, Claude Code and ChatGPT (docs/HOSTING.md). This file knows
 * the protocol: who the clients are, what a valid request is, and the
 * one-time codes. The token a code turns into is an ordinary session token,
 * which only `Sessions` creates.
 *
 * Authorization code with PKCE (S256) only, for public clients. No refresh
 * tokens: when the session ends, /mcp answers 401 and the app shows the login
 * again.
 */
import { createHash, randomBytes } from 'node:crypto';

/** Long enough to paste the address by hand when Claude Code runs on another machine. */
export const CODE_MS = 5 * 60 * 1000;

export interface OAuthClient {
  name: string;
  redirectUris: readonly string[];
}

/**
 * The apps this server lets in, by `client_id`: the address of the metadata
 * document each publishes about itself (Client ID Metadata Documents). The
 * documents are copied here instead of fetched: the list is short, the server
 * never requests an address a stranger sent, and an unknown app can't ask a
 * student for access. To add one, copy `client_name` and `redirect_uris`
 * from its document.
 */
export const CLIENTS: ReadonlyMap<string, OAuthClient> = new Map([
  // claude.ai, the desktop and mobile apps.
  [
    'https://claude.ai/oauth/mcp-oauth-client-metadata',
    { name: 'Claude', redirectUris: ['https://claude.ai/api/mcp/auth_callback'] },
  ],
  [
    'https://claude.ai/oauth/claude-code-client-metadata',
    { name: 'Claude Code', redirectUris: ['http://localhost/callback', 'http://127.0.0.1/callback'] },
  ],
  [
    'https://chatgpt.com/oauth/client.json',
    { name: 'ChatGPT', redirectUris: ['https://chatgpt.com/connector_platform_oauth_redirect'] },
  ],
]);

export type OAuthErrorCode =
  | 'invalid_request'
  | 'invalid_client'
  | 'invalid_grant'
  | 'invalid_target'
  | 'unsupported_grant_type'
  | 'unsupported_response_type';

/** A refused OAuth request. `redirect` is where to report it, when the request came from a known app. */
export class OAuthError extends Error {
  override readonly name = 'OAuthError';
  readonly code: OAuthErrorCode;
  readonly redirect: string | undefined;

  constructor(code: OAuthErrorCode, message: string, redirect?: string) {
    super(message);
    this.code = code;
    this.redirect = redirect;
  }
}

/** A valid request to connect an app, waiting for the person's answer. */
export interface AuthorizationRequest {
  clientId: string;
  client: OAuthClient;
  redirectUri: string;
  challenge: string;
  state: string | null;
}

interface PendingCode {
  /** The session of the person who allowed the app. */
  token: string;
  clientId: string;
  redirectUri: string;
  challenge: string;
  expires: number;
}

/** An app on the person's computer listens on a port it picks each time, so the port is not compared (RFC 8252, 7.3). */
function withoutLoopbackPort(uri: string): string {
  if (!URL.canParse(uri)) return uri;
  const url = new URL(uri);
  if (url.protocol !== 'http:' || (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1')) return uri;
  url.port = '';
  return url.href;
}

const sha256 = (text: string) => createHash('sha256').update(text).digest('base64url');

export interface OAuthOptions {
  /** This server's address, with no trailing slash. It names the authorization server (`issuer`). */
  origin: string;
  /** For tests. */
  now?: () => number;
}

export class OAuth {
  readonly #issuer: string;
  /** The MCP endpoint, the only thing the tokens are for. */
  readonly #resource: string;
  readonly #now: () => number;
  /** By the hash of the code. */
  readonly #codes = new Map<string, PendingCode>();

  constructor(options: OAuthOptions) {
    this.#issuer = options.origin;
    this.#resource = `${options.origin}/mcp`;
    this.#now = options.now ?? Date.now;
  }

  /** What `/mcp` sends with a 401, so the app finds the login (RFC 9728). */
  get wwwAuthenticate(): string {
    return `Bearer resource_metadata="${this.#issuer}/.well-known/oauth-protected-resource/mcp"`;
  }

  /** RFC 9728: which server gives out tokens for `/mcp`. */
  get resourceMetadata() {
    return {
      resource: this.#resource,
      authorization_servers: [this.#issuer],
      bearer_methods_supported: ['header'],
      resource_name: 'Portal 2',
    };
  }

  /** RFC 8414: how to get one. */
  get serverMetadata() {
    return {
      issuer: this.#issuer,
      authorization_endpoint: `${this.#issuer}/oauth/authorize`,
      token_endpoint: `${this.#issuer}/oauth/token`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    };
  }

  /**
   * Reads the query of `/oauth/authorize`. An unknown app or return address
   * is never redirected to; any other problem is reported to the app.
   */
  readRequest(params: URLSearchParams): AuthorizationRequest {
    const clientId = params.get('client_id') ?? '';
    const client = CLIENTS.get(clientId);
    if (!client) throw new OAuthError('invalid_client', 'Este servidor não conhece o app que pediu acesso.');
    const redirectUri = params.get('redirect_uri') ?? '';
    if (!client.redirectUris.includes(withoutLoopbackPort(redirectUri))) {
      throw new OAuthError('invalid_request', `O endereço de retorno não é do ${client.name}.`);
    }

    const state = params.get('state');
    const refuse = (code: OAuthErrorCode, message: string) =>
      new OAuthError(code, message, this.#answer(redirectUri, state, { error: code, error_description: message }));
    if (params.get('response_type') !== 'code') throw refuse('unsupported_response_type', 'response_type must be code');
    const challenge = params.get('code_challenge') ?? '';
    if (params.get('code_challenge_method') !== 'S256' || !/^[\w-]{43}$/.test(challenge)) {
      throw refuse('invalid_request', 'PKCE with S256 is required');
    }
    if (!this.#isResource(params)) throw refuse('invalid_target', `resource must be ${this.#resource}`);
    return { clientId, client, redirectUri, challenge, state };
  }

  /** The person said yes: the address that takes a one-time code back to the app. */
  allow(request: AuthorizationRequest, token: string): string {
    const now = this.#now();
    for (const [key, pending] of this.#codes) if (pending.expires <= now) this.#codes.delete(key);

    const code = randomBytes(32).toString('base64url');
    const { clientId, redirectUri, challenge } = request;
    this.#codes.set(sha256(code), { token, clientId, redirectUri, challenge, expires: now + CODE_MS });
    return this.#answer(redirectUri, request.state, { code });
  }

  /** The person said no: the address that tells the app. */
  deny(request: AuthorizationRequest): string {
    return this.#answer(request.redirectUri, request.state, { error: 'access_denied' });
  }

  /**
   * Checks the form an app posts to `/oauth/token` and uses up its code.
   * Returns who allowed it, and the app's name.
   */
  redeem(form: URLSearchParams): { token: string; app: string } {
    if (form.get('grant_type') !== 'authorization_code') {
      throw new OAuthError('unsupported_grant_type', 'grant_type must be authorization_code');
    }
    const clientId = form.get('client_id') ?? '';
    const client = CLIENTS.get(clientId);
    if (!client) throw new OAuthError('invalid_client', 'unknown client_id');
    if (!this.#isResource(form)) throw new OAuthError('invalid_target', `resource must be ${this.#resource}`);

    const key = sha256(form.get('code') ?? '');
    const pending = this.#codes.get(key);
    // One try per code, right or wrong.
    this.#codes.delete(key);
    if (
      !pending ||
      pending.expires <= this.#now() ||
      pending.clientId !== clientId ||
      pending.redirectUri !== form.get('redirect_uri') ||
      pending.challenge !== sha256(form.get('code_verifier') ?? '')
    ) {
      throw new OAuthError('invalid_grant', 'the code is wrong, expired or already used');
    }
    return { token: pending.token, app: client.name };
  }

  /** Whether the request is for this server's `/mcp`, or doesn't say (RFC 8707). */
  #isResource(params: URLSearchParams): boolean {
    return (params.get('resource') ?? this.#resource) === this.#resource;
  }

  /** The app's return address with the answer. `iss` tells it which server answered (RFC 9207). */
  #answer(redirectUri: string, state: string | null, answer: Record<string, string>): string {
    const url = new URL(redirectUri);
    for (const [name, value] of Object.entries(answer)) url.searchParams.set(name, value);
    if (state !== null) url.searchParams.set('state', state);
    url.searchParams.set('iss', this.#issuer);
    return url.href;
  }
}
