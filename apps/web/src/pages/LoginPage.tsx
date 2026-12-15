import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { readRememberedEmail, storeRememberedEmail } from '../lib/rememberedEmail';
import AuthShell from './auth/AuthShell';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export default function LoginPage() {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState(readRememberedEmail);
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [rememberEmail, setRememberEmail] = useState(() => readRememberedEmail() !== '');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { login, register, isAuthenticated, isLoading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      navigate('/', { replace: true });
    }
  }, [isAuthenticated, isLoading, navigate]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);
    storeRememberedEmail(rememberEmail ? email.trim() : '');

    try {
      if (isLogin) {
        await login(email, password);
      } else {
        await register(email, password, fullName);
      }
      navigate('/');
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Authentication failed. Please check your credentials.';
      setError(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const switchMode = () => {
    setIsLogin(!isLogin);
    setError('');
  };

  return (
    <AuthShell
      title={isLogin ? 'Sign in to Mera' : 'Create your account'}
      subtitle={
        isLogin
          ? 'Welcome back. Pick up where you left off.'
          : 'Start learning with your own documents in minutes.'
      }
      footer={
        <p className="text-text-muted text-center text-sm leading-relaxed">
          By continuing, I agree to Mera's{' '}
          <Link
            to="/terms"
            className="text-text-secondary hover:text-text-primary underline underline-offset-2"
          >
            terms
          </Link>
          ,{' '}
          <Link
            to="/privacy"
            className="text-text-secondary hover:text-text-primary underline underline-offset-2"
          >
            privacy policy
          </Link>
          , and{' '}
          <Link
            to="/cookies"
            className="text-text-secondary hover:text-text-primary underline underline-offset-2"
          >
            cookie policy
          </Link>
          .
        </p>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {!isLogin && (
          <div className="space-y-1.5">
            <Label htmlFor="fullName" className="text-text-primary text-xs font-medium">
              Full name
            </Label>
            <Input
              id="fullName"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="John Doe"
              autoComplete="name"
              className="h-10"
              required={!isLogin}
            />
          </div>
        )}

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

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="password" className="text-text-primary text-xs font-medium">
              Password
            </Label>
            {isLogin && (
              <Link
                to="/forgot-password"
                className="text-primary text-xs font-medium hover:underline"
              >
                Forgot password?
              </Link>
            )}
          </div>
          <div className="relative">
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete={isLogin ? 'current-password' : 'new-password'}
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

        <div className="flex items-center gap-2.5 pt-1">
          <Checkbox
            id="remember"
            checked={rememberEmail}
            onCheckedChange={(checked) => setRememberEmail(checked === true)}
          />
          <Label
            htmlFor="remember"
            className="text-text-secondary cursor-pointer text-xs font-normal"
          >
            Save email and login method on this device
          </Label>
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
              Processing...
            </>
          ) : isLogin ? (
            'Sign in'
          ) : (
            'Create account'
          )}
        </Button>

        {error && <p className="text-center text-sm text-red-600">{error}</p>}
      </form>

      <div className="mt-5 space-y-2.5 text-center">
        <p className="text-text-secondary text-sm">
          {isLogin ? "Don't have an account?" : 'Already have an account?'}{' '}
          <button
            type="button"
            onClick={switchMode}
            className="text-primary font-semibold hover:underline"
          >
            {isLogin ? 'Sign up' : 'Sign in'}
          </button>
        </p>

        <details className="group text-sm">
          <summary className="text-primary inline-flex cursor-pointer list-none font-medium hover:underline [&::-webkit-details-marker]:hidden">
            Trouble signing in?
          </summary>
          <p className="text-text-secondary mt-2 text-xs leading-relaxed">
            Double-check your email and password, then try again. If you forgot your password, use
            “Forgot password?” above to reset it. Still stuck? Contact your workspace administrator.
          </p>
        </details>
      </div>
    </AuthShell>
  );
}
