import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  EyeOff,
  Forward,
  ImagePlus,
  MessageCircle,
  Mic,
  Palette,
  Phone,
  PhoneCall,
  Pin,
  Reply,
  Send,
  Settings2,
  Smile,
  Sparkles,
  Square,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Avatar } from '../components/Avatar';
import { CircularVideoNoteModal } from '../components/CircularVideoNoteModal';
import { LinkPreviewCard } from '../components/LinkPreviewCard';
import { StickerPicker } from '../components/StickerPicker';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { VoiceAudioBubble } from '../components/VoiceAudioBubble';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { useCall } from '../contexts/CallContext';
import { sendAiChatMessage, uploadMediaFile } from '../services/api';
import {
  clearAiThread,
  markConversationRead,
  markMessageReadWithVanish,
  saveAiThreadMessage,
  sendDirectMessage,
  setTypingStatus,
  unsendDirectMessage,
  updateConversationSettings,
} from '../services/firestoreService';
import type { AiMessage, CallSession, ChatMessage } from '../types/banglabook';
import { formatCallDuration } from '../utils/agoraLogic';
import {
  formatRelativeTime,
  getConversationId,
  getMediaUrl,
  isMessageVanished,
  timestampToMs,
} from '../utils/banglabookLogic';
import { t } from '../utils/i18n';
import { findStickerById } from '../utils/stickers';

const AI_THREAD_ID = '__banglabook_ai__';

const THEME_OPTIONS = [
  { id: 'blue', label: 'Classic Blue', bubbleClass: 'bg-[#0866FF] text-white', dotClass: 'bg-[#0866FF]' },
  { id: 'rose', label: 'Dhaka Rose', bubbleClass: 'bg-[#E41E3F] text-white', dotClass: 'bg-[#E41E3F]' },
  { id: 'purple', label: 'Royal Violet', bubbleClass: 'bg-[#7C3AED] text-white', dotClass: 'bg-[#7C3AED]' },
  { id: 'emerald', label: 'Bengal Green', bubbleClass: 'bg-[#059669] text-white', dotClass: 'bg-[#059669]' },
  { id: 'amber', label: 'Sunset Gold', bubbleClass: 'bg-[#D97706] text-white', dotClass: 'bg-[#D97706]' },
] as const;

const QUICK_EMOJI_CHOICES = ['👍', '❤️', '🔥', '🎉', '😂', '🙏'];

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

export function MessagesPage() {
  const { profile, authReady } = useAuth();
  const { language, allUsers, usersById, conversations, chatDrafts, clearChatDraft } = useApp();
  const { startCall } = useCall();

  const [leftTab, setLeftTab] = useState<'chats' | 'calls'>('chats');
  const [selectedUid, setSelectedUid] = useState<string>(AI_THREAD_ID);

  // Direct chat state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [forwardingMsg, setForwardingMsg] = useState<ChatMessage | null>(null);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [videoNoteOpen, setVideoNoteOpen] = useState(false);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [voiceSec, setVoiceSec] = useState(0);

  // Customization draft
  const [nickMine, setNickMine] = useState('');
  const [nickOther, setNickOther] = useState('');

  // Call history state
  const [callHistory, setCallHistory] = useState<CallSession[]>([]);

  // Banglabook AI Thread state
  const [aiMessages, setAiMessages] = useState<AiMessage[]>([]);
  const [aiImageFile, setAiImageFile] = useState<File | null>(null);
  const [aiThinking, setAiThinking] = useState(false);
  const [aiError, setAiError] = useState('');

  const bottomRef = useRef<HTMLDivElement>(null);
  const voiceRecRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceStartRef = useRef<number>(0);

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

  const activeUser = selectedUid && selectedUid !== AI_THREAD_ID ? usersById[selectedUid] : undefined;
  const activeDraft = activeUser ? chatDrafts[activeUser.uid] : undefined;
  const cid = profile && activeUser ? getConversationId(profile.uid, activeUser.uid) : '';
  const activeConv = conversations.find((c) => c.id === cid);
  const isOtherTyping = activeUser ? Boolean(activeConv?.typingBy?.[activeUser.uid]) : false;

  const activeTheme =
    THEME_OPTIONS.find((tOpt) => tOpt.id === (activeConv?.themeColor || 'blue')) || THEME_OPTIONS[0];
  const quickEmoji = activeConv?.quickEmoji || '👍';
  const partnerDisplayName = activeUser
    ? activeConv?.nicknames?.[activeUser.uid] || activeUser.name
    : '';

  useEffect(() => {
    if (activeDraft?.text) {
      setText(activeDraft.text);
    }
  }, [activeDraft?.text, activeDraft?.listing?.id]);

  // Listen to Call History
  useEffect(() => {
    if (!authReady || !profile) return;
    const unsub = onSnapshot(
      query(collection(db, 'calls'), where('participants', 'array-contains', profile.uid)),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as CallSession)
          .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));
        setCallHistory(list);
      },
      () => setCallHistory([])
    );
    return unsub;
  }, [authReady, profile]);

  // Listen to Banglabook AI messages
  useEffect(() => {
    if (!authReady || !profile) return;
    const unsub = onSnapshot(
      query(
        collection(db, 'users', profile.uid, 'ai_messages'),
        orderBy('createdAt', 'asc'),
        limit(80)
      ),
      (snap) => setAiMessages(snap.docs.map((d) => d.data() as AiMessage)),
      () => setAiMessages([])
    );
    return unsub;
  }, [authReady, profile]);

  // Listen to selected direct messages
  useEffect(() => {
    if (!authReady || !profile || !cid) {
      setMessages([]);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'conversations', cid, 'messages'), orderBy('createdAt', 'asc'), limit(120)),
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

  // Scroll + mark read + vanish timestamp
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    if (profile && activeConv && activeConv.unreadBy?.includes(profile.uid)) {
      void markConversationRead(cid, profile.uid, activeConv.unreadBy);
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
  }, [messages, aiMessages.length, profile, activeConv, cid]);

  useEffect(() => {
    if (!recordingVoice) {
      setVoiceSec(0);
      return;
    }
    const timer = window.setInterval(() => setVoiceSec((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [recordingVoice]);

  async function handleSendDirect(e?: React.FormEvent, overrideText?: string) {
    if (e) e.preventDefault();
    if (!profile || !activeUser) return;
    const body = (overrideText ?? text).trim();
    if (!body) return;
    if (!overrideText) setText('');
    const currentReply = replyingTo;
    setReplyingTo(null);

    const optimisticMsg: ChatMessage = {
      id: `opt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      senderId: profile.uid,
      text: body,
      mediaType: '',
      readBy: [profile.uid],
      createdAt: { seconds: Math.floor(Date.now() / 1000), nanoseconds: 0 } as unknown as any,
    };
    setMessages((prev) => [...prev, optimisticMsg]);

    setSending(true);
    try {
      await sendDirectMessage({
        sender: profile,
        recipient: activeUser,
        text: body,
        replyToId: currentReply?.id,
        replyToText: currentReply?.text || (currentReply?.mediaType ? `[${currentReply.mediaType}]` : undefined),
        replyToSenderId: currentReply?.senderId,
      });
      clearChatDraft(activeUser.uid);
    } finally {
      setSending(false);
    }
  }

  async function handleSendSticker(stickerId: string) {
    if (!profile || !activeUser) return;
    setSending(true);
    try {
      await sendDirectMessage({
        sender: profile,
        recipient: activeUser,
        text: '',
        stickerId,
      });
      setPickerOpen(false);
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

  async function toggleVoiceRecording() {
    if (recordingVoice) {
      voiceRecRef.current?.stop();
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
        if (blob.size > 0 && profile && activeUser) {
          setSending(true);
          try {
            const file = new File([blob], `voice-${Date.now()}.webm`, { type: 'audio/webm' });
            const uploaded = await uploadMediaFile(file, 'voice');
            await sendDirectMessage({
              sender: profile,
              recipient: activeUser,
              text: '',
              media: uploaded,
              audioDurationSec: dur,
            });
          } finally {
            setSending(false);
          }
        }
      };
      voiceRecRef.current = rec;
      rec.start();
      setRecordingVoice(true);
    } catch {
      setRecordingVoice(false);
    }
  }

  async function handleSendAi(e: React.FormEvent) {
    e.preventDefault();
    if (!profile || (!text.trim() && !aiImageFile) || aiThinking) return;
    const prompt = text.trim() || 'Describe this image.';
    const pickedFile = aiImageFile;
    setText('');
    setAiImageFile(null);
    setAiError('');
    setAiThinking(true);
    try {
      let mediaFileId: string | undefined;
      let imageBase64: string | undefined;
      let imageMimeType: string | undefined;

      if (pickedFile) {
        const uploaded = await uploadMediaFile(pickedFile, 'message');
        mediaFileId = uploaded.fileId;
        imageMimeType = pickedFile.type || 'image/jpeg';
        if (pickedFile.size <= 1_200_000) {
          imageBase64 = await fileToBase64(pickedFile);
        }
      }

      await saveAiThreadMessage(profile.uid, {
        role: 'user',
        text: prompt,
        mediaFileId,
      });

      const history = aiMessages.slice(-10).map((m) => ({
        role: m.role,
        text: m.text,
      }));
      const res = await sendAiChatMessage({
        message: prompt,
        history,
        language,
        imageFileId: mediaFileId,
        imageBase64,
        imageMimeType,
      });

      await saveAiThreadMessage(profile.uid, {
        role: 'assistant',
        text: res.reply,
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Banglabook AI request failed.');
    } finally {
      setAiThinking(false);
    }
  }

  const visibleMessages = useMemo(
    () => messages.filter((m) => !isMessageVanished(m, activeConv?.vanishMode)),
    [messages, activeConv?.vanishMode]
  );

  return (
    <div className="max-w-6xl mx-auto px-2 sm:px-4 py-4">
      <div className="h-[calc(100vh-110px)] md:h-[calc(100vh-88px)] bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 overflow-hidden grid grid-cols-1 md:grid-cols-12">
        {/* Left Thread List */}
        <div className={`${selectedUid ? 'hidden md:flex' : 'flex'} md:col-span-4 border-r border-black/10 dark:border-white/10 flex-col overflow-hidden`}>
          <div className="p-3.5 border-b border-black/10 dark:border-white/10 space-y-2.5">
            <div className="flex items-center justify-between">
              <h1 className="text-xl font-extrabold flex items-center gap-2">
                <MessageCircle className="w-5 h-5 text-[#0866FF]" />
                {t(language, 'messenger')}
              </h1>
              <Link
                to="/ai-talk"
                className="px-2.5 py-1 rounded-full bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF] text-xs font-bold flex items-center gap-1"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>AI Voice</span>
              </Link>
            </div>

            <div className="grid grid-cols-2 gap-1.5 bg-[#F0F2F5] dark:bg-[#3A3B3C] p-1 rounded-lg">
              <button
                type="button"
                onClick={() => setLeftTab('chats')}
                className={`py-1.5 rounded-md text-xs font-bold transition-colors ${
                  leftTab === 'chats'
                    ? 'bg-white dark:bg-[#242526] text-[#0866FF] shadow-xs'
                    : 'text-[#65676B] dark:text-[#B0B3B8]'
                }`}
              >
                Chats
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('calls')}
                className={`py-1.5 rounded-md text-xs font-bold transition-colors flex items-center justify-center gap-1 ${
                  leftTab === 'calls'
                    ? 'bg-white dark:bg-[#242526] text-[#0866FF] shadow-xs'
                    : 'text-[#65676B] dark:text-[#B0B3B8]'
                }`}
              >
                <PhoneCall className="w-3.5 h-3.5" />
                <span>Calls ({callHistory.length})</span>
              </button>
            </div>
          </div>

          {leftTab === 'chats' ? (
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {/* Pinned Banglabook AI Assistant */}
              <button
                type="button"
                onClick={() => {
                  setSelectedUid(AI_THREAD_ID);
                  setReplyingTo(null);
                }}
                className={`w-full flex items-center gap-3 p-2.5 rounded-xl text-left border transition-colors ${
                  selectedUid === AI_THREAD_ID
                    ? 'bg-[#E7F3FF] dark:bg-[#0866FF]/20 border-[#0866FF]/30'
                    : 'border-transparent hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
                }`}
              >
                <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#0866FF] to-[#8B5CF6] text-white flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB] truncate">
                      Banglabook AI
                    </p>
                    <VerifiedBadge className="w-3.5 h-3.5" />
                  </div>
                  <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] truncate">
                    Ask anything, analyze photos · Gemini
                  </p>
                </div>
              </button>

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
                  const label = conv?.nicknames?.[u.uid] || u.name;
                  return (
                    <button
                      key={u.uid}
                      type="button"
                      onClick={() => {
                        setSelectedUid(u.uid);
                        setReplyingTo(null);
                      }}
                      className={`w-full flex items-center gap-3 p-2.5 rounded-xl text-left transition-colors ${
                        active
                          ? 'bg-[#E7F3FF] dark:bg-[#0866FF]/20'
                          : 'hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
                      }`}
                    >
                      <Avatar name={u.name} fileId={u.avatarFileId} size="md" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold truncate flex items-center gap-1">
                          <span className="truncate">{label}</span>
                          {u.isVerified && <VerifiedBadge className="w-3.5 h-3.5" />}
                        </p>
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
          ) : (
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {callHistory.length === 0 ? (
                <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] p-6 text-center">
                  No recent audio or video calls yet.
                </p>
              ) : (
                callHistory.map((c) => {
                  const isOutgoing = c.callerId === profile?.uid;
                  const peerId = isOutgoing ? c.calleeId : c.callerId;
                  const peer = usersById[peerId];
                  const peerName = peer?.name || (isOutgoing ? c.calleeName : c.callerName);
                  return (
                    <div
                      key={c.id}
                      className="flex items-center gap-3 p-2.5 rounded-xl border border-black/5 dark:border-white/5"
                    >
                      <Avatar
                        name={peerName}
                        fileId={peer?.avatarFileId ?? (isOutgoing ? c.calleeAvatarFileId : c.callerAvatarFileId)}
                        size="md"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold truncate">{peerName}</p>
                        <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] truncate">
                          {isOutgoing ? 'Outgoing' : 'Incoming'} {c.callType} · {c.status}
                          {c.durationSec > 0 ? ` (${formatCallDuration(c.durationSec)})` : ''}
                        </p>
                      </div>
                      {peer && (
                        <button
                          type="button"
                          aria-label={`Call ${peerName} back`}
                          onClick={() => void startCall(peer, c.callType)}
                          className="w-8 h-8 rounded-full bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF] flex items-center justify-center shrink-0"
                        >
                          {c.callType === 'video' ? (
                            <Video className="w-4 h-4" />
                          ) : (
                            <Phone className="w-4 h-4" />
                          )}
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Right Active Conversation */}
        <div className={`${selectedUid ? 'flex' : 'hidden md:flex'} md:col-span-8 flex-col overflow-hidden`}>
          {selectedUid === AI_THREAD_ID ? (
            <>
              <div className="px-4 py-3 border-b border-black/10 dark:border-white/10 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedUid('')}
                    aria-label="Back to chats"
                    className="md:hidden p-1.5 -ml-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#0866FF] to-[#8B5CF6] text-white flex items-center justify-center shrink-0">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="font-bold text-sm flex items-center gap-1">
                      <span>Banglabook AI</span>
                      <VerifiedBadge className="w-3.5 h-3.5" />
                    </p>
                    <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                      Bilingual EN / বাংলা Multimodal Assistant
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Link
                    to="/ai-talk"
                    className="px-3 py-1.5 rounded-lg bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF] text-xs font-semibold flex items-center gap-1"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>Voice Orb</span>
                  </Link>
                  {profile && aiMessages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void clearAiThread(profile.uid)}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-[#E41E3F] hover:bg-[#E41E3F]/10 flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Clear</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F0F2F5]/40 dark:bg-[#18191A]/40">
                {aiMessages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto">
                    <Sparkles className="w-10 h-10 text-[#0866FF] mb-2" />
                    <p className="font-bold text-base">Ask Banglabook AI anything</p>
                    <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-1">
                      Write posts in English or বাংলা, translate messages, or attach a photo for visual Q&amp;A.
                    </p>
                  </div>
                ) : (
                  aiMessages.map((m) => {
                    const isUser = m.role === 'user';
                    return (
                      <div key={m.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                        <div
                          className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap ${
                            isUser
                              ? 'bg-[#0866FF] text-white'
                              : 'bg-white dark:bg-[#3A3B3C] text-[#050505] dark:text-[#E4E6EB] border border-black/10 dark:border-white/10'
                          }`}
                        >
                          {m.mediaFileId && (
                            <img
                              src={getMediaUrl(m.mediaFileId)}
                              alt="Uploaded for AI"
                              referrerPolicy="no-referrer"
                              className="rounded-lg max-h-56 object-cover mb-1.5"
                            />
                          )}
                          <p className="break-words">{m.text}</p>
                        </div>
                      </div>
                    );
                  })
                )}
                {aiThinking && (
                  <div className="flex items-start">
                    <div className="px-3.5 py-2 rounded-2xl bg-white dark:bg-[#3A3B3C] text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                      Banglabook AI is thinking...
                    </div>
                  </div>
                )}
                <div ref={bottomRef} />
              </div>

              {aiError && (
                <p className="px-4 py-1.5 text-xs text-[#E41E3F] bg-[#E41E3F]/10">{aiError}</p>
              )}

              {aiImageFile && (
                <div className="px-4 py-2 border-t border-black/10 dark:border-white/10 flex items-center justify-between text-xs bg-[#E7F3FF]/50 dark:bg-[#0866FF]/15">
                  <span className="truncate font-medium">Attached image: {aiImageFile.name}</span>
                  <button
                    type="button"
                    onClick={() => setAiImageFile(null)}
                    className="text-[#E41E3F] font-semibold"
                  >
                    Remove
                  </button>
                </div>
              )}

              <form
                onSubmit={handleSendAi}
                className="p-3 border-t border-black/10 dark:border-white/10 flex items-center gap-2"
              >
                <label
                  title="Attach photo for AI vision"
                  className="w-9 h-9 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center text-[#0866FF] cursor-pointer shrink-0"
                >
                  <ImagePlus className="w-5 h-5" />
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => setAiImageFile(e.target.files?.[0] || null)}
                  />
                </label>
                <input
                  type="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={language === 'bn' ? 'বাংলাবুক AI কে প্রশ্ন করুন...' : 'Message Banglabook AI...'}
                  className="flex-1 h-10 px-4 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={aiThinking || (!text.trim() && !aiImageFile)}
                  className="px-4 h-10 rounded-full bg-[#0866FF] text-white text-sm font-semibold flex items-center gap-1.5 disabled:opacity-40"
                >
                  <Send className="w-4 h-4" />
                  <span>{t(language, 'send')}</span>
                </button>
              </form>
            </>
          ) : !activeUser ? (
            <div className="flex-1 flex items-center justify-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
              Select a person to start chatting.
            </div>
          ) : (
            <>
              {/* Active Direct Thread Header */}
              <div className="px-4 py-3 border-b border-black/10 dark:border-white/10 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedUid('')}
                    aria-label="Back to chats"
                    className="md:hidden p-1.5 -ml-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <Avatar name={activeUser.name} fileId={activeUser.avatarFileId} size="md" online />
                  <div className="min-w-0">
                    <p className="font-bold text-sm truncate flex items-center gap-1">
                      <span className="truncate">{partnerDisplayName}</span>
                      {activeUser.isVerified && <VerifiedBadge className="w-3.5 h-3.5" />}
                    </p>
                    <p className="text-xs text-[#31A24C] flex items-center gap-1.5">
                      <span>{isOtherTyping ? 'Typing...' : t(language, 'online')}</span>
                      {activeConv?.vanishMode && (
                        <span className="inline-flex items-center gap-0.5 text-[#8B5CF6] font-semibold">
                          · <EyeOff className="w-3 h-3" /> Vanish Mode
                        </span>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    aria-label="Audio Call"
                    onClick={() => void startCall(activeUser, 'audio')}
                    className="w-9 h-9 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] hover:bg-[#E4E6EB] text-[#0866FF] flex items-center justify-center"
                  >
                    <Phone className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Video Call"
                    onClick={() => void startCall(activeUser, 'video')}
                    className="w-9 h-9 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] hover:bg-[#E4E6EB] text-[#0866FF] flex items-center justify-center"
                  >
                    <Video className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    aria-label="Customize chat"
                    onClick={() => {
                      setNickMine(activeConv?.nicknames?.[profile?.uid || ''] || '');
                      setNickOther(activeConv?.nicknames?.[activeUser.uid] || '');
                      setCustomizeOpen(true);
                    }}
                    className="w-9 h-9 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] hover:bg-[#E4E6EB] text-[#050505] dark:text-[#E4E6EB] flex items-center justify-center"
                  >
                    <Settings2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Pinned Message Banner */}
              {activeConv?.pinnedMessageId && activeConv?.pinnedMessageText && (
                <div className="px-4 py-2 bg-[#E7F3FF]/70 dark:bg-[#0866FF]/15 border-b border-black/10 dark:border-white/10 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Pin className="w-3.5 h-3.5 text-[#0866FF] shrink-0" />
                    <span className="truncate font-medium text-[#050505] dark:text-[#E4E6EB]">
                      Pinned: {activeConv.pinnedMessageText}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="Unpin message"
                    onClick={() =>
                      void updateConversationSettings(cid, {
                        pinnedMessageId: '',
                        pinnedMessageText: '',
                      })
                    }
                    className="text-[#65676B] hover:text-[#050505] dark:text-[#B0B3B8]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Messages Feed */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-[#F0F2F5]/40 dark:bg-[#18191A]/40">
                {visibleMessages.map((m) => {
                  const mine = m.senderId === profile?.uid;
                  const sticker = findStickerById(m.stickerId);

                  return (
                    <div
                      key={m.id}
                      className={`group flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                    >
                      {m.forwardedFrom && !m.deletedForEveryone && (
                        <span className="text-[10px] text-[#65676B] dark:text-[#B0B3B8] mb-0.5 flex items-center gap-1">
                          <Forward className="w-3 h-3" /> Forwarded from {m.forwardedFrom}
                        </span>
                      )}

                      {m.replyToText && !m.deletedForEveryone && (
                        <div className="max-w-[75%] mb-0.5 px-3 py-1 rounded-xl bg-black/5 dark:bg-white/10 text-xs text-[#65676B] dark:text-[#B0B3B8] truncate">
                          Replying to: {m.replyToText}
                        </div>
                      )}

                      <div className={`flex items-center gap-1.5 max-w-[82%] ${mine ? 'flex-row-reverse' : 'flex-row'}`}>
                        {m.deletedForEveryone ? (
                          <div className="rounded-2xl px-3.5 py-2 text-xs italic border border-black/15 dark:border-white/15 text-[#65676B] dark:text-[#B0B3B8]">
                            Message unsent
                          </div>
                        ) : sticker ? (
                          <div
                            className={`rounded-2xl px-5 py-3 bg-gradient-to-br ${sticker.bg} text-white text-center shadow`}
                          >
                            <div className="text-4xl leading-none">{sticker.emoji}</div>
                            <div className="text-xs font-extrabold mt-1">{sticker.text}</div>
                          </div>
                        ) : m.mediaFileId && m.mediaType === 'audio' ? (
                          <VoiceAudioBubble
                            fileId={m.mediaFileId}
                            durationSec={m.audioDurationSec}
                            mine={mine}
                          />
                        ) : m.mediaFileId && m.isVideoNote ? (
                          <video
                            src={getMediaUrl(m.mediaFileId)}
                            controls
                            playsInline
                            className="w-44 h-44 rounded-full object-cover border-4 border-[#0866FF] bg-black shadow"
                          />
                        ) : (
                          <div
                            className={`rounded-2xl px-3.5 py-2 text-sm ${
                              mine
                                ? activeTheme.bubbleClass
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
                        )}

                        {/* Message Pro Action Pill */}
                        {!m.deletedForEveryone && (
                          <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-0.5">
                            <button
                              type="button"
                              aria-label="Reply to message"
                              onClick={() => setReplyingTo(m)}
                              className="w-6 h-6 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-[#65676B] dark:text-[#B0B3B8] flex items-center justify-center"
                            >
                              <Reply className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Pin message"
                              onClick={() =>
                                void updateConversationSettings(cid, {
                                  pinnedMessageId: m.id,
                                  pinnedMessageText: m.text || `[${m.mediaType || 'sticker'}]`,
                                })
                              }
                              className="w-6 h-6 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-[#65676B] dark:text-[#B0B3B8] flex items-center justify-center"
                            >
                              <Pin className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Forward message"
                              onClick={() => setForwardingMsg(m)}
                              className="w-6 h-6 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-[#65676B] dark:text-[#B0B3B8] flex items-center justify-center"
                            >
                              <Forward className="w-3.5 h-3.5" />
                            </button>
                            {mine && (
                              <button
                                type="button"
                                aria-label="Unsend message"
                                onClick={() => void unsendDirectMessage(cid, m.id)}
                                className="w-6 h-6 rounded-full hover:bg-[#E41E3F]/15 text-[#E41E3F] flex items-center justify-center"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {m.text && !m.deletedForEveryone && (
                        <div className="max-w-[75%]"><LinkPreviewCard textToScan={m.text} /></div>
                      )}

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

              {/* Quote Reply Bar */}
              {replyingTo && (
                <div className="px-4 py-2 border-t border-black/10 dark:border-white/10 bg-[#F0F2F5] dark:bg-[#3A3B3C] flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-bold text-[#0866FF]">Replying to message: </span>
                    <span className="text-[#65676B] dark:text-[#B0B3B8] truncate">
                      {replyingTo.text || `[${replyingTo.mediaType || 'sticker'}]`}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="Cancel reply"
                    onClick={() => setReplyingTo(null)}
                    className="text-[#65676B]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Input Composer */}
              <form
                onSubmit={(e) => void handleSendDirect(e)}
                className="p-3 border-t border-black/10 dark:border-white/10 flex items-center gap-1.5 relative"
              >
                {pickerOpen && (
                  <div className="absolute bottom-full left-3 mb-2 z-30">
                    <StickerPicker
                      onSelectEmoji={(em) => setText((prev) => prev + em)}
                      onSelectSticker={(id) => void handleSendSticker(id)}
                      onClose={() => setPickerOpen(false)}
                    />
                  </div>
                )}

                <label
                  title="Attach photo or video"
                  className="w-9 h-9 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center text-[#0866FF] cursor-pointer shrink-0"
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
                  aria-label={recordingVoice ? 'Stop voice recording' : 'Record voice note'}
                  onClick={() => void toggleVoiceRecording()}
                  className={`h-9 px-2.5 rounded-full flex items-center justify-center gap-1 shrink-0 text-xs font-bold ${
                    recordingVoice
                      ? 'bg-[#E41E3F] text-white animate-pulse'
                      : 'hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-[#0866FF]'
                  }`}
                >
                  {recordingVoice ? (
                    <>
                      <Square className="w-3.5 h-3.5" />
                      <span>{formatCallDuration(voiceSec)}</span>
                    </>
                  ) : (
                    <Mic className="w-5 h-5" />
                  )}
                </button>

                <button
                  type="button"
                  aria-label="Record circular video note"
                  onClick={() => setVideoNoteOpen(true)}
                  className="w-9 h-9 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center text-[#0866FF] shrink-0"
                >
                  <Video className="w-5 h-5" />
                </button>

                <button
                  type="button"
                  aria-label="Open stickers and emoji"
                  onClick={() => setPickerOpen((o) => !o)}
                  className="w-9 h-9 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center text-[#0866FF] shrink-0"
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
                  className="flex-1 min-w-0 h-10 px-4 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm focus:outline-none"
                />

                {text.trim() ? (
                  <button
                    type="submit"
                    disabled={sending}
                    className="px-4 h-10 rounded-full bg-[#0866FF] text-white text-sm font-semibold flex items-center gap-1.5 disabled:opacity-40 shrink-0"
                  >
                    <Send className="w-4 h-4" />
                    <span className="hidden sm:inline">{t(language, 'send')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={sending}
                    aria-label="Send quick emoji"
                    onClick={() => void handleSendDirect(undefined, quickEmoji)}
                    className="w-10 h-10 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-xl flex items-center justify-center shrink-0"
                  >
                    {quickEmoji}
                  </button>
                )}
              </form>
            </>
          )}
        </div>
      </div>

      {/* Circular Video Note Modal */}
      {activeUser && profile && (
        <CircularVideoNoteModal
          open={videoNoteOpen}
          onClose={() => setVideoNoteOpen(false)}
          onSend={async (media) => {
            await sendDirectMessage({
              sender: profile,
              recipient: activeUser,
              text: '',
              media,
              isVideoNote: true,
            });
          }}
        />
      )}

      {/* Customize Chat Modal */}
      {customizeOpen && activeUser && profile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Customize chat"
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white dark:bg-[#242526] rounded-2xl border border-black/10 dark:border-white/10 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-black/10 dark:border-white/10">
              <h2 className="text-base font-bold flex items-center gap-2">
                <Palette className="w-4 h-4 text-[#0866FF]" />
                <span>Chat Customization</span>
              </h2>
              <button
                type="button"
                aria-label="Close customize modal"
                onClick={() => setCustomizeOpen(false)}
                className="w-8 h-8 rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4">
              <div>
                <p className="text-xs font-bold mb-2">Theme Color</p>
                <div className="flex items-center gap-2.5 flex-wrap">
                  {THEME_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => void updateConversationSettings(cid, { themeColor: opt.id })}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold border flex items-center gap-1.5 ${
                        (activeConv?.themeColor || 'blue') === opt.id
                          ? 'border-[#0866FF] bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF]'
                          : 'border-black/10 dark:border-white/10'
                      }`}
                    >
                      <span className={`w-3 h-3 rounded-full ${opt.dotClass}`} />
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-bold mb-2">Quick Reaction Emoji</p>
                <div className="flex items-center gap-2">
                  {QUICK_EMOJI_CHOICES.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => void updateConversationSettings(cid, { quickEmoji: em })}
                      className={`w-9 h-9 rounded-full text-xl flex items-center justify-center border ${
                        quickEmoji === em
                          ? 'border-[#0866FF] bg-[#E7F3FF] dark:bg-[#0866FF]/20'
                          : 'border-black/10 dark:border-white/10'
                      }`}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between p-3 rounded-xl bg-[#F0F2F5] dark:bg-[#3A3B3C]">
                <div>
                  <p className="text-sm font-bold flex items-center gap-1.5">
                    <EyeOff className="w-4 h-4 text-[#8B5CF6]" />
                    <span>Vanish Mode</span>
                  </p>
                  <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                    Auto-hide seen messages 24 hours after read
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void updateConversationSettings(cid, {
                      vanishMode: !activeConv?.vanishMode,
                    })
                  }
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold ${
                    activeConv?.vanishMode
                      ? 'bg-[#8B5CF6] text-white'
                      : 'bg-white dark:bg-[#242526] text-[#050505] dark:text-[#E4E6EB]'
                  }`}
                >
                  {activeConv?.vanishMode ? 'ON' : 'OFF'}
                </button>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-bold">Nicknames</p>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={nickOther}
                    onChange={(e) => setNickOther(e.target.value)}
                    placeholder={`${activeUser.name} nickname`}
                    className="px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-xs"
                  />
                  <input
                    type="text"
                    value={nickMine}
                    onChange={(e) => setNickMine(e.target.value)}
                    placeholder={`${profile.name} nickname`}
                    className="px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-xs"
                  />
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await updateConversationSettings(cid, {
                      nicknames: {
                        [activeUser.uid]: nickOther.trim(),
                        [profile.uid]: nickMine.trim(),
                      },
                    });
                    setCustomizeOpen(false);
                  }}
                  className="w-full py-2 rounded-lg bg-[#0866FF] text-white text-xs font-bold flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>Save Nicknames</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Forward Message Modal */}
      {forwardingMsg && profile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Forward message"
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm bg-white dark:bg-[#242526] rounded-2xl border border-black/10 dark:border-white/10 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-black/10 dark:border-white/10">
              <h2 className="text-base font-bold">Forward Message</h2>
              <button
                type="button"
                aria-label="Close forward modal"
                onClick={() => setForwardingMsg(null)}
                className="w-8 h-8 rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 max-h-80 overflow-y-auto space-y-1.5">
              {chatContacts.map((recipient) => (
                <div
                  key={recipient.uid}
                  className="flex items-center justify-between gap-2 p-2 rounded-xl hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Avatar name={recipient.name} fileId={recipient.avatarFileId} size="sm" />
                    <span className="text-sm font-semibold truncate">{recipient.name}</span>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await sendDirectMessage({
                        sender: profile,
                        recipient,
                        text: forwardingMsg.text,
                        stickerId: forwardingMsg.stickerId,
                        forwardedFrom: activeUser?.name || profile.name,
                      });
                      setForwardingMsg(null);
                    }}
                    className="px-3 py-1 rounded-lg bg-[#0866FF] text-white text-xs font-semibold shrink-0"
                  >
                    Send
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
