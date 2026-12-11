import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { auth, db, googleProvider } from '../firebase';
import { ensureUserProfile, updateUserProfileFields, upsertUserSession } from '../services/firestoreService';
import type { RecentAccountRecord, UserProfile } from '../types/banglabook';
import { upsertRecentAccount } from '../utils/banglabookLogic';
import { PROFILE_UPDATED_EVENT, upsertCachedUserProfile } from '../utils/localCache';

const RECENT_ACCOUNTS_KEY = 'bb_recent_accounts';
const DEVICE_SESSION_KEY = 'bb_device_session_id';
const pendingRegistrationNames = new Map<string, string>();

export function getOrCreateDeviceSessionId(): string {
  if (typeof window === 'undefined') return 'web_session';
  const existing = window.localStorage.getItem(DEVICE_SESSION_KEY);
  if (existing && /^[a-zA-Z0-9_\-]+$/.test(existing)) return existing;
  const created = `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  window.localStorage.setItem(DEVICE_SESSION_KEY, created);
  return created;
}

function detectBrowserLabel(): { browser: string; platform: string; deviceLabel: string } {
  if (typeof navigator === 'undefined') {
    return { browser: 'Web Browser', platform: 'Desktop', deviceLabel: 'Banglabook Web' };
  }
  const ua = navigator.userAgent || '';
  const browser = ua.includes('Edg')
    ? 'Microsoft Edge'
    : ua.includes('Chrome')
      ? 'Google Chrome'
      : ua.includes('Firefox')
        ? 'Mozilla Firefox'
        : ua.includes('Safari')
          ? 'Safari'
          : 'Web Browser';
  const platform = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad/i.test(ua)
      ? 'iOS'
      : /Mac/i.test(ua)
        ? 'macOS'
        : /Win/i.test(ua)
          ? 'Windows'
          : 'Linux/Web';
  return {
    browser,
    platform,
    deviceLabel: `${browser} on ${platform}`,
  };
}

function persistRecentAccount(profile: UserProfile, email: string) {
  if (typeof window === 'undefined' || !email) return;
  try {
    const raw = window.localStorage.getItem(RECENT_ACCOUNTS_KEY);
    const parsed = raw ? (JSON.parse(raw) as RecentAccountRecord[]) : [];
    const next = upsertRecentAccount(Array.isArray(parsed) ? parsed : [], {
      uid: profile.uid,
      email,
      name: profile.name,
      avatarFileId: profile.avatarFileId || '',
      lastSignedInMs: Date.now(),
    });
    window.localStorage.setItem(RECENT_ACCOUNTS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  profileError: string | null;
  authReady: boolean;
  currentSessionId: string;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (name: string, email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInAsGuest: () => Promise<void>;
  retryProfileInit: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [currentSessionId] = useState<string>(() => getOrCreateDeviceSessionId());

  async function initUserProfile(user: User): Promise<void> {
    setProfileError(null);
    const emailKey = (user.email || '').trim().toLowerCase();
    const pendingName = emailKey ? pendingRegistrationNames.get(emailKey) : undefined;
    const resolvedName =
      pendingName || user.displayName || user.email?.split('@')[0] || 'Banglabook Member';

    try {
      const ensured = await ensureUserProfile({
        uid: user.uid,
        name: resolvedName,
        email: user.email || '',
      });
      const cached = upsertCachedUserProfile(ensured);
      setProfile(cached);
      persistRecentAccount(cached, user.email || '');
      const deviceInfo = detectBrowserLabel();
      await upsertUserSession(user.uid, {
        id: currentSessionId,
        ...deviceInfo,
      }).catch(() => undefined);
    } catch (err) {
      console.warn('Firestore user profile fetch encountered an error, activating local cached profile:', err);
      let fallback: UserProfile | null = null;
      try {
        const raw = localStorage.getItem(`bb_profile_${user.uid}`);
        if (raw) fallback = JSON.parse(raw);
      } catch {}

      if (!fallback) {
        const cleanName = (user.displayName || user.email?.split('@')[0] || 'Banglabook Member').slice(0, 100);
        fallback = {
          uid: user.uid,
          name: cleanName,
          nameLower: cleanName.toLowerCase(),
          username: cleanName.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 24) || 'user',
          avatarFileId: '',
          coverFileId: '',
          bio: '',
          work: '',
          education: '',
          hometown: '',
          relationshipStatus: '',
          defaultAudience: 'Public',
          language: 'en',
          theme: 'light',
          visibility: 'public',
        };
      }
      const savedFallback = upsertCachedUserProfile(fallback);
      setProfile(savedFallback);
      persistRecentAccount(savedFallback, user.email || '');
      setProfileError(
        err instanceof Error ? err.message : 'Cloud Firestore is unreachable. Running in local cached mode.'
      );
    }
  }

  useEffect(() => {
    let unsubProfile: (() => void) | undefined;
    let unsubSession: (() => void) | undefined;

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (unsubProfile) {
        unsubProfile();
        unsubProfile = undefined;
      }
      if (unsubSession) {
        unsubSession();
        unsubSession = undefined;
      }

      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setProfileError(null);
        setAuthReady(true);
        return;
      }

      try {
        await initUserProfile(user);

        try {
          unsubProfile = onSnapshot(
            doc(db, 'users', user.uid),
            (snap) => {
              if (snap.exists()) {
                const p = snap.data() as UserProfile;
                const saved = upsertCachedUserProfile(p);
                setProfile(saved);
                setProfileError(null);
                persistRecentAccount(saved, user.email || '');
              }
            },
            (err) => {
              console.warn('Real-time profile listener offline:', err);
            }
          );
        } catch {
          // ignore snapshot initialization failures in offline mode
        }

        try {
          unsubSession = onSnapshot(
            doc(db, 'users', user.uid, 'sessions', currentSessionId),
            (snap) => {
              if (snap.exists()) {
                const data = snap.data() as { revoked?: boolean };
                if (data.revoked) {
                  signOut(auth).catch(() => undefined);
                }
              }
            },
            () => {
              // ignore non-fatal session listener errors
            }
          );
        } catch {
          // ignore session listener error
        }
      } catch (err) {
        console.error('Failed to initialize user session:', err);
      } finally {
        setAuthReady(true);
      }
    });

    return () => {
      unsubAuth();
      if (unsubProfile) unsubProfile();
      if (unsubSession) unsubSession();
    };
  }, [currentSessionId]);

  useEffect(() => {
    const onProfileUpdated = (event: Event) => {
      const updated = (event as CustomEvent<UserProfile>).detail;
      if (!updated || !updated.uid) return;
      setProfile((prev) => {
        if (!prev || prev.uid !== updated.uid) return prev;
        const merged = { ...prev, ...updated };
        if (firebaseUser?.email) {
          persistRecentAccount(merged, firebaseUser.email);
        }
        return merged;
      });
    };
    window.addEventListener(PROFILE_UPDATED_EVENT, onProfileUpdated);
    return () => window.removeEventListener(PROFILE_UPDATED_EVENT, onProfileUpdated);
  }, [firebaseUser?.email]);

  async function signInWithEmail(email: string, password: string) {
    await signInWithEmailAndPassword(auth, email.trim(), password);
  }

  async function registerWithEmail(name: string, email: string, password: string) {
    const cleanName = name.trim() || email.trim().split('@')[0] || 'Banglabook Member';
    const cleanEmail = email.trim();
    pendingRegistrationNames.set(cleanEmail.toLowerCase(), cleanName);
    try {
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
      await updateProfile(cred.user, { displayName: cleanName }).catch(() => undefined);
      try {
        const ensured = await ensureUserProfile({
          uid: cred.user.uid,
          name: cleanName,
          email: cleanEmail,
        });
        if (ensured.name !== cleanName) {
          await updateUserProfileFields(cred.user.uid, { name: cleanName }).catch(() => undefined);
        }
      } catch (err) {
        console.warn('Profile creation deferred offline during registration:', err);
      }
    } finally {
      pendingRegistrationNames.delete(cleanEmail.toLowerCase());
    }
  }

  async function signInWithGoogle() {
    const cred = await signInWithPopup(auth, googleProvider);
    try {
      await ensureUserProfile({
        uid: cred.user.uid,
        name: cred.user.displayName || cred.user.email?.split('@')[0] || 'Banglabook Member',
        email: cred.user.email || '',
      });
    } catch (err) {
      console.warn('Profile sync deferred offline during Google sign-in:', err);
    }
  }

  async function signInAsGuest() {
    const cred = await signInAnonymously(auth);
    const guestName = `Guest_${Math.random().toString(36).slice(2, 6)}`;
    try {
      await ensureUserProfile({
        uid: cred.user.uid,
        name: guestName,
        email: `${cred.user.uid}@guest.local`,
      });
    } catch (err) {
      console.warn('Guest profile sync deferred:', err);
    }
  }

  async function retryProfileInit() {
    if (!auth.currentUser) return;
    try {
      await initUserProfile(auth.currentUser);
    } catch (err) {
      console.error('Failed to initialize user profile:', err);
      setProfileError(
        err instanceof Error ? err.message : 'Unable to connect to Cloud Firestore.'
      );
    }
  }

  async function logout() {
    await signOut(auth);
  }

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        profileError,
        authReady,
        currentSessionId,
        signInWithEmail,
        registerWithEmail,
        signInWithGoogle,
        signInAsGuest,
        retryProfileInit,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
