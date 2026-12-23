import { useMemo, useState } from 'react';
import {
  addDays,
  addMonths,
  dayNumber,
  lastOfMonth,
  longDay,
  monthGrid,
  monthTitle,
  sameMonth,
  toBlocks,
  today,
  weekOf,
  weekTitle,
  weekday,
  type Block,
  type Lesson,
} from '../../lib/lessons';
import { openingDay, readableName, type Subject, type TimetableAnswer } from '../../lib/student';
import { useResource, type Api } from '../../useApi';
import { ChevronLeftIcon, ChevronRightIcon } from '../Icons';
import { LoadError } from './Status';

type View = 'semana' | 'mes';
const VIEWS: { id: View; label: string }[] = [
  { id: 'semana', label: 'Semana' },
  { id: 'mes', label: 'Mês' },
];

/** What a month's day shows before "+2". */
const MAX_CHIPS = 3;

type ColorOf = (idTurmaDisc: number) => string;

function LessonCard({ block, color }: { block: Block; color: string }) {
  const [open, setOpen] = useState(false);
  const nome = readableName(block.nome);
  return (
    <article className={`lesson${open ? ' lesson--open' : ''}`}>
      <button type="button" className="lesson__head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="lesson__time">
          <span className={`swatch ${color}`} aria-hidden="true" />
          {block.inicio}–{block.fim}
        </span>
        <span className="lesson__name" title={nome}>
          {nome}
        </span>
        <span className="lesson__place">{block.sala ?? 'Sem sala'}</span>
      </button>
      {open && (
        <div className="lesson__details appear">
          {block.conteudo.length === 0 && block.licao.length === 0 && !block.url && <p>Nada lançado ainda.</p>}
          {block.conteudo.map((text) => (
            <p key={text}>{text}</p>
          ))}
          {block.licao.map((text) => (
            <p key={text}>
              <strong>Para casa:</strong> {text}
            </p>
          ))}
          {block.url && /^https?:/i.test(block.url) && (
            <a href={block.url} target="_blank" rel="noreferrer">
              Aula online
            </a>
          )}
        </div>
      )}
    </article>
  );
}

interface CalendarProps {
  day: string;
  /** By day; null while loading. */
  blocks: ReadonlyMap<string, Block[]> | null;
  colorOf: ColorOf;
}

function Week({ day, blocks, colorOf }: CalendarProps) {
  const now = today();
  return (
    <div className="week appear" key={weekOf(day)[0]} aria-busy={blocks === null}>
      {weekOf(day).map((date) => {
        const lessons = blocks?.get(date) ?? [];
        return (
          <section key={date} className={`week__day${date === now ? ' week__day--today' : ''}`} aria-label={`${weekday(date)}, ${longDay(date)}`}>
            <h3>
              <span>{dayNumber(date)}</span> {date === now ? 'hoje' : weekday(date)}
            </h3>
            <div className="week__lessons">
              {blocks === null ? (
                <span className="skeleton skeleton--lesson" />
              ) : lessons.length === 0 ? (
                <p className="week__none">Sem aula</p>
              ) : (
                lessons.map((block) => <LessonCard key={block.id} block={block} color={colorOf(block.idTurmaDisc)} />)
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Month({ day, blocks, colorOf, onPick }: CalendarProps & { onPick: (day: string) => void }) {
  const now = today();
  const legend = new Map([...(blocks?.values() ?? [])].flat().map((b) => [b.idTurmaDisc, readableName(b.nome)]));
  return (
    <div className="appear" key={day.slice(0, 7)} aria-busy={blocks === null}>
      <div className="card month">
        <div className="month__head" aria-hidden="true">
          {weekOf(day).map((date) => (
            <span key={date}>{weekday(date).slice(0, 3)}</span>
          ))}
        </div>
        <div className="month__days">
          {monthGrid(day).map((date) => {
            const inMonth = sameMonth(date, day);
            const lessons = inMonth ? (blocks?.get(date) ?? []) : [];
            const chips = lessons.length > MAX_CHIPS ? lessons.slice(0, MAX_CHIPS - 1) : lessons;
            const count = lessons.length === 0 ? 'sem aula' : lessons.map((b) => readableName(b.nome)).join(', ');
            return (
              <button
                key={date}
                type="button"
                className={`month__day${inMonth ? '' : ' month__day--out'}${date === now ? ' month__day--today' : ''}`}
                aria-label={`Abrir a semana de ${longDay(date)}${inMonth ? `: ${count}` : ''}`}
                onClick={() => onPick(date)}
              >
                <span className="month__number">{dayNumber(date)}</span>
                {chips.map((b) => (
                  <span key={b.id} className={`chip ${colorOf(b.idTurmaDisc)}`} title={readableName(b.nome)}>
                    {readableName(b.nome)}
                  </span>
                ))}
                {chips.length < lessons.length && <span className="month__more">+{lessons.length - chips.length}</span>}
              </button>
            );
          })}
        </div>
      </div>
      {/* On a phone the chips are only bars of color; this names them. */}
      <ul className="legend">
        {[...legend].map(([id, nome]) => (
          <li key={id}>
            <span className={`swatch ${colorOf(id)}`} aria-hidden="true" />
            {nome}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface LessonsTabProps {
  api: Api;
  periodo: string;
  subjects: readonly Subject[];
}

export function LessonsTab({ api, periodo, subjects }: LessonsTabProps) {
  const [view, setView] = useState<View>('semana');
  const [picked, setPicked] = useState<string | null>(null);

  const inPeriod = `periodo=${encodeURIComponent(periodo)}`;
  const timetable = useResource<TimetableAnswer>(api, `/horario?incluirEncerrados=true&${inPeriod}`);
  // The timetable only says where to open; without it, today does.
  const opening = timetable.data ? openingDay(timetable.data, today()) : timetable.error ? today() : null;
  const day = picked ?? opening;

  let window: string | null = null;
  if (day !== null) {
    const [de, ate] = view === 'semana' ? [weekOf(day)[0], weekOf(day)[6]] : [addMonths(day, 0), lastOfMonth(day)];
    window = `/aulas?de=${de}&ate=${ate}&${inPeriod}`;
  }
  const lessons = useResource<{ aulas: Lesson[] }>(api, window);

  const blocks = useMemo(() => {
    if (!lessons.data) return null;
    const byDay = new Map<string, Block[]>();
    for (const block of toBlocks(lessons.data.aulas)) byDay.set(block.data, [...(byDay.get(block.data) ?? []), block]);
    return byDay;
  }, [lessons.data]);

  const colors = useMemo(() => new Map(subjects.map((s) => [s.id, s.color])), [subjects]);
  const colorOf: ColorOf = (id) => `subject-${colors.get(id) ?? 1}`;

  const shown = day ?? today();
  const move = (step: 1 | -1) => setPicked(view === 'semana' ? addDays(shown, 7 * step) : addMonths(shown, step));
  const [previous, next] = view === 'semana' ? ['Semana anterior', 'Próxima semana'] : ['Mês anterior', 'Próximo mês'];

  return (
    <div>
      <div className="calendar-bar">
        <h2 aria-live="polite">{day === null ? ' ' : view === 'semana' ? weekTitle(day) : monthTitle(day)}</h2>
        <div className="calendar-bar__move">
          <button type="button" className="icon-btn" aria-label={previous} onClick={() => move(-1)}>
            <ChevronLeftIcon />
          </button>
          <button type="button" className="btn btn--ghost" onClick={() => setPicked(today())}>
            Hoje
          </button>
          <button type="button" className="icon-btn" aria-label={next} onClick={() => move(1)}>
            <ChevronRightIcon />
          </button>
        </div>
        <div className="segmented" role="group" aria-label="Visualização">
          {VIEWS.map(({ id, label }) => (
            <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {lessons.error ? (
        <LoadError message={lessons.error} onRetry={lessons.retry} />
      ) : view === 'semana' ? (
        <Week day={shown} blocks={blocks} colorOf={colorOf} />
      ) : (
        <Month
          day={shown}
          blocks={blocks}
          colorOf={colorOf}
          onPick={(date) => {
            setPicked(date);
            setView('semana');
          }}
        />
      )}
    </div>
  );
}
