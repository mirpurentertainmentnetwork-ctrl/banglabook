import { useEffect, useRef, useState } from 'react';
import {
  ImagePlus,
  Mic,
  Minus,
  Phone,
  Send,
  Smile,
  Square,
  Video,
  X,
} from 'lucide-react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { useCall } from '../contexts/CallContext';
import { uploadMediaFile } from '../services/api';
import {
  markConversationRead,
  markMessageReadWithVanish,
  sendDirectMessage,
  setTypingStatus,
} from '../services/firestoreService';
import type { ChatMessage, UserProfile } from '../types/banglabook';
import { getConversationId, getMediaUrl, isMessageVanished } from '../utils/banglabookLogic';
import { findStickerById } from '../utils/stickers';
import { Avatar } from './Avatar';
import { LinkPreviewCard } from './LinkPreviewCard';
import { StickerPicker } from './StickerPicker';
import { VerifiedBadge } from './VerifiedBadge';
import { VoiceAudioBubble } from './VoiceAudioBubble';

const THEME_BUBBLE_CLASS: Record<string, string> = {
  blue: 'bg-[#0866FF] text-white',
  rose: 'bg-[#E41E3F] text-white',
  purple: 'bg-[#7C3AED] text-white',
  emerald: 'bg-[#059669] text-white',
  amber: 'bg-[#D97706] text-white',
};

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
  const { startCall } = useCall();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [recordingVoice, setRecordingVoice] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceStartRef = useRef<number>(0);

  const activeDraft = chatDrafts[targetUser.uid];
  const cid = profile ? getConversationId(profile.uid, targetUser.uid) : '';
  const conv = conversations.find((c) => c.id === cid);
  const otherTyping = Boolean(conv?.typingBy?.[targetUser.uid]);
  const displayName = conv?.nicknames?.[targetUser.uid] || targetUser.name;
  const bubbleMineClass = THEME_BUBBLE_CLASS[conv?.themeColor || 'blue'] || THEME_BUBBLE_CLASS.blue;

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
      if (profile && cid) {
        for (const m of messages) {
          if (m.senderId !== profile.uid && (!m.readBy?.includes(profile.uid) || !m.readAtMs)) {
            void markMessageReadWithVanish(
              cid,
              m.id,
              m.readBy || [],
              profile.uid,
              Boolean(m.readAtMs)
            );
          }
        }
      }
    }
  }, [messages, minimized, profile, conv, cid]);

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

  async function handleSendSticker(stickerId: string) {
    if (!profile) return;
    setSending(true);
    try {
      await sendDirectMessage({
        sender: profile,
        recipient: targetUser,
        text: '',
        stickerId,
      });
      setPickerOpen(false);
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

  async function toggleVoiceRecord() {
    if (recordingVoice) {
      recorderRef.current?.stop();
      setRecordingVoice(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceChunksRef.current = [];
      voiceStartRef.current = Date.now();
      const rec = new MediaRecorder(stream);
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(voiceChunksRef.current, { type: 'audio/webm' });
        const dur = Math.max(1, Math.round((Date.now() - voiceStartRef.current) / 1000));
        if (blob.size > 0 && profile) {
          setSending(true);
          try {
            const file = new File([blob], `voice-${Date.now()}.webm`, { type: 'audio/webm' });
            const uploaded = await uploadMediaFile(file, 'voice');
            await sendDirectMessage({
              sender: profile,
              recipient: targetUser,
              text: '',
              media: uploaded,
              audioDurationSec: dur,
            });
          } finally {
            setSending(false);
          }
        }
      };
      recorderRef.current = rec;
      rec.start();
      setRecordingVoice(true);
    } catch {
      setRecordingVoice(false);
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
            {displayName}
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

  const visibleMessages = messages.filter((m) => !isMessageVanished(m, conv?.vanishMode));

  return (
    <div className="w-[min(21rem,calc(100vw-1rem))] h-[430px] bg-white dark:bg-[#242526] rounded-t-xl border border-black/10 dark:border-white/10 shadow-2xl flex flex-col overflow-hidden">
      {/* Header */}
      <div className="px-3 py-2 border-b border-black/10 dark:border-white/10 flex items-center justify-between bg-white dark:bg-[#242526]">
        <div className="flex items-center gap-2 min-w-0">
          <Avatar name={targetUser.name} fileId={targetUser.avatarFileId} size="sm" online />
          <div className="min-w-0">
            <p className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB] truncate flex items-center gap-1">
              <span className="truncate">{displayName}</span>
              {targetUser.isVerified && <VerifiedBadge className="w-3.5 h-3.5" />}
            </p>
            <p className="text-[11px] text-[#31A24C] font-medium">
              {otherTyping ? 'Typing...' : conv?.vanishMode ? 'Vanish Mode On' : 'Active now'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            aria-label={`Audio call ${targetUser.name}`}
            onClick={() => void startCall(targetUser, 'audio')}
            className="w-7 h-7 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center text-[#0866FF]"
          >
            <Phone className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label={`Video call ${targetUser.name}`}
            onClick={() => void startCall(targetUser, 'video')}
            className="w-7 h-7 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center text-[#0866FF]"
          >
            <Video className="w-3.5 h-3.5" />
          </button>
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
        {visibleMessages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <Avatar name={targetUser.name} fileId={targetUser.avatarFileId} size="lg" />
            <p className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB] mt-2">
              {displayName}
            </p>
            <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-0.5">
              You&apos;re connected on Banglabook
            </p>
          </div>
        ) : (
          visibleMessages.map((m) => {
            const mine = m.senderId === profile?.uid;
            const sticker = findStickerById(m.stickerId);

            if (m.deletedForEveryone) {
              return (
                <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <span className="px-3 py-1.5 rounded-2xl border border-black/15 dark:border-white/15 text-xs italic text-[#65676B] dark:text-[#B0B3B8]">
                    Message unsent
                  </span>
                </div>
              );
            }

            if (sticker) {
              return (
                <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`rounded-2xl px-4 py-3 bg-gradient-to-br ${sticker.bg} text-white text-center shadow`}
                  >
                    <div className="text-3xl leading-none">{sticker.emoji}</div>
                    <div className="text-xs font-extrabold mt-1">{sticker.text}</div>
                  </div>
                </div>
              );
            }

            if (m.mediaFileId && m.mediaType === 'audio') {
              return (
                <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <VoiceAudioBubble fileId={m.mediaFileId} durationSec={m.audioDurationSec} mine={mine} />
                </div>
              );
            }

            if (m.mediaFileId && m.isVideoNote) {
              return (
                <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <video
                    src={getMediaUrl(m.mediaFileId)}
                    controls
                    playsInline
                    className="w-36 h-36 rounded-full object-cover border-2 border-[#0866FF] bg-black"
                  />
                </div>
              );
            }

            return (
              <div key={m.id} className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                {m.replyToText && (
                  <div className="max-w-[75%] mb-0.5 px-2.5 py-1 rounded-xl bg-black/5 dark:bg-white/10 text-[11px] text-[#65676B] dark:text-[#B0B3B8] truncate">
                    Replying to: {m.replyToText}
                  </div>
                )}
                <div
                  className={`max-w-[78%] rounded-2xl px-3 py-1.5 text-sm ${
                    mine
                      ? bubbleMineClass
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
                {m.text && <div className="max-w-[78%]"><LinkPreviewCard textToScan={m.text} /></div>}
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
        className="p-2 border-t border-black/10 dark:border-white/10 flex items-center gap-1 relative bg-white dark:bg-[#242526]"
      >
        {pickerOpen && (
          <div className="absolute bottom-full left-1 mb-1 z-30">
            <StickerPicker
              onSelectEmoji={(em) => setText((prev) => prev + em)}
              onSelectSticker={(id) => void handleSendSticker(id)}
              onClose={() => setPickerOpen(false)}
            />
          </div>
        )}

        <label
          title="Send image or video"
          className="w-7 h-7 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center text-[#0866FF] cursor-pointer shrink-0"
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
          aria-label={recordingVoice ? 'Stop voice recording' : 'Record voice note'}
          onClick={() => void toggleVoiceRecord()}
          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
            recordingVoice
              ? 'bg-[#E41E3F] text-white animate-pulse'
              : 'hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-[#0866FF]'
          }`}
        >
          {recordingVoice ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-4 h-4" />}
        </button>

        <button
          type="button"
          aria-label="Open stickers and emoji"
          onClick={() => setPickerOpen((o) => !o)}
          className="w-7 h-7 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center text-[#0866FF] shrink-0"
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
          className="flex-1 min-w-0 h-8 px-3 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
        />

        <button
          type="submit"
          disabled={sending || !text.trim()}
          aria-label="Send message"
          className="w-7 h-7 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center text-[#0866FF] disabled:opacity-40 shrink-0"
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
