import type { ReactNode } from 'react';

export type Tone = 'plain' | 'ok' | 'warn' | 'err';

interface ResultProps {
  tone: Tone;
  /** A number to read at a glance; otherwise a word. */
  number?: ReactNode;
  word?: string;
  caption?: string;
}

/** The last column of a row: what the person came to know. A new word or caption fades in; numbers count. */
export function Result({ tone, number, word, caption }: ResultProps) {
  return (
    <div className={`result result--${tone}`}>
      {number !== undefined ? (
        <span className="result__number">{number}</span>
      ) : (
        <span className="result__word appear" key={word}>
          {word}
        </span>
      )}
      {caption && (
        <span className="result__caption appear" key={`caption ${caption}`}>
          {caption}
        </span>
      )}
    </div>
  );
}
