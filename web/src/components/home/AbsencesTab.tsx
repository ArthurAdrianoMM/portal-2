import { useMemo, type CSSProperties } from 'react';
import { LESSONS_PER_DAY, absenceLevel } from '../../lib/grades';
import type { Absences, Subject } from '../../lib/student';
import { AnimatedNumber } from './AnimatedNumber';
import { Result, type Tone } from './Result';

/** The absences the person set over the portal's, by class. */
export type AbsenceEdits = Readonly<Record<number, number>>;

const MAX_ABSENCES = 999;
const TONES: Record<ReturnType<typeof absenceLevel>, Tone> = { ok: 'plain', near: 'warn', over: 'err' };

function Remaining({ left, tone }: { left: number; tone: Tone }) {
  if (left < 0) return <Result tone="err" word="Reprovou" caption="por falta" />;
  const days = Math.floor(left / LESSONS_PER_DAY);
  return (
    <Result
      tone={tone}
      number={
        <>
          <AnimatedNumber value={left} /> {left === 1 ? 'aula' : 'aulas'}
        </>
      }
      caption={`${days} ${days === 1 ? 'dia' : 'dias'}`}
    />
  );
}

interface AbsenceRowProps {
  subject: Subject;
  absences: number;
  limit: number | null;
  edited: boolean;
  onChange: (absences: number) => void;
  index: number;
}

function AbsenceRow({ subject, absences, limit, edited, onChange, index }: AbsenceRowProps) {
  const level = limit === null ? 'ok' : absenceLevel(absences, limit);
  const set = (value: number) => onChange(Math.min(MAX_ABSENCES, Math.max(0, value)));

  return (
    <li className="row row--absences" style={{ '--index': index } as CSSProperties}>
      <h2 className="row__name" title={subject.nome}>
        {subject.nome}
      </h2>
      <div className="limit">
        {limit === null ? (
          <span className="muted">O portal não informa a carga horária.</span>
        ) : (
          <>
            {/* The buttons beside it do the same from the keyboard, so these stay out of the tab order. */}
            <div
              className={`marks marks--${level}`}
              role="group"
              aria-label={`${absences} de ${limit} faltas`}
              style={{ '--marks': limit } as CSSProperties}
            >
              {Array.from({ length: limit }, (_, i) => (
                <button
                  key={i}
                  type="button"
                  tabIndex={-1}
                  className={i < absences ? 'mark mark--on' : 'mark'}
                  aria-label={`Marcar ${i + 1} ${i === 0 ? 'falta' : 'faltas'}`}
                  // The last marked one unmarks itself.
                  onClick={() => set(i + 1 === absences ? i : i + 1)}
                />
              ))}
            </div>
            <span className="limit__total">{limit}</span>
          </>
        )}
      </div>
      <div className={`stepper${edited ? ' edited' : ''}`}>
        <button type="button" aria-label={`Tirar uma falta de ${subject.nome}`} disabled={absences === 0} onClick={() => set(absences - 1)}>
          −
        </button>
        <input
          type="text"
          inputMode="numeric"
          autoComplete="off"
          aria-label={`Faltas em ${subject.nome}`}
          value={absences}
          onFocus={(e) => e.target.select()}
          onChange={(e) => set(Number(e.target.value.replace(/\D/g, '')))}
        />
        <button type="button" aria-label={`Somar uma falta em ${subject.nome}`} onClick={() => set(absences + 1)}>
          +
        </button>
      </div>
      {limit === null ? <Result tone="plain" word="–" /> : <Remaining left={limit - absences} tone={TONES[level]} />}
    </li>
  );
}

interface AbsencesTabProps {
  subjects: readonly Subject[];
  absences: ReadonlyMap<number, Absences>;
  edits: AbsenceEdits;
  /** Null goes back to the portal's number. */
  onEdit: (subject: number, absences: number | null) => void;
}

const NONE: Absences = { faltas: 0, limite: null };

export function AbsencesTab({ subjects, absences, edits, onEdit }: AbsencesTabProps) {
  // Closest to the limit first, by the portal's numbers: rows don't jump while the person edits.
  const sorted = useMemo(() => {
    const use = ({ id }: Subject) => {
      const { faltas, limite } = absences.get(id) ?? NONE;
      return limite ? faltas / limite : -1;
    };
    return [...subjects].sort((a, b) => use(b) - use(a));
  }, [subjects, absences]);

  return (
    <div className="card rows">
      <div className="row row--absences row--head" aria-hidden="true">
        <span>Matéria</span>
        <span>Limite</span>
        <span className="row__center">Faltas</span>
        <span>Ainda pode faltar</span>
      </div>
      <ul>
        {sorted.map((subject, index) => {
          const { faltas, limite } = absences.get(subject.id) ?? NONE;
          const edit = edits[subject.id];
          return (
            <AbsenceRow
              key={subject.id}
              subject={subject}
              absences={edit ?? faltas}
              limit={limite}
              edited={edit !== undefined}
              onChange={(value) => onEdit(subject.id, value === faltas ? null : value)}
              index={index}
            />
          );
        })}
      </ul>
    </div>
  );
}
