import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Globe, Moon, Sun } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { t } from '../utils/i18n';

interface AuthPageProps {
  initialMode?: 'login' | 'register';
}

export function AuthPage({ initialMode = 'login' }: AuthPageProps) {
  const { signInWithEmail, registerWithEmail, signInWithGoogle } = useAuth();
  const { theme, setTheme, language, setLanguage } = useApp();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  useEffect(() => {
    setMode(initialMode);
    setError('');
  }, [initialMode]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError('Please enter your email and password.');
      return;
    }
    if (mode === 'register' && !name.trim()) {
      setError('Please enter your full name.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(email, password);
      } else {
        await registerWithEmail(name, email, password);
      }
      navigate('/');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      if (msg.includes('auth/operation-not-allowed')) {
        setError(
          'Email/Password sign-in is not yet enabled in Firebase Console. Use Continue with Google or enable Email/Password under Authentication -> Sign-in method.'
        );
      } else if (msg.includes('auth/invalid-credential') || msg.includes('auth/wrong-password')) {
        setError('Invalid email or password.');
      } else if (msg.includes('auth/email-already-in-use')) {
        setError('An account with this email already exists.');
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogle() {
    setError('');
    setLoading(true);
    try {
      await signInWithGoogle();
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F0F2F5] dark:bg-[#18191A] flex flex-col justify-between px-4 py-8">
      <div className="max-w-5xl w-full mx-auto flex justify-end gap-2">
        <button
          type="button"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 text-xs font-semibold text-[#050505] dark:text-[#E4E6EB] flex items-center gap-1.5"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          {theme === 'dark' ? 'Light' : 'Dark'}
        </button>
        <button
          type="button"
          onClick={() => setLanguage(language === 'en' ? 'bn' : 'en')}
          className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 text-xs font-semibold text-[#050505] dark:text-[#E4E6EB] flex items-center gap-1.5"
        >
          <Globe className="w-3.5 h-3.5" />
          {language === 'en' ? 'বাংলা' : 'English'}
        </button>
      </div>

      <main className="max-w-5xl w-full mx-auto my-auto py-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        {/* Left Brand Column */}
        <div className="lg:col-span-7 text-center lg:text-left space-y-4">
          <div className="inline-flex items-center gap-3">
            <span className="w-12 h-12 rounded-full bg-[#0866FF] text-white flex items-center justify-center font-extrabold text-3xl shadow-sm">
              b
            </span>
            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-[#0866FF]">
              {t(language, 'brand')}
            </h1>
          </div>
          <p className="text-xl sm:text-2xl leading-snug text-[#050505] dark:text-[#E4E6EB] max-w-lg mx-auto lg:mx-0 text-balance">
            {t(language, 'tagline')}
          </p>
        </div>

        {/* Right Auth Card */}
        <div className="lg:col-span-5">
          <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-md p-5 sm:p-6 space-y-4">
            <form onSubmit={handleSubmit} className="space-y-3">
              {mode === 'register' && (
                <div>
                  <label htmlFor="auth-name" className="sr-only">
                    Full name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Full name"
                    required
                    className="w-full h-12 px-4 rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-[#3A3B3C] text-[15px] text-[#050505] dark:text-[#E4E6EB] focus:outline-none focus:ring-2 focus:ring-[#0866FF]"
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="sr-only">
                  Email address
                </label>
                <input
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  required
                  className="w-full h-12 px-4 rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-[#3A3B3C] text-[15px] text-[#050505] dark:text-[#E4E6EB] focus:outline-none focus:ring-2 focus:ring-[#0866FF]"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="sr-only">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  required
                  className="w-full h-12 px-4 rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-[#3A3B3C] text-[15px] text-[#050505] dark:text-[#E4E6EB] focus:outline-none focus:ring-2 focus:ring-[#0866FF]"
                />
              </div>

              {error && (
                <p
                  role="alert"
                  className="text-xs font-medium text-[#E41E3F] bg-[#E41E3F]/10 px-3 py-2 rounded-lg"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-12 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white font-bold text-base transition-colors disabled:opacity-60"
              >
                {loading
                  ? 'Please wait...'
                  : mode === 'login'
                    ? 'Log In'
                    : 'Sign Up'}
              </button>
            </form>

            <button
              type="button"
              disabled={loading}
              onClick={handleGoogle}
              className="w-full h-11 rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-[#3A3B3C] hover:bg-[#F0F2F5] dark:hover:bg-[#4E4F50] text-sm font-semibold text-[#050505] dark:text-[#E4E6EB] flex items-center justify-center gap-2 transition-colors"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              Continue with Google
            </button>

            <div className="pt-3 border-t border-black/10 dark:border-white/10 text-center">
              {mode === 'login' ? (
                <Link
                  to="/register"
                  onClick={() => {
                    setMode('register');
                    setError('');
                  }}
                  className="inline-block px-5 py-2.5 rounded-lg bg-[#42B72A] hover:bg-[#36A420] text-white font-bold text-sm transition-colors"
                >
                  Create new account
                </Link>
              ) : (
                <Link
                  to="/login"
                  onClick={() => {
                    setMode('login');
                    setError('');
                  }}
                  className="text-sm font-semibold text-[#0866FF] hover:underline"
                >
                  Already have an account? Log In
                </Link>
              )}
            </div>
          </div>
        </div>
      </main>

      <footer className="max-w-5xl w-full mx-auto text-center text-xs text-[#65676B] dark:text-[#B0B3B8]">
        Banglabook © 2026 · English (US) · বাংলা
      </footer>
    </div>
  );
}
