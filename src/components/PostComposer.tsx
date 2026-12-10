import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BarChart2,
  CalendarClock,
  Globe,
  ImagePlus,
  Lock,
  Plus,
  Radio,
  Smile,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { fetchLinkPreview, uploadMediaFile } from '../services/api';
import { createPost } from '../services/firestoreService';
import type { AudienceType, LinkPreviewData, MediaAttachment, Post, PostPoll } from '../types/banglabook';
import {
  extractFirstHttpUrl,
  validatePollInput,
  validatePostPayload,
} from '../utils/banglabookLogic';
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
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { language } = useApp();

  const [expanded, setExpanded] = useState(false);
  const [text, setText] = useState('');
  const [feeling, setFeeling] = useState('');
  const [audience, setAudience] = useState<AudienceType>(profile?.defaultAudience || 'Public');
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [showFeelings, setShowFeelings] = useState(false);

  const [showPoll, setShowPoll] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [pollExpiryHours, setPollExpiryHours] = useState<number>(24);

  const [showSchedule, setShowSchedule] = useState(false);
  const [scheduleInput, setScheduleInput] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');
  const [error, setError] = useState('');
  const [previewUrls, setPreviewUrls] = useState<string[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const urls = pendingFiles.map((file) => URL.createObjectURL(file));
    setPreviewUrls(urls);
    return () => {
      for (const u of urls) {
        URL.revokeObjectURL(u);
      }
    };
  }, [pendingFiles]);

  if (!profile) return null;

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setError('');

    let builtPoll: PostPoll | undefined;
    if (showPoll) {
      const pollCheck = validatePollInput(pollQuestion, pollOptions);
      if (!pollCheck.valid) {
        setError(pollCheck.error || 'Invalid poll.');
        return;
      }
      builtPoll = {
        question: pollQuestion.trim(),
        options: pollCheck.cleanOptions.map((optText, i) => ({
          id: `opt_${i + 1}`,
          text: optText.slice(0, 120),
          votes: 0,
        })),
        votedUids: [],
        votesByUid: {},
        ...(pollExpiryHours > 0
          ? { expiresAtMs: Date.now() + pollExpiryHours * 3600 * 1000 }
          : {}),
      };
    } else {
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
    }

    let scheduledAtMs: number | undefined;
    if (showSchedule && scheduleInput) {
      const parsed = new Date(scheduleInput).getTime();
      if (!Number.isFinite(parsed) || parsed <= Date.now()) {
        setError('Scheduled date/time must be in the future.');
        return;
      }
      scheduledAtMs = parsed;
    }

    setSubmitting(true);
    setUploadProgress('');
    try {
      const uploadedMedia: MediaAttachment[] = [];
      for (let i = 0; i < pendingFiles.length; i++) {
        const f = pendingFiles[i];
        const res = await uploadMediaFile(f, 'post', (pct) => {
          setUploadProgress(`Uploading media ${i + 1}/${pendingFiles.length} (${pct}%)...`);
        });
        uploadedMedia.push(res);
      }
      setUploadProgress('Saving post...');

      let linkPreview: LinkPreviewData | undefined;
      const firstUrl = extractFirstHttpUrl(text);
      if (firstUrl) {
        const fetched = await fetchLinkPreview(firstUrl);
        if (fetched) linkPreview = fetched;
      }

      const created = await createPost({
        author: profile,
        text,
        media: uploadedMedia,
        feeling,
        audience,
        poll: builtPoll,
        linkPreview,
        scheduledAtMs,
      });

      setText('');
      setFeeling('');
      setPendingFiles([]);
      setShowFeelings(false);
      setShowPoll(false);
      setPollQuestion('');
      setPollOptions(['', '']);
      setShowSchedule(false);
      setScheduleInput('');
      setExpanded(false);
      onPostCreated?.(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish post.');
    } finally {
      setSubmitting(false);
      setUploadProgress('');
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
        <div className="grid grid-cols-3 gap-1 pt-3 mt-3 border-t border-black/10 dark:border-white/10">
          <button
            type="button"
            onClick={() => navigate('/live')}
            className="flex items-center justify-center gap-1.5 py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-xs sm:text-sm font-semibold text-[#65676B] dark:text-[#B0B3B8]"
          >
            <Radio className="w-5 h-5 text-[#F33E58]" />
            <span>{t(language, 'liveVideo')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setExpanded(true);
              setTimeout(() => fileInputRef.current?.click(), 60);
            }}
            className="flex items-center justify-center gap-1.5 py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-xs sm:text-sm font-semibold text-[#65676B] dark:text-[#B0B3B8]"
          >
            <ImagePlus className="w-5 h-5 text-[#45BD62]" />
            <span>{t(language, 'photoVideo')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setExpanded(true);
              setShowPoll(true);
            }}
            className="flex items-center justify-center gap-1.5 py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-xs sm:text-sm font-semibold text-[#65676B] dark:text-[#B0B3B8]"
          >
            <BarChart2 className="w-5 h-5 text-[#0866FF]" />
            <span>{t(language, 'poll')}</span>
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

          {showPoll && (
            <div className="rounded-xl border border-[#DADDE1] dark:border-[#3A3B3C] bg-[#F7F8FA] dark:bg-[#18191A] p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#0866FF] flex items-center gap-1.5">
                  <BarChart2 className="w-4 h-4" />
                  <span>Create Poll (2-4 options)</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowPoll(false)}
                  className="text-xs text-[#65676B] hover:text-red-500"
                >
                  Remove
                </button>
              </div>
              <input
                type="text"
                value={pollQuestion}
                onChange={(e) => setPollQuestion(e.target.value)}
                placeholder="Ask a poll question..."
                maxLength={200}
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#242526] border border-[#DADDE1] dark:border-[#3A3B3C] text-sm"
              />
              {pollOptions.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={opt}
                    onChange={(e) =>
                      setPollOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))
                    }
                    placeholder={`Option ${idx + 1}`}
                    maxLength={120}
                    className="flex-1 px-3 py-1.5 rounded-lg bg-white dark:bg-[#242526] border border-[#DADDE1] dark:border-[#3A3B3C] text-xs"
                  />
                  {pollOptions.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setPollOptions((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-red-500 p-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
              <div className="flex items-center justify-between pt-1">
                {pollOptions.length < 4 ? (
                  <button
                    type="button"
                    onClick={() => setPollOptions((prev) => [...prev, ''])}
                    className="text-xs font-bold text-[#0866FF] flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Option</span>
                  </button>
                ) : (
                  <span />
                )}
                <select
                  value={pollExpiryHours}
                  onChange={(e) => setPollExpiryHours(Number(e.target.value))}
                  className="rounded-lg bg-white dark:bg-[#242526] border border-[#DADDE1] dark:border-[#3A3B3C] px-2 py-1 text-xs"
                >
                  <option value={24}>Ends in 24 hours</option>
                  <option value={72}>Ends in 3 days</option>
                  <option value={168}>Ends in 7 days</option>
                  <option value={0}>No expiry</option>
                </select>
              </div>
            </div>
          )}

          {showSchedule && (
            <div className="rounded-xl border border-[#DADDE1] dark:border-[#3A3B3C] bg-[#F7F8FA] dark:bg-[#18191A] p-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#0866FF] flex items-center gap-1.5">
                <CalendarClock className="w-4 h-4" />
                <span>Schedule publication time</span>
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="datetime-local"
                  value={scheduleInput}
                  onChange={(e) => setScheduleInput(e.target.value)}
                  className="rounded-lg bg-white dark:bg-[#242526] border border-[#DADDE1] dark:border-[#3A3B3C] px-2.5 py-1 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    setShowSchedule(false);
                    setScheduleInput('');
                  }}
                  className="text-xs text-red-500 font-semibold"
                >
                  Clear
                </button>
              </div>
            </div>
          )}

          {pendingFiles.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {pendingFiles.map((file, idx) => {
                const previewUrl = previewUrls[idx];
                const isVideo =
                  file.type.startsWith('video/') ||
                  /\.(mp4|webm|mov|m4v|mkv)$/i.test(file.name);
                return (
                  <div
                    key={`${file.name}-${idx}`}
                    className="relative rounded-lg overflow-hidden border border-black/10 dark:border-white/10 bg-[#F0F2F5] dark:bg-[#3A3B3C]"
                  >
                    {previewUrl && isVideo ? (
                      <video
                        src={previewUrl}
                        muted
                        playsInline
                        preload="metadata"
                        className="w-full h-28 object-cover bg-black"
                      />
                    ) : previewUrl ? (
                      <img
                        src={previewUrl}
                        alt={file.name}
                        className="w-full h-28 object-cover"
                      />
                    ) : (
                      <div className="w-full h-28 flex items-center justify-center">
                        <ImagePlus className="w-6 h-6 text-[#45BD62]" />
                      </div>
                    )}
                    <div className="px-2 py-1 flex items-center gap-1.5 bg-white/90 dark:bg-[#242526]/90">
                      {isVideo ? (
                        <Video className="w-3.5 h-3.5 text-[#0866FF] shrink-0" />
                      ) : (
                        <ImagePlus className="w-3.5 h-3.5 text-[#45BD62] shrink-0" />
                      )}
                      <span className="text-[11px] text-[#050505] dark:text-[#E4E6EB] truncate flex-1">
                        {file.name}
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${file.name}`}
                      onClick={() => setPendingFiles((prev) => prev.filter((_, i) => i !== idx))}
                      className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center hover:bg-black"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {uploadProgress && (
            <p className="text-xs font-semibold text-[#0866FF] bg-[#E7F3FF] dark:bg-[#0866FF]/15 px-3 py-2 rounded-lg">
              {uploadProgress}
            </p>
          )}

          {error && (
            <p className="text-xs font-medium text-[#E41E3F] bg-[#E41E3F]/10 px-3 py-2 rounded-lg">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/10 dark:border-white/10">
            <div className="flex flex-wrap items-center gap-1">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*"
                multiple
                className="sr-only"
                onChange={(e) => {
                  const files = Array.from(e.target.files || []);
                  setPendingFiles((prev) => [...prev, ...files].slice(0, 10));
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-2.5 py-1.5 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] flex items-center gap-1"
              >
                <ImagePlus className="w-4 h-4 text-[#45BD62]" />
                <span className="hidden sm:inline">{t(language, 'photoVideo')}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowFeelings((v) => !v)}
                className="px-2.5 py-1.5 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] flex items-center gap-1"
              >
                <Smile className="w-4 h-4 text-[#F7B928]" />
                <span className="hidden sm:inline">Feeling</span>
              </button>
              <button
                type="button"
                onClick={() => setShowPoll((v) => !v)}
                className="px-2.5 py-1.5 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] flex items-center gap-1"
              >
                <BarChart2 className="w-4 h-4 text-[#0866FF]" />
                <span className="hidden sm:inline">{t(language, 'poll')}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSchedule((v) => !v)}
                className="px-2.5 py-1.5 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] flex items-center gap-1"
              >
                <CalendarClock className="w-4 h-4 text-purple-500" />
                <span className="hidden sm:inline">{t(language, 'schedulePost')}</span>
              </button>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-sm font-semibold transition-colors disabled:opacity-60"
            >
              {submitting
                ? 'Publishing...'
                : showSchedule && scheduleInput
                  ? t(language, 'schedulePost')
                  : t(language, 'post')}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
