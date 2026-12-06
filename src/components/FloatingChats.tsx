import { useEffect, useRef, useState } from 'react';
import { ImagePlus, Minus, Send, Smile, X } from 'lucide-react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { uploadMediaFile } from '../services/api';
import {
  markConversationRead,
  sendDirectMessage,
  setTypingStatus,
} from '../services/firestoreService';
import type { ChatMessage, UserProfile } from '../types/banglabook';
import { getConversationId, getMediaUrl } from '../utils/banglabookLogic';
import { Avatar } from './Avatar';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏', '🔥', '🎉'];

function ChatPopupWindow({
  targetUser,
  minimized,
  onMinimize,
  onClose,
}: {
  targetUser: UserProfile;
  minimized: boolean;
  onMinimize: () => void;
  onClose: () => void;
}) {
  const { profile, authReady } = useAuth();
  const { conversations, chatDrafts, clearChatDraft } = useApp();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const activeDraft = chatDrafts[targetUser.uid];
  const cid = profile ? getConversationId(profile.uid, targetUser.uid) : '';
  const conv = conversations.find((c) => c.id === cid);
  const otherTyping = Boolean(conv?.typingBy?.[targetUser.uid]);

  useEffect(() => {
    if (activeDraft?.text) {
      setText(activeDraft.text);
    }
  }, [activeDraft?.text, activeDraft?.listing?.id]);

  useEffect(() => {
    if (!authReady || !profile || !cid) return;
    const unsub = onSnapshot(
      query(collection(db, 'conversations', cid, 'messages'), orderBy('createdAt', 'asc'), limit(80)),
      (snap) => {
        setMessages(snap.docs.map((d) => d.data() as ChatMessage));
      },
      (err) => {
        // Ignore if conversation doc doesn't exist yet before first message
        if (err instanceof Error && !err.message.includes('Missing or insufficient permissions')) {
          handleFirestoreError(err, OperationType.LIST, `conversations/${cid}/messages`);
        }
      }
    );
    return unsub;
  }, [authReady, profile, cid]);

  useEffect(() => {
    if (!minimized) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
      if (profile && conv && conv.unreadBy?.includes(profile.uid)) {
        void markConversationRead(cid, profile.uid, conv.unreadBy);
      }
    }
  }, [messages.length, minimized, profile, conv, cid]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!profile || !text.trim()) return;
    const msgText = text;
    setText('');
    setSending(true);
    try {
      await sendDirectMessage({
        sender: profile,
        recipient: targetUser,
        text: msgText,
      });
      clearChatDraft(targetUser.uid);
    } finally {
      setSending(false);
    }
  }

  async function handleFileAttachment(file: File) {
    if (!profile) return;
    setSending(true);
    try {
      const uploaded = await uploadMediaFile(file, 'message');
      await sendDirectMessage({
        sender: profile,
        recipient: targetUser,
        text: '',
        media: uploaded,
      });
    } finally {
      setSending(false);
    }
  }

  if (minimized) {
    return (
      <div className="flex items-center gap-2 bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 shadow-lg rounded-t-xl px-3 py-2 w-52">
        <button
          type="button"
          onClick={onMinimize}
          className="flex items-center gap-2 min-w-0 flex-1 text-left"
        >
          <Avatar name={targetUser.name} fileId={targetUser.avatarFileId} size="xs" online />
          <span className="text-xs font-bold text-[#050505] dark:text-[#E4E6EB] truncate">
            {targetUser.name}
          </span>
        </button>
        <button
          type="button"
          aria-label={`Close chat with ${targetUser.name}`}
          onClick={onClose}
          className="text-[#65676B] hover:text-[#050505] dark:text-[#B0B3B8]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="w-[min(20rem,calc(100vw-1rem))] h-[420px] bg-white dark:bg-[#242526] rounded-t-xl border border-black/10 dark:border-white/10 shadow-2xl flex flex-col overflow-hidden">
      {/* Header */}
      <div className="px-3 py-2 border-b border-black/10 dark:border-white/10 flex items-center justify-between bg-white dark:bg-[#242526]">
        <div className="flex items-center gap-2 min-w-0">
          <Avatar name={targetUser.name} fileId={targetUser.avatarFileId} size="sm" online />
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB] truncate">
              {targetUser.name}
            </p>
            <p className="text-[11px] text-[#31A24C] font-medium">
              {otherTyping ? 'Typing...' : 'Active now'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label={`Minimize chat with ${targetUser.name}`}
            onClick={onMinimize}
            className="w-7 h-7 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center text-[#0866FF]"
          >
            <Minus className="w-4 h-4" />
          </button>
          <button
            type="button"
            aria-label={`Close chat with ${targetUser.name}`}
            onClick={onClose}
            className="w-7 h-7 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center text-[#0866FF]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2 bg-[#F0F2F5]/50 dark:bg-[#18191A]/40">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <Avatar name={targetUser.name} fileId={targetUser.avatarFileId} size="lg" />
            <p className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB] mt-2">
              {targetUser.name}
            </p>
            <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-0.5">
              You&apos;re connected on Banglabook
            </p>
          </div>
        ) : (
          messages.map((m) => {
            const mine = m.senderId === profile?.uid;
            return (
              <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[75%] rounded-2xl px-3 py-1.5 text-sm ${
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
                      className="rounded-lg max-h-44 object-cover mb-1"
                    />
                  )}
                  {m.mediaFileId && m.mediaType === 'video' && (
                    <video
                      src={getMediaUrl(m.mediaFileId)}
                      controls
                      className="rounded-lg max-h-44 mb-1"
                    />
                  )}
                  {m.text && <p className="break-words">{m.text}</p>}
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {/* Pre-filled Marketplace Listing Card */}
      {activeDraft?.listing && (
        <div className="px-2.5 py-2 border-t border-black/10 dark:border-white/10 bg-[#E7F3FF]/60 dark:bg-[#0866FF]/15 flex items-center gap-2">
          {activeDraft.listing.photoFileId && (
            <img
              src={getMediaUrl(activeDraft.listing.photoFileId)}
              alt={activeDraft.listing.title}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-lg object-cover shrink-0 bg-[#E4E6EB] dark:bg-[#3A3B3C]"
            />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-[#050505] dark:text-[#E4E6EB] truncate">
              {activeDraft.listing.title}
            </p>
            <p className="text-[11px] font-semibold text-[#0866FF] tabular-nums truncate">
              {activeDraft.listing.priceText} · {activeDraft.listing.location}
            </p>
          </div>
          <button
            type="button"
            aria-label="Dismiss listing attachment"
            onClick={() => clearChatDraft(targetUser.uid)}
            className="text-[#65676B] dark:text-[#B0B3B8] hover:text-[#050505] dark:hover:text-white p-1"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Input */}
      <form
        onSubmit={handleSend}
        className="p-2 border-t border-black/10 dark:border-white/10 flex items-center gap-1.5 relative bg-white dark:bg-[#242526]"
      >
        {emojiOpen && (
          <div className="absolute bottom-full left-2 mb-1 bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 rounded-xl shadow-lg p-2 flex gap-1.5 z-20">
            {QUICK_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => {
                  setText((prev) => prev + em);
                  setEmojiOpen(false);
                }}
                className="text-lg hover:scale-110 transition-transform"
              >
                {em}
              </button>
            ))}
          </div>
        )}

        <label
          title="Send image or video"
          className="w-8 h-8 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center text-[#0866FF] cursor-pointer shrink-0"
        >
          <ImagePlus className="w-4 h-4" />
          <input
            type="file"
            accept="image/*,video/*"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFileAttachment(f);
            }}
          />
        </label>

        <button
          type="button"
          aria-label="Insert emoji"
          onClick={() => setEmojiOpen((o) => !o)}
          className="w-8 h-8 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center text-[#0866FF] shrink-0"
        >
          <Smile className="w-4 h-4" />
        </button>

        <input
          type="text"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (profile && conv) {
              void setTypingStatus(cid, profile.uid, e.target.value.length > 0, conv.typingBy || {});
            }
          }}
          placeholder="Aa"
          className="flex-1 h-9 px-3 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
        />

        <button
          type="submit"
          disabled={sending || !text.trim()}
          aria-label="Send message"
          className="w-8 h-8 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center text-[#0866FF] disabled:opacity-40 shrink-0"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}

export function FloatingChats() {
  const { openChatUserIds, minimizedChatIds, usersById, closeChatWithUser, toggleMinimizeChat } =
    useApp();

  if (openChatUserIds.length === 0) return null;

  return (
    <div className="flex fixed bottom-14 md:bottom-0 right-2 md:right-4 z-40 items-end gap-2 md:gap-3">
      {openChatUserIds.map((uid) => {
        const user = usersById[uid];
        if (!user) return null;
        return (
          <ChatPopupWindow
            key={uid}
            targetUser={user}
            minimized={minimizedChatIds.includes(uid)}
            onMinimize={() => toggleMinimizeChat(uid)}
            onClose={() => closeChatWithUser(uid)}
          />
        );
      })}
    </div>
  );
}
