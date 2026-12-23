/**
 * The in-memory fake portal (test/support) with made-up data for every
 * operation, for the dev servers: `dev:fake` (HTTP) and `dev:mcp:fake` (MCP).
 * The fake ignores most filters and answers the same rows.
 */
import { AULAS_DISCIPLINA, PLANO_AULA } from '../test/fixtures/aulas-disciplina.js';
import { CALENDARIO } from '../test/fixtures/calendario.js';
import { AVALIACOES_INSTITUCIONAIS, INFORMACOES_PESSOAIS } from '../test/fixtures/conta.js';
import { ETAPAS_FALTA, ETAPAS_NOTA } from '../test/fixtures/etapas.js';
import { MATERIAIS_DISCIPLINA, MATERIAIS_INSTITUCIONAIS, downloadResponse } from '../test/fixtures/materiais.js';
import { GRADE_CURRICULAR } from '../test/fixtures/grade-curricular.js';
import { CONTEXTS, contextRoute, createFakePortal } from '../test/support/fake-portal.js';

/** An academic route that answers the same for every enrollment, so `periodo` works. */
const academic = (data: unknown) => contextRoute(Object.fromEntries(CONTEXTS.map((c) => [c.IDCONTEXTOALUNO, data])));

const STAGES = ['1 - AV 1 / AV QT 1', '2 - AV 2 / AV QT 2', '3 - AV 3 / AV QT 3', '4 - EDAG'];
const TERM = { start: '2026-08-03', end: '2026-12-18' };
const PLACE = { PREDIO: 'PRD1 - Prédio 1', BLOCO: '1 - Bloco A' };

interface DemoClass {
  id: number;
  code: string;
  name: string;
  hours: number;
  /** In the order of STAGES. */
  grades: (string | null)[];
  absences: number;
  room: string;
  /** Portal weekday and index in SHIFTS. */
  times: [weekday: number, shift: number][];
  content: string;
  homework?: string;
  subclass?: string;
}

/** Classes in different situations: one grade missing, passed, in the final, just started, close to the limit of absences. */
const CLASSES: DemoClass[] = [
  { id: 48213, code: 'PW2', name: 'Programação Web II', hours: 60, grades: ['9,7', null, '5,3', '8'], absences: 6, room: 'LAB3 - Laboratório 3', times: [[2, 1], [4, 1]], content: 'Rotas e middlewares no servidor.', homework: 'Terminar o exercício 3.' },
  { id: 48230, code: 'BD1', name: 'Banco de Dados I', hours: 60, grades: ['8', '7,5', '8', '9'], absences: 2, room: 'LAB1 - Laboratório 1', times: [[2, 2], [5, 1]], content: 'Normalização: 1FN a 3FN.', subclass: 'SUBTURMA C' },
  { id: 48240, code: 'ES1', name: 'Engenharia de Software', hours: 60, grades: ['9,7', '2', '5,3', '8'], absences: 15, room: 'S12 - Sala 12', times: [[3, 1], [5, 2]], content: 'Testes e integração contínua.' },
  { id: 48251, code: 'PIN', name: 'Práticas Integradas', hours: 90, grades: ['8,5'], absences: 8, room: 'OF2 - Oficina 2', times: [[3, 2], [4, 2], [6, 1]], content: 'Acompanhamento dos projetos.' },
  { id: 48262, code: 'EST', name: 'Estatística Aplicada', hours: 30, grades: ['4', '5,5', null, '7'], absences: 0, room: 'S08 - Sala 8', times: [[7, 0]], content: 'Distribuição normal.' },
];

/** Two lessons of 50 minutes per shift: Saturday morning, and the two of an evening. */
const SHIFTS = [
  [['08:00', '08:50'], ['08:50', '09:40']],
  [['18:30', '19:20'], ['19:20', '20:10']],
  [['20:20', '21:10'], ['21:10', '22:00']],
] as const;

/** The weekly timetable, one entry per lesson. `weekday` is the portal's: 1 is Sunday. */
const SLOTS = CLASSES.flatMap((c) => c.times.flatMap(([weekday, shift]) => SHIFTS[shift]!.map(([start, end]) => ({ class: c, weekday, start, end })))).map((slot, i) => ({ ...slot, id: 90121 + i }));

/** The lessons of the lesson plan between two days, both included. */
function lessonsBetween(from: string, to: string) {
  const lessons = [];
  for (const day = new Date(`${from}T12:00:00Z`); day.toISOString().slice(0, 10) <= to; day.setUTCDate(day.getUTCDate() + 1)) {
    const date = day.toISOString().slice(0, 10);
    if (date < TERM.start || date > TERM.end) continue;
    for (const s of SLOTS.filter((slot) => slot.weekday === day.getUTCDay() + 1)) {
      lessons.push({
        IDHORARIOTURMA: s.id, DIASEMANA: s.weekday, HORAINICIAL: s.start, HORAFINAL: s.end, ...PLACE, SALA: s.class.room, DATA: `${date}T00:00:00`, AULA: null, IDTURMADISC: s.class.id,
        CONTEUDO: s.class.content, CONTEUDOEFETIVO: null, LICAOCASA: s.class.homework ?? null, CODTURMA: 'DS-2026-A', CODDISC: s.class.code, NOMEDISC: s.class.name, CODSUBTURMA: '',
        CONFIRMADO: 'N', IDPLANOAULA: Number(`${date.slice(5).replace('-', '')}${s.id}`), TIPOAULA: 'P', URLAULAONLINE: null, OBSERVACAO: null,
      });
    }
  }
  return lessons;
}

/** The fake portal with made-up data for every operation. */
export function createDemoPortal() {
  return createFakePortal({
    routes: {
      'TOTVSEducacional/Periodos': academic([
        { CODPERLET: '2026S2', IDPERLET: 1042 },
        { CODPERLET: '2026S1', IDPERLET: 1017 },
        { CODPERLET: '2025S2', IDPERLET: 988 },
      ]),
      'TOTVSEducacional/DisciplinasAlunoPeriodoLetivo': academic(
        CLASSES.map((c) => ({ IDTURMADISC: c.id, CODDISC: c.code, NOME: c.name, CODTURMA: 'DS-2026-A', CODSUBTURMA: c.subclass ?? '', IDPERLET: 1042, CODSTATUS: 1, DESCRICAO: 'Cursando' })),
      ),
      'TOTVSEducacional/NotaEtapa': academic({
        Notas: CLASSES.map((c) => ({
          IDTURMADISC: c.id, CODDISC: c.code, DISCIPLINA: c.name, CODTURMA: 'DS-2026-A', SITUACAO: 'Cursando',
          ...Object.fromEntries(STAGES.map((stage, i) => [stage, c.grades[i] ?? null])),
        })),
      }),
      'TOTVSEducacional/FaltaEtapa': academic({
        FaltasEtapa: CLASSES.map((c) => ({
          Filial: 'Unidade Exemplo', CODTURMA: 'DS-2026-A', CODDISC: c.code, Disciplina: c.name, 'Situação': 'Matriculado',
          // The percentage is over all the lessons, 50 minutes each (ENDPOINTS.md 4.7).
          '0 - Faltas': String(c.absences), PERCENTUAL: Number(((c.absences / (c.hours * 1.2)) * 100).toFixed(2)), IDTURMADISC: c.id, SITUACAOFALTAS: 4,
        })),
      }),
      // The fake ignores dataDe/dataAte and always answers with these rows.
      'TOTVSEducacional/Aluno/Falta/Aula': academic({
        SFREQUENCIAALUNO: [
          { CODCOLIGADA: 1, IDTURMADISC: 48213, IDPLANOAULA: 7310451, IDHORARIOTURMA: 912, AULA: 20, CODDISC: 'PW2', DISCIPLINA: 'Programação Web II', DATAFALTA: '2026-09-14T00:00:00', DATA: '2026-09-14T00:00:00', HORAINICIAL: '19:00', HORAFINAL: '19:50', JUSTIFICADAPERSONALIZADO: 'Não', ABONAFALTAPERSONALIZADO: '', MOTIVOPERSONALIZADO: null, COMPOETOTALFALTAS: null, PRESENCA: 'A', JUSTIFICADA: null, CODSUBTURMA: null, SITUACAO: 'Não justificada' },
          { CODCOLIGADA: 1, IDTURMADISC: 48213, IDPLANOAULA: 7310452, IDHORARIOTURMA: 912, AULA: 21, CODDISC: 'PW2', DISCIPLINA: 'Programação Web II', DATAFALTA: '2026-09-14T00:00:00', DATA: '2026-09-14T00:00:00', HORAINICIAL: '19:50', HORAFINAL: '20:40', JUSTIFICADAPERSONALIZADO: 'Não', ABONAFALTAPERSONALIZADO: '', MOTIVOPERSONALIZADO: null, COMPOETOTALFALTAS: null, PRESENCA: 'A', JUSTIFICADA: null, CODSUBTURMA: null, SITUACAO: 'Não justificada' },
          { CODCOLIGADA: 1, IDTURMADISC: 48230, IDPLANOAULA: 7311807, IDHORARIOTURMA: 915, AULA: 3, CODDISC: 'BD1', DISCIPLINA: 'Banco de Dados I', DATAFALTA: '2026-08-03T00:00:00', DATA: '2026-08-03T00:00:00', HORAINICIAL: '20:40', HORAFINAL: '21:30', JUSTIFICADAPERSONALIZADO: 'Não', ABONAFALTAPERSONALIZADO: '', MOTIVOPERSONALIZADO: null, COMPOETOTALFALTAS: null, PRESENCA: 'A', JUSTIFICADA: null, CODSUBTURMA: 'SUBTURMA C', SITUACAO: 'Não justificada' },
        ],
      }),
      'TOTVSEducacional/QuadroHorarioAluno': academic({
        SQuadroHorarioAluno: [],
        SHorarioAluno: [
          { DIASEMANA: '0', HORAINICIAL: '18:30', HORAFINAL: '19:20', IDTURMADISC: null, NOME: null, DATAINICIAL: null, DATAFINAL: null },
          { DIASEMANA: '0', HORAINICIAL: '19:20', HORAFINAL: '20:10', IDTURMADISC: null, NOME: null, DATAINICIAL: null, DATAFINAL: null },
          { DIASEMANA: '0', HORAINICIAL: '20:20', HORAFINAL: '21:10', IDTURMADISC: null, NOME: null, DATAINICIAL: null, DATAFINAL: null },
          ...SLOTS.map((s) => ({
            DIASEMANA: String(s.weekday), HORAINICIAL: s.start, HORAFINAL: s.end, IDTURMADISC: s.class.id, IDHORARIOTURMA: s.id, CODDISC: s.class.code, NOME: s.class.name,
            CODTURMA: 'DS-2026-A', CODSUBTURMA: s.class.subclass ?? null, ...PLACE, SALA: s.class.room, DATAINICIAL: `${TERM.start}T00:00:00`, DATAFINAL: `${TERM.end}T00:00:00`, URLAULAONLINE: null,
          })),
        ],
        SDescDisc: [],
        SQuadroHorarioAulaOnline: [],
      }),
      'TOTVSEducacional/GradeCurricular/EnsinoSuperior': academic(GRADE_CURRICULAR),
      'TOTVSEducacional/Aluno/CalendarioAluno': academic(CALENDARIO),
      'TOTVSEducacional/Aluno/InformacoesPessoaisBasicas': academic(INFORMACOES_PESSOAIS),
      'TOTVSEducacional/AvaliacoesInstitucionais': academic(AVALIACOES_INSTITUCIONAIS),
      'TOTVSEducacional/Material/Institucional': academic(MATERIAIS_INSTITUCIONAIS),
      'TOTVSEducacional/Material': academic([]),
      'TOTVSEducacional/MateriaisTurmaDisciplina': academic(MATERIAIS_DISCIPLINA),
      // Every download is the same made-up PDF header.
      'TOTVSEducacional/Material/Download': () => downloadResponse(),
      'TOTVSEducacional/EtapasTurmaDisc': (req) => academic(req.url.searchParams.get('tipoEtapaTurmaDisc') === 'F' ? ETAPAS_FALTA : ETAPAS_NOTA)(req),
      // The fake ignores the window and the lesson asked for.
      'TOTVSEducacional/AulasDisciplina/48213': academic(AULAS_DISCIPLINA),
      'TOTVSEducacional/AulasDisciplina/48230': academic([]),
      'TOTVSEducacional/PlanoAula/Aula': academic(PLANO_AULA),
      // Only the slots matter here: /aulas reads which subclass each one is.
      'TOTVSEducacional/MatriculaDisciplinaPorHabilitacaoFilialTurmaDisc': academic({
        DisciplinaInfo: [],
        HorariosTurmaDiscInfo: [
          ...SLOTS.filter((s) => s.class.subclass).map((s) => ({ IDHORARIOTURMA: s.id, CODSUBTURMA: s.class.subclass })),
        ],
        ProfessorTurmaDiscInfo: [],
      }),
      'TOTVSEducacional/v1/planoaulas/aulas': (req) =>
        academic({
          SPlanoAula: lessonsBetween(req.url.searchParams.get('dtInicial')!.slice(0, 10), req.url.searchParams.get('dtFinal')!.slice(0, 10)),
          SPLANOAULAARQUIVO: [],
        })(req),
    },
  });
}
