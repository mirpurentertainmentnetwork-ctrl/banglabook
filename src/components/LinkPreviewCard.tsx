import { useEffect, useState } from 'react';
import { ExternalLink, Globe } from 'lucide-react';
import { fetchLinkPreview } from '../services/api';
import type { LinkPreviewData } from '../types/banglabook';
import { extractFirstHttpUrl } from '../utils/banglabookLogic';

interface LinkPreviewCardProps {
  preview?: LinkPreviewData | null;
  textToScan?: string;
}

export function LinkPreviewCard({ preview, textToScan }: LinkPreviewCardProps) {
  const [resolved, setResolved] = useState<LinkPreviewData | null>(preview || null);

  useEffect(() => {
    if (preview) {
      setResolved(preview);
      return;
    }
    const foundUrl = textToScan ? extractFirstHttpUrl(textToScan) : null;
    if (!foundUrl) {
      setResolved(null);
      return;
    }
    let cancelled = false;
    fetchLinkPreview(foundUrl).then((data) => {
      if (!cancelled && data) setResolved(data);
    });
    return () => {
      cancelled = true;
    };
  }, [preview, textToScan]);

  if (!resolved) return null;

  let domain = resolved.siteName || '';
  try {
    domain = domain || new URL(resolved.url).hostname.replace(/^www\./, '');
  } catch {
    domain = resolved.siteName || 'Link';
  }

  return (
    <a
      href={resolved.url}
      target="_blank"
      rel="noopener noreferrer"
      className="block mt-2 rounded-xl overflow-hidden border border-[#E4E6EB] dark:border-[#3E4042] bg-[#F0F2F5] dark:bg-[#18191A] hover:brightness-[0.98] transition-all"
    >
      {resolved.image && (
        <img
          src={resolved.image}
          alt={resolved.title}
          referrerPolicy="no-referrer"
          className="w-full max-h-56 object-cover bg-black/5"
        />
      )}
      <div className="p-3">
        <div className="flex items-center justify-between gap-2 text-[11px] uppercase tracking-wide text-[#65676B] dark:text-[#B0B3B8] font-semibold">
          <span className="flex items-center gap-1 truncate">
            <Globe className="w-3 h-3 shrink-0" />
            <span className="truncate">{domain}</span>
          </span>
          <ExternalLink className="w-3 h-3 shrink-0" />
        </div>
        <h4 className="font-bold text-sm text-[#050505] dark:text-[#E4E6EB] line-clamp-2 mt-0.5">
          {resolved.title}
        </h4>
        {resolved.description && (
          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] line-clamp-2 mt-1">
            {resolved.description}
          </p>
        )}
      </div>
    </a>
  );
}
