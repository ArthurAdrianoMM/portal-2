import { useCallback, useEffect, useState } from 'react';
import { disconnectApp, listApps, type ConnectedApp } from '../lib/apps';
import { isLoopback, mcpUrl } from '../lib/server';
import type { DocModel } from '../lib/spec';
import { loginHref, type Connection } from '../state';
import { CopyButton } from './CopyButton';

const dateFormat = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long' });
const day = (time: number) => dateFormat.format(time);

function Command({ text }: { text: string }) {
  return (
    <div className="actions">
      <code className="code-chip">{text}</code>
      <CopyButton text={text} small />
    </div>
  );
}

/** The apps that can read this account now, each with a way to end it. */
function ConnectedApps() {
  const [apps, setApps] = useState<ConnectedApp[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await listApps();
    if (result.ok) setApps(result.data.apps);
    else setError(result.mensagem);
  }, []);
  useEffect(() => void load(), [load]);

  async function disconnect(id: string) {
    setError(null);
    const result = await disconnectApp(id);
    if (!result.ok) setError(result.mensagem);
    await load();
  }

  return (
    <section aria-labelledby="conectados">
      <h2 id="conectados">Apps conectados</h2>
      {error && (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      )}
      {apps?.length === 0 && <p className="muted">Nenhum ainda. Quando você conectar um, ele aparece aqui.</p>}
      {apps && apps.length > 0 && (
        <ul className="card apps">
          {apps.map((app) => (
            <li key={app.id}>
              <span>
                <strong>{app.nome}</strong>
                <span className="muted">
                  Conectado em {day(app.desde)}, vale até {day(app.expira)}
                </span>
              </span>
              <button
                type="button"
                className="btn btn--ghost btn--small"
                aria-label={`Desconectar ${app.nome}, conectado em ${day(app.desde)}`}
                onClick={() => void disconnect(app.id)}
              >
                Desconectar
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** How to connect each assistant to this server, and which ones are connected. */
export function ConnectPage({ model, connection }: { model: DocModel; connection: Connection }) {
  const url = mcpUrl(model.serverUrl);
  const hosted = !isLoopback(model.serverUrl);

  return (
    <div className="start">
      <section className="hero">
        <p className="overline overline--gold">Assistentes de IA</p>
        <h1>Pergunte ao Claude ou ao ChatGPT sobre as suas notas.</h1>
        <p>
          Cole este endereço no assistente, entre com a sua conta do portal e clique em <strong>Permitir</strong>. Ele só
          lê, e você desconecta quando quiser.
        </p>
        <Command text={url} />
      </section>

      <section aria-labelledby="como">
        <h2 id="como">Como conectar</h2>
        <div className="steps">
          {hosted && (
            <>
              <div className="card step">
                <h3>Claude</h3>
                <ol>
                  <li>
                    No computador, abra{' '}
                    <a href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer">
                      claude.ai/customize/connectors
                    </a>{' '}
                    e adicione um conector personalizado.
                  </li>
                  <li>Cole o endereço acima e clique em Adicionar.</li>
                  <li>Clique em Conectar, entre e permita.</li>
                </ol>
                <p>Depois, funciona também no app do celular e no do computador, com a mesma conta do Claude.</p>
              </div>
              <div className="card step">
                <h3>ChatGPT</h3>
                <ol>
                  <li>
                    No computador, abra{' '}
                    <a href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer">
                      chatgpt.com/plugins
                    </a>
                    , clique em + e em “Add custom MCP server”.
                  </li>
                  <li>Cole o endereço acima e escolha OAuth.</li>
                  <li>Entre e permita.</li>
                </ol>
                <p>Se a opção não aparece, o seu plano ou a sua organização ainda não a libera.</p>
              </div>
            </>
          )}
          <div className="card step">
            <h3>Claude Code</h3>
            <p>Rode o comando no terminal. Depois, no Claude Code, abra /mcp, escolha portal-2 e entre.</p>
            <Command text={`claude mcp add --transport http portal-2 ${url}`} />
          </div>
          <div className="card step">
            <h3>Outros</h3>
            <p>
              Cursor, VS Code e outros que aceitam um cabeçalho usam <code>Authorization: Bearer</code> com o token da sua
              sessão. Entre com “Lembrar de mim” para ele durar 30 dias.
            </p>
            {connection.token && (
              <div className="actions">
                <CopyButton text={connection.token} label="Copiar token" small />
              </div>
            )}
          </div>
        </div>
        {!hosted && (
          <p className="muted">
            O Claude na web e o ChatGPT se conectam pela internet, então não alcançam um servidor que roda no seu
            computador. Para eles, use a versão hospedada.
          </p>
        )}
      </section>

      {connection.state === 'conectado' ? (
        <ConnectedApps key={connection.token} />
      ) : (
        connection.state !== 'verificando' &&
        connection.state !== 'somente_leitura' && (
          <section aria-labelledby="conectados">
            <h2 id="conectados">Apps conectados</h2>
            <p className="muted">
              <a href={loginHref({ kind: 'conectar' })}>Entre</a> para ver e desconectar os seus.
            </p>
          </section>
        )
      )}
    </div>
  );
}
