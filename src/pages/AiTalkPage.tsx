import { useEffect, useRef, useState } from 'react';
import { Bot, Mic, MicOff, Send, Sparkles, Volume2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useApp } from '../contexts/AppContext';
import { sendAiChatMessage, startAiTalkSession, stopAiTalkSession } from '../services/api';
import { saveAiThreadMessage } from '../services/firestoreService';
import { joinAgoraChannel, type AgoraSessionHandles } from '../utils/agoraClient';
import { t } from '../utils/i18n';

type PersonaKey = 'general' | 'tutor' | 'storyteller' | 'coach';

const PERSONAS: Array<{ key: PersonaKey; labelEn: string; labelBn: string }> = [
  { key: 'general', labelEn: 'Banglabook Assistant', labelBn: 'বাংলাবুক সহায়ক' },
  { key: 'tutor', labelEn: 'Language Tutor', labelBn: 'ভাষা শিক্ষক' },
  { key: 'storyteller', labelEn: 'Storyteller', labelBn: 'গল্পকার' },
  { key: 'coach', labelEn: 'Creator Coach', labelBn: 'ক্রিয়েটর কোচ' },
];

interface SpeechRecLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function AiTalkPage() {
  const { profile } = useAuth();
  const { language } = useApp();

  const [persona, setPersona] = useState<PersonaKey>('general');
  const [voiceLang, setVoiceLang] = useState<'en' | 'bn'>(language);
  const [sessionActive, setSessionActive] = useState(false);
  const [autoListen, setAutoListen] = useState(true);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [promptInput, setPromptInput] = useState('');
  const [turns, setTurns] = useState<Array<{ role: 'user' | 'assistant'; text: string }>>([]);

  const turnsRef = useRef<Array<{ role: 'user' | 'assistant'; text: string }>>([]);
  const sessionActiveRef = useRef(false);
  const autoListenRef = useRef(true);
  const agentIdRef = useRef<string>('');
  const agoraRef = useRef<AgoraSessionHandles | null>(null);
  const recRef = useRef<SpeechRecLike | null>(null);

  useEffect(() => {
    turnsRef.current = turns;
  }, [turns]);

  useEffect(() => {
    autoListenRef.current = autoListen;
  }, [autoListen]);

  useEffect(() => {
    return () => {
      sessionActiveRef.current = false;
      recRef.current?.stop();
      if (agentIdRef.current) stopAiTalkSession(agentIdRef.current);
      agoraRef.current?.cleanup();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  function speakText(text: string) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = voiceLang === 'bn' ? 'bn-BD' : 'en-US';
    utter.onstart = () => setSpeaking(true);
    utter.onend = () => {
      setSpeaking(false);
      if (sessionActiveRef.current && autoListenRef.current && !agentIdRef.current) {
        startBrowserVoiceRecognition();
      }
    };
    utter.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utter);
  }

  async function processUserTurn(userText: string) {
    if (!profile || !userText.trim()) return;
    const clean = userText.trim();
    const prevTurns = turnsRef.current;
    const nextHistory = [...prevTurns, { role: 'user' as const, text: clean }];
    turnsRef.current = nextHistory;
    setTurns(nextHistory);
    setThinking(true);
    try {
      await saveAiThreadMessage(profile.uid, { role: 'user', text: clean, persona }).catch(() => undefined);
      const res = await sendAiChatMessage({
        message: clean,
        history: prevTurns.slice(-8),
        persona,
        language: voiceLang,
        voiceMode: true,
      });
      setTurns((prev) => {
        const updated = [...prev, { role: 'assistant' as const, text: res.reply }];
        turnsRef.current = updated;
        return updated;
      });
      await saveAiThreadMessage(profile.uid, { role: 'assistant', text: res.reply, persona }).catch(() => undefined);
      speakText(res.reply);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'AI response error.');
    } finally {
      setThinking(false);
    }
  }

  function startBrowserVoiceRecognition() {
    const Win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecLike;
      webkitSpeechRecognition?: new () => SpeechRecLike;
    };
    const RecCtor = Win.SpeechRecognition || Win.webkitSpeechRecognition;
    if (!RecCtor) {
      setStatusMsg(
        voiceLang === 'bn'
          ? 'এই ব্রাউজারে মাইক্রোফোন ভয়েস সাপোর্ট নেই — নিচে লিখে AI-এর সাথে কথা বলুন।'
          : 'Browser speech recognition unavailable here — type below to talk with Banglabook AI.'
      );
      return;
    }
    try {
      recRef.current?.stop();
    } catch {
      // ignore stop before start
    }
    const rec = new RecCtor();
    rec.lang = voiceLang === 'bn' ? 'bn-BD' : 'en-US';
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript || '';
      setListening(false);
      if (transcript) {
        void processUserTurn(transcript);
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  }

  async function handleToggleVoiceSession() {
    if (!profile) return;
    if (sessionActive) {
      sessionActiveRef.current = false;
      recRef.current?.stop();
      setListening(false);
      setSessionActive(false);
      setStatusMsg('');
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      if (agentIdRef.current) {
        await stopAiTalkSession(agentIdRef.current);
        agentIdRef.current = '';
      }
      await agoraRef.current?.cleanup();
      agoraRef.current = null;
      return;
    }

    setStatusMsg('');
    sessionActiveRef.current = true;
    setSessionActive(true);
    try {
      const res = await startAiTalkSession({
        persona,
        language: voiceLang,
      });
      if (res.started && res.agentId) {
        agentIdRef.current = res.agentId;
        setStatusMsg('Connected to Agora Conversational AI Voice Agent.');
        try {
          agoraRef.current = await joinAgoraChannel({
            channelName: res.channelName,
            uid: profile.uid,
            mode: 'rtc',
            role: 'publisher',
            withAudio: true,
            withVideo: false,
            onRemoteUsersChange: () => undefined,
          });
        } catch {
          setStatusMsg(
            voiceLang === 'bn'
              ? 'বাংলাবুক লাইভ AI ভয়েস চালু হয়েছে — কথা বলুন বা নিচে লিখুন।'
              : 'Banglabook Live AI Voice active — speak or type below.'
          );
          startBrowserVoiceRecognition();
        }
      } else {
        setStatusMsg(
          voiceLang === 'bn'
            ? 'বাংলাবুক লাইভ AI ভয়েস চালু হয়েছে — কথা বলুন বা নিচে লিখুন।'
            : 'Banglabook Live AI Voice active — speak or type below.'
        );
        startBrowserVoiceRecognition();
      }
    } catch {
      setStatusMsg(
        voiceLang === 'bn'
          ? 'বাংলাবুক লাইভ AI ভয়েস চালু হয়েছে — কথা বলুন বা নিচে লিখুন।'
          : 'Banglabook Live AI Voice active — speak or type below.'
      );
      startBrowserVoiceRecognition();
    }
  }

  async function handleTextSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!promptInput.trim() || thinking) return;
    const msg = promptInput;
    setPromptInput('');
    await processUserTurn(msg);
  }

  return (
    <div className="max-w-4xl mx-auto px-4 py-6 space-y-5">
      <div className="rounded-2xl bg-gradient-to-br from-[#0866FF] via-[#1D4ED8] to-[#0F172A] text-white p-6 shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold flex items-center gap-2">
              <Sparkles className="w-6 h-6 text-amber-300" />
              <span>{t(language, 'aiTalk')}</span>
            </h1>
            <p className="text-xs text-white/80 mt-1">
              Real-time EN / বাংলা voice & text conversations powered by Gemini AI.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={persona}
              onChange={(e) => setPersona(e.target.value as PersonaKey)}
              className="rounded-lg bg-white/15 border border-white/20 px-3 py-1.5 text-xs font-semibold text-white"
            >
              {PERSONAS.map((p) => (
                <option key={p.key} value={p.key} className="text-black">
                  {voiceLang === 'bn' ? p.labelBn : p.labelEn}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setAutoListen((prev) => !prev)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border border-white/20 ${
                autoListen ? 'bg-emerald-500/80 text-white' : 'bg-white/15 hover:bg-white/25 text-white/80'
              }`}
              aria-pressed={autoListen}
            >
              {voiceLang === 'bn'
                ? autoListen ? 'হ্যান্ডস-ফ্রি চালু' : 'হ্যান্ডস-ফ্রি বন্ধ'
                : autoListen ? 'Hands-free On' : 'Hands-free Off'}
            </button>
            <button
              type="button"
              onClick={() => setVoiceLang((prev) => (prev === 'en' ? 'bn' : 'en'))}
              className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-bold"
            >
              {voiceLang === 'bn' ? 'বাংলা' : 'EN'}
            </button>
          </div>
        </div>

        <div className="py-10 flex flex-col items-center justify-center">
          <div
            className={`w-36 h-36 rounded-full flex items-center justify-center bg-gradient-to-tr from-sky-400 to-indigo-500 shadow-2xl border-4 border-white/30 transition-transform duration-500 ${
              speaking || listening || thinking ? 'scale-110 animate-pulse' : ''
            }`}
          >
            {speaking ? (
              <Volume2 className="w-14 h-14 text-white" />
            ) : (
              <Bot className="w-14 h-14 text-white" />
            )}
          </div>

          <p className="mt-4 text-sm font-semibold">
            {thinking
              ? 'Banglabook AI is thinking...'
              : listening
                ? 'Listening to your voice...'
                : speaking
                  ? 'Speaking...'
                  : sessionActive
                    ? 'Voice session ready'
                    : 'Tap Start Voice Talk or type below'}
          </p>

          {statusMsg && (
            <p className="mt-1.5 text-xs text-sky-200 text-center max-w-md">{statusMsg}</p>
          )}

          <div className="mt-5 flex items-center gap-3">
            <button
              type="button"
              onClick={handleToggleVoiceSession}
              className={`px-6 py-3 rounded-full font-bold text-sm flex items-center gap-2 shadow-lg ${
                sessionActive
                  ? 'bg-red-600 hover:bg-red-700 text-white'
                  : 'bg-white text-[#0866FF] hover:bg-white/90'
              }`}
            >
              {sessionActive ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              <span>{sessionActive ? 'Stop Voice Session' : 'Start Voice Talk'}</span>
            </button>

            {sessionActive && !listening && (
              <button
                type="button"
                onClick={startBrowserVoiceRecognition}
                className="px-4 py-3 rounded-full bg-white/20 hover:bg-white/30 text-sm font-bold"
              >
                Speak Turn
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="rounded-2xl bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 shadow-sm overflow-hidden">
        <div className="p-4 max-h-80 overflow-y-auto space-y-3">
          {turns.map((turn, idx) => (
            <div
              key={idx}
              className={`flex ${turn.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-sm ${
                  turn.role === 'user'
                    ? 'bg-[#0866FF] text-white'
                    : 'bg-[#F0F2F5] dark:bg-[#3A3B3C] text-[#050505] dark:text-[#E4E6EB]'
                }`}
              >
                {turn.text}
              </div>
            </div>
          ))}
          {turns.length === 0 && (
            <p className="text-center text-xs text-[#65676B] dark:text-[#B0B3B8] py-6">
              Your AI conversation transcript appears here and syncs with your Messenger AI thread.
            </p>
          )}
        </div>

        <form onSubmit={handleTextSubmit} className="p-3 border-t border-[#E4E6EB] dark:border-[#3E4042] flex gap-2">
          <input
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            placeholder={voiceLang === 'bn' ? 'বাংলা বা ইংরেজিতে জিজ্ঞাসা করুন...' : 'Ask Banglabook AI anything...'}
            className="flex-1 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] px-4 py-2 text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
          />
          <button
            type="submit"
            disabled={thinking || !promptInput.trim()}
            className="px-4 py-2 rounded-full bg-[#0866FF] hover:bg-[#0756D6] disabled:opacity-50 text-white font-semibold text-sm flex items-center gap-1.5"
          >
            <Send className="w-4 h-4" />
            <span>{t(language, 'send')}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
