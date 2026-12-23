/** The grade and absence rules of the course, for the Início page. Pure, tested in test/home.test.ts. */

/** The assessments, in the order the page shows them. The last one is only for who doesn't pass directly. */
export const ASSESSMENTS = ['AV1', 'AV2', 'AV3', 'EDAG', 'Final'] as const;
export const FINAL = 4;

/** Weights of AV1, AV2, AV3 and EDAG in the average, in hundredths. */
const WEIGHTS = [25, 25, 30, 20];
/** Average that passes without the final, and the one below which there is no final. */
const PASS = 7;
const MIN_FOR_FINAL = 3;
/** With the final: 60% the average, 40% the final, and 5 passes. */
const AVERAGE_IN_TOTAL = 6;
const FINAL_IN_TOTAL = 4;
const TOTAL_TO_PASS = 50;
const EPSILON = 1e-6;

export type Grades = readonly (number | null)[];

export type Outcome =
  | { kind: 'passed' }
  | { kind: 'failed' }
  /** Can't reach the direct average any more, with grades still missing. */
  | { kind: 'final' }
  /** The lowest grade that is enough, and where: every missing assessment, one of them, or the final. */
  | { kind: 'needs'; grade: number; where: string };

export interface Standing {
  /** Average of the grades there are so far, or null without any. */
  average: number | null;
  outcome: Outcome;
  /** All four grades are in and the average leads to the final. */
  takesFinal: boolean;
}

/** Rounds up to a tenth, so the grade shown is always enough. */
const roundUp = (value: number) => Math.ceil(value * 10 - EPSILON) / 10;

export function standing(grades: Grades): Standing {
  const missing = WEIGHTS.flatMap((_, i) => (grades[i] == null ? [i] : []));
  const missingWeight = missing.reduce((sum, i) => sum + WEIGHTS[i]!, 0) / 100;
  const points = WEIGHTS.reduce((sum, weight, i) => sum + (grades[i] ?? 0) * weight, 0) / 100;
  const average = missing.length === WEIGHTS.length ? null : points / (1 - missingWeight);
  const result = (outcome: Outcome, takesFinal = false): Standing => ({ average, outcome, takesFinal });

  if (points >= PASS - EPSILON) return result({ kind: 'passed' });
  if (missing.length > 0) {
    const grade = roundUp((PASS - points) / missingWeight);
    if (grade <= 10) {
      return result({ kind: 'needs', grade, where: missing.length > 1 ? 'em cada' : `na ${ASSESSMENTS[missing[0]!]}` });
    }
    return result({ kind: points + missingWeight * 10 < MIN_FOR_FINAL - EPSILON ? 'failed' : 'final' });
  }
  if (points < MIN_FOR_FINAL - EPSILON) return result({ kind: 'failed' });

  const final = grades[FINAL];
  if (final == null) {
    return result({ kind: 'needs', grade: roundUp((TOTAL_TO_PASS - AVERAGE_IN_TOTAL * points) / FINAL_IN_TOTAL), where: 'na final' }, true);
  }
  const total = AVERAGE_IN_TOTAL * points + FINAL_IN_TOTAL * final;
  return result({ kind: total >= TOTAL_TO_PASS - EPSILON ? 'passed' : 'failed' }, true);
}

/** The average as shown: one decimal, never rounded up to a 7,0 that didn't happen. */
export const shownAverage = (average: number): number =>
  average < PASS - EPSILON && average >= PASS - 0.05 ? PASS - 0.1 : average;

const ASSESSMENT_NAMES = [/\bAV\W*0?1\b/, /\bAV\W*0?2\b/, /\bAV\W*0?3\b/, /\bED\W*AG\b/, /\bFINAL\b|\bAF\b/];

/**
 * The portal's grade columns in the order of ASSESSMENTS. They have free names,
 * like `AV 1 / AV QT 1`, so they are matched by name; others are left out.
 */
export function gradesOf(avaliacoes: readonly { nome: string; nota: number | null }[]): (number | null)[] {
  return ASSESSMENT_NAMES.map((name) => avaliacoes.find((a) => a.nota !== null && name.test(a.nome.toUpperCase()))?.nota ?? null);
}

/** What was typed in a grade field: digits and one comma, 10 at most. */
export function cleanGrade(text: string): string {
  const [whole = '', ...rest] = text.replaceAll('.', ',').replace(/[^\d,]/g, '').split(',');
  const clean = rest.length > 0 ? `${whole.slice(0, 2) || '0'},${rest.join('').slice(0, 2)}` : whole.slice(0, 2);
  return (parseGrade(clean) ?? 0) > 10 ? '10' : clean;
}

export function parseGrade(text: string): number | null {
  const value = Number.parseFloat(text.replace(',', '.'));
  return Number.isNaN(value) ? null : value;
}

const gradeFormat = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
export const formatGrade = (grade: number | null): string => (grade === null ? '' : gradeFormat.format(grade));

// ── Absences ────────────────────────────────────────────────────────

/** Up to a quarter of the lessons can be missed. */
const ABSENCE_SHARE = 0.25;
export const LESSONS_PER_DAY = 2;

interface Workload {
  nome: string;
  periodo: string;
  /** Hours of the class, when the curriculum has them. */
  cargaHoraria: number | null;
  faltas: number;
  /** Absences over all the lessons of the class, as the portal computes it. */
  percentual: number | null;
}

/**
 * All the lessons of a class, given or not. The portal has no field for it: a
 * 60-hour class has 72 lessons of 50 minutes. When there are absences, their
 * `percentual` tells the total too (ENDPOINTS.md 4.7), and wins if they differ.
 */
export function totalLessons({ nome, periodo, cargaHoraria, faltas, percentual }: Workload): number | null {
  // Práticas Integradas counts as a 90-hour class since 2026.2.
  const hours = periodo >= '2026S2' && /pr[aá]ticas integradas/i.test(nome) ? 90 : cargaHoraria;
  const byHours = hours ? Math.round((hours * 60) / 50) : null;
  if (faltas <= 0 || !percentual) return byHours;
  // The percentage has two decimals, so it stands for a small range of totals.
  const lowest = (faltas / (percentual + 0.005)) * 100;
  const highest = percentual > 0.005 ? (faltas / (percentual - 0.005)) * 100 : Infinity;
  const agrees = byHours !== null && byHours >= lowest - 0.5 && byHours <= highest + 0.5;
  return agrees ? byHours : Math.round((faltas / percentual) * 100);
}

export const absenceLimit = (lessons: number): number => Math.floor(lessons * ABSENCE_SHARE);

export type AbsenceLevel = 'ok' | 'near' | 'over';
export const absenceLevel = (absences: number, limit: number): AbsenceLevel =>
  absences > limit ? 'over' : limit - absences <= limit * 0.25 ? 'near' : 'ok';
