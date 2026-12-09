import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { getMediaUrl } from '../utils/banglabookLogic';
import { formatCallDuration } from '../utils/agoraLogic';

interface VoiceAudioBubbleProps {
  fileId: string;
  durationSec?: number;
  mine?: boolean;
}

const WAVE_HEIGHTS = [
  'h-2', 'h-4', 'h-3', 'h-5', 'h-3', 'h-6', 'h-4', 'h-3',
  'h-5', 'h-6', 'h-3', 'h-4', 'h-5', 'h-3', 'h-4', 'h-2',
];

export function VoiceAudioBubble({ fileId, durationSec = 0, mine = false }: VoiceAudioBubbleProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentSec, setCurrentSec] = useState(0);
  const [totalSec, setTotalSec] = useState(durationSec);

  const src = getMediaUrl(fileId);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onTime = () => setCurrentSec(audio.currentTime || 0);
    const onMeta = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setTotalSec(Math.round(audio.duration));
      }
    };
    const onEnded = () => {
      setPlaying(false);
      setCurrentSec(0);
    };
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('loadedmetadata', onMeta);
    audio.addEventListener('ended', onEnded);
    return () => {
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('loadedmetadata', onMeta);
      audio.removeEventListener('ended', onEnded);
    };
  }, [src]);

  function togglePlay() {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) {
      audio.pause();
      setPlaying(false);
    } else {
      audio.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }
  }

  const displaySec = playing ? Math.round(currentSec) : totalSec;

  return (
    <div
      className={`flex items-center gap-2.5 px-3 py-2 rounded-2xl min-w-[200px] ${
        mine
          ? 'bg-[#0866FF] text-white'
          : 'bg-[#E4E6EB] dark:bg-[#3A3B3C] text-[#050505] dark:text-[#E4E6EB]'
      }`}
    >
      <audio ref={audioRef} src={src} preload="metadata" className="hidden" />
      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
          mine ? 'bg-white/20 hover:bg-white/30 text-white' : 'bg-[#0866FF] text-white hover:bg-[#0756D6]'
        }`}
      >
        {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
      </button>

      <div className="flex items-center gap-0.5 flex-1 h-6">
        {WAVE_HEIGHTS.map((hCls, idx) => (
          <span
            key={idx}
            className={`w-1 rounded-full ${hCls} ${
              mine ? 'bg-white/85' : 'bg-[#0866FF]/75'
            } ${playing ? 'animate-pulse' : ''}`}
          />
        ))}
      </div>

      <span className="text-[11px] font-semibold tabular-nums shrink-0 opacity-90">
        {formatCallDuration(displaySec)}
      </span>
    </div>
  );
}
