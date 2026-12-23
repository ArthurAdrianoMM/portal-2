/** What stands in for the rows while they load, or when they can't. */

export function LoadingRows() {
  return (
    <div className="card rows" aria-busy="true" aria-label="Carregando">
      {Array.from({ length: 5 }, (_, i) => (
        <div className="row row--loading" key={i}>
          <span className="skeleton" />
          <span className="skeleton" />
        </div>
      ))}
    </div>
  );
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="notice notice--error" role="alert">
      <p>{message}</p>
      <div className="actions">
        <button type="button" className="btn btn--ghost btn--small" onClick={onRetry}>
          Tentar de novo
        </button>
      </div>
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return <p className="card home__empty">{text}</p>;
}
