/** Hash routes of the web app. */

/** The Termos de uso and the Política de privacidade (content/legal.ts). */
export type LegalId = 'termos' | 'privacidade';

/** The tabs of the Início page. */
export type HomeTab = 'notas' | 'faltas' | 'aulas';

/**
 * `inicio` is the first page of the docs; `painel` is the student's own page ("Início" in the menu).
 * `entrar` is the login screen; `voltar` is the page to return to afterwards.
 * `autorizar` is where `/oauth/authorize` sends people; `pedido` is its query string.
 */
export type Route =
  | { kind: 'inicio' }
  | { kind: 'painel'; aba: HomeTab }
  | { kind: 'operacao'; id: string }
  | { kind: 'entrar'; voltar: string }
  | { kind: 'documento'; id: LegalId }
  | { kind: 'conectar' }
  | { kind: 'autorizar'; pedido: string };

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return '';
  }
}

export function parseRoute(hash: string): Route {
  const login = /^#\/entrar(?:\?voltar=([^&#]*))?/.exec(hash);
  if (login) {
    const voltar = decode(login[1] ?? '');
    // Only back into this page, and never back to the login screen itself.
    return { kind: 'entrar', voltar: voltar.startsWith('#/') && !voltar.startsWith('#/entrar') ? voltar : '#/' };
  }
  const legal = /^#\/(termos|privacidade)(?:$|[/?#])/.exec(hash);
  if (legal) return { kind: 'documento', id: legal[1] as LegalId };
  if (/^#\/conectar(?:$|[/?#])/.test(hash)) return { kind: 'conectar' };
  const request = /^#\/autorizar(?:\?(.*))?$/.exec(hash);
  if (request) return { kind: 'autorizar', pedido: request[1] ?? '' };
  const home = /^#\/painel(?:\/(faltas|aulas))?(?:$|[/?#])/.exec(hash);
  if (home) return { kind: 'painel', aba: (home[1] as HomeTab | undefined) ?? 'notas' };
  const match = /^#\/operacao\/([^/?#]+)/.exec(hash);
  return match ? { kind: 'operacao', id: decode(match[1]!) } : { kind: 'inicio' };
}

export function routeHref(route: Route): string {
  if (route.kind === 'operacao') return `#/operacao/${encodeURIComponent(route.id)}`;
  if (route.kind === 'entrar') return route.voltar === '#/' ? '#/entrar' : `#/entrar?voltar=${encodeURIComponent(route.voltar)}`;
  if (route.kind === 'painel') return route.aba === 'notas' ? '#/painel' : `#/painel/${route.aba}`;
  if (route.kind === 'documento') return `#/${route.id}`;
  if (route.kind === 'conectar') return '#/conectar';
  if (route.kind === 'autorizar') return `#/autorizar?${route.pedido}`;
  return '#/';
}

/** The login screen, returning to `from` afterwards. */
export const loginHref = (from: Route): string =>
  routeHref({ kind: 'entrar', voltar: from.kind === 'entrar' ? from.voltar : routeHref(from) });
