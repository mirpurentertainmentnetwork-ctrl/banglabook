import { useRef, useState } from 'react';
import { Globe, ImagePlus, Lock, Smile, Users, Video, X } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { uploadMediaFile } from '../services/api';
import { createPost } from '../services/firestoreService';
import type { AudienceType, MediaAttachment, Post } from '../types/banglabook';
import { validatePostPayload } from '../utils/banglabookLogic';
import { t } from '../utils/i18n';
import { Avatar } from './Avatar';

const FEELINGS = [
  '😊 Happy',
  '🙏 Blessed',
  '🎉 Excited',
  '❤️ Grateful',
  '☕ Relaxed',
  '💻 Focused',
  '✈️ Traveling',
];

interface PostComposerProps {
  onPostCreated?: (post: Post) => void;
}

export function PostComposer({ onPostCreated }: PostComposerProps) {
  const { profile } = useAuth();
  const { language } = useApp();

  const [expanded, setExpanded] = useState(false);
  const [text, setText] = useState('');
  const [feeling, setFeeling] = useState('');
  const [audience, setAudience] = useState<AudienceType>(profile?.defaultAudience || 'Public');
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [showFeelings, setShowFeelings] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!profile) return null;

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setError('');

    const check = validatePostPayload({
      text,
      mediaCount: pendingFiles.length,
      feeling,
      audience,
    });
    if (!check.valid) {
      setError(check.error || 'Invalid post.');
      return;
    }

    setSubmitting(true);
    try {
      const uploadedMedia: MediaAttachment[] = [];
      for (const f of pendingFiles) {
        const res = await uploadMediaFile(f, 'post');
        uploadedMedia.push(res);
      }

      const created = await createPost({
        author: profile,
        text,
        media: uploadedMedia,
        feeling,
        audience,
      });

      setText('');
      setFeeling('');
      setPendingFiles([]);
      setShowFeelings(false);
      setExpanded(false);
      onPostCreated?.(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish post.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-xs p-3 sm:p-4 mb-4">
      <div className="flex items-center gap-2.5">
        <Avatar name={profile.name} fileId={profile.avatarFileId} size="md" />
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="flex-1 text-left px-4 py-2.5 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] hover:bg-[#E4E6EB] dark:hover:bg-[#4E4F50] text-sm text-[#65676B] dark:text-[#B0B3B8] transition-colors truncate"
        >
          {t(language, 'whatsOnMind')}, {profile.name.split(' ')[0]}?
        </button>
      </div>

      {!expanded && (
        <div className="grid grid-cols-2 gap-2 pt-3 mt-3 border-t border-black/10 dark:border-white/10">
          <button
            type="button"
            onClick={() => {
              setExpanded(true);
              setTimeout(() => fileInputRef.current?.click(), 60);
            }}
            className="flex items-center justify-center gap-2 py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-sm font-semibold text-[#65676B] dark:text-[#B0B3B8]"
          >
            <ImagePlus className="w-5 h-5 text-[#45BD62]" />
            <span>{t(language, 'photoVideo')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setExpanded(true);
              setShowFeelings(true);
            }}
            className="flex items-center justify-center gap-2 py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-sm font-semibold text-[#65676B] dark:text-[#B0B3B8]"
          >
            <Smile className="w-5 h-5 text-[#F7B928]" />
            <span>{t(language, 'feelingActivity')}</span>
          </button>
        </div>
      )}

      {expanded && (
        <form onSubmit={handlePublish} className="mt-3 pt-3 border-t border-black/10 dark:border-white/10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <label htmlFor="post-audience" className="sr-only">
                Post audience
              </label>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-xs font-semibold text-[#050505] dark:text-[#E4E6EB]">
                {audience === 'Public' && <Globe className="w-3.5 h-3.5" />}
                {audience === 'Friends' && <Users className="w-3.5 h-3.5" />}
                {audience === 'Only Me' && <Lock className="w-3.5 h-3.5" />}
                <select
                  id="post-audience"
                  value={audience}
                  onChange={(e) => setAudience(e.target.value as AudienceType)}
                  className="bg-transparent focus:outline-none cursor-pointer"
                >
                  <option value="Public" className="bg-white dark:bg-[#242526]">
                    {t(language, 'public')}
                  </option>
                  <option value="Friends" className="bg-white dark:bg-[#242526]">
                    {t(language, 'friendsOnly')}
                  </option>
                  <option value="Only Me" className="bg-white dark:bg-[#242526]">
                    {t(language, 'onlyMe')}
                  </option>
                </select>
              </div>
              {feeling && (
                <span className="text-xs font-medium text-[#0866FF] flex items-center gap-1">
                  — feeling {feeling}
                  <button
                    type="button"
                    aria-label="Clear feeling"
                    onClick={() => setFeeling('')}
                    className="hover:text-[#E41E3F]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="text-xs text-[#65676B] dark:text-[#B0B3B8] hover:underline"
            >
              Collapse
            </button>
          </div>

          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            maxLength={5000}
            placeholder={`${t(language, 'whatsOnMind')}, ${profile.name.split(' ')[0]}?`}
            className="w-full p-2 rounded-lg bg-transparent text-[15px] text-[#050505] dark:text-[#E4E6EB] placeholder-[#65676B] dark:placeholder-[#B0B3B8] focus:outline-none resize-y"
          />

          {showFeelings && (
            <div className="flex flex-wrap gap-1.5">
              {FEELINGS.map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => {
                    setFeeling(f);
                    setShowFeelings(false);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                    feeling === f
                      ? 'bg-[#E7F3FF] border-[#0866FF] text-[#0866FF] dark:bg-[#0866FF]/20'
                      : 'border-black/10 dark:border-white/10 text-[#050505] dark:text-[#E4E6EB] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          )}

          {pendingFiles.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {pendingFiles.map((file, idx) => (
                <div
                  key={`${file.name}-${idx}`}
                  className="relative rounded-lg border border-black/10 dark:border-white/10 bg-[#F0F2F5] dark:bg-[#3A3B3C] p-2 flex items-center gap-2"
                >
                  {file.type.startsWith('video/') ? (
                    <Video className="w-4 h-4 text-[#0866FF] shrink-0" />
                  ) : (
                    <ImagePlus className="w-4 h-4 text-[#45BD62] shrink-0" />
                  )}
                  <span className="text-xs text-[#050505] dark:text-[#E4E6EB] truncate flex-1">
                    {file.name}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    onClick={() => setPendingFiles((prev) => prev.filter((_, i) => i !== idx))}
                    className="text-[#65676B] hover:text-[#E41E3F]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {error && (
            <p className="text-xs font-medium text-[#E41E3F] bg-[#E41E3F]/10 px-3 py-2 rounded-lg">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-black/10 dark:border-white/10">
            <div className="flex items-center gap-1">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*"
                multiple
                className="sr-only"
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  setPendingFiles((prev) => [...prev, ...files].slice(0, 10));
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] flex items-center gap-1.5"
              >
                <ImagePlus className="w-4 h-4 text-[#45BD62]" />
                {t(language, 'photoVideo')}
              </button>
              <button
                type="button"
                onClick={() => setShowFeelings((v) => !v)}
                className="px-3 py-1.5 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] flex items-center gap-1.5"
              >
                <Smile className="w-4 h-4 text-[#F7B928]" />
                Feeling
              </button>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-sm font-semibold transition-colors disabled:opacity-60"
            >
              {submitting ? 'Publishing...' : t(language, 'post')}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
