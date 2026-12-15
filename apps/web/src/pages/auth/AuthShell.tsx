import type { ReactNode } from 'react';
import logo from '../../assets/logo.svg';

interface AuthShellProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}

/** Centered card shell shared by the sign-in, sign-up, and password-reset screens. */
export default function AuthShell({ title, subtitle, children, footer }: AuthShellProps) {
  return (
    <div className="bg-app-bg h-full overflow-y-auto">
      <div className="flex min-h-full flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-[430px]">
          <header className="mb-6 flex flex-col items-center gap-4 text-center">
            <img src={logo} alt="Mera" className="h-8 w-auto" />
            <div>
              <h1 className="text-text-primary text-[1.55rem] leading-tight font-semibold tracking-tight">
                {title}
              </h1>
              {subtitle !== undefined && (
                <p className="text-text-secondary mt-1.5 text-sm">{subtitle}</p>
              )}
            </div>
          </header>

          <div className="border-border bg-page rounded-2xl border p-6 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_12px_28px_-16px_rgba(16,24,40,0.18)] sm:p-7">
            {children}
          </div>

          {footer !== undefined && <div className="mt-6">{footer}</div>}
        </div>
      </div>
    </div>
  );
}
