import { useMemo, useState, type CSSProperties } from 'react';
import {
  absencesById,
  gradesById,
  periodsOf,
  readableName,
  subjectsOf,
  type AbsencesAnswer,
  type ClassesAnswer,
  type CurriculumAnswer,
  type GradesAnswer,
  type Profile,
} from '../../lib/student';
import { loginHref, routeHref, type Connection, type HomeTab } from '../../state';
import { useApi, useResource, type Api } from '../../useApi';
import { Avatar } from '../Avatar';
import { UndoIcon } from '../Icons';
import { AbsencesTab, type AbsenceEdits } from './AbsencesTab';
import { GradesTab, type GradeEdits } from './GradesTab';
import { LessonsTab } from './LessonsTab';
import { PeriodMenu } from './PeriodMenu';
import { Empty, LoadError, LoadingRows } from './Status';

const TABS: { id: HomeTab; label: string }[] = [
  { id: 'notas', label: 'Notas' },
  { id: 'faltas', label: 'Faltas' },
  { id: 'aulas', label: 'Aulas' },
];

/** A copy of `record` with `key` set, or without it when the value is null. */
function withEntry<T>(record: Readonly<Record<number, T>>, key: number, value: T | null): Record<number, T> {
  const { [key]: _, ...others } = record;
  return value === null ? others : { ...others, [key]: value };
}

/** One period's tabs. What the person types lives here, so another period or a reload starts from the portal again. */
function PeriodTabs({ api, periodo, tab }: { api: Api; periodo: string; tab: HomeTab }) {
  const [gradeEdits, setGradeEdits] = useState<GradeEdits>({});
  const [absenceEdits, setAbsenceEdits] = useState<AbsenceEdits>({});

  const inPeriod = `?periodo=${encodeURIComponent(periodo)}`;
  const classes = useResource<ClassesAnswer>(api, `/disciplinas${inPeriod}`);
  const grades = useResource<GradesAnswer>(api, `/notas${inPeriod}`);
  const absences = useResource<AbsencesAnswer>(api, `/faltas${inPeriod}`);
  const curriculum = useResource<CurriculumAnswer>(api, `/grade-curricular${inPeriod}`);

  const subjects = useMemo(() => (classes.data ? subjectsOf(classes.data) : null), [classes.data]);
  const portalGrades = useMemo(() => (grades.data ? gradesById(grades.data) : null), [grades.data]);
  const curriculumSettled = curriculum.data !== null || curriculum.error !== null;
  const portalAbsences = useMemo(
    () => (subjects && absences.data && curriculumSettled ? absencesById(subjects, absences.data, curriculum.data, periodo) : null),
    [subjects, absences.data, curriculumSettled, curriculum.data, periodo],
  );

  const edited = Object.keys(tab === 'notas' ? gradeEdits : tab === 'faltas' ? absenceEdits : {}).length > 0;
  const failed = [classes, tab === 'notas' ? grades : tab === 'faltas' ? absences : null].find((r) => r?.error);

  function content() {
    if (failed?.error) return <LoadError message={failed.error} onRetry={failed.retry} />;
    if (tab === 'aulas') return <LessonsTab api={api} periodo={periodo} subjects={subjects ?? []} />;
    if (subjects?.length === 0) return <Empty text="Nenhuma matéria neste período." />;
    if (tab === 'notas') {
      if (!subjects || !portalGrades) return <LoadingRows />;
      return (
        <GradesTab
          subjects={subjects}
          grades={portalGrades}
          edits={gradeEdits}
          onEdit={(subject, assessment, text) =>
            setGradeEdits((current) => {
              const row = withEntry(current[subject] ?? {}, assessment, text);
              return withEntry(current, subject, Object.keys(row).length > 0 ? row : null);
            })
          }
        />
      );
    }
    if (!subjects || !portalAbsences) return <LoadingRows />;
    return (
      <AbsencesTab
        subjects={subjects}
        absences={portalAbsences}
        edits={absenceEdits}
        onEdit={(subject, value) => setAbsenceEdits((current) => withEntry(current, subject, value))}
      />
    );
  }

  return (
    <>
      <div className="home__bar">
        <nav className="home__tabs" aria-label="Seus dados" style={{ '--tab': TABS.findIndex((t) => t.id === tab) } as CSSProperties}>
          {TABS.map(({ id, label }) => (
            <a key={id} href={routeHref({ kind: 'painel', aba: id })} {...(id === tab ? { 'aria-current': 'page' as const } : {})}>
              {label}
            </a>
          ))}
        </nav>
        {/* Always there, so showing it moves nothing. */}
        <button
          type="button"
          className={`home__undo${edited ? ' home__undo--on' : ''}`}
          onClick={() => (tab === 'notas' ? setGradeEdits({}) : setAbsenceEdits({}))}
        >
          <UndoIcon size={15} />
          Restaurar
        </button>
      </div>
      <div className="home__content" key={tab}>
        {content()}
      </div>
    </>
  );
}

function StudentHome({ connection, tab, photo }: HomePageProps) {
  const api = useApi(connection.report);
  const profile = useResource<Profile>(api, '/eu');
  const [picked, setPicked] = useState<string | null>(null);

  if (profile.error) return <LoadError message={profile.error} onRetry={profile.retry} />;

  const student = profile.data;
  const periodo = picked ?? student?.matricula.periodo ?? null;
  const nome = readableName(student?.nome ?? connection.nome ?? '');
  const enrollment = student?.matriculas.find((m) => m.periodo === periodo);
  const course = [enrollment?.curso ?? student?.matricula.curso.nome, student?.matricula.turno].flatMap((text) => (text ? [readableName(text)] : []));

  return (
    <>
      <header className="home__head">
        <Avatar nome={nome || null} photo={photo} size="xl" />
        <div className="home__who">
          <h1>{nome}</h1>
          <p>{student ? course.join(' · ') : <span className="skeleton skeleton--line" />}</p>
        </div>
        {student && periodo && <PeriodMenu periods={periodsOf(student)} value={periodo} onChange={setPicked} />}
      </header>
      {periodo ? <PeriodTabs key={periodo} api={api} periodo={periodo} tab={tab} /> : <LoadingRows />}
    </>
  );
}

/** Why there is nothing to show without a session. */
function LoggedOut({ connection, tab }: { connection: Connection; tab: HomeTab }) {
  if (connection.state === 'verificando') return <LoadingRows />;
  const readOnly = connection.state === 'somente_leitura';
  const ended = connection.state === 'token_invalido' || connection.state === 'sessao_expirada';
  return (
    <div className="screen-message">
      <h1>{ended ? 'Sua sessão terminou' : 'Suas notas, faltas e aulas'}</h1>
      <p>
        {readOnly
          ? 'Esta cópia não fala com o portal. Rode portal-2 serve no seu computador para ver os seus dados.'
          : 'Entre com a sua conta do Portal do Aluno para ver tudo aqui.'}
      </p>
      {!readOnly && (
        <div className="actions">
          <a className="btn btn--primary" href={loginHref({ kind: 'painel', aba: tab })}>
            Entrar
          </a>
        </div>
      )}
    </div>
  );
}

interface HomePageProps {
  connection: Connection;
  tab: HomeTab;
  photo: string | null;
}

export function HomePage(props: HomePageProps) {
  const { connection, tab } = props;
  return (
    <main className="home">
      {connection.state === 'conectado' ? <StudentHome key={connection.token} {...props} /> : <LoggedOut connection={connection} tab={tab} />}
    </main>
  );
}
