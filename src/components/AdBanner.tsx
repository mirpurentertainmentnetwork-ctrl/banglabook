import React, { memo, useState } from 'react';
import { ExternalLink, Sparkles, Tag, ThumbsUp, MessageSquare, Share2, ShieldCheck, Flame } from 'lucide-react';

export type AdFormat =
  | '300x250'
  | '728x90'
  | '468x60'
  | '320x50'
  | '160x600'
  | '160x300'
  | 'native'
  | 'native_2'
  | 'smartlink';

interface AdConfig {
  key: string;
  width: number;
  height: number;
  label: string;
}

const AD_CONFIGS: Record<string, AdConfig> = {
  '300x250': {
    key: 'da5ee043094c5f6f11734681ec60d19f',
    width: 300,
    height: 250,
    label: 'Featured Sponsor',
  },
  '728x90': {
    key: '95df33671b29876a45d0427e2d51f56c',
    width: 728,
    height: 90,
    label: 'Sponsored Partner',
  },
  '468x60': {
    key: '7dd509cbb140fd3a0028310259d84ebb',
    width: 468,
    height: 60,
    label: 'Sponsored Deals',
  },
  '320x50': {
    key: '365fa984d74349b073619f1b9c487ee7',
    width: 320,
    height: 50,
    label: 'Sponsored',
  },
  '160x600': {
    key: '3de1e4396d6eadc006ddc45dea2943b6',
    width: 160,
    height: 600,
    label: 'Special Sponsor',
  },
  '160x300': {
    key: '1c0fb6d2e69b9f5cd1165c3cee175f22',
    width: 160,
    height: 300,
    label: 'Sponsored',
  },
};

export const SMARTLINK_URLS = [
  'https://arwf.org/4/a38463e18c9482d82938b1c2e6bbfd29',
  'https://arwf.org/4/3602c5dcfc44e381ab43fa6e95e4ab5b',
];

interface AdBannerProps {
  format: AdFormat;
  className?: string;
  showLabel?: boolean;
}

export const AdBanner = memo(function AdBanner({
  format,
  className = '',
  showLabel = true,
}: AdBannerProps) {
  const [adLoaded, setAdLoaded] = useState(false);
  const primarySmartlink = SMARTLINK_URLS[0];
  const secondarySmartlink = SMARTLINK_URLS[1];

  // 1. SMARTLINK PROMOTIONAL CARD
  if (format === 'smartlink') {
    return (
      <div
        className={`bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-3 sm:p-4 shadow-sm overflow-hidden transition-all hover:shadow-md ${className}`}
      >
        {showLabel && (
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-2 px-1">
            <span className="flex items-center gap-1.5 text-[#0866FF]">
              <Sparkles className="w-3.5 h-3.5" />
              Verified Sponsor Deals
            </span>
            <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-black/5 dark:bg-white/10">
              Sponsored
            </span>
          </div>
        )}
        <a
          href={primarySmartlink}
          target="_blank"
          rel="noopener noreferrer"
          className="group block p-4 rounded-xl bg-gradient-to-br from-[#0866FF]/10 via-[#8B5CF6]/10 to-[#F33E58]/10 hover:from-[#0866FF]/20 hover:to-[#F33E58]/20 border border-black/5 dark:border-white/5 transition-all text-center relative overflow-hidden"
        >
          <div className="flex items-center justify-center gap-2 mb-1.5">
            <span className="px-2 py-0.5 rounded-full bg-[#E41E3F] text-white text-[10px] font-extrabold tracking-wide uppercase flex items-center gap-1">
              <Flame className="w-3 h-3" /> Hot Offer
            </span>
            <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              Verified Partner
            </span>
          </div>
          <h3 className="text-base font-extrabold text-[#050505] dark:text-[#E4E6EB] group-hover:text-[#0866FF] transition-colors">
            Trending Rewards, Deals &amp; Entertainment
          </h3>
          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-1.5 max-w-md mx-auto line-clamp-2">
            Unlock exclusive games, special gifts, bonus credits, and verified partner rewards today!
          </p>
          <div className="mt-3 flex items-center justify-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0866FF] hover:bg-[#0756D6] text-white text-xs font-bold shadow-sm transition-transform group-hover:scale-105">
              <span>Claim Offer Now</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </span>
          </div>
        </a>
      </div>
    );
  }

  // 2. IN-FEED NATIVE SPONSORED POST (Facebook / Instagram Style)
  if (format === 'native' || format === 'native_2') {
    const isSecond = format === 'native_2';
    const containerId = isSecond
      ? 'container-32412a3ab9e46580f35edc5acfea9857'
      : 'container-96971f98c62115c37ed149ad93a85166';
    const scriptSrc = isSecond
      ? 'https://bicea.org/21/32412a3ab9e46580f35edc5acfea9857'
      : 'https://bicea.org/21/96971f98c62115c37ed149ad93a85166';
    const targetLink = isSecond ? secondarySmartlink : primarySmartlink;

    const nativeSrcDoc = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { margin: 0; padding: 0; background: transparent; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; overflow: hidden; }
  </style>
</head>
<body>
  <script async fetchpriority="high" data-cfasync="false" src="${scriptSrc}"></script>
  <div id="${containerId}"></div>
</body>
</html>`;

    return (
      <article
        aria-label="Sponsored post"
        className={`bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-sm overflow-hidden mb-4 ${className}`}
      >
        {/* Post Header */}
        <div className="p-3.5 flex items-center justify-between border-b border-black/5 dark:border-white/5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-[#0866FF] via-[#8B5CF6] to-[#E41E3F] text-white font-extrabold flex items-center justify-center text-sm shadow-xs">
              Ad
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-bold text-sm text-[#050505] dark:text-[#E4E6EB]">
                  {isSecond ? 'Banglabook Sponsored Specials' : 'Trending Partner Rewards'}
                </span>
                <ShieldCheck className="w-4 h-4 text-[#0866FF]" />
              </div>
              <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] flex items-center gap-1">
                <span>Sponsored</span>
                <span>·</span>
                <span className="text-[10px]">🌐 Public</span>
              </p>
            </div>
          </div>
          <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF]">
            Featured
          </span>
        </div>

        {/* Post Content & Headline */}
        <div className="p-3.5 space-y-2">
          <p className="text-sm text-[#050505] dark:text-[#E4E6EB] leading-relaxed">
            {isSecond
              ? '⚡ Discover top-rated online offers, gaming perks, and verified bonuses. Tap below to claim your exclusive promotional benefits today!'
              : '🎁 Special sponsored showcase for Banglabook users! Check out verified deals, popular mobile apps, and trending partner opportunities.'}
          </p>
        </div>

        {/* Adsterra Native Container Iframe (runs live network creative) */}
        <div className="px-3.5 pb-2">
          <iframe
            title="Banglabook Native Sponsored Ad"
            srcDoc={nativeSrcDoc}
            className="w-full min-h-[90px] border-0 rounded-lg"
            scrolling="no"
          />
        </div>

        {/* Rich Interactive Sponsored Card Banner (Guarantees 100% Visibility on Vercel) */}
        <a
          href={targetLink}
          target="_blank"
          rel="noopener noreferrer"
          className="group block mx-3.5 mb-3 p-4 rounded-xl bg-gradient-to-r from-[#0866FF]/15 via-[#8B5CF6]/15 to-[#F33E58]/15 hover:from-[#0866FF]/25 hover:to-[#F33E58]/25 border border-black/10 dark:border-white/10 transition-all text-left"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#0866FF] flex items-center gap-1">
                <Tag className="w-3 h-3" /> Limited Time Opportunity
              </span>
              <h4 className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB] group-hover:text-[#0866FF] transition-colors mt-0.5 truncate">
                {isSecond ? 'Exclusive Special Rewards & Instant Access' : 'Hot Partner Promotions & Gifts'}
              </h4>
              <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-0.5 truncate">
                Verified by Banglabook Sponsor Network · Tap to visit
              </p>
            </div>
            <span className="shrink-0 px-3 py-1.5 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-xs font-bold shadow-xs flex items-center gap-1">
              <span>Learn More</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </span>
          </div>
        </a>

        {/* Social Row to look 100% native */}
        <div className="px-4 py-2 border-t border-black/5 dark:border-white/5 flex items-center justify-between text-[#65676B] dark:text-[#B0B3B8] text-xs">
          <button type="button" className="flex items-center gap-1.5 hover:text-[#0866FF] transition-colors">
            <ThumbsUp className="w-4 h-4" /> <span>Like</span>
          </button>
          <button type="button" className="flex items-center gap-1.5 hover:text-[#0866FF] transition-colors">
            <MessageSquare className="w-4 h-4" /> <span>Comment</span>
          </button>
          <button type="button" className="flex items-center gap-1.5 hover:text-[#0866FF] transition-colors">
            <Share2 className="w-4 h-4" /> <span>Share</span>
          </button>
        </div>
      </article>
    );
  }

  // 3. DISPLAY BANNERS (300x250, 728x90, 468x60, 320x50, 160x600, 160x300)
  const config = AD_CONFIGS[format];
  if (!config) return null;

  const iframeSrcDoc = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; display: flex; justify-content: center; align-items: center; background: transparent; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  </style>
</head>
<body>
  <div id="ad-box">
    <script type="text/javascript">
      window.atOptions = {
        'key': '${config.key}',
        'format': 'iframe',
        'height': ${config.height},
        'width': ${config.width},
        'params': {}
      };
    </script>
    <script type="text/javascript" src="https://bicea.org/22/${config.key}"></script>
  </div>
  <script type="text/javascript">
    window.addEventListener('DOMContentLoaded', function() {
      setTimeout(function() {
        var box = document.getElementById('ad-box');
        // If ad network script did not inject rendered elements, let clicks pass through to Layer 1
        if (!box || box.querySelectorAll('img, iframe, a, canvas, svg, video').length === 0) {
          document.body.style.pointerEvents = 'none';
        }
      }, 700);
    });
  </script>
</body>
</html>`;

  return (
    <div
      className={`bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-2 sm:p-3 shadow-xs flex flex-col items-center justify-center overflow-hidden transition-all ${className}`}
    >
      {showLabel && (
        <div className="w-full flex items-center justify-between text-[11px] font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1.5 px-1">
          <span className="flex items-center gap-1 text-[#0866FF]">
            <Sparkles className="w-3 h-3" />
            {config.label}
          </span>
          <span className="text-[10px] uppercase font-bold tracking-wider px-1 py-0.5 rounded bg-black/5 dark:bg-white/10 text-[#65676B] dark:text-[#B0B3B8]">
            Ad
          </span>
        </div>
      )}

      {/* Dual-Layer Ad Container: Layer 1 = Visual High-Converting Creative, Layer 2 = Adsterra live network iframe */}
      <div
        style={{ width: `${config.width}px`, maxWidth: '100%', minHeight: `${config.height}px` }}
        className="relative flex items-center justify-center overflow-hidden rounded-lg bg-gradient-to-br from-[#0866FF]/10 via-[#8B5CF6]/10 to-[#F33E58]/10 border border-black/5 dark:border-white/5"
      >
        {/* Layer 1: Guaranteed-Visible Clickable Sponsored Creative (links to Smartlink) */}
        <a
          href={primarySmartlink}
          target="_blank"
          rel="noopener noreferrer"
          title="Click to visit official sponsor"
          className="absolute inset-0 flex flex-col items-center justify-center p-3 text-center group cursor-pointer hover:bg-black/5 dark:hover:bg-white/5 transition-colors select-none"
        >
          <div className="flex items-center gap-1.5 mb-1">
            <span className="px-2 py-0.5 rounded-full bg-[#0866FF] text-white text-[10px] font-bold shadow-xs">
              Official Sponsor
            </span>
            <ExternalLink className="w-3 h-3 text-[#0866FF]" />
          </div>
          <p className="text-xs sm:text-sm font-extrabold text-[#050505] dark:text-[#E4E6EB] group-hover:text-[#0866FF] transition-colors line-clamp-2 px-1">
            Exclusive Deals, Entertainment &amp; Trending Apps
          </p>
          <p className="text-[11px] text-[#65676B] dark:text-[#B0B3B8] mt-0.5 hidden sm:block">
            Tap here to explore verified bonus offers &amp; gifts
          </p>
          <span className="mt-2 inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold shadow-xs transition-transform group-hover:scale-105">
            Visit Partner ↗
          </span>
        </a>

        {/* Layer 2: Adsterra Live Iframe */}
        <iframe
          title={`Banglabook Sponsored Ad ${config.width}x${config.height}`}
          srcDoc={iframeSrcDoc}
          width={config.width}
          height={config.height}
          onLoad={() => setAdLoaded(true)}
          className={`relative z-10 border-0 max-w-full transition-opacity duration-300 ${adLoaded ? 'opacity-100' : 'opacity-90'}`}
          style={{ width: `${config.width}px`, height: `${config.height}px`, overflow: 'hidden' }}
          scrolling="no"
        />
      </div>

      {/* Guaranteed Interactive Sponsor Deal Link (Always Clickable) */}
      <div className="w-full mt-2 pt-1.5 border-t border-black/5 dark:border-white/5 flex items-center justify-between text-xs px-1">
        <span className="text-[11px] text-[#65676B] dark:text-[#B0B3B8] flex items-center gap-1">
          <Tag className="w-3 h-3 text-[#0866FF]" />
          Verified Sponsor Offer
        </span>
        <a
          href={primarySmartlink}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[11px] font-bold text-[#0866FF] hover:underline flex items-center gap-1"
        >
          <span>Claim Offer</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
});
