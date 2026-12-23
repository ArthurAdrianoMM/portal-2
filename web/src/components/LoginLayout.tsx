import type { ReactNode } from 'react';
import art from '../assets/study-breeze-gold-vazado.webp';
import artStill from '../assets/study-breeze-gold-vazado-still.png';
import { Wordmark } from './Wordmark';

interface LoginLayoutProps {
  title: string;
  version: string;
  /** Where the logo leads. */
  home: string;
  /** Goes in the top right corner. */
  corner?: ReactNode;
  children: ReactNode;
}

/** The full screen of the login and of the question that follows it when an app wants to connect. */
export function LoginLayout({ title, version, home, corner, children }: LoginLayoutProps) {
  return (
    <div className="login">
      <aside className="login__side">
        <a className="brand" href={home}>
          <Wordmark title={title} />
          <span className="brand__version">v{version}</span>
        </a>
      </aside>

      <picture className="login__art">
        <source media="(prefers-reduced-motion: reduce)" srcSet={artStill} />
        <img src={art} alt="" width={720} height={720} />
      </picture>

      <main className="login__main">
        {corner}
        <div className="login__panel">{children}</div>
      </main>
    </div>
  );
}
