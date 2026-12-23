import { Client, StreamableHTTPClientTransport, auth, type OAuthClientProvider } from '@modelcontextprotocol/client';
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createDemoPortal } from '../scripts/demo-portal.js';
import { createApp } from '../src/http/app.js';
import { CODE_MS, OAuth } from '../src/http/oauth.js';
import { SessionFile } from '../src/http/session-file.js';
import { Sessions } from '../src/http/sessions.js';
import { ORIGIN, PASSWORD, USER, fakeSession } from './support/fake-portal.js';

const HOST = 'https://portal.example.com';
const CLAUDE = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const CLAUDE_BACK = 'https://claude.ai/api/mcp/auth_callback';
const CLAUDE_CODE = 'https://claude.ai/oauth/claude-code-client-metadata';
const VERIFIER = 'v'.repeat(43);
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');

/** The hosted server over the demo portal, and a person logged in to it. */
async function setup() {
  const portal = createDemoPortal();
  const sessions = new Sessions({
    open: (credentials) => fakeSession(portal, credentials),
    file: new SessionFile(join(mkdtempSync(join(tmpdir(), 'portal-2-oauth-')), 'sessions.json')),
  });
  const logs: string[] = [];
  const app = createApp({ sessions, origin: HOST, portalUrl: ORIGIN, log: (line) => logs.push(line) });
  const fetchApp = async (input: string | URL | Request, init?: RequestInit) => app.fetch(new Request(input, init));
  const { token } = await sessions.login({ user: USER, password: PASSWORD });

  const as = (bearer: string | null, init: RequestInit = {}): RequestInit => ({
    ...init,
    headers: { ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...init.headers },
  });
  const answer = (pedido: string, permitir = true, bearer: string | null = token) =>
    fetchApp(`${HOST}/api/autorizacao`, as(bearer, { method: 'POST', body: JSON.stringify({ pedido, permitir }) }));
  /** Allows the request and returns the code the app gets. */
  const codeFor = async (pedido: string) => {
    const { destino } = (await (await answer(pedido)).json()) as { destino: string };
    return new URL(destino).searchParams.get('code')!;
  };
  const exchange = (code: string, changes: Record<string, string> = {}) =>
    fetchApp(`${HOST}/oauth/token`, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: CLAUDE,
        redirect_uri: CLAUDE_BACK,
        code_verifier: VERIFIER,
        ...changes,
      }),
    });
  const connect = async () => {
    const { access_token } = (await (await exchange(await codeFor(query()))).json()) as { access_token: string };
    return access_token;
  };
  return { sessions, logs, token, fetchApp, as, answer, codeFor, exchange, connect };
}

/** The query of `/oauth/authorize`, as Claude sends it. */
const query = (changes: Record<string, string> = {}) =>
  new URLSearchParams({
    response_type: 'code',
    client_id: CLAUDE,
    redirect_uri: CLAUDE_BACK,
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
    state: 'estado',
    resource: `${HOST}/mcp`,
    ...changes,
  }).toString();

describe('the whole flow', () => {
  it("lets the MCP SDK's own client find the login, get a token and call a tool", async () => {
    const { fetchApp, answer } = await setup();
    let verifier = '';
    let tokens: Awaited<ReturnType<OAuthClientProvider['tokens']>>;
    let client: Awaited<ReturnType<OAuthClientProvider['clientInformation']>>;
    let opened: URL | undefined;
    const provider: OAuthClientProvider = {
      clientMetadataUrl: CLAUDE,
      redirectUrl: CLAUDE_BACK,
      clientMetadata: { client_name: 'Claude', redirect_uris: [CLAUDE_BACK], token_endpoint_auth_method: 'none' },
      state: () => 'estado',
      clientInformation: () => client,
      saveClientInformation: (value) => void (client = value),
      tokens: () => tokens,
      saveTokens: (value) => void (tokens = value),
      redirectToAuthorization: (url) => void (opened = url),
      saveCodeVerifier: (value) => void (verifier = value),
      codeVerifier: () => verifier,
    };

    expect(await auth(provider, { serverUrl: `${HOST}/mcp`, fetchFn: fetchApp })).toBe('REDIRECT');
    expect(opened?.href).toContain(`${HOST}/oauth/authorize?`);

    // The browser lands on the page, with the request as it came.
    const page = await fetchApp(opened!);
    expect(page.status).toBe(302);
    expect(page.headers.get('location')).toBe(`/#/autorizar${opened!.search}`);

    const back = new URL(((await (await answer(opened!.search.slice(1))).json()) as { destino: string }).destino);
    expect(back.origin + back.pathname).toBe(CLAUDE_BACK);
    expect(back.searchParams.get('state')).toBe('estado');
    expect(back.searchParams.get('iss')).toBe(HOST);

    const authorizationCode = back.searchParams.get('code')!;
    expect(await auth(provider, { serverUrl: `${HOST}/mcp`, authorizationCode, iss: HOST, fetchFn: fetchApp })).toBe('AUTHORIZED');
    expect(tokens).toMatchObject({ token_type: 'Bearer', expires_in: expect.any(Number) });

    const mcp = new Client({ name: 'teste', version: '0' });
    await mcp.connect(
      new StreamableHTTPClientTransport(new URL(`${HOST}/mcp`), {
        fetch: fetchApp,
        requestInit: { headers: { authorization: `Bearer ${tokens!.access_token}` } },
      }),
    );
    const { tools } = await mcp.listTools();
    expect(tools[0]?._meta).toMatchObject({ securitySchemes: [{ type: 'oauth2', scopes: [] }] });
    expect((await mcp.callTool({ name: 'obterNotas', arguments: {} })).isError).toBeFalsy();
  });
});

describe('finding the login', () => {
  it('points a 401 of /mcp to the metadata, whose addresses match exactly', async () => {
    const { fetchApp } = await setup();
    const res = await fetchApp(`${HOST}/mcp`, { method: 'POST' });
    expect(res.status).toBe(401);
    const address = /^Bearer resource_metadata="([^"]+)"$/.exec(res.headers.get('www-authenticate') ?? '')?.[1];
    expect(address).toBe(`${HOST}/.well-known/oauth-protected-resource/mcp`);

    const resource = await (await fetchApp(address!)).json();
    expect(resource).toMatchObject({ resource: `${HOST}/mcp`, authorization_servers: [HOST] });
    expect(await (await fetchApp(`${HOST}/.well-known/oauth-protected-resource`)).json()).toEqual(resource);
    expect(await (await fetchApp(`${HOST}/.well-known/oauth-authorization-server`)).json()).toMatchObject({
      issuer: HOST,
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    });
  });
});

describe('the request of an app', () => {
  it('names the app and where the person goes back to', async () => {
    const { fetchApp } = await setup();
    const res = await fetchApp(`${HOST}/api/autorizacao?${query()}`);
    expect(await res.json()).toEqual({ app: 'Claude', destino: 'claude.ai' });
  });

  it.each([
    ['an unknown app', { client_id: 'https://evil.example/client.json' }],
    ['a return address of someone else', { redirect_uri: 'https://evil.example/callback' }],
    ['a return address that only starts like the right one', { redirect_uri: `${CLAUDE_BACK}.evil.example` }],
    ['a loopback address for an app that has none', { redirect_uri: 'http://localhost:1/callback' }],
  ])('never sends the person to %s', async (_, changes) => {
    const { fetchApp, answer } = await setup();
    const page = await fetchApp(`${HOST}/oauth/authorize?${query(changes)}`);
    expect(page.headers.get('location')).toMatch(/^\/#\/autorizar\?/);
    expect((await fetchApp(`${HOST}/api/autorizacao?${query(changes)}`)).status).toBe(400);
    expect((await answer(query(changes))).status).toBe(400);
    expect((await answer(query(changes), false)).status).toBe(400);
  });

  it.each([
    ['unsupported_response_type', { response_type: 'token' }],
    ['invalid_request', { code_challenge_method: 'plain' }],
    ['invalid_request', { code_challenge: '' }],
    ['invalid_target', { resource: 'https://other.example/mcp' }],
  ])('reports %s to the app', async (error, changes) => {
    const { fetchApp } = await setup();
    const res = await fetchApp(`${HOST}/oauth/authorize?${query(changes)}`);
    const location = new URL(res.headers.get('location')!);
    expect(location.origin + location.pathname).toBe(CLAUDE_BACK);
    expect(Object.fromEntries(location.searchParams)).toMatchObject({ error, state: 'estado', iss: HOST });
  });

  it('accepts any port of this computer for Claude Code, and nothing that only looks like it', () => {
    const oauth = new OAuth({ origin: HOST });
    const read = (redirect_uri: string) =>
      oauth.readRequest(new URLSearchParams(query({ client_id: CLAUDE_CODE, redirect_uri })));
    expect(read('http://localhost:3118/callback').redirectUri).toBe('http://localhost:3118/callback');
    expect(read('http://127.0.0.1:50000/callback').client.name).toBe('Claude Code');
    for (const uri of ['http://localhost:3118/other', 'http://localhost:1@evil.example/callback', 'https://localhost:1/callback', 'callback']) {
      expect(() => read(uri)).toThrow('endereço de retorno');
    }
  });
});

describe('the answer', () => {
  it('gives a code only to someone logged in, and only from this page', async () => {
    const { answer, fetchApp } = await setup();
    expect((await answer(query(), true, null)).status).toBe(401);
    const elsewhere = await fetchApp(`${HOST}/api/autorizacao`, {
      method: 'POST',
      headers: { origin: 'https://evil.example' },
      body: JSON.stringify({ pedido: query(), permitir: true }),
    });
    expect(elsewhere.status).toBe(403);
  });

  it('tells the app when the person says no', async () => {
    const { answer } = await setup();
    const { destino } = (await (await answer(query(), false)).json()) as { destino: string };
    const params = new URL(destino).searchParams;
    expect(Object.fromEntries(params)).toEqual({ error: 'access_denied', state: 'estado', iss: HOST });
  });
});

describe('the code', () => {
  it('works once', async () => {
    const { codeFor, exchange } = await setup();
    const code = await codeFor(query());
    expect((await exchange(code)).status).toBe(200);
    const again = await exchange(code);
    expect(again.status).toBe(400);
    expect(await again.json()).toMatchObject({ error: 'invalid_grant' });
  });

  it.each([
    ['another verifier', { code_verifier: 'x'.repeat(43) }, 'invalid_grant'],
    ['another app', { client_id: CLAUDE_CODE }, 'invalid_grant'],
    ['another return address', { redirect_uri: 'https://claude.ai/' }, 'invalid_grant'],
    ['an unknown app', { client_id: 'x' }, 'invalid_client'],
    ['another resource', { resource: 'https://other.example/mcp' }, 'invalid_target'],
    ['another grant', { grant_type: 'refresh_token' }, 'unsupported_grant_type'],
  ])('is refused with %s', async (_, changes, error) => {
    const { codeFor, exchange } = await setup();
    const res = await exchange(await codeFor(query()), changes);
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error });
  });

  it('expires', () => {
    const clock = { now: 0 };
    const oauth = new OAuth({ origin: HOST, now: () => clock.now });
    const back = oauth.allow(oauth.readRequest(new URLSearchParams(query())), 'token');
    clock.now = CODE_MS;
    const form = { grant_type: 'authorization_code', client_id: CLAUDE, redirect_uri: CLAUDE_BACK, code_verifier: VERIFIER };
    const code = new URL(back).searchParams.get('code')!;
    expect(() => oauth.redeem(new URLSearchParams({ ...form, code }))).toThrow('expired');
  });

  it('is worth nothing after the person logs out', async () => {
    const { codeFor, exchange, sessions, token } = await setup();
    const code = await codeFor(query());
    sessions.logout(token);
    expect(await (await exchange(code)).json()).toMatchObject({ error: 'invalid_grant' });
  });

  it('never reaches the log', async () => {
    const { fetchApp, codeFor, exchange, logs } = await setup();
    await fetchApp(`${HOST}/oauth/authorize?${query()}`);
    const code = await codeFor(query());
    await exchange(code);
    expect(logs.join('\n')).not.toMatch(new RegExp(`${code}|estado|${CHALLENGE}`));
  });
});

describe('connected apps', () => {
  it('lists the app, keeps it after a logout, and disconnects it', async () => {
    const { connect, fetchApp, as, sessions, token } = await setup();
    const app = await connect();
    sessions.logout(token);
    expect((await fetchApp(`${HOST}/api/periodos`, as(app))).status).toBe(200);

    const later = (await sessions.login({ user: USER, password: PASSWORD })).token;
    const { apps } = (await (await fetchApp(`${HOST}/api/apps`, as(later))).json()) as { apps: { id: string }[] };
    expect(apps).toEqual([{ id: app.split('.')[0], nome: 'Claude', desde: expect.any(Number), expira: expect.any(Number) }]);

    const url = `${HOST}/api/apps/${apps[0]!.id}`;
    expect((await fetchApp(url, as(later, { method: 'DELETE' }))).status).toBe(204);
    expect((await fetchApp(`${HOST}/mcp`, as(app, { method: 'POST' }))).status).toBe(401);
    expect((await fetchApp(url, as(later, { method: 'DELETE' }))).status).toBe(404);
  });

  it("does not let an app connect, list or disconnect apps, so it can't outlive its 30 days", async () => {
    const { connect, fetchApp, as, answer } = await setup();
    const app = await connect();
    expect((await answer(query(), true, app)).status).toBe(401);
    expect((await fetchApp(`${HOST}/api/apps`, as(app))).status).toBe(401);
    expect((await fetchApp(`${HOST}/api/apps/x`, as(app, { method: 'DELETE' }))).status).toBe(401);
  });
});
