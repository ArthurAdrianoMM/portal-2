/** The API answers the Início page reads, and what it makes of them. Tested in test/home.test.ts. */
import { gradesOf, totalLessons, absenceLimit } from './grades.js';

export interface Profile {
  nome: string;
  matricula: { periodo: string; curso: { nome: string | null }; turno: string | null };
  matriculas: { periodo: string; curso: string | null }[];
}
export interface ClassesAnswer {
  disciplinas: { idTurmaDisc: number; codigo: string; nome: string; status: { descricao: string | null } }[];
}
export interface GradesAnswer {
  disciplinas: { idTurmaDisc: number; avaliacoes: { nome: string; nota: number | null }[] }[];
}
export interface AbsencesAnswer {
  disciplinas: { idTurmaDisc: number; percentual: number | null; etapas: { etapa: number; faltas: number | null }[] }[];
}
export interface CurriculumAnswer {
  grupos: { disciplinas: { codigo: string | null; cargaHoraria: number | null; idTurmaDisc: number | null }[] }[];
}
export interface TimetableAnswer {
  horarios: { vigencia: { inicio: string; fim: string } | null }[];
}

const SMALL_WORDS = new Set(['a', 'à', 'ao', 'aos', 'as', 'com', 'da', 'das', 'de', 'do', 'dos', 'e', 'em', 'na', 'nas', 'no', 'nos', 'o', 'os', 'para', 'por']);

/** Names the portal sends all in capitals, in title case. Others stay as they are. */
export function readableName(name: string): string {
  if (name !== name.toUpperCase()) return name;
  return name
    .toLowerCase()
    .split(/\s+/)
    .map((word, i) => {
      if (/^[ivx]+$/.test(word)) return word.toUpperCase();
      return i > 0 && SMALL_WORDS.has(word) ? word : word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(' ');
}

/** `2026S2` → `2026.2`. */
export const periodName = (periodo: string): string => periodo.replace(/^(\d{4})S(\d)$/, '$1.$2');

/** The account's periods, newest first, without repeats. */
export const periodsOf = (profile: Profile): string[] =>
  [...new Set(profile.matriculas.map((m) => m.periodo))].sort((a, b) => b.localeCompare(a));

/** How many `--subject-n` colors there are (styles/tokens.css). */
const COLORS = 8;

export interface Subject {
  id: number;
  nome: string;
  /** 1 to COLORS. */
  color: number;
}

/** The classes of the period the student is taking, in the portal's order. */
export function subjectsOf({ disciplinas }: ClassesAnswer): (Subject & { codigo: string })[] {
  return disciplinas
    .filter((d) => !/cancel|tranc/i.test(d.status.descricao ?? ''))
    .map((d, i) => ({ id: d.idTurmaDisc, codigo: d.codigo, nome: readableName(d.nome), color: (i % COLORS) + 1 }));
}

/** The portal's grades of each class, by its ID. */
export const gradesById = (answer: GradesAnswer): Map<number, (number | null)[]> =>
  new Map(answer.disciplinas.map((d) => [d.idTurmaDisc, gradesOf(d.avaliacoes)]));

export interface Absences {
  faltas: number;
  /** Null when the portal gives nothing to compute it from. */
  limite: number | null;
}

export function absencesById(
  subjects: readonly { id: number; codigo: string; nome: string }[],
  answer: AbsencesAnswer,
  /** Null when it couldn't be read: the limit then comes from the portal's percentage alone. */
  curriculum: CurriculumAnswer | null,
  periodo: string,
): Map<number, Absences> {
  const inCurriculum = curriculum?.grupos.flatMap((g) => g.disciplinas).filter((d) => d.cargaHoraria !== null) ?? [];
  return new Map(
    subjects.map(({ id, codigo, nome }) => {
      const row = answer.disciplinas.find((d) => d.idTurmaDisc === id);
      // Stage 0 is the portal's total ("0 - Faltas").
      const faltas = row?.etapas.find((e) => e.etapa === 0)?.faltas ?? 0;
      const course = inCurriculum.find((d) => d.idTurmaDisc === id) ?? inCurriculum.find((d) => d.codigo === codigo);
      const lessons = totalLessons({ nome, periodo, cargaHoraria: course?.cargaHoraria ?? null, faltas, percentual: row?.percentual ?? null });
      return [id, { faltas, limite: lessons === null ? null : absenceLimit(lessons) }];
    }),
  );
}

/** The day to open the lessons on: today, or the nearest day the period has lessons. */
export function openingDay({ horarios }: TimetableAnswer, today: string): string {
  const ranges = horarios.flatMap((h) => (h.vigencia ? [h.vigencia] : []));
  if (ranges.length === 0) return today;
  const first = ranges.map((r) => r.inicio).sort()[0]!;
  const last = ranges.map((r) => r.fim).sort().at(-1)!;
  return today < first ? first : today > last ? last : today;
}
