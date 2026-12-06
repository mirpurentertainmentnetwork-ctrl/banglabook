import { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, MessageCircle, Send, Smile, X } from 'lucide-react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Avatar } from '../components/Avatar';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { uploadMediaFile } from '../services/api';
import {
  markConversationRead,
  sendDirectMessage,
  setTypingStatus,
} from '../services/firestoreService';
import type { ChatMessage } from '../types/banglabook';
import { formatRelativeTime, getConversationId, getMediaUrl, timestampToMs } from '../utils/banglabookLogic';
import { t } from '../utils/i18n';

const EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '🎉'];

export function MessagesPage() {
  const { profile, authReady } = useAuth();
  const { language, allUsers, usersById, conversations, chatDrafts, clearChatDraft } = useApp();

  const [selectedUid, setSelectedUid] = useState<string>('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const chatContacts = useMemo(() => {
    if (!profile) return [];
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const c of conversations) {
      const other = c.participants.find((id) => id !== profile.uid);
      if (other && !seen.has(other)) {
        seen.add(other);
        ordered.push(other);
      }
    }
    for (const u of allUsers) {
      if (u.uid !== profile.uid && !seen.has(u.uid)) {
        seen.add(u.uid);
        ordered.push(u.uid);
      }
    }
    return ordered.map((id) => usersById[id]).filter(Boolean);
  }, [profile, conversations, allUsers, usersById]);

  useEffect(() => {
    if (!selectedUid && chatContacts.length > 0) {
      setSelectedUid(chatContacts[0].uid);
    }
  }, [selectedUid, chatContacts]);

  const activeUser = selectedUid ? usersById[selectedUid] : undefined;
  const activeDraft = activeUser ? chatDrafts[activeUser.uid] : undefined;
  const cid = profile && activeUser ? getConversationId(profile.uid, activeUser.uid) : '';
  const activeConv = conversations.find((c) => c.id === cid);
  const isOtherTyping = activeUser ? Boolean(activeConv?.typingBy?.[activeUser.uid]) : false;

  useEffect(() => {
    if (activeDraft?.text) {
      setText(activeDraft.text);
    }
  }, [activeDraft?.text, activeDraft?.listing?.id]);

  useEffect(() => {
    if (!authReady || !profile || !cid) {
      setMessages([]);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'conversations', cid, 'messages'), orderBy('createdAt', 'asc'), limit(100)),
      (snap) => {
        setMessages(snap.docs.map((d) => d.data() as ChatMessage));
      },
      (err) => {
        if (err instanceof Error && !err.message.includes('Missing or insufficient permissions')) {
          handleFirestoreError(err, OperationType.LIST, `conversations/${cid}/messages`);
        }
      }
    );
    return unsub;
  }, [authReady, profile, cid]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    if (profile && activeConv && activeConv.unreadBy?.includes(profile.uid)) {
      void markConversationRead(cid, profile.uid, activeConv.unreadBy);
    }
  }, [messages.length, profile, activeConv, cid]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!profile || !activeUser || !text.trim()) return;
    const body = text;
    setText('');
    setSending(true);
    try {
      await sendDirectMessage({
        sender: profile,
        recipient: activeUser,
        text: body,
      });
      clearChatDraft(activeUser.uid);
    } finally {
      setSending(false);
    }
  }

  async function handleFileUpload(file: File) {
    if (!profile || !activeUser) return;
    setSending(true);
    try {
      const uploaded = await uploadMediaFile(file, 'message');
      await sendDirectMessage({
        sender: profile,
        recipient: activeUser,
        text: '',
        media: uploaded,
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="max-w-6xl mx-auto px-2 sm:px-4 py-4">
      <div className="h-[calc(100vh-110px)] md:h-[calc(100vh-88px)] bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 overflow-hidden grid grid-cols-1 md:grid-cols-12">
        {/* Left Thread List */}
        <div className="md:col-span-4 border-r border-black/10 dark:border-white/10 flex flex-col overflow-hidden">
          <div className="p-4 border-b border-black/10 dark:border-white/10">
            <h1 className="text-xl font-extrabold flex items-center gap-2">
              <MessageCircle className="w-5 h-5 text-[#0866FF]" />
              {t(language, 'messenger')}
            </h1>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1">
            {chatContacts.length === 0 ? (
              <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] p-4 text-center">
                No other users registered yet.
              </p>
            ) : (
              chatContacts.map((u) => {
                const threadCid = profile ? getConversationId(profile.uid, u.uid) : '';
                const conv = conversations.find((c) => c.id === threadCid);
                const unread = profile ? conv?.unreadBy?.includes(profile.uid) : false;
                const active = u.uid === selectedUid;
                return (
                  <button
                    key={u.uid}
                    type="button"
                    onClick={() => setSelectedUid(u.uid)}
                    className={`w-full flex items-center gap-3 p-2.5 rounded-xl text-left transition-colors ${
                      active
                        ? 'bg-[#E7F3FF] dark:bg-[#0866FF]/20'
                        : 'hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
                    }`}
                  >
                    <Avatar name={u.name} fileId={u.avatarFileId} size="md" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold truncate">{u.name}</p>
                      <p
                        className={`text-xs truncate ${
                          unread ? 'font-bold text-[#0866FF]' : 'text-[#65676B] dark:text-[#B0B3B8]'
                        }`}
                      >
                        {conv?.lastMessage || `@${u.username}`}
                      </p>
                    </div>
                    {unread && <span className="w-2.5 h-2.5 rounded-full bg-[#0866FF] shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Active Chat */}
        <div className="md:col-span-8 flex flex-col overflow-hidden">
          {!activeUser ? (
            <div className="flex-1 flex items-center justify-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
              Select a person to start chatting.
            </div>
          ) : (
            <>
              <div className="px-4 py-3 border-b border-black/10 dark:border-white/10 flex items-center gap-3">
                <Avatar name={activeUser.name} fileId={activeUser.avatarFileId} size="md" online />
                <div>
                  <p className="font-bold text-sm">{activeUser.name}</p>
                  <p className="text-xs text-[#31A24C]">
                    {isOtherTyping ? 'Typing...' : t(language, 'online')}
                  </p>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-[#F0F2F5]/40 dark:bg-[#18191A]/40">
                {messages.map((m) => {
                  const mine = m.senderId === profile?.uid;
                  return (
                    <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`max-w-[75%] rounded-2xl px-3.5 py-2 text-sm ${
                          mine
                            ? 'bg-[#0866FF] text-white'
                            : 'bg-[#E4E6EB] dark:bg-[#3A3B3C] text-[#050505] dark:text-[#E4E6EB]'
                        }`}
                      >
                        {m.mediaFileId && m.mediaType === 'image' && (
                          <img
                            src={getMediaUrl(m.mediaFileId)}
                            alt="Chat attachment"
                            referrerPolicy="no-referrer"
                            className="rounded-lg max-h-64 object-cover mb-1"
                          />
                        )}
                        {m.mediaFileId && m.mediaType === 'video' && (
                          <video
                            src={getMediaUrl(m.mediaFileId)}
                            controls
                            className="rounded-lg max-h-64 mb-1"
                          />
                        )}
                        {m.text && <p className="break-words">{m.text}</p>}
                      </div>
                      <span className="text-[10px] text-[#65676B] dark:text-[#B0B3B8] mt-0.5 px-1">
                        {formatRelativeTime(timestampToMs(m.createdAt), language)}
                      </span>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>

              {activeDraft?.listing && (
                <div className="px-4 py-2 border-t border-black/10 dark:border-white/10 bg-[#E7F3FF]/60 dark:bg-[#0866FF]/15 flex items-center gap-3">
                  {activeDraft.listing.photoFileId && (
                    <img
                      src={getMediaUrl(activeDraft.listing.photoFileId)}
                      alt={activeDraft.listing.title}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-lg object-cover shrink-0 bg-[#E4E6EB] dark:bg-[#3A3B3C]"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-[#050505] dark:text-[#E4E6EB] truncate">
                      {activeDraft.listing.title}
                    </p>
                    <p className="text-xs font-semibold text-[#0866FF] tabular-nums truncate">
                      {activeDraft.listing.priceText} · {activeDraft.listing.location}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Dismiss listing attachment"
                    onClick={() => activeUser && clearChatDraft(activeUser.uid)}
                    className="p-1 text-[#65676B] dark:text-[#B0B3B8] hover:text-[#050505] dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              <form
                onSubmit={handleSend}
                className="p-3 border-t border-black/10 dark:border-white/10 flex items-center gap-2 relative"
              >
                {emojiOpen && (
                  <div className="absolute bottom-full left-3 mb-2 bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 rounded-xl shadow-lg p-2 flex gap-2">
                    {EMOJIS.map((em) => (
                      <button
                        key={em}
                        type="button"
                        onClick={() => {
                          setText((prev) => prev + em);
                          setEmojiOpen(false);
                        }}
                        className="text-xl"
                      >
                        {em}
                      </button>
                    ))}
                  </div>
                )}

                <label
                  title="Attach photo or video"
                  className="w-9 h-9 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center text-[#0866FF] cursor-pointer"
                >
                  <ImagePlus className="w-5 h-5" />
                  <input
                    type="file"
                    accept="image/*,video/*"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleFileUpload(f);
                    }}
                  />
                </label>

                <button
                  type="button"
                  aria-label="Emoji picker"
                  onClick={() => setEmojiOpen((o) => !o)}
                  className="w-9 h-9 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center text-[#0866FF]"
                >
                  <Smile className="w-5 h-5" />
                </button>

                <input
                  type="text"
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value);
                    if (profile && activeConv) {
                      void setTypingStatus(
                        cid,
                        profile.uid,
                        e.target.value.length > 0,
                        activeConv.typingBy || {}
                      );
                    }
                  }}
                  placeholder={t(language, 'typeMessage')}
                  className="flex-1 h-10 px-4 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm focus:outline-none"
                />

                <button
                  type="submit"
                  disabled={sending || !text.trim()}
                  className="px-4 h-10 rounded-full bg-[#0866FF] text-white text-sm font-semibold flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Send className="w-4 h-4" />
                  <span>{t(language, 'send')}</span>
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
