# One server, local or hosted: design

How `portal-2 serve` grows from a local API into something that can also be hosted, for people who don't want to install anything, without becoming two programs. The MCP server's own design is in [MCP.md](MCP.md).

Hosting is an alternative, never a replacement. The local server and `npx portal-2 mcp` stay the option where the password never leaves your computer.

One instance runs at [portal2.arthuradriano.com](https://portal2.arthuradriano.com), open to any SENAI student, since 2026-11-19.

## Intentions

- **One server, one behavior.** Local and hosted run the same code, the same routes and the same login. What differs is configuration, never a code path.
- **One login.** Your portal user and password, on one page. No extra accounts, passwords or codes to create.
- **Clean, simple, robust.** Few moving parts, no dependency where a few lines will do, every rule in one place.
- **Easy to run.** Locally, one command. Hosted, `docker compose up -d` behind a Cloudflare Tunnel (see [Running it](#running-it)).

## Routes

| Path | What |
|---|---|
| `/` | The web app: today the API docs with "testar"; later, pages for notas, faltas and the rest. Hash routes (`#/…`). |
| `/api/sessao` | `POST` log in · `GET` who is logged in · `DELETE` log out |
| `/api/<operation>` | The operations, as `/api/notas`, `/api/disciplinas/{idTurmaDisc}/aulas`… |
| `/api/openapi.json` | The OpenAPI document. Its server URL ends in `/api`; the operation paths don't. |
| `/mcp` | MCP over HTTP (Streamable HTTP, stateless) |
| `/oauth/authorize`, `/oauth/token`, `/.well-known/oauth-*` | The login for apps ([step 3](#3-oauth-for-claude-and-chatgpt-done)) |
| `/api/autorizacao`, `/api/apps` | What the web app uses to answer an app, and to list and disconnect them |
| `/health` | Liveness, for Docker and monitors |
| `/docs`, `/docs/` | Redirect to `/`, for old links |

The operations keep their paths (`/notas`). The `/api` prefix lives in one place: where the routes are mounted, and the OpenAPI server URL. The web app can then own `/` and everything outside `/api`.

## Sessions

There is one kind of session, created by logging in with the portal user and password at `POST /api/sessao`, or by allowing an app to connect ([step 3](#3-oauth-for-claude-and-chatgpt-done)).

### The token

```
<id>.<secret>      id: 16 random bytes · secret: 32 random bytes · both base64url
```

The same token travels two ways:

- **Cookie**, for the web app. `portal2_sessao`: `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` when the server's address is `https`. The page never stores the token itself.
- **`Authorization: Bearer`**, for scripts and MCP clients. "Copiar token" on the page gives it.

Every route that needs a login accepts either. The server keeps only a SHA-256 digest of the secret, compared in constant time.

### Lifetimes

| | In memory | Saved | Cookie |
|---|---|---|---|
| Without "Lembrar de mim" | until 12 hours without use, or a restart | never | ends with the browser |
| With "Lembrar de mim" | 12 hours without use, then reloaded from the file | 30 days from the login | 30 days |

A new login does not end the others: the web app, Claude Code and a script can each have their own. `DELETE /api/sessao` ends the session that sends it.

### "Lembrar de mim": saved with the password encrypted

A remembered session is saved to `sessions.json` in the data folder (`PORTAL2_DATA_DIR`, default `~/.portal-2`), so it survives restarts. The portal has no tokens of its own that outlive its session, so logging in again needs the password; the file keeps it encrypted:

- The key is derived from the token's secret (HKDF-SHA256, with the id as salt), and the user and password are encrypted together with AES-256-GCM, the id as additional data.
- The server keeps no key. The file holds ids, digests, dates and ciphertext; without the users' tokens it opens nothing. A connected app's record also has the app's name and a SHA-256 of its id and the portal user, to list each person's apps. Someone with the file could test a given user against it, but never get a password.
- When a remembered session is used after a restart, or after 12 hours idle, the server decrypts the credentials with the token that came with the request, logs in again, and keeps the session in memory.
- The folder is created only when someone ticks "Lembrar de mim", with mode `0700`; the file is written atomically, with mode `0600`. Windows ignores these modes: there, the folder's permissions decide who reads the file, and the default folder is inside your user profile, which other users can't read. Expired sessions are dropped whenever it is written.

What this can't protect: while the server runs, its memory holds the sessions it is using.

### A refused password ends the session

If the portal refuses the saved password (it was changed), the session is deleted and the next request gets `token_invalido`: log in again. The server never sends a refused password a second time, so it can't lock the account. This is the same rule as the MCP server on stdio.

## Protections, the same everywhere

- **Host check:** the server answers only for its own address (`127.0.0.1:<port>` and `localhost:<port>` locally). This blocks DNS rebinding.
- **Origin check:** a request that changes something (any method but `GET` and `HEAD`) and comes with an `Origin` must come from this server. Browsers always send `Origin` on those, so other sites can't log you in or out, or call `/mcp` with your cookie. Clients that aren't browsers send none and pass.
- **No CORS headers:** other sites can't read responses.
- **CSP on the web app:** scripts, styles and requests only to this server, no inline code.
- **Files from the portal** are always `attachment`, with a CSP that blocks everything.
- **HSTS** when the address is `https`, so browsers that came once never try plain `http` again.
- **Logs:** method, path, status and time. No query strings, bodies, tokens or IP addresses.

## MCP over HTTP

`/mcp` serves the same tools as `portal-2 mcp`, through the SDK's stateless HTTP handler, built on the same `createMcpServer({ session })`. The route checks the token first (`401 token_invalido` without one), then each request's server resolves the session from it.

Clients that accept a header connect with the token of a session, usually a remembered one, so it lasts 30 days:

```sh
claude mcp add --transport http portal-2 http://127.0.0.1:4321/mcp --header "Authorization: Bearer <token>"
```

Claude, Claude Code and ChatGPT don't need the header: they log in through OAuth, [step 3](#3-oauth-for-claude-and-chatgpt-done).

## Steps

### 1. One server (done)

`/api`, the web app at `/`, sessions with the cookie and the bearer, "Lembrar de mim" with encrypted saving, and `/mcp`. Works locally right away; it is also phase 2 of [MCP.md](MCP.md).

### 2. Docker (done)

- Configuration by environment: `PUBLIC_URL` (the address people use; drives the Host and Origin checks, the cookie's `Secure` flag, the OpenAPI server URL and the OAuth addresses), `HOST`, `PORT`, `PORTAL2_DATA_DIR`. Unset, they give the local server: `http://127.0.0.1:4321`.
- A `Dockerfile` (build stage, then `node:24-slim` with production dependencies, non-root, `HEALTHCHECK /health`) and a `compose.yaml` with the app and `cloudflared`. The data folder is a volume; no port is published. `/health` answers any `Host`, because the health check calls `127.0.0.1`.
- The Termos de uso and Política de privacidade as pages of the web app (`#/termos`, `#/privacidade`), linked from the login: "Ao entrar, você aceita os Termos". The start page says "este servidor" instead of "seu computador" when `PUBLIC_URL` isn't a loopback address.
- Cloudflare: a rate limit on the logins, and no bot challenge on `/mcp`, `/oauth/*` and `/.well-known/*`, which AI clients can't solve. These are dashboard settings; see "Running it" below.

### 3. OAuth, for Claude and ChatGPT (done)

Claude, Claude Code and ChatGPT connect with only the address of `/mcp`. The protocol is in `src/http/oauth.ts`; the token at the end is an ordinary session token.

1. `/mcp` answers `401` with a `WWW-Authenticate` header that leads to `/.well-known/oauth-protected-resource/mcp`, and from there to `/.well-known/oauth-authorization-server`.
2. The app opens `/oauth/authorize` in the browser. The server checks the request and sends the person to `#/autorizar`: the login, when needed, then "Conectar o Claude?".
3. "Permitir" posts the answer to `/api/autorizacao`, which checks the request again and returns the app's address with a code that works once, for 5 minutes. Nothing is stored before that.
4. The app trades the code at `/oauth/token`, with PKCE (S256), for the token of a new remembered session.

What it decides:

- **A fixed list of apps** (`CLIENTS`). Each app is identified by the address of its Client ID Metadata Document, and its name and return addresses are copied from there. The server never fetches an address a stranger sent, stores no registrations, and an unknown app can't ask a student for access. If an app changes its return address, the list needs a release. Other apps use a token in a header.
- **A session per app.** It lasts 30 days and doesn't end when the person logs out of the web app. The Conectar page lists the connected apps and disconnects them (`GET /api/apps`, `DELETE /api/apps/{id}`).
- **An app's session can't connect, list or disconnect apps.** Otherwise it could renew itself forever.
- **No refresh tokens.** When the session ends, `/mcp` answers `401` and the app shows the login again.
- **No scopes.** Every tool only reads, and all of them read the same person's data.

### 4. Hardening

Done: limits on refused logins, in memory (`src/http/login-limit.ts`). Five per portal user and 30 per address in 15 minutes; then `429 muitas_tentativas`. The address comes from Cloudflare's `CF-Connecting-IP`. Behind another proxy only the limit per user applies, and that proxy should remove the header if clients send it.

Someone who keeps typing wrong passwords for a user can hold up that user's new logins for up to 15 minutes. Open sessions and connected apps keep working.

If it's ever needed: Turnstile on the login, and a global cap on concurrent requests to the portal.

## Running it

On a server with Docker, behind a [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/), so the server opens no port to the internet.

1. **Create the tunnel.** In the Cloudflare dashboard: Zero Trust > Networks > Tunnels > Create a tunnel > Cloudflared. Copy the token from the Docker install command.
2. **Point a hostname at the app.** In the tunnel's Public Hostnames, add `portal.example.com` with service `HTTP` and URL `app:4321` (the compose service name). Leave the Host header as is: the app checks it against `PUBLIC_URL`.

   With the CLI instead: `cloudflared tunnel create portal2`, `cloudflared tunnel route dns portal2 portal.example.com`, and `cloudflared tunnel token portal2` for the token. Such a tunnel has no hostnames of its own; `compose.yaml` already sends everything to the app (`TUNNEL_URL`).
3. **Configure and start.** The server needs only `compose.yaml` and `.env`; a clone of the repository works too. Next to `compose.yaml`:

   ```sh
   cp .env.example .env   # PUBLIC_URL=https://portal.example.com and TUNNEL_TOKEN=…
   docker compose up -d
   docker compose logs -f app
   ```

   This runs the newest release's image, `ghcr.io/arthuradrianomm/portal-2:latest`. `cloudflared` starts once the app is healthy. Open `PUBLIC_URL`: the start page should say "Este servidor".

4. **Protect the login.** Turn on SSL/TLS > Edge Certificates > Always Use HTTPS (the app sends HSTS, which only works after a first https visit). Then, in Security > WAF:
   - A rate-limiting rule for `POST /api/sessao`, per IP. The free plan only counts over 10 seconds, so it stops bursts; the server's own limit ([step 4](#4-hardening)) covers slow guessing.
   - If Bot Fight Mode or a challenge rule is on, skip it for `/mcp`, `/oauth/` and `/.well-known/`.

5. **Update on its own.** Each release pushes a new image ([RELEASING.md](RELEASING.md)); a systemd timer on the server pulls it every 5 minutes and restarts the app when it changed. GitHub never connects to the server, and holds none of its secrets. If `compose.yaml` isn't in `/opt/portal2`, change `WorkingDirectory` in the service first.

   ```sh
   sudo cp deploy/portal2-update.* /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now portal2-update.timer
   journalctl -u portal2-update -f    # what each check did
   ```

**Updating:** cut a release; within 5 minutes of the workflow finishing, the server runs it. Sessions without "Lembrar de mim" end, as on any restart; remembered ones are in the `data` volume and survive. To update right away: `sudo systemctl start portal2-update`.

**Rolling back:** set `PORTAL2_TAG=0.2.0` (the version to go back to) in `.env` and run `docker compose up -d`. The timer then keeps that version. Remove the line to follow releases again.

**Changing `compose.yaml`:** the timer updates the image only. After a change to `compose.yaml` itself, `git pull` (or copy the file) and `docker compose up -d`.

**Trying a change before releasing it:** in a clone, `docker compose up -d --build` builds the checkout instead of pulling. The next check of the timer puts the release back.

**Backups:** the `data` volume holds only `sessions.json`. Losing it logs everyone out, nothing more, so it doesn't need a backup.

**Without Docker:** `PUBLIC_URL=https://portal.example.com HOST=0.0.0.0 npx portal-2 serve` is the same server. Put any reverse proxy in front that keeps the `Host` header.

## Why this design

- **One kind of session.** The cookie, the bearer and OAuth all carry the same token. There is one place to check it, end it and expire it.
- **Encrypted by the token, not by a server key.** No master key to create, store, back up or rotate, and a copy of the file is useless on its own. Nothing for users to create either: the key travels inside the cookie or token they already have.
- **A JSON file, not a database.** A handful of small records, written atomically. No dependency, nothing to migrate.
- **Paths stay where they are.** The `/api` prefix is one mount point, so no operation file changed and the MCP tools are unaffected.

Rejected:

- **Separate code for hosting:** two servers drift apart, and every fix would have to be made twice.
- **A server key for the saved passwords:** one more secret to manage, and the file plus that key would open every account.
- **SQLite or Redis:** more than a few records need.
- **Refresh tokens and rotation (for now):** a second kind of token, for little gain while sessions last 30 days.
