import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, ImagePlus, Plus, Trash2, Type, X } from 'lucide-react';
import { collection, deleteDoc, doc, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { deleteTelegramBackupMessages, uploadMediaFile } from '../services/api';
import { createStory } from '../services/firestoreService';
import type { Story } from '../types/banglabook';
import { formatRelativeTime, getMediaUrl, isStoryActive, timestampToMs } from '../utils/banglabookLogic';
import { t } from '../utils/i18n';
import { Avatar } from './Avatar';

const STORY_BG_COLORS = [
  '#0866FF',
  '#E41E3F',
  '#10B981',
  '#7C3AED',
  '#EA580C',
  '#18191A',
];

export function StoriesBar() {
  const { profile, authReady } = useAuth();
  const { language } = useApp();

  const [stories, setStories] = useState<Story[]>([]);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);

  const [createOpen, setCreateOpen] = useState(false);
  const [storyMode, setStoryMode] = useState<'text' | 'image'>('text');
  const [storyText, setStoryText] = useState('');
  const [storyColor, setStoryColor] = useState(STORY_BG_COLORS[0]);
  const [storyFile, setStoryFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!authReady || !profile) return;
    const unsub = onSnapshot(
      query(collection(db, 'stories'), orderBy('createdAt', 'desc'), limit(40)),
      (snap) => {
        const active = snap.docs
          .map((d) => d.data() as Story)
          .filter((s) => isStoryActive(s));
        setStories(active);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'stories')
    );
    return unsub;
  }, [authReady, profile]);

  // Auto-advance active story viewer every 5 seconds
  useEffect(() => {
    if (viewerIndex === null || stories.length === 0) return;
    setProgress(0);
    const start = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - start;
      const pct = Math.min(100, (elapsed / 5000) * 100);
      setProgress(pct);
      if (elapsed >= 5000) {
        if (viewerIndex + 1 < stories.length) {
          setViewerIndex(viewerIndex + 1);
        } else {
          setViewerIndex(null);
        }
      }
    }, 50);
    return () => window.clearInterval(timer);
  }, [viewerIndex, stories.length]);

  async function handleCreateStory(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setError('');

    if (storyMode === 'text' && !storyText.trim()) {
      setError('Write something for your story.');
      return;
    }
    if (storyMode === 'image' && !storyFile) {
      setError('Select an image for your photo story.');
      return;
    }

    setSubmitting(true);
    try {
      let mediaFileId: string | undefined;
      let telegramMessageId: number | undefined;
      if (storyMode === 'image' && storyFile) {
        const uploaded = await uploadMediaFile(storyFile, 'story');
        mediaFileId = uploaded.fileId;
        telegramMessageId = uploaded.telegramMessageId;
      }

      await createStory({
        author: profile,
        type: storyMode,
        text: storyText,
        bgColor: storyColor,
        mediaFileId,
        telegramMessageId,
      });

      setCreateOpen(false);
      setStoryText('');
      setStoryFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish story.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteStory(story: Story) {
    try {
      await deleteDoc(doc(db, 'stories', story.id));
      if (story.telegramMessageId) {
        await deleteTelegramBackupMessages([story.telegramMessageId]);
      }
      setViewerIndex(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `stories/${story.id}`);
    }
  }

  const activeStory = viewerIndex !== null ? stories[viewerIndex] : null;

  return (
    <section aria-label={t(language, 'stories')} className="mb-4">
      <div className="flex gap-2.5 overflow-x-auto pb-2 no-scrollbar">
        {/* Create Story Card */}
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="w-28 sm:w-32 h-48 rounded-xl bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 overflow-hidden shrink-0 flex flex-col group shadow-xs hover:brightness-95 transition"
        >
          <div className="h-32 w-full bg-[#E4E6EB] dark:bg-[#3A3B3C] relative overflow-hidden flex items-center justify-center">
            {profile?.avatarFileId ? (
              <img
                src={getMediaUrl(profile.avatarFileId)}
                alt={profile.name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-[#0866FF]/20 to-[#0866FF]/5 flex items-center justify-center">
                <Avatar name={profile?.name} size="lg" />
              </div>
            )}
          </div>
          <div className="flex-1 relative flex items-end justify-center pb-2.5 px-1.5 bg-white dark:bg-[#242526]">
            <span className="w-9 h-9 rounded-full bg-[#0866FF] text-white flex items-center justify-center ring-4 ring-white dark:ring-[#242526] absolute -top-4">
              <Plus className="w-5 h-5" />
            </span>
            <span className="text-xs font-semibold text-[#050505] dark:text-[#E4E6EB] text-center leading-tight">
              {t(language, 'createStory')}
            </span>
          </div>
        </button>

        {/* Active Stories */}
        {stories.map((story, idx) => (
          <button
            key={story.id}
            type="button"
            onClick={() => setViewerIndex(idx)}
            style={{ backgroundColor: story.type === 'text' ? story.bgColor : '#18191A' }}
            className="w-28 sm:w-32 h-48 rounded-xl relative overflow-hidden shrink-0 border border-black/10 dark:border-white/10 shadow-xs group text-left"
          >
            {story.type === 'image' && story.mediaFileId ? (
              <img
                src={getMediaUrl(story.mediaFileId)}
                alt={story.authorName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform"
              />
            ) : (
              <div className="w-full h-full p-2.5 flex items-center justify-center text-center">
                <p className="text-white text-xs font-semibold line-clamp-5">{story.text}</p>
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/25 pointer-events-none" />
            <div className="absolute top-2.5 left-2.5 ring-2 ring-[#0866FF] rounded-full">
              <Avatar name={story.authorName} fileId={story.authorAvatarFileId} size="sm" />
            </div>
            <p className="absolute bottom-2 left-2 right-2 text-xs font-semibold text-white truncate">
              {story.authorName}
            </p>
          </button>
        ))}
      </div>

      {/* Create Story Modal */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create Story"
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-black/10 dark:border-white/10">
              <h3 className="text-base font-bold text-[#050505] dark:text-[#E4E6EB]">
                {t(language, 'createStory')}
              </h3>
              <button
                type="button"
                aria-label="Close story modal"
                onClick={() => setCreateOpen(false)}
                className="w-8 h-8 rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C] flex items-center justify-center text-[#050505] dark:text-[#E4E6EB]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateStory} className="p-4 space-y-4">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setStoryMode('text')}
                  className={`flex-1 py-2 px-3 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 border ${
                    storyMode === 'text'
                      ? 'bg-[#E7F3FF] text-[#0866FF] border-[#0866FF]/30 dark:bg-[#0866FF]/20'
                      : 'border-black/10 dark:border-white/10 text-[#65676B] dark:text-[#B0B3B8]'
                  }`}
                >
                  <Type className="w-4 h-4" />
                  Text Story
                </button>
                <button
                  type="button"
                  onClick={() => setStoryMode('image')}
                  className={`flex-1 py-2 px-3 rounded-lg text-sm font-semibold flex items-center justify-center gap-2 border ${
                    storyMode === 'image'
                      ? 'bg-[#E7F3FF] text-[#0866FF] border-[#0866FF]/30 dark:bg-[#0866FF]/20'
                      : 'border-black/10 dark:border-white/10 text-[#65676B] dark:text-[#B0B3B8]'
                  }`}
                >
                  <ImagePlus className="w-4 h-4" />
                  Photo Story
                </button>
              </div>

              {storyMode === 'text' ? (
                <>
                  <div
                    style={{ backgroundColor: storyColor }}
                    className="h-44 rounded-xl p-4 flex items-center justify-center"
                  >
                    <textarea
                      value={storyText}
                      onChange={(e) => setStoryText(e.target.value)}
                      maxLength={400}
                      placeholder="Start typing your story..."
                      className="w-full h-full bg-transparent text-white placeholder-white/75 text-center font-bold text-lg resize-none focus:outline-none flex items-center justify-center"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    {STORY_BG_COLORS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        aria-label={`Select color ${color}`}
                        onClick={() => setStoryColor(color)}
                        style={{ backgroundColor: color }}
                        className={`w-7 h-7 rounded-full ${
                          storyColor === color ? 'ring-2 ring-offset-2 ring-[#0866FF]' : ''
                        }`}
                      />
                    ))}
                  </div>
                </>
              ) : (
                <div className="space-y-3">
                  <label className="block border-2 border-dashed border-black/15 dark:border-white/15 rounded-xl p-6 text-center cursor-pointer hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] transition-colors">
                    <ImagePlus className="w-8 h-8 mx-auto text-[#0866FF] mb-2" />
                    <span className="text-sm font-medium text-[#050505] dark:text-[#E4E6EB]">
                      {storyFile ? storyFile.name : 'Choose a photo to upload to Telegram storage'}
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      onChange={(e) => setStoryFile(e.target.files?.[0] || null)}
                    />
                  </label>
                  <input
                    type="text"
                    value={storyText}
                    onChange={(e) => setStoryText(e.target.value)}
                    maxLength={200}
                    placeholder="Optional caption..."
                    className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB]"
                  />
                </div>
              )}

              {error && (
                <p className="text-xs font-medium text-[#E41E3F] bg-[#E41E3F]/10 px-3 py-2 rounded-lg">
                  {error}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-lg text-sm font-semibold text-[#65676B] dark:text-[#B0B3B8] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                >
                  {t(language, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-lg text-sm font-semibold bg-[#0866FF] hover:bg-[#0756D6] text-white disabled:opacity-60"
                >
                  {submitting ? 'Sharing...' : 'Share to Story'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Full-Screen Story Viewer Modal */}
      {activeStory && viewerIndex !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Story by ${activeStory.authorName}`}
          className="fixed inset-0 z-50 bg-black/95 flex items-center justify-center p-4"
        >
          <button
            type="button"
            aria-label="Close story viewer"
            onClick={() => setViewerIndex(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>

          {viewerIndex > 0 && (
            <button
              type="button"
              aria-label="Previous story"
              onClick={() => setViewerIndex(viewerIndex - 1)}
              className="hidden sm:flex w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white items-center justify-center mr-4"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          )}

          <div
            style={{ backgroundColor: activeStory.type === 'text' ? activeStory.bgColor : '#111' }}
            className="relative w-full max-w-sm h-[78vh] max-h-[680px] rounded-2xl overflow-hidden shadow-2xl flex flex-col"
          >
            {/* Progress bars */}
            <div className="absolute top-3 inset-x-3 z-20 flex gap-1">
              {stories.map((s, idx) => (
                <div key={s.id} className="h-1 flex-1 bg-white/30 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-white transition-none"
                    style={{
                      width:
                        idx < viewerIndex
                          ? '100%'
                          : idx === viewerIndex
                            ? `${progress}%`
                            : '0%',
                    }}
                  />
                </div>
              ))}
            </div>

            {/* Header */}
            <div className="absolute top-6 inset-x-3 z-20 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Avatar
                  name={activeStory.authorName}
                  fileId={activeStory.authorAvatarFileId}
                  size="sm"
                />
                <div>
                  <p className="text-sm font-bold text-white leading-tight">
                    {activeStory.authorName}
                  </p>
                  <p className="text-[11px] text-white/80">
                    {formatRelativeTime(timestampToMs(activeStory.createdAt), language)}
                  </p>
                </div>
              </div>
              {activeStory.authorId === profile?.uid && (
                <button
                  type="button"
                  aria-label="Delete story"
                  onClick={() => handleDeleteStory(activeStory)}
                  className="p-2 rounded-full bg-black/40 text-white hover:bg-black/60"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>

            {activeStory.type === 'image' && activeStory.mediaFileId ? (
              <div className="w-full h-full relative flex items-center justify-center">
                <img
                  src={getMediaUrl(activeStory.mediaFileId)}
                  alt={activeStory.authorName}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
                {activeStory.text && (
                  <p className="absolute bottom-6 inset-x-4 text-center text-white text-sm font-medium bg-black/50 px-3 py-2 rounded-lg">
                    {activeStory.text}
                  </p>
                )}
              </div>
            ) : (
              <div className="w-full h-full p-6 flex items-center justify-center text-center">
                <p className="text-white text-xl font-bold leading-relaxed">{activeStory.text}</p>
              </div>
            )}
          </div>

          {viewerIndex + 1 < stories.length && (
            <button
              type="button"
              aria-label="Next story"
              onClick={() => setViewerIndex(viewerIndex + 1)}
              className="hidden sm:flex w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white items-center justify-center ml-4"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          )}
        </div>
      )}
    </section>
  );
}
