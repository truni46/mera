import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, KeyRound, Loader2, TriangleAlert } from 'lucide-react';
import { authClient } from '../../lib/authClient';
import logger from '../../utils/logger';
import AuthShell from './AuthShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const MIN_PASSWORD_LENGTH = 8;

/**
 * Lands here from the emailed link, which arrives as `?token=` after Better Auth
 * validates it; `?error=INVALID_TOKEN` means the link expired or was reused.
 */
export default function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');

  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDone, setIsDone] = useState(false);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== confirmation) {
      setError('The passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const { error: resetError } = await authClient.resetPassword({
        newPassword: password,
        token: token ?? '',
      });
      if (resetError) throw new Error(resetError.message || 'Could not update the password');
      setIsDone(true);
    } catch (err) {
      logger.warn('Password reset failed', err);
      setError(err instanceof Error ? err.message : 'Could not update the password.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (token === null || token === '') {
    return (
      <AuthShell title="Link expired" subtitle="Reset links work once and expire after one hour.">
        <div className="text-center">
          <div className="mx-auto flex size-11 items-center justify-center rounded-full bg-amber-50 text-amber-600">
            <TriangleAlert className="size-5" />
          </div>
          <p className="text-text-secondary mt-4 text-sm leading-relaxed">
            This reset link is invalid or has already been used. Request a new one and open it in
            this browser.
          </p>
          <Button asChild className="mt-5 h-10 w-full text-sm font-semibold shadow-sm">
            <Link to="/forgot-password">Request a new link</Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  if (isDone) {
    return (
      <AuthShell title="Password updated" subtitle="You can sign in with the new password now.">
        <div className="text-center">
          <div className="bg-primary-light text-primary mx-auto flex size-11 items-center justify-center rounded-full">
            <KeyRound className="size-5" />
          </div>
          <p className="text-text-secondary mt-4 text-sm leading-relaxed">
            Other devices were signed out. Use your new password to continue.
          </p>
          <Button asChild className="mt-5 h-10 w-full text-sm font-semibold shadow-sm">
            <Link to="/login">Sign in</Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Set a new password" subtitle="Choose something you have not used before.">
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="password" className="text-text-primary text-xs font-medium">
            New password
          </Label>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
              autoComplete="new-password"
              className="h-10 pr-10"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((visible) => !visible)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="text-text-muted hover:text-text-primary absolute inset-y-0 right-0 flex w-10 items-center justify-center transition-colors"
            >
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="confirmation" className="text-text-primary text-xs font-medium">
            Confirm password
          </Label>
          <Input
            id="confirmation"
            type="password"
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            placeholder="Repeat the new password"
            autoComplete="new-password"
            className="h-10"
            required
          />
        </div>

        <Button
          type="submit"
          size="lg"
          className="mt-1 h-10 w-full text-sm font-semibold shadow-sm"
          disabled={isSubmitting}
        >
          {isSubmitting ? (
            <>
              <Loader2 className="animate-spin" />
              Updating...
            </>
          ) : (
            'Update password'
          )}
        </Button>

        {error && <p className="text-center text-sm text-red-600">{error}</p>}
      </form>

      <p className="text-text-secondary mt-5 text-center text-sm">
        Need a different link?{' '}
        <Link to="/forgot-password" className="text-primary font-semibold hover:underline">
          Start over
        </Link>
      </p>
    </AuthShell>
  );
}
