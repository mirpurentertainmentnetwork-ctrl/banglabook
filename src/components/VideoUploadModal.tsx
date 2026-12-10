import React, { useEffect, useRef, useState } from 'react';
import { Clapperboard, Film, Image as ImageIcon, Loader2, Tv, UploadCloud, X } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { uploadMediaFile } from '../services/api';
import { createVideoItem } from '../services/firestoreService';
import type { VideoItem, VideoKind } from '../types/banglabook';
import { formatVideoDuration, validateVideoUpload } from '../utils/banglabookLogic';
import { t } from '../utils/i18n';

interface VideoUploadModalProps {
  open: boolean;
  defaultKind?: VideoKind;
  onClose: () => void;
  onCreated?: (video: VideoItem) => void;
}

const CATEGORIES = ['Entertainment', 'Music', 'Sports', 'Tech', 'Vlog', 'Comedy'];

async function captureVideoFrameBlob(videoEl: HTMLVideoElement): Promise<File | null> {
  try {
    const width = videoEl.videoWidth || 720;
    const height = videoEl.videoHeight || 1280;
    if (!width || !height) return null;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 720 / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.82)
    );
    if (!blob) return null;
    return new File([blob], 'thumbnail.jpg', { type: 'image/jpeg' });
  } catch {
    return null;
  }
}

export function VideoUploadModal({
  open,
  defaultKind = 'watch',
  onClose,
  onCreated,
}: VideoUploadModalProps) {
  const { profile } = useAuth();
  const { language } = useApp();

  const [kind, setKind] = useState<VideoKind>(defaultKind);
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [category, setCategory] = useState('Entertainment');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState('');
  const [durationSec, setDurationSec] = useState(0);
  const [customThumbFile, setCustomThumbFile] = useState<File | null>(null);
  const [customThumbUrl, setCustomThumbUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [progressStep, setProgressStep] = useState('');
  const [error, setError] = useState('');

  const previewVideoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (open) {
      setKind(defaultKind);
      setError('');
      setProgressStep('');
    }
  }, [open, defaultKind]);

  useEffect(() => {
    if (!videoFile) {
      setVideoPreviewUrl('');
      setDurationSec(0);
      return;
    }
    const url = URL.createObjectURL(videoFile);
    setVideoPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [videoFile]);

  useEffect(() => {
    if (!customThumbFile) {
      setCustomThumbUrl('');
      return;
    }
    const url = URL.createObjectURL(customThumbFile);
    setCustomThumbUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [customThumbFile]);

  if (!open) return null;

  function resetForm() {
    setTitle('');
    setCaption('');
    setCategory('Entertainment');
    setVideoFile(null);
    setCustomThumbFile(null);
    setDurationSec(0);
    setError('');
    setProgressStep('');
  }

  function handleClose() {
    if (submitting) return;
    resetForm();
    onClose();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;

    const check = validateVideoUpload({
      file: videoFile,
      kind,
      title,
      caption,
    });
    if (!check.valid || !videoFile) {
      setError(check.error || 'Invalid video upload.');
      return;
    }

    setSubmitting(true);
    setError('');

    try {
      setProgressStep('Uploading video...');
      const uploadedVideo = await uploadMediaFile(
        videoFile,
        kind === 'reel' ? 'reel' : 'video',
        (pct) => setProgressStep(`Uploading video... ${pct}%`)
      );

      let thumbnailFileId: string | undefined;
      let thumbnailTelegramMessageId: number | undefined;

      const thumbCandidate =
        customThumbFile ||
        (previewVideoRef.current ? await captureVideoFrameBlob(previewVideoRef.current) : null);

      if (thumbCandidate) {
        try {
          setProgressStep('Generating & uploading thumbnail...');
          const uploadedThumb = await uploadMediaFile(thumbCandidate, 'thumbnail');
          thumbnailFileId = uploadedThumb.fileId;
          thumbnailTelegramMessageId = uploadedThumb.telegramMessageId;
        } catch {
          // Non-fatal: video still publishes without custom poster frame
        }
      }

      setProgressStep('Publishing to Banglabook...');
      const created = await createVideoItem({
        author: profile,
        kind,
        title: title.trim() || (kind === 'reel' ? caption.trim().slice(0, 80) || 'Reel' : ''),
        caption: caption.trim(),
        category,
        videoFileId: uploadedVideo.fileId,
        telegramMessageId: uploadedVideo.telegramMessageId,
        thumbnailFileId,
        thumbnailTelegramMessageId,
        durationSec,
      });

      resetForm();
      onCreated?.(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload video.');
    } finally {
      setSubmitting(false);
      setProgressStep('');
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="video-upload-modal-title"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3"
    >
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#242526] rounded-2xl border border-black/10 dark:border-white/10 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-black/10 dark:border-white/10 sticky top-0 bg-white dark:bg-[#242526] z-10">
          <h2
            id="video-upload-modal-title"
            className="text-lg font-extrabold text-[#050505] dark:text-[#E4E6EB] flex items-center gap-2"
          >
            <Clapperboard className="w-5 h-5 text-[#0866FF]" />
            {kind === 'reel' ? t(language, 'createReel') : t(language, 'uploadVideo')}
          </h2>
          <button
            type="button"
            aria-label="Close modal"
            disabled={submitting}
            onClick={handleClose}
            className="w-9 h-9 rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C] hover:bg-[#D8DADF] dark:hover:bg-[#4E4F50] flex items-center justify-center text-[#050505] dark:text-[#E4E6EB] disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Format switcher */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#F0F2F5] dark:bg-[#18191A]">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setKind('watch')}
              className={`py-2 px-3 rounded-lg text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
                kind === 'watch'
                  ? 'bg-white dark:bg-[#242526] text-[#0866FF] shadow-xs'
                  : 'text-[#65676B] dark:text-[#B0B3B8] hover:text-[#050505] dark:hover:text-[#E4E6EB]'
              }`}
            >
              <Tv className="w-4 h-4" />
              Watch Video (16:9)
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => setKind('reel')}
              className={`py-2 px-3 rounded-lg text-sm font-bold flex items-center justify-center gap-2 transition-colors ${
                kind === 'reel'
                  ? 'bg-white dark:bg-[#242526] text-[#0866FF] shadow-xs'
                  : 'text-[#65676B] dark:text-[#B0B3B8] hover:text-[#050505] dark:hover:text-[#E4E6EB]'
              }`}
            >
              <Film className="w-4 h-4" />
              Reel (9:16)
            </button>
          </div>

          {/* Video File Picker */}
          {!videoFile ? (
            <label className="block border-2 border-dashed border-black/15 dark:border-white/15 hover:border-[#0866FF] rounded-xl p-8 text-center cursor-pointer bg-[#F0F2F5]/60 dark:bg-[#18191A]/50 transition-colors">
              <UploadCloud className="w-10 h-10 mx-auto text-[#0866FF] mb-2" />
              <p className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB]">
                Select MP4, WebM, or MOV video (no size limit)
              </p>
              <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-1">
                Uploaded cleanly via Telegram Channel chunked vault with HTTP Range streaming
              </p>
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                className="sr-only"
                onChange={(e) => {
                  const chosen = e.target.files?.[0] || null;
                  setVideoFile(chosen);
                  setError('');
                }}
              />
            </label>
          ) : (
            <div className="rounded-xl overflow-hidden bg-black relative border border-black/10 dark:border-white/10">
              <video
                ref={previewVideoRef}
                src={videoPreviewUrl}
                controls
                preload="metadata"
                onLoadedMetadata={(e) => {
                  const dur = (e.currentTarget as HTMLVideoElement).duration;
                  if (Number.isFinite(dur)) setDurationSec(Math.round(dur));
                }}
                className={`w-full ${kind === 'reel' ? 'max-h-72 object-contain' : 'max-h-60 object-contain'}`}
              />
              <div className="flex items-center justify-between px-3 py-2 bg-[#18191A] text-white text-xs">
                <span className="truncate font-medium">
                  {videoFile.name} · {(videoFile.size / (1024 * 1024)).toFixed(1)} MB
                  {durationSec > 0 ? ` · ${formatVideoDuration(durationSec)}` : ''}
                </span>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setVideoFile(null)}
                  className="text-[#F33E58] font-bold hover:underline ml-2 shrink-0"
                >
                  Change
                </button>
              </div>
            </div>
          )}

          {/* Title & Caption */}
          <div className="space-y-3">
            <div>
              <label className="block text-xs font-bold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                Title {kind === 'watch' ? '*' : '(optional)'}
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={160}
                placeholder={kind === 'reel' ? 'Give your Reel a catchy title...' : 'Enter video title...'}
                className="w-full h-10 px-3 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none focus:ring-2 focus:ring-[#0866FF]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                Caption / Description
              </label>
              <textarea
                rows={3}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                maxLength={2000}
                placeholder="Write a caption or hashtags..."
                className="w-full p-3 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none focus:ring-2 focus:ring-[#0866FF]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none focus:ring-2 focus:ring-[#0866FF]"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                  Custom Thumbnail (optional)
                </label>
                <label className="h-10 px-3 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-xs font-semibold text-[#050505] dark:text-[#E4E6EB] flex items-center gap-2 cursor-pointer hover:bg-[#E4E6EB] dark:hover:bg-[#4E4F50] truncate">
                  <ImageIcon className="w-4 h-4 text-[#0866FF] shrink-0" />
                  <span className="truncate">
                    {customThumbFile ? customThumbFile.name : 'Auto-capture frame'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => setCustomThumbFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>
            </div>

            {customThumbUrl && (
              <div className="flex items-center gap-3 p-2 rounded-lg bg-[#F0F2F5] dark:bg-[#18191A]">
                <img
                  src={customThumbUrl}
                  alt="Custom thumbnail preview"
                  className="w-16 h-10 object-cover rounded"
                />
                <span className="text-xs text-[#65676B] dark:text-[#B0B3B8] flex-1 truncate">
                  Custom poster image selected
                </span>
                <button
                  type="button"
                  onClick={() => setCustomThumbFile(null)}
                  className="text-xs font-bold text-[#E41E3F] hover:underline"
                >
                  Remove
                </button>
              </div>
            )}
          </div>

          {error && (
            <p className="text-xs font-semibold text-[#E41E3F] bg-[#E41E3F]/10 px-3 py-2 rounded-lg">
              {error}
            </p>
          )}

          {progressStep && (
            <div className="flex items-center gap-2 text-xs font-semibold text-[#0866FF] bg-[#E7F3FF] dark:bg-[#0866FF]/15 px-3 py-2 rounded-lg">
              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
              <span>{progressStep}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-black/10 dark:border-white/10">
            <button
              type="button"
              disabled={submitting}
              onClick={handleClose}
              className="px-4 py-2 rounded-lg text-sm font-semibold text-[#65676B] dark:text-[#B0B3B8] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
            >
              {t(language, 'cancel')}
            </button>
            <button
              type="submit"
              disabled={submitting || !videoFile}
              className="px-5 py-2 rounded-lg text-sm font-bold bg-[#0866FF] hover:bg-[#0756D6] text-white disabled:opacity-50 flex items-center gap-2"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {submitting
                ? 'Publishing...'
                : kind === 'reel'
                  ? t(language, 'createReel')
                  : t(language, 'uploadVideo')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
