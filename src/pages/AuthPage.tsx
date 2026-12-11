import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Globe, Moon, Sun, UserCheck, X } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { AdBanner } from '../components/AdBanner';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import type { RecentAccountRecord } from '../types/banglabook';
import { t } from '../utils/i18n';

const RECENT_ACCOUNTS_KEY = 'bb_recent_accounts';

function loadRecentAccounts(): RecentAccountRecord[] {
  try {
    const raw = localStorage.getItem(RECENT_ACCOUNTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as RecentAccountRecord[]) : [];
  } catch {
    return [];
  }
}

interface AuthPageProps {
  initialMode?: 'login' | 'register';
}

export function AuthPage({ initialMode = 'login' }: AuthPageProps) {
  const { signInWithEmail, registerWithEmail, signInWithGoogle, signInAsGuest } = useAuth();
  const { theme, setTheme, language, setLanguage } = useApp();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  useEffect(() => {
    setMode(initialMode);
    setError('');
  }, [initialMode]);
  const [firstName, setFirstName] = useState('');
  const [surname, setSurname] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState<'Female' | 'Male' | 'Custom'>('Male');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [recentAccounts, setRecentAccounts] = useState<RecentAccountRecord[]>(() =>
    loadRecentAccounts()
  );
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  function handleSelectRecent(acc: RecentAccountRecord) {
    setMode('login');
    setEmail(acc.email);
    setError('');
    window.setTimeout(() => {
      passwordInputRef.current?.focus();
    }, 30);
  }

  function handleRemoveRecent(uid: string) {
    setRecentAccounts((prev) => {
      const next = prev.filter((item) => item.uid !== uid);
      try {
        localStorage.setItem(RECENT_ACCOUNTS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError('Please enter your email and password.');
      return;
    }
    const fullName = `${firstName.trim()} ${surname.trim()}`.trim();
    if (mode === 'register' && (!firstName.trim() || !surname.trim())) {
      setError('Please enter your first name and surname.');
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
        await registerWithEmail(fullName, email, password);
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

  async function handleGuest() {
    setError('');
    setLoading(true);
    try {
      await signInAsGuest();
      navigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Temporary Guest access failed.');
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
          {theme === 'dark' ? t(language, 'lightModeLabel') : t(language, 'darkModeLabel')}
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

          {mode === 'login' && recentAccounts.length > 0 && (
            <div className="pt-2 max-w-lg mx-auto lg:mx-0">
              <p className="text-xs font-bold uppercase tracking-wide text-[#65676B] dark:text-[#B0B3B8] mb-2 flex items-center justify-center lg:justify-start gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-[#0866FF]" />
                <span>{t(language, 'quickAccountSwitcher')}</span>
              </p>
              <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2.5">
                {recentAccounts.map((acc) => (
                  <div
                    key={acc.uid}
                    className="relative group bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-xs hover:shadow-md transition-shadow"
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectRecent(acc)}
                      className="flex items-center gap-2.5 px-3 py-2 pr-7 text-left"
                    >
                      <Avatar name={acc.name} fileId={acc.avatarFileId} size="sm" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-[#050505] dark:text-[#E4E6EB] truncate max-w-[140px]">
                          {acc.name}
                        </p>
                        <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8] truncate max-w-[140px]">
                          {acc.email}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${acc.name} from recent logins`}
                      onClick={() => handleRemoveRecent(acc.uid)}
                      className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C] text-[#65676B] dark:text-[#B0B3B8] hover:text-[#050505] flex items-center justify-center"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Auth Card */}
        <div className="lg:col-span-5">
          <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-md p-5 sm:p-6 space-y-4">
            <form onSubmit={handleSubmit} className="space-y-3">
              {mode === 'register' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="auth-first-name" className="sr-only">
                        {t(language, 'firstName')}
                      </label>
                      <input
                        id="auth-first-name"
                        type="text"
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        placeholder={t(language, 'firstName')}
                        required
                        className="w-full h-11 px-3.5 rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none focus:ring-2 focus:ring-[#0866FF]"
                      />
                    </div>
                    <div>
                      <label htmlFor="auth-surname" className="sr-only">
                        {t(language, 'surname')}
                      </label>
                      <input
                        id="auth-surname"
                        type="text"
                        value={surname}
                        onChange={(e) => setSurname(e.target.value)}
                        placeholder={t(language, 'surname')}
                        required
                        className="w-full h-11 px-3.5 rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none focus:ring-2 focus:ring-[#0866FF]"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="auth-dob" className="block text-[11px] font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                      {t(language, 'dateOfBirth')}
                    </label>
                    <input
                      id="auth-dob"
                      type="date"
                      value={dob}
                      onChange={(e) => setDob(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none focus:ring-2 focus:ring-[#0866FF]"
                    />
                  </div>

                  <div>
                    <p className="text-[11px] font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                      {t(language, 'gender')}
                    </p>
                    <div className="grid grid-cols-3 gap-2">
                      {(['Female', 'Male', 'Custom'] as const).map((option) => (
                        <label
                          key={option}
                          className={`flex items-center justify-between px-2.5 py-2 rounded-lg border text-xs font-medium cursor-pointer ${
                            gender === option
                              ? 'border-[#0866FF] bg-[#E7F3FF]/60 dark:bg-[#0866FF]/20 text-[#050505] dark:text-[#E4E6EB]'
                              : 'border-black/15 dark:border-white/15 text-[#050505] dark:text-[#E4E6EB]'
                          }`}
                        >
                          <span>
                            {option === 'Female'
                              ? t(language, 'female')
                              : option === 'Male'
                                ? t(language, 'male')
                                : t(language, 'custom')}
                          </span>
                          <input
                            type="radio"
                            name="gender"
                            checked={gender === option}
                            onChange={() => setGender(option)}
                            className="accent-[#0866FF]"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="sr-only">
                  {t(language, 'emailAddress')}
                </label>
                <input
                  id="auth-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t(language, 'emailAddress')}
                  required
                  className="w-full h-12 px-4 rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-[#3A3B3C] text-[15px] text-[#050505] dark:text-[#E4E6EB] focus:outline-none focus:ring-2 focus:ring-[#0866FF]"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="sr-only">
                  {t(language, 'passwordLabel')}
                </label>
                <input
                  ref={passwordInputRef}
                  id="auth-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t(language, 'passwordLabel')}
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
                  ? t(language, 'pleaseWait')
                  : mode === 'login'
                    ? t(language, 'logIn')
                    : t(language, 'signUp')}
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
              {t(language, 'continueWithGoogle')}
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={handleGuest}
              className="w-full h-11 rounded-lg border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-sm font-bold text-emerald-700 dark:text-emerald-300 flex items-center justify-center gap-2 transition-colors"
            >
              <span>🚀</span>
              <span>{language === 'bn' ? 'গেস্ট হিসেবে প্রবেশ করুন (Anonymous Access)' : 'Continue as Guest (Anonymous Access)'}</span>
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
                  {t(language, 'createNewAccount')}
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
                  {t(language, 'alreadyHaveAccount')}
                </Link>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Guaranteed Visible Sponsored Partner Banner */}
      <div className="max-w-4xl w-full mx-auto my-4 px-4">
        <div className="hidden sm:block">
          <AdBanner format="728x90" className="w-full" />
        </div>
        <div className="block sm:hidden">
          <AdBanner format="320x50" className="w-full" />
        </div>
      </div>

      <footer className="max-w-5xl w-full mx-auto text-center text-xs text-[#65676B] dark:text-[#B0B3B8]">
        Banglabook © 2026 · English (US) · বাংলা
      </footer>
    </div>
  );
}
