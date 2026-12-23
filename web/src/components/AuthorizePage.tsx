import { useEffect, useState } from 'react';
import { answerAppRequest, readAppRequest, type AppRequest, type Result } from '../lib/apps';
import { isLoopback } from '../lib/server';
import { routeHref, type Connection } from '../state';
import { ShieldIcon, SpinnerIcon } from './Icons';
import { LoginLayout } from './LoginLayout';
import { LoginPage } from './LoginPage';

interface AuthorizePageProps {
  title: string;
  version: string;
  connection: Connection;
  /** The query string the app opened `/oauth/authorize` with. */
  pedido: string;
}

/** Where an app sends the person to connect it: the login, when needed, then one question. */
export function AuthorizePage({ title, version, connection, pedido }: AuthorizePageProps) {
  const [request, setRequest] = useState<Result<AppRequest> | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void readAppRequest(pedido).then((result) => {
      if (!cancelled) setRequest(result);
    });
    return () => {
      cancelled = true;
    };
  }, [pedido]);

  async function answer(permitir: boolean) {
    setSending(true);
    setError(null);
    const result = await answerAppRequest(pedido, permitir);
    // The button stays busy while the browser leaves for the app.
    if (result.ok) return location.assign(result.data.destino);
    setSending(false);
    if (result.erro === 'token_invalido') connection.report('token_invalido');
    else setError(result.mensagem);
  }

  if (!request || connection.state === 'verificando') {
    return (
      <main className="screen-message" aria-busy="true">
        <p>Carregando…</p>
      </main>
    );
  }
  if (!request.ok) {
    return (
      <main className="screen-message">
        <h1>Não dá para conectar este app</h1>
        <p>{request.mensagem}</p>
        <p>
          <a href={routeHref({ kind: 'conectar' })}>Ver os apps que funcionam e como conectar</a>
        </p>
      </main>
    );
  }

  const { app, destino } = request.data;
  if (connection.state !== 'conectado') {
    return (
      <LoginPage
        title={title}
        version={version}
        connection={connection}
        voltar={routeHref({ kind: 'autorizar', pedido })}
        app={app}
      />
    );
  }

  return (
    <LoginLayout title={title} version={version} home="#/">
      <header className="login__head">
        <h1>Conectar o {app}?</h1>
        <p>
          O {app} vai poder ler os seus dados do Portal do Aluno: notas, faltas, horários, materiais e dados pessoais.
        </p>
      </header>

      <ul className="consent">
        <li>Ele só lê. Nada muda no portal.</li>
        <li>O que ele ler vai para a empresa que opera o {app}, sob a política de privacidade dela.</li>
        <li>
          Vale por 30 dias. Para encerrar antes, use <strong>Desconectar</strong> na página Conectar.
        </li>
        <li>
          Depois de responder, você volta para <code>{destino}</code>.
        </li>
      </ul>

      {isLoopback(`http://${destino}`) && (
        <p className="notice notice--warn">
          Só permita se foi você quem acabou de pedir isso no {app}, neste computador.
        </p>
      )}
      {error && (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      )}

      <div className="consent__actions">
        <button type="button" className="btn btn--primary login__submit" disabled={sending} onClick={() => void answer(true)}>
          {sending && <SpinnerIcon size={18} />}
          Permitir
        </button>
        <button type="button" className="btn btn--ghost" disabled={sending} onClick={() => void answer(false)}>
          Cancelar
        </button>
      </div>

      <p className="login__terms">
        {connection.nome ? `Você entrou como ${connection.nome}. ` : ''}
        <button type="button" className="link" onClick={connection.logout}>
          Usar outra conta
        </button>
      </p>

      <p className="login__note">
        <ShieldIcon size={18} />
        <span>
          O {app} não recebe a sua senha. Ela fica salva neste servidor por esses 30 dias, criptografada com uma chave que
          só a sessão do {app} tem.
        </span>
      </p>
    </LoginLayout>
  );
}
