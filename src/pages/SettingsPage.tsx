import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { sendEmailVerification, updatePassword } from 'firebase/auth';
import {
  BadgeCheck,
  Check,
  Download,
  Globe,
  Laptop,
  Lock,
  Moon,
  Settings as SettingsIcon,
  Shield,
  ShieldAlert,
  Sun,
  X,
} from 'lucide-react';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import {
  exportUserInformationJson,
  reviewVerificationRequest,
  revokeUserSession,
  submitVerificationRequest,
  toggleVerifiedDirect,
  updateUserProfileFields,
} from '../services/firestoreService';
import type {
  AudienceType,
  BanglabookPage,
  UserSessionInfo,
  VerificationRequest,
} from '../types/banglabook';
import {
  formatRelativeTime,
  isBanglabookAdminEmail,
  timestampToMs,
  validateProfileUpdate,
} from '../utils/banglabookLogic';
import { t } from '../utils/i18n';

interface SettingsPageProps {
  initialSection?: 'general' | 'verified' | 'admin';
}

export function SettingsPage({ initialSection = 'general' }: SettingsPageProps) {
  const { firebaseUser, profile } = useAuth();
  const { theme, setTheme, language, setLanguage, allUsers } = useApp();

  const [name, setName] = useState(profile?.name || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [defaultAudience, setDefaultAudience] = useState<AudienceType>(
    profile?.defaultAudience || 'Public'
  );
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Active sessions & Data Export
  const [sessions, setSessions] = useState<UserSessionInfo[]>([]);
  const [exporting, setExporting] = useState(false);
  const currentSessionId =
    typeof window !== 'undefined' ? localStorage.getItem('bb_device_session_id') || '' : '';

  // Verification Requests
  const [ownedPages, setOwnedPages] = useState<BanglabookPage[]>([]);
  const [allPages, setAllPages] = useState<BanglabookPage[]>([]);
  const [myRequests, setMyRequests] = useState<VerificationRequest[]>([]);
  const [adminRequests, setAdminRequests] = useState<VerificationRequest[]>([]);
  const [verTargetKey, setVerTargetKey] = useState<string>('user');
  const [verCategory, setVerCategory] = useState('Creator / Public Figure');
  const [verReason, setVerReason] = useState('');
  const [submittingVer, setSubmittingVer] = useState(false);

  const isAdmin = isBanglabookAdminEmail(firebaseUser?.email);

  useEffect(() => {
    if (!profile) return;
    const unsubSess = onSnapshot(
      collection(db, 'users', profile.uid, 'sessions'),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as UserSessionInfo)
          .sort((a, b) => timestampToMs(b.lastActiveAt) - timestampToMs(a.lastActiveAt));
        setSessions(list);
      },
      () => setSessions([])
    );

    const unsubMyPages = onSnapshot(
      query(collection(db, 'pages'), where('ownerId', '==', profile.uid)),
      (snap) => setOwnedPages(snap.docs.map((d) => d.data() as BanglabookPage)),
      () => setOwnedPages([])
    );

    const unsubMyReqs = onSnapshot(
      query(collection(db, 'verification_requests'), where('uid', '==', profile.uid)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as VerificationRequest)
          .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));
        setMyRequests(list);
      },
      () => setMyRequests([])
    );

    return () => {
      unsubSess();
      unsubMyPages();
      unsubMyReqs();
    };
  }, [profile]);

  useEffect(() => {
    if (!isAdmin) return;
    const unsubAllReqs = onSnapshot(
      query(collection(db, 'verification_requests'), orderBy('createdAt', 'desc'), limit(60)),
      (snap) => setAdminRequests(snap.docs.map((d) => d.data() as VerificationRequest)),
      () => setAdminRequests([])
    );
    const unsubAllPages = onSnapshot(
      query(collection(db, 'pages'), orderBy('createdAt', 'desc'), limit(40)),
      (snap) => setAllPages(snap.docs.map((d) => d.data() as BanglabookPage)),
      () => setAllPages([])
    );
    return () => {
      unsubAllReqs();
      unsubAllPages();
    };
  }, [isAdmin]);

  if (!profile) return null;

  async function handleSaveGeneral(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setStatusMsg('');
    setErrorMsg('');

    const check = validateProfileUpdate({ name, bio });
    if (!check.valid) {
      setErrorMsg(check.error || 'Invalid input');
      return;
    }

    setSaving(true);
    try {
      await updateUserProfileFields(profile.uid, {
        name,
        bio,
        defaultAudience,
      });
      setStatusMsg('Settings saved successfully.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdatePassword(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser) return;
    setStatusMsg('');
    setErrorMsg('');
    if (newPassword.length < 6) {
      setErrorMsg('New password must be at least 6 characters.');
      return;
    }

    setSaving(true);
    try {
      await updatePassword(firebaseUser, newPassword);
      setNewPassword('');
      setStatusMsg('Password updated successfully.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to update password. Please re-authenticate and try again.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDownloadData() {
    if (!profile || exporting) return;
    setExporting(true);
    setErrorMsg('');
    try {
      const bundle = await exportUserInformationJson(profile.uid);
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'banglabook-my-data.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatusMsg('Your Banglabook data export has been downloaded.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to export data.');
    } finally {
      setExporting(false);
    }
  }

  async function handleSubmitVerification(e: React.FormEvent) {
    e.preventDefault();
    if (!profile || !verReason.trim() || submittingVer) return;
    setSubmittingVer(true);
    setErrorMsg('');
    try {
      const selectedPage =
        verTargetKey !== 'user' ? ownedPages.find((p) => p.id === verTargetKey) : undefined;
      await submitVerificationRequest({
        uid: profile.uid,
        name: selectedPage ? selectedPage.name : profile.name,
        targetType: selectedPage ? 'page' : 'user',
        targetId: selectedPage ? selectedPage.id : profile.uid,
        category: verCategory,
        reason: verReason,
      });
      setVerReason('');
      setStatusMsg('Verification request submitted for admin review.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to submit verification request.');
    } finally {
      setSubmittingVer(false);
    }
  }

  return (
    <div className="max-w-3xl mx-auto px-3 sm:px-6 py-5 space-y-4">
      {initialSection === 'admin' && (
        <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-xl font-extrabold flex items-center gap-2">
              <ShieldAlert className="w-6 h-6 text-[#0866FF]" />
              <span>Banglabook Admin Console</span>
            </h1>
            <Link to="/settings" className="text-xs font-semibold text-[#0866FF] hover:underline">
              Back to Settings
            </Link>
          </div>

          {!isAdmin ? (
            <div className="p-4 rounded-xl bg-[#E41E3F]/10 text-sm text-[#E41E3F] font-medium">
              Admin verification privileges are restricted to the Banglabook platform administrator.
              You can apply for a Blue Verified Badge in{' '}
              <Link to="/settings/verified" className="underline font-bold">
                Verified Badge Settings
              </Link>
              .
            </div>
          ) : (
            <div className="space-y-5">
              <div>
                <h2 className="text-sm font-bold mb-2">
                  Verification Requests ({adminRequests.length})
                </h2>
                {adminRequests.length === 0 ? (
                  <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                    No verification requests submitted yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {adminRequests.map((req) => (
                      <div
                        key={req.id}
                        className="p-3 rounded-xl border border-black/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-bold flex items-center gap-1.5">
                            <span>{req.name}</span>
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] font-semibold uppercase">
                              {req.targetType}
                            </span>
                            <span
                              className={`text-[11px] px-2 py-0.5 rounded-full font-semibold capitalize ${
                                req.status === 'approved'
                                  ? 'bg-[#16A34A]/15 text-[#16A34A]'
                                  : req.status === 'rejected'
                                    ? 'bg-[#E41E3F]/15 text-[#E41E3F]'
                                    : 'bg-[#F59E0B]/15 text-[#D97706]'
                              }`}
                            >
                              {req.status}
                            </span>
                          </p>
                          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-0.5">
                            {req.category} — {req.reason}
                          </p>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              void reviewVerificationRequest({ request: req, status: 'approved' })
                            }
                            className="px-3 py-1.5 rounded-lg bg-[#0866FF] text-white text-xs font-semibold flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void reviewVerificationRequest({ request: req, status: 'rejected' })
                            }
                            className="px-3 py-1.5 rounded-lg bg-[#E41E3F]/10 text-[#E41E3F] text-xs font-semibold flex items-center gap-1"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-black/10 dark:border-white/10">
                <h2 className="text-sm font-bold mb-2">Direct Badge Directory (Users &amp; Pages)</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-72 overflow-y-auto">
                  {allUsers.map((u) => (
                    <div
                      key={u.uid}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C]"
                    >
                      <span className="text-xs font-bold truncate flex items-center gap-1">
                        <span className="truncate">{u.name}</span>
                        {u.isVerified && <VerifiedBadge className="w-3.5 h-3.5" />}
                      </span>
                      <button
                        type="button"
                        onClick={() => void toggleVerifiedDirect('user', u.uid, !u.isVerified)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold shrink-0 ${
                          u.isVerified
                            ? 'bg-[#E41E3F]/15 text-[#E41E3F]'
                            : 'bg-[#0866FF] text-white'
                        }`}
                      >
                        {u.isVerified ? 'Revoke' : 'Verify'}
                      </button>
                    </div>
                  ))}
                  {allPages.map((pg) => (
                    <div
                      key={pg.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C]"
                    >
                      <span className="text-xs font-bold truncate flex items-center gap-1">
                        <span className="truncate">Page: {pg.name}</span>
                        {pg.isVerified && <VerifiedBadge className="w-3.5 h-3.5" />}
                      </span>
                      <button
                        type="button"
                        onClick={() => void toggleVerifiedDirect('page', pg.id, !pg.isVerified)}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold shrink-0 ${
                          pg.isVerified
                            ? 'bg-[#E41E3F]/15 text-[#E41E3F]'
                            : 'bg-[#0866FF] text-white'
                        }`}
                      >
                        {pg.isVerified ? 'Revoke' : 'Verify'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* General Profile Settings */}
      <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-5">
        <div className="flex items-center justify-between gap-2 mb-5">
          <h1 className="text-2xl font-extrabold flex items-center gap-2">
            <SettingsIcon className="w-6 h-6 text-[#0866FF]" />
            {t(language, 'settings')}
          </h1>
          {isAdmin && initialSection !== 'admin' && (
            <Link
              to="/admin"
              className="px-3 py-1.5 rounded-lg bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF] text-xs font-bold"
            >
              Admin Console
            </Link>
          )}
        </div>

        {statusMsg && (
          <p className="mb-4 text-sm font-medium text-[#16A34A] bg-[#16A34A]/10 px-3 py-2 rounded-lg">
            {statusMsg}
          </p>
        )}
        {errorMsg && (
          <p className="mb-4 text-sm font-medium text-[#E41E3F] bg-[#E41E3F]/10 px-3 py-2 rounded-lg">
            {errorMsg}
          </p>
        )}

        <form onSubmit={handleSaveGeneral} className="space-y-4">
          <div>
            <label htmlFor="set-name" className="block text-xs font-semibold mb-1">
              Display Name
            </label>
            <input
              id="set-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm"
            />
          </div>

          <div>
            <label htmlFor="set-bio" className="block text-xs font-semibold mb-1">
              Bio
            </label>
            <textarea
              id="set-bio"
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm"
            />
          </div>

          <div>
            <label htmlFor="set-audience" className="block text-xs font-semibold mb-1">
              Default Post Audience
            </label>
            <select
              id="set-audience"
              value={defaultAudience}
              onChange={(e) => setDefaultAudience(e.target.value as AudienceType)}
              className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm"
            >
              <option value="Public">Public</option>
              <option value="Friends">Friends</option>
              <option value="Only Me">Only Me</option>
            </select>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-sm font-semibold"
          >
            {saving ? 'Saving...' : t(language, 'save')}
          </button>
        </form>
      </div>

      {/* Appearance & Language */}
      <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-5 space-y-4">
        <h2 className="text-lg font-bold">Appearance &amp; Language</h2>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {theme === 'dark' ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />}
            <div>
              <p className="text-sm font-semibold">{t(language, 'darkMode')}</p>
              <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                Switch between light and dark themes
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            className="px-4 py-1.5 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] text-xs font-bold"
          >
            {theme === 'dark' ? 'Switch to Light' : 'Switch to Dark'}
          </button>
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-black/10 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <Globe className="w-5 h-5" />
            <div>
              <p className="text-sm font-semibold">{t(language, 'language')}</p>
              <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                Choose English or বাংলা interface labels
              </p>
            </div>
          </div>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setLanguage('en')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                language === 'en' ? 'bg-[#0866FF] text-white' : 'bg-[#E4E6EB] dark:bg-[#3A3B3C]'
              }`}
            >
              English
            </button>
            <button
              type="button"
              onClick={() => setLanguage('bn')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                language === 'bn' ? 'bg-[#0866FF] text-white' : 'bg-[#E4E6EB] dark:bg-[#3A3B3C]'
              }`}
            >
              বাংলা
            </button>
          </div>
        </div>
      </div>

      {/* Verified Blue Badge Application */}
      <div
        className={`bg-white dark:bg-[#242526] rounded-xl border p-5 space-y-4 ${
          initialSection === 'verified'
            ? 'border-[#0866FF] ring-2 ring-[#0866FF]/20'
            : 'border-black/10 dark:border-white/10'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold flex items-center gap-2">
            <BadgeCheck className="w-5 h-5 text-[#0866FF]" />
            <span>Banglabook Verified Badge</span>
          </h2>
          {profile.isVerified && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF] text-xs font-bold">
              <VerifiedBadge className="w-3.5 h-3.5" />
              <span>Verified Account</span>
            </span>
          )}
        </div>

        <form onSubmit={handleSubmitVerification} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="ver-target" className="block text-xs font-semibold mb-1">
                Account or Page to Verify
              </label>
              <select
                id="ver-target"
                value={verTargetKey}
                onChange={(e) => setVerTargetKey(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm"
              >
                <option value="user">My Profile ({profile.name})</option>
                {ownedPages.map((pg) => (
                  <option key={pg.id} value={pg.id}>
                    Page: {pg.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="ver-cat" className="block text-xs font-semibold mb-1">
                Category
              </label>
              <select
                id="ver-cat"
                value={verCategory}
                onChange={(e) => setVerCategory(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm"
              >
                <option value="Creator / Public Figure">Creator / Public Figure</option>
                <option value="News & Media">News &amp; Media</option>
                <option value="Business / Brand">Business / Brand</option>
                <option value="Sports & Entertainment">Sports &amp; Entertainment</option>
                <option value="Community Organization">Community Organization</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="ver-reason" className="block text-xs font-semibold mb-1">
              Why should this account or Page be verified?
            </label>
            <textarea
              id="ver-reason"
              rows={2}
              value={verReason}
              onChange={(e) => setVerReason(e.target.value)}
              placeholder="Share notability, official links, or community impact..."
              maxLength={500}
              required
              className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={submittingVer || !verReason.trim()}
            className="px-4 py-2 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-xs font-bold disabled:opacity-50"
          >
            {submittingVer ? 'Submitting...' : 'Submit Verification Request'}
          </button>
        </form>

        {myRequests.length > 0 && (
          <div className="pt-2 border-t border-black/10 dark:border-white/10 space-y-1.5">
            <p className="text-xs font-bold text-[#65676B] dark:text-[#B0B3B8]">Your Requests</p>
            {myRequests.map((req) => (
              <div
                key={req.id}
                className="flex items-center justify-between text-xs px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C]"
              >
                <span className="font-semibold truncate">
                  {req.name} ({req.targetType})
                </span>
                <span className="font-bold capitalize text-[#0866FF]">{req.status}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Where You're Logged In (Active Sessions) */}
      <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-5 space-y-3">
        <h2 className="text-lg font-bold flex items-center gap-2">
          <Laptop className="w-5 h-5 text-[#0866FF]" />
          <span>Where You&apos;re Logged In</span>
        </h2>
        {sessions.length === 0 ? (
          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
            Active session information is syncing...
          </p>
        ) : (
          <div className="space-y-2">
            {sessions.map((s) => {
              const isCurrent = s.id === currentSessionId;
              return (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#F0F2F5] dark:bg-[#3A3B3C]"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold truncate flex items-center gap-1.5">
                      <span>{s.deviceLabel || `${s.browser} on ${s.platform}`}</span>
                      {isCurrent && (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#16A34A]/15 text-[#16A34A] font-semibold">
                          Current device
                        </span>
                      )}
                      {s.revoked && (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-[#E41E3F]/15 text-[#E41E3F] font-semibold">
                          Logged out
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                      Last active {formatRelativeTime(timestampToMs(s.lastActiveAt), language)}
                    </p>
                  </div>
                  {!s.revoked && (
                    <button
                      type="button"
                      onClick={() => void revokeUserSession(profile.uid, s.id)}
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 text-xs font-semibold text-[#E41E3F] hover:bg-[#E41E3F]/10 shrink-0"
                    >
                      Log out
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Download Your Information (JSON Data Export) */}
      <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Download Your Information</h2>
          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
            Export a complete JSON archive of your Banglabook profile, posts, stories, saved items, and Stars history.
          </p>
        </div>
        <button
          type="button"
          disabled={exporting}
          onClick={() => void handleDownloadData()}
          className="px-4 py-2 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
        >
          <Download className="w-4 h-4" />
          <span>{exporting ? 'Preparing...' : 'Download JSON'}</span>
        </button>
      </div>

      {/* Security & Password */}
      <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-5 space-y-4">
        <h2 className="text-lg font-bold flex items-center gap-2">
          <Shield className="w-5 h-5 text-[#0866FF]" />
          Security
        </h2>

        {firebaseUser && !firebaseUser.emailVerified && (
          <div className="flex items-center justify-between p-3 rounded-lg bg-[#F7B928]/15 border border-[#F7B928]/30">
            <p className="text-xs font-medium">Your email address is not verified yet.</p>
            <button
              type="button"
              onClick={async () => {
                await sendEmailVerification(firebaseUser);
                setStatusMsg('Verification email sent.');
              }}
              className="px-3 py-1.5 rounded-lg bg-[#0866FF] text-white text-xs font-semibold"
            >
              Send verification
            </button>
          </div>
        )}

        <form onSubmit={handleUpdatePassword} className="space-y-3">
          <div>
            <label htmlFor="set-pass" className="block text-xs font-semibold mb-1">
              New Password
            </label>
            <div className="flex gap-2">
              <input
                id="set-pass"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Enter new password (min 6 chars)"
                className="flex-1 px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm"
              />
              <button
                type="submit"
                disabled={saving || !newPassword}
                className="px-4 py-2 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] hover:bg-[#D8DADF] text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
              >
                <Lock className="w-3.5 h-3.5" />
                Update
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
