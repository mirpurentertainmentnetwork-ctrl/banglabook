import { useState } from 'react';
import { sendEmailVerification, updatePassword } from 'firebase/auth';
import { Globe, Lock, Moon, Settings as SettingsIcon, Shield, Sun } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { updateUserProfileFields } from '../services/firestoreService';
import type { AudienceType } from '../types/banglabook';
import { validateProfileUpdate } from '../utils/banglabookLogic';
import { t } from '../utils/i18n';

export function SettingsPage() {
  const { firebaseUser, profile } = useAuth();
  const { theme, setTheme, language, setLanguage } = useApp();

  const [name, setName] = useState(profile?.name || '');
  const [bio, setBio] = useState(profile?.bio || '');
  const [defaultAudience, setDefaultAudience] = useState<AudienceType>(
    profile?.defaultAudience || 'Public'
  );
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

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

  return (
    <div className="max-w-3xl mx-auto px-3 sm:px-6 py-5 space-y-4">
      <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-5">
        <h1 className="text-2xl font-extrabold flex items-center gap-2 mb-5">
          <SettingsIcon className="w-6 h-6 text-[#0866FF]" />
          {t(language, 'settings')}
        </h1>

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
