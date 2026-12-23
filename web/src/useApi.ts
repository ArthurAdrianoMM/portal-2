import { useCallback, useEffect, useRef, useState } from 'react';
import { call, type Result } from './lib/apps';

export interface Api {
  answers: Readonly<Record<string, Result<unknown>>>;
  load: (path: string) => void;
  retry: (path: string) => void;
}

/**
 * GETs of the API, each asked once and kept while the component lives, so going
 * back to a tab or a week doesn't ask the portal again. `report` hears about errors.
 */
export function useApi(report: (errorCode: string | null) => void): Api {
  const [answers, setAnswers] = useState<Api['answers']>({});
  const asked = useRef(new Set<string>());

  const load = useCallback(
    (path: string) => {
      if (asked.current.has(path)) return;
      asked.current.add(path);
      void call<unknown>(path).then((answer) => {
        if (!answer.ok && answer.erro) report(answer.erro);
        setAnswers((current) => ({ ...current, [path]: answer }));
      });
    },
    [report],
  );

  const retry = useCallback(
    (path: string) => {
      asked.current.delete(path);
      setAnswers(({ [path]: _, ...others }) => others);
      load(path);
    },
    [load],
  );

  return { answers, load, retry };
}

export interface Resource<T> {
  data: T | null;
  /** What to tell the person when it failed. */
  error: string | null;
  retry: () => void;
}

/** One answer of the API, asked for when first needed. A null path asks nothing. */
export function useResource<T>({ answers, load, retry }: Api, path: string | null): Resource<T> {
  useEffect(() => {
    if (path !== null) load(path);
  }, [path, load]);
  const answer = path === null ? undefined : (answers[path] as Result<T> | undefined);
  return {
    data: answer?.ok ? answer.data : null,
    error: answer && !answer.ok ? answer.mensagem : null,
    retry: () => {
      if (path !== null) retry(path);
    },
  };
}
