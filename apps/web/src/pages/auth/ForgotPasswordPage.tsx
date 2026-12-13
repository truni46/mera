import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Loader2, MailCheck } from 'lucide-react';
import { authClient } from '../../lib/authClient';
import { readRememberedEmail } from '../../lib/rememberedEmail';
import logger from '../../utils/logger';
import AuthShell from './AuthShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/**
 * Requests a password-reset email. The response is always the same shape so the
 * screen cannot be used to probe which addresses have an account.
 */
export default function ForgotPasswordPage() {
  const [email, setEmail] = useState(readRememberedEmail);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSent, setIsSent] = useState(false);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);

    try {
      const { error: resetError } = await authClient.requestPasswordReset({
        email: email.trim(),
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (resetError) throw new Error(resetError.message || 'Could not send the reset link');
      setIsSent(true);
    } catch (err) {
      logger.warn('Password reset request failed', err);
      setError(err instanceof Error ? err.message : 'Could not send the reset link.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isSent) {
    return (
      <AuthShell
        title="Check your inbox"
        subtitle="One more step and you are back in."
        footer={
          <p className="text-text-muted text-center text-xs leading-relaxed">
            The link expires after one hour. If it does not arrive, check your spam folder or try
            again.
          </p>
        }
      >
        <div className="text-center">
          <div className="bg-primary-light text-primary mx-auto flex size-11 items-center justify-center rounded-full">
            <MailCheck className="size-5" />
          </div>
          <p className="text-text-secondary mt-4 text-sm leading-relaxed">
            If an account exists for{' '}
            <span className="text-text-primary font-medium">{email.trim()}</span>, we sent a link to
            reset your password.
          </p>
          <Button asChild variant="outline" className="mt-5 h-10 w-full text-sm font-medium">
            <Link to="/login">
              <ArrowLeft className="size-4" />
              Back to sign in
            </Link>
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter the email for your account and we will send a reset link."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="email" className="text-text-primary text-xs font-medium">
            Email
          </Label>
          <Input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            autoComplete="email"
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
              Sending...
            </>
          ) : (
            'Send reset link'
          )}
        </Button>

        {error && <p className="text-center text-sm text-red-600">{error}</p>}
      </form>

      <p className="text-text-secondary mt-5 text-center text-sm">
        Remembered it?{' '}
        <Link to="/login" className="text-primary font-semibold hover:underline">
          Back to sign in
        </Link>
      </p>
    </AuthShell>
  );
}
