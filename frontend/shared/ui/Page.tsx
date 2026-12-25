import type { ReactNode } from 'react';

/** A page with one scrolling column, for everything that is not the board. */
export function Page({ title, about, action, children }: { title: ReactNode; about?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <main className="relative h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl px-5 pb-24 pt-8 sm:px-8 sm:pt-12">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-xl">
            <h1 className="text-title font-semibold tracking-tight">{title}</h1>
            {about && <p className="mt-1.5 text-ink-2">{about}</p>}
          </div>
          {action}
        </div>
        <div className="mt-8">{children}</div>
      </div>
    </main>
  );
}

export function Section({ title, about, action, children }: { title: string; about?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-12 first:mt-0">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-xl">
          <h2 className="text-lead font-semibold">{title}</h2>
          {about && <p className="mt-0.5 text-ink-2">{about}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Rows with hairlines between them. */
export function Rows({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-line border-y border-line">{children}</ul>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="border-y border-line py-10">
      <p className="font-semibold">{title}</p>
      {children && <p className="mt-1 max-w-md text-ink-2">{children}</p>}
    </div>
  );
}

export function LoadingRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="divide-y divide-line border-y border-line" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="space-y-2.5 py-4">
          <div className="bone h-3.5" style={{ width: `${58 - ((i * 13) % 30)}%` }} />
          <div className="bone h-3 w-1/4" />
        </div>
      ))}
    </div>
  );
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <p role="alert" className="py-6 text-bad">
      {message}{' '}
      <button type="button" onClick={onRetry} className="font-medium underline underline-offset-4">
        Try again
      </button>
    </p>
  );
}
