/** The rules behind the Início page (web/src/lib), checked against the answers the operations document. */
import { describe, expect, it } from 'vitest';
import { listarAulas } from '../src/operations/aulas.js';
import { listarDisciplinas } from '../src/operations/disciplinas.js';
import { obterFaltas } from '../src/operations/faltas.js';
import { obterHorario } from '../src/operations/horario.js';
import { obterNotas } from '../src/operations/notas.js';
import { absenceLevel, absenceLimit, cleanGrade, gradesOf, shownAverage, standing, totalLessons } from '../web/src/lib/grades.js';
import { addMonths, lastOfMonth, monthGrid, toBlocks, weekOf, weekTitle, type Lesson } from '../web/src/lib/lessons.js';
import { absencesById, gradesById, openingDay, periodsOf, readableName, subjectsOf } from '../web/src/lib/student.js';

describe('grades', () => {
  it('says the lowest grade that is enough in what is missing', () => {
    expect(standing([9.7, null, 5.3, 8, null]).outcome).toEqual({ kind: 'needs', grade: 5.6, where: 'na AV2' });
    expect(standing([9.7, null, 5.3, 8, null]).average).toBeCloseTo(7.487, 3);
    expect(standing([8.5, null, null, null, null]).outcome).toEqual({ kind: 'needs', grade: 6.5, where: 'em cada' });
    expect(standing([null, null, null, null, null])).toMatchObject({ average: null, outcome: { kind: 'needs', grade: 7, where: 'em cada' } });
  });

  it('passes with 7, and never shows a 7,0 that did not happen', () => {
    expect(standing([7, 7, 7, 7, null]).outcome.kind).toBe('passed');
    expect(standing([10, 10, 10, null, null]).outcome.kind).toBe('passed');
    const almost = standing([7, 7, 6.9, 7, null]);
    expect(almost.outcome.kind).toBe('needs');
    expect(shownAverage(almost.average!)).toBeCloseTo(6.9);
  });

  it('computes the final: 60% the average, 40% the final, 5 to pass', () => {
    const before = standing([9.7, 2, 5.3, 8, null]);
    expect(before).toMatchObject({ takesFinal: true, outcome: { kind: 'needs', grade: 3.4, where: 'na final' } });
    expect(standing([9.7, 2, 5.3, 8, 3.4]).outcome.kind).toBe('passed');
    expect(standing([9.7, 2, 5.3, 8, 3.3]).outcome.kind).toBe('failed');
  });

  it('has no final below 3, and says when only the final is left', () => {
    expect(standing([2, 2, 2, 2, null])).toMatchObject({ takesFinal: false, outcome: { kind: 'failed' } });
    expect(standing([4, 5.5, null, 7, null]).outcome).toEqual({ kind: 'final' });
  });

  it('finds the assessments by the names of the portal, in any order', () => {
    const columns = [
      { nome: 'EDAG', nota: 8 },
      { nome: 'AV 3 / AV QT 3', nota: 5.3 },
      { nome: 'AV 1 / AV QT 1', nota: 9.7 },
      { nome: 'AV 2 / AV QT 2', nota: null },
      { nome: 'Avaliação Final', nota: 6 },
      { nome: 'Outra', nota: 1 },
    ];
    expect(gradesOf(columns)).toEqual([9.7, null, 5.3, 8, 6]);
  });

  it('keeps what is typed a grade', () => {
    expect(['8.5', '8,', '11', '10,5', 'a7b', '', ',5', '1,2,3', '7,555'].map(cleanGrade)).toEqual(['8,5', '8,', '10', '10', '7', '', '0,5', '1,23', '7,55']);
  });
});

describe('absences', () => {
  const base = { nome: 'Banco de Dados', periodo: '2026S2', cargaHoraria: 60, faltas: 0, percentual: 0 };

  it('counts the lessons from the hours, and the limit is a quarter of them', () => {
    expect([15, 30, 60, 90, 120].map((cargaHoraria) => absenceLimit(totalLessons({ ...base, cargaHoraria })!))).toEqual([4, 9, 18, 27, 36]);
  });

  it('trusts the percentage of the portal when it disagrees with the hours', () => {
    expect(totalLessons({ ...base, faltas: 2, percentual: 2.78 })).toBe(72);
    expect(totalLessons({ ...base, faltas: 1, percentual: 0.93 })).toBe(108);
    expect(totalLessons({ ...base, cargaHoraria: null, faltas: 8, percentual: 11.11 })).toBe(72);
    expect(totalLessons({ ...base, cargaHoraria: null })).toBeNull();
  });

  it('counts Práticas Integradas as 90 hours since 2026.2', () => {
    expect(totalLessons({ ...base, nome: 'Práticas Integradas II' })).toBe(108);
    expect(totalLessons({ ...base, nome: 'Práticas Integradas II', periodo: '2026S1' })).toBe(72);
  });

  it('warns in the last quarter of the limit', () => {
    expect([0, 13, 14, 18, 19].map((n) => absenceLevel(n, 18))).toEqual(['ok', 'ok', 'near', 'near', 'over']);
  });
});

describe('answers of the API', () => {
  it('reads the documented examples', () => {
    const subjects = subjectsOf(listarDisciplinas.example);
    expect(subjects).toMatchObject([{ id: 48213, color: 1 }, { id: 48230, color: 2 }]);
    expect(gradesById(obterNotas.example).get(48213)).toEqual([8.5, null, null, null, null]);
    const absences = absencesById(subjects, obterFaltas.example, null, '2026S2');
    expect(absences.get(48213)).toEqual({ faltas: 6, limite: 18 });
    expect(absences.get(48230)).toEqual({ faltas: 0, limite: null });
  });

  it('opens the lessons today, or at the nearest end of the period', () => {
    expect(openingDay(obterHorario.example, '2026-11-11')).toBe('2026-11-11');
    expect(openingDay(obterHorario.example, '2026-12-23')).toBe('2026-12-18');
    expect(openingDay({ horarios: [] }, '2026-12-23')).toBe('2026-12-23');
  });

  it('lists the periods newest first and makes names readable', () => {
    const matriculas = ['2026S1', '2026S2', '2026S1'].map((periodo) => ({ periodo, curso: null }));
    expect(periodsOf({ nome: '', matricula: { periodo: '', curso: { nome: null }, turno: null }, matriculas })).toEqual(['2026S2', '2026S1']);
    expect(readableName('PROGRAMAÇÃO WEB II')).toBe('Programação Web II');
    expect(readableName('MARIA DAS DORES E SILVA')).toBe('Maria das Dores e Silva');
    expect(readableName('Banco de Dados I')).toBe('Banco de Dados I');
  });
});

describe('lessons', () => {
  it('counts weeks from Sunday and months in six weeks', () => {
    expect(weekOf('2026-11-08')).toEqual(weekOf('2026-11-14'));
    expect(weekOf('2026-11-11')[0]).toBe('2026-11-08');
    expect(weekTitle('2026-11-11')).toBe('8 a 14 de novembro');
    expect(weekTitle('2026-12-01')).toBe('29 de novembro a 5 de dezembro');
    expect([addMonths('2026-12-31', 1), addMonths('2026-03-31', -1), lastOfMonth('2026-02-10')]).toEqual(['2027-01-01', '2026-02-01', '2026-02-28']);
    const grid = monthGrid('2026-11-20');
    expect([grid.length, grid[0], grid[6]]).toEqual([42, '2026-11-01', '2026-11-07']);
  });

  it('joins lessons in a row of the same class', () => {
    const lesson = (extra: Partial<Lesson>): Lesson => ({ ...listarAulas.example.aulas[0]!, ...extra });
    const blocks = toBlocks([
      lesson({ idPlanoAula: 1, inicio: '18:30', fim: '19:20' }),
      lesson({ idPlanoAula: 2, inicio: '19:20', fim: '20:10' }),
      lesson({ idPlanoAula: 3, inicio: '20:20', fim: '21:10', idTurmaDisc: 1 }),
      lesson({ idPlanoAula: 4, inicio: '22:00', fim: '22:50', idTurmaDisc: 1 }),
    ]);
    expect(blocks.map((b) => [b.id, b.inicio, b.fim])).toEqual([[1, '18:30', '20:10'], [3, '20:20', '21:10'], [4, '22:00', '22:50']]);
    expect(blocks[0]!.conteudo).toHaveLength(1);
  });
});
