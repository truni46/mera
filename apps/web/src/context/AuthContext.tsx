import { createContext, useContext, useCallback, useEffect, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { authClient } from '../lib/authClient';
import type { User } from '../types';

/** The Better Auth session user: `name`/`image` hold our `fullName`/`avatar`. */
interface SessionUser {
  id: string;
  email: string;
  name?: string | null;
  image?: string | null;
  username?: string | null;
  role?: string | null;
}

function toUser(user: SessionUser): User {
  return {
    id: user.id,
    email: user.email,
    username: user.username ?? null,
    fullName: user.name ?? null,
    role: user.role ?? null,
  };
}

interface AuthContextValue {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<boolean>;
  register: (email: string, password: string, fullName: string) => Promise<boolean>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const { data: session, isPending } = authClient.useSession();
  const navigate = useNavigate();

  const user = session?.user ? toUser(session.user as SessionUser) : null;

  const logout = useCallback(async () => {
    await authClient.signOut();
    navigate('/login', { replace: true });
  }, [navigate]);

  // A 401 from apiService means the session is gone; clear it and leave.
  useEffect(() => {
    const handleUnauthorized = () => {
      void logout();
    };
    window.addEventListener('auth:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('auth:unauthorized', handleUnauthorized);
  }, [logout]);

  const login = useCallback(async (email: string, password: string): Promise<boolean> => {
    const { error } = await authClient.signIn.email({ email, password });
    if (error) {
      throw new Error(error.message || 'Incorrect email or password');
    }
    return true;
  }, []);

  const register = useCallback(
    async (email: string, password: string, fullName: string): Promise<boolean> => {
      const { error } = await authClient.signUp.email({ email, password, name: fullName });
      if (error) {
        throw new Error(error.message || 'Could not create the account');
      }
      return true;
    },
    [],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: user !== null,
        isLoading: isPending,
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextValue => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
