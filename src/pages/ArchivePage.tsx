import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { Archive, Check, Plus, Sparkles, Trash2 } from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useApp } from '../contexts/AppContext';
import { createStoryHighlight, deleteStoryHighlight } from '../services/firestoreService';
import type { Story, StoryHighlight } from '../types/banglabook';
import { getMediaUrl, isStoryActive, timestampToMs } from '../utils/banglabookLogic';
import { t } from '../utils/i18n';

export function ArchivePage() {
  const { profile } = useAuth();
  const { language } = useApp();

  const [stories, setStories] = useState<Story[]>([]);
  const [highlights, setHighlights] = useState<StoryHighlight[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [highlightTitle, setHighlightTitle] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!profile) return;
    const unsubStories = onSnapshot(
      query(collection(db, 'stories'), where('authorId', '==', profile.uid)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as Story)
          .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));
        setStories(list);
      }
    );
    const unsubHighlights = onSnapshot(
      collection(db, 'users', profile.uid, 'highlights'),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as StoryHighlight)
          .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));
        setHighlights(list);
      }
    );
    return () => {
      unsubStories();
      unsubHighlights();
    };
  }, [profile?.uid]);

  if (!profile) return null;

  function toggleStorySelect(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id].slice(0, 50)
    );
  }

  async function handleCreateHighlight(e: React.FormEvent) {
    e.preventDefault();
    if (!profile || !highlightTitle.trim() || selectedIds.length === 0 || saving) return;
    setSaving(true);
    try {
      const firstStory = stories.find((s) => s.id === selectedIds[0]);
      await createStoryHighlight({
        uid: profile.uid,
        title: highlightTitle,
        storyIds: selectedIds,
        coverFileId: firstStory?.mediaFileId,
      });
      setHighlightTitle('');
      setSelectedIds([]);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="max-w-5xl mx-auto px-4 py-5 space-y-6">
      <div className="rounded-xl bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 p-5 shadow-sm">
        <h1 className="text-xl font-bold text-[#050505] dark:text-[#E4E6EB] flex items-center gap-2">
          <Archive className="w-5 h-5 text-[#0866FF]" />
          <span>{t(language, 'archive')}</span>
        </h1>
        <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] mt-1">
          Your personal archive retains every story even after 24 hours. Select stories to pin as Profile Highlights.
        </p>

        <form onSubmit={handleCreateHighlight} className="mt-4 flex flex-wrap items-center gap-3">
          <input
            value={highlightTitle}
            onChange={(e) => setHighlightTitle(e.target.value)}
            placeholder="Highlight title (e.g. Cox's Bazar Trip)"
            className="flex-1 min-w-[200px] rounded-lg border border-[#DADDE1] dark:border-[#3A3B3C] bg-[#F0F2F5] dark:bg-[#3A3B3C] px-3 py-2 text-sm text-[#050505] dark:text-[#E4E6EB]"
          />
          <button
            type="submit"
            disabled={saving || !highlightTitle.trim() || selectedIds.length === 0}
            className="px-4 py-2 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] disabled:opacity-50 text-white font-semibold text-sm flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Create Highlight ({selectedIds.length})</span>
          </button>
        </form>
      </div>

      {highlights.length > 0 && (
        <div className="rounded-xl bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 p-5 shadow-sm">
          <h2 className="font-bold text-base text-[#050505] dark:text-[#E4E6EB] flex items-center gap-2 mb-3">
            <Sparkles className="w-4 h-4 text-[#0866FF]" />
            <span>Profile Story Highlights</span>
          </h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {highlights.map((hl) => (
              <div
                key={hl.id}
                className="p-3 rounded-xl bg-[#F0F2F5] dark:bg-[#3A3B3C] flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="font-bold text-sm text-[#050505] dark:text-[#E4E6EB] truncate">
                    {hl.title}
                  </p>
                  <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                    {hl.storyIds.length} stories
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => deleteStoryHighlight(profile.uid, hl.id)}
                  aria-label="Delete highlight"
                  className="p-1.5 rounded-full hover:bg-black/10 text-red-500"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
        {stories.map((st) => {
          const selected = selectedIds.includes(st.id);
          const active = isStoryActive(st);
          const created = timestampToMs(st.createdAt);
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => toggleStorySelect(st.id)}
              className={`relative aspect-[9/16] rounded-xl overflow-hidden text-left border-2 transition-all ${
                selected ? 'border-[#0866FF] ring-2 ring-[#0866FF]/40' : 'border-black/10 dark:border-white/10'
              } bg-[#18191A]`}
            >
              {st.mediaFileId ? (
                st.type === 'video' ? (
                  <video src={getMediaUrl(st.mediaFileId)} className="w-full h-full object-cover" />
                ) : (
                  <img
                    src={getMediaUrl(st.mediaFileId)}
                    alt={st.text || 'Archived story'}
                    className="w-full h-full object-cover"
                  />
                )
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-[#0866FF] to-indigo-700 flex items-center justify-center p-3 text-white text-center text-sm font-bold">
                  {st.text}
                </div>
              )}

              <div className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/65 text-white text-[10px] font-bold">
                {active ? 'Active' : 'Archived'}
              </div>

              {selected && (
                <div className="absolute top-2 right-2 w-6 h-6 rounded-full bg-[#0866FF] text-white flex items-center justify-center">
                  <Check className="w-3.5 h-3.5" />
                </div>
              )}

              <div className="absolute bottom-0 inset-x-0 p-2 bg-gradient-to-t from-black/80 to-transparent text-white text-[11px]">
                {created ? new Date(created).toLocaleDateString() : 'Recent'}
              </div>
            </button>
          );
        })}

        {stories.length === 0 && (
          <div className="col-span-full text-center py-12 text-sm text-[#65676B] dark:text-[#B0B3B8]">
            You have not created any stories yet. Stories you share will be archived here permanently.
          </div>
        )}
      </div>
    </div>
  );
}
