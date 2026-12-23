import type { CSSProperties } from 'react';
import { ASSESSMENTS, FINAL, cleanGrade, formatGrade, parseGrade, shownAverage, standing, type Outcome } from '../../lib/grades';
import type { Subject } from '../../lib/student';
import { AnimatedNumber } from './AnimatedNumber';
import { Result } from './Result';

/** What the person typed over the portal's grades: by class, then by assessment. */
export type GradeEdits = Readonly<Record<number, Readonly<Record<number, string>>>>;

function OutcomeResult({ outcome }: { outcome: Outcome }) {
  switch (outcome.kind) {
    case 'passed':
      return <Result tone="ok" word="Passou" />;
    case 'failed':
      return <Result tone="err" word="Reprovou" />;
    case 'final':
      return <Result tone="warn" word="Vai à final" />;
    case 'needs':
      return <Result tone="warn" number={<AnimatedNumber value={outcome.grade} decimals={1} />} caption={outcome.where} />;
  }
}

interface GradeRowProps {
  subject: Subject;
  portal: readonly (number | null)[];
  edits: Readonly<Record<number, string>>;
  onEdit: (assessment: number, text: string | null) => void;
  index: number;
}

function GradeRow({ subject, portal, edits, onEdit, index }: GradeRowProps) {
  const grades = ASSESSMENTS.map((_, i) => (edits[i] === undefined ? (portal[i] ?? null) : parseGrade(edits[i])));
  const { average, outcome, takesFinal } = standing(grades);
  const shown = average === null ? null : shownAverage(average);

  return (
    <li className="row row--grades" style={{ '--index': index } as CSSProperties}>
      <h2 className="row__name" title={subject.nome}>
        {subject.nome}
      </h2>
      <div className="grades">
        {ASSESSMENTS.map((name, i) => {
          const official = formatGrade(portal[i] ?? null);
          const value = edits[i] ?? official;
          return (
            // The final keeps its place when it doesn't apply, so nothing moves when it does.
            <label key={name} className={i === FINAL && !takesFinal ? 'grade grade--off' : 'grade'}>
              <span className="grade__name">{name}</span>
              <input
                className={`grade__input${edits[i] === undefined ? '' : ' edited'}`}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="–"
                aria-label={`${name} de ${subject.nome}`}
                value={value}
                onFocus={(e) => e.target.select()}
                onChange={(e) => {
                  const text = cleanGrade(e.target.value);
                  onEdit(i, text === official ? null : text);
                }}
              />
            </label>
          );
        })}
      </div>
      <div className="average">
        <span className="average__label">Média</span>
        <span className="average__value">{shown === null ? '–' : <AnimatedNumber value={shown} decimals={1} />}</span>
        <span className={`average__track average__track--${outcome.kind}`} aria-hidden="true">
          <span style={{ width: `${(shown ?? 0) * 10}%` }} />
        </span>
      </div>
      <OutcomeResult outcome={outcome} />
    </li>
  );
}

interface GradesTabProps {
  subjects: readonly Subject[];
  grades: ReadonlyMap<number, readonly (number | null)[]>;
  edits: GradeEdits;
  /** A null text goes back to the portal's grade. */
  onEdit: (subject: number, assessment: number, text: string | null) => void;
}

const NO_EDITS = {};

export function GradesTab({ subjects, grades, edits, onEdit }: GradesTabProps) {
  return (
    <div className="card rows">
      <div className="row row--grades row--head" aria-hidden="true">
        <span>Matéria</span>
        <span className="grades">
          {ASSESSMENTS.map((name) => (
            <span key={name}>{name}</span>
          ))}
        </span>
        <span>Média</span>
        <span>Precisa tirar</span>
      </div>
      <ul>
        {subjects.map((subject, index) => (
          <GradeRow
            key={subject.id}
            subject={subject}
            portal={grades.get(subject.id) ?? []}
            edits={edits[subject.id] ?? NO_EDITS}
            onEdit={(assessment, text) => onEdit(subject.id, assessment, text)}
            index={index}
          />
        ))}
      </ul>
    </div>
  );
}
