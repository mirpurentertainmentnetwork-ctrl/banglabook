import { useEffect, useRef, useState } from 'react';
import { CircleDot, Send, Square, Video, X } from 'lucide-react';
import { uploadMediaFile } from '../services/api';
import type { MediaAttachment } from '../types/banglabook';
import { formatCallDuration } from '../utils/agoraLogic';

interface CircularVideoNoteModalProps {
  open: boolean;
  onClose: () => void;
  onSend: (media: MediaAttachment) => Promise<void>;
}

export function CircularVideoNoteModal({ open, onClose, onSend }: CircularVideoNoteModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setError('');
    setRecordedBlob(null);
    setPreviewUrl('');
    setElapsedSec(0);

    navigator.mediaDevices
      ?.getUserMedia({ video: { width: 480, height: 480, facingMode: 'user' }, audio: true })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      })
      .catch(() => {
        if (!cancelled) setError('Camera/microphone permission denied or unavailable.');
      });

    return () => {
      cancelled = true;
      recorderRef.current?.stop();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, [open]);

  useEffect(() => {
    if (!recording) return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => {
        if (prev >= 29) {
          stopRecording();
          return 30;
        }
        return prev + 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [recording]);

  if (!open) return null;

  function startRecording() {
    if (!streamRef.current) return;
    setError('');
    chunksRef.current = [];
    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
      ? 'video/webm;codecs=vp8'
      : 'video/webm';
    const rec = new MediaRecorder(streamRef.current, { mimeType });
    rec.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunksRef.current.push(ev.data);
    };
    rec.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: 'video/webm' });
      setRecordedBlob(blob);
      setPreviewUrl(URL.createObjectURL(blob));
      setRecording(false);
    };
    recorderRef.current = rec;
    rec.start(250);
    setElapsedSec(0);
    setRecording(true);
  }

  function stopRecording() {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  }

  async function handleSend() {
    if (!recordedBlob || sending) return;
    setSending(true);
    setError('');
    try {
      const file = new File([recordedBlob], `video-note-${Date.now()}.webm`, {
        type: 'video/webm',
      });
      const media = await uploadMediaFile(file, 'videonote');
      await onSend(media);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload video note.');
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[80] bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 shadow-2xl p-5 flex flex-col items-center">
        <div className="w-full flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 font-bold text-[#050505] dark:text-[#E4E6EB]">
            <Video className="w-4 h-4 text-[#0866FF]" />
            <span>Video Note</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close video note"
            className="w-8 h-8 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="relative w-56 h-56 rounded-full overflow-hidden border-4 border-[#0866FF] bg-black shadow-lg my-2">
          {previewUrl ? (
            <video src={previewUrl} controls autoPlay loop className="w-full h-full object-cover" />
          ) : (
            <video ref={videoRef} autoPlay muted playsInline className="w-full h-full object-cover scale-x-[-1]" />
          )}
          {recording && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-red-600 text-white text-xs font-bold flex items-center gap-1">
              <CircleDot className="w-3 h-3 animate-pulse" />
              <span>{formatCallDuration(elapsedSec)} / 00:30</span>
            </div>
          )}
        </div>

        {error && (
          <p className="text-xs text-red-500 text-center mt-2">{error}</p>
        )}

        <div className="mt-4 flex items-center gap-3">
          {!recordedBlob ? (
            recording ? (
              <button
                type="button"
                onClick={stopRecording}
                className="px-5 py-2.5 rounded-full bg-red-600 hover:bg-red-700 text-white font-semibold text-sm flex items-center gap-2"
              >
                <Square className="w-4 h-4" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={Boolean(error)}
                onClick={startRecording}
                className="px-5 py-2.5 rounded-full bg-[#0866FF] hover:bg-[#0756D6] disabled:opacity-50 text-white font-semibold text-sm flex items-center gap-2"
              >
                <CircleDot className="w-4 h-4" />
                <span>Record (max 30s)</span>
              </button>
            )
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setRecordedBlob(null);
                  setPreviewUrl('');
                }}
                className="px-4 py-2 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] text-sm font-semibold"
              >
                Retake
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={handleSend}
                className="px-5 py-2 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-2"
              >
                <Send className="w-4 h-4" />
                <span>{sending ? 'Sending...' : 'Send Video Note'}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
