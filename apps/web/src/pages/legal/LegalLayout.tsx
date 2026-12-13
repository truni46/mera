import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

interface LegalLayoutProps {
  title: string;
  updatedAt: string;
  intro: ReactNode;
  children: ReactNode;
}

/** Public shell shared by the legal documents so their text stays easy to edit. */
export default function LegalLayout({ title, updatedAt, intro, children }: LegalLayoutProps) {
  return (
    <div className="bg-app-bg h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
        <Link
          to="/login"
          className="text-text-secondary hover:text-text-primary mb-5 inline-flex items-center gap-1.5 text-sm font-medium transition-colors"
        >
          <ArrowLeft className="size-4" />
          Back to sign in
        </Link>

        <article className="border-border bg-page rounded-2xl border p-6 shadow-sm sm:p-9">
          <header className="border-border border-b pb-5">
            <h1 className="text-text-primary text-2xl font-semibold tracking-tight">{title}</h1>
            <p className="text-text-muted mt-1.5 text-xs">Last updated {updatedAt}</p>
            <div className="text-text-secondary mt-3 text-sm leading-relaxed">{intro}</div>
          </header>

          <div className="mt-6 space-y-6">{children}</div>
        </article>

        <p className="text-text-muted mt-5 text-center text-xs">
          Questions about this document? Contact your workspace administrator.
        </p>
      </div>
    </div>
  );
}

export function LegalSection({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-text-primary text-base font-semibold">{heading}</h2>
      <div className="text-text-secondary mt-2 space-y-2 text-sm leading-relaxed [&_li]:ml-5 [&_ul]:list-disc [&_ul]:space-y-1">
        {children}
      </div>
    </section>
  );
}
