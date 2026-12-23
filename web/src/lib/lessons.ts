/** Days, weeks and lessons as the Início page shows them. Days are `AAAA-MM-DD` text. Tested in test/home.test.ts. */

const pad = (n: number) => String(n).padStart(2, '0');
export const toDay = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Noon, so no time zone or daylight saving change moves the day. */
export const fromDay = (day: string): Date => new Date(`${day}T12:00:00`);
export const today = (): string => toDay(new Date());

export function addDays(day: string, days: number): string {
  const d = fromDay(day);
  d.setDate(d.getDate() + days);
  return toDay(d);
}

/** The first day of the month `months` after the one of `day`. */
export function addMonths(day: string, months: number): string {
  const d = fromDay(day);
  return toDay(new Date(d.getFullYear(), d.getMonth() + months, 1, 12));
}

/** Sunday to Saturday. */
export function weekOf(day: string): string[] {
  const sunday = addDays(day, -fromDay(day).getDay());
  return Array.from({ length: 7 }, (_, i) => addDays(sunday, i));
}

/** Six weeks from the Sunday on or before the 1st: every month takes the same space. */
export function monthGrid(day: string): string[] {
  const sunday = weekOf(addMonths(day, 0))[0]!;
  return Array.from({ length: 42 }, (_, i) => addDays(sunday, i));
}

export const sameMonth = (a: string, b: string): boolean => a.slice(0, 7) === b.slice(0, 7);
export const lastOfMonth = (day: string): string => addDays(addMonths(day, 1), -1);

const monthName = new Intl.DateTimeFormat('pt-BR', { month: 'long' });
const weekdayName = new Intl.DateTimeFormat('pt-BR', { weekday: 'long' });
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** `segunda`, `sábado`: without the "-feira". */
export const weekday = (day: string): string => weekdayName.format(fromDay(day)).replace('-feira', '');
export const dayNumber = (day: string): number => Number(day.slice(8));
export const longDay = (day: string): string => `${dayNumber(day)} de ${monthName.format(fromDay(day))}`;
export const monthTitle = (day: string): string => `${capital(monthName.format(fromDay(day)))} de ${day.slice(0, 4)}`;

/** `8 a 14 de novembro`, or `29 de novembro a 5 de dezembro`. */
export function weekTitle(day: string): string {
  const week = weekOf(day);
  const [first, last] = [week[0]!, week[6]!];
  return `${sameMonth(first, last) ? dayNumber(first) : longDay(first)} a ${longDay(last)}`;
}

// ── Lessons ─────────────────────────────────────────────────────────

/** The fields of an item of `/aulas` this page uses. */
export interface Lesson {
  idPlanoAula: number;
  idTurmaDisc: number;
  disciplina: string;
  data: string;
  inicio: string;
  fim: string;
  conteudoPrevisto: string | null;
  conteudoEfetivo: string | null;
  licaoDeCasa: string | null;
  local: { predio: string | null; bloco: string | null; sala: string | null };
  urlAulaOnline: string | null;
}

/** Lessons in a row of one class, shown as one. */
export interface Block {
  id: number;
  idTurmaDisc: number;
  nome: string;
  data: string;
  inicio: string;
  fim: string;
  sala: string | null;
  conteudo: string[];
  licao: string[];
  url: string | null;
}

/** A break this long, in minutes, still belongs to the same block. */
const MAX_BREAK = 20;
const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** `LAB3 - Laboratório 3` → `Laboratório 3`. */
const placeName = (place: string | null) => place?.replace(/^\S+\s+-\s+/, '').trim() || null;

const add = (list: string[], text: string | null) => {
  const clean = text?.trim();
  if (clean && !list.includes(clean)) list.push(clean);
};

/** Expects the order of `/aulas`: by day and time. */
export function toBlocks(lessons: readonly Lesson[]): Block[] {
  const blocks: Block[] = [];
  for (const lesson of lessons) {
    const sala = placeName(lesson.local.sala) ?? placeName(lesson.local.bloco) ?? placeName(lesson.local.predio);
    const last = blocks.at(-1);
    const continues =
      last !== undefined &&
      last.idTurmaDisc === lesson.idTurmaDisc &&
      last.data === lesson.data &&
      last.sala === sala &&
      minutes(lesson.inicio) - minutes(last.fim) <= MAX_BREAK;
    const block: Block = continues
      ? last
      : {
          id: lesson.idPlanoAula,
          idTurmaDisc: lesson.idTurmaDisc,
          nome: lesson.disciplina,
          data: lesson.data,
          inicio: lesson.inicio,
          fim: lesson.fim,
          sala,
          conteudo: [],
          licao: [],
          url: null,
        };
    if (!continues) blocks.push(block);
    if (lesson.fim > block.fim) block.fim = lesson.fim;
    block.url ??= lesson.urlAulaOnline;
    add(block.conteudo, lesson.conteudoEfetivo ?? lesson.conteudoPrevisto);
    add(block.licao, lesson.licaoDeCasa);
  }
  return blocks;
}
