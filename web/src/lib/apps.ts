/** The apps a person connects to their account, and the request of an app that wants in (src/http/oauth.ts). */

export interface ConnectedApp {
  id: string;
  nome: string;
  /** Milliseconds since the epoch. */
  desde: number;
  expira: number;
}

/** What the page says about the app that asks, once the server recognized it. */
export interface AppRequest {
  app: string;
  /** The host the person goes back to. */
  destino: string;
}

export type Result<T> = { ok: true; data: T } | { ok: false; erro: string | null; mensagem: string };

/** One request to the API, with failures as a result instead of a thrown error. */
export async function call<T>(path: string, init: RequestInit = {}): Promise<Result<T>> {
  try {
    const res = await fetch(`/api${path}`, { cache: 'no-store', ...init });
    const body = (res.status === 204 ? null : await res.json()) as (T & { erro?: string; mensagem?: string }) | null;
    if (res.ok) return { ok: true, data: body as T };
    return { ok: false, erro: body?.erro ?? null, mensagem: body?.mensagem ?? `O servidor respondeu HTTP ${res.status}.` };
  } catch {
    return { ok: false, erro: null, mensagem: 'O servidor não respondeu. Tente de novo.' };
  }
}

/** `pedido` is the query string the app opened `/oauth/authorize` with. */
export const readAppRequest = (pedido: string) => call<AppRequest>(`/autorizacao?${pedido}`);

/** Answers the app. The result is the address that takes the person back to it. */
export const answerAppRequest = (pedido: string, permitir: boolean) =>
  call<{ destino: string }>('/autorizacao', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pedido, permitir }),
  });

export const listApps = () => call<{ apps: ConnectedApp[] }>('/apps');

export const disconnectApp = (id: string) => call<null>(`/apps/${encodeURIComponent(id)}`, { method: 'DELETE' });
