import React, { memo } from 'react';
import { ExternalLink, Sparkles } from 'lucide-react';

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
    label: 'Sponsored',
  },
  '728x90': {
    key: '95df33671b29876a45d0427e2d51f56c',
    width: 728,
    height: 90,
    label: 'Featured Sponsor',
  },
  '468x60': {
    key: '7dd509cbb140fd3a0028310259d84ebb',
    width: 468,
    height: 60,
    label: 'Sponsored',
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
    label: 'Sponsored',
  },
  '160x300': {
    key: '1c0fb6d2e69b9f5cd1165c3cee175f22',
    width: 160,
    height: 300,
    label: 'Sponsored',
  },
};

const SMARTLINK_URLS = [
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
  if (format === 'smartlink') {
    const targetUrl = SMARTLINK_URLS[0];
    return (
      <div
        className={`bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-3 shadow-xs overflow-hidden ${className}`}
      >
        {showLabel && (
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-2 px-1">
            <span className="flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-[#0866FF]" />
              Sponsored Partner
            </span>
            <ExternalLink className="w-3 h-3 text-[#65676B] dark:text-[#B0B3B8]" />
          </div>
        )}
        <a
          href={targetUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="group block p-3 rounded-lg bg-gradient-to-r from-[#0866FF]/10 via-[#8B5CF6]/10 to-[#F33E58]/10 hover:from-[#0866FF]/20 hover:to-[#F33E58]/20 border border-black/5 dark:border-white/5 transition-all text-center"
        >
          <p className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB] group-hover:text-[#0866FF] transition-colors">
            Trending Offers &amp; Rewards
          </p>
          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-1">
            Discover verified deals, games, and gifts from our official sponsors.
          </p>
          <span className="inline-block mt-2 px-3 py-1 rounded-full bg-[#0866FF] text-white text-xs font-bold shadow-xs group-hover:bg-[#0756D6]">
            Visit Sponsor
          </span>
        </a>
      </div>
    );
  }

  if (format === 'native' || format === 'native_2') {
    const containerId =
      format === 'native_2'
        ? 'container-32412a3ab9e46580f35edc5acfea9857'
        : 'container-96971f98c62115c37ed149ad93a85166';
    const scriptSrc =
      format === 'native_2'
        ? 'https://bicea.org/21/32412a3ab9e46580f35edc5acfea9857'
        : 'https://bicea.org/21/96971f98c62115c37ed149ad93a85166';

    const nativeSrcDoc = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { margin: 0; padding: 0; background: transparent; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; overflow: hidden; }
  </style>
</head>
<body>
  <script async fetchpriority="high" data-cfasync="false" src="${scriptSrc}"></script>
  <div id="${containerId}"></div>
</body>
</html>`;

    return (
      <div
        className={`bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-3 shadow-xs ${className}`}
      >
        {showLabel && (
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-2 px-1">
            <span className="flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-[#0866FF]" />
              Sponsored Recommendations
            </span>
            <span>Ad</span>
          </div>
        )}
        <div className="w-full min-h-[140px] flex items-center justify-center overflow-hidden rounded-lg">
          <iframe
            title="Banglabook Native Sponsored Ad"
            srcDoc={nativeSrcDoc}
            className="w-full min-h-[140px] border-0"
            scrolling="no"
            loading="lazy"
          />
        </div>
      </div>
    );
  }

  const config = AD_CONFIGS[format];
  if (!config) return null;

  const iframeSrcDoc = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { margin: 0; padding: 0; overflow: hidden; display: flex; justify-content: center; align-items: center; background: transparent; }
  </style>
</head>
<body>
  <script type="text/javascript">
    atOptions = {
      'key': '${config.key}',
      'format': 'iframe',
      'height': ${config.height},
      'width': ${config.width},
      'params': {}
    };
  </script>
  <script type="text/javascript" src="https://bicea.org/22/${config.key}"></script>
</body>
</html>`;

  return (
    <div
      className={`bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-2 sm:p-3 shadow-xs flex flex-col items-center justify-center overflow-hidden ${className}`}
    >
      {showLabel && (
        <div className="w-full flex items-center justify-between text-[11px] font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1.5 px-1">
          <span className="flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-[#0866FF]" />
            {config.label}
          </span>
          <span className="text-[10px] uppercase tracking-wider text-[#65676B] dark:text-[#B0B3B8]">
            Ad
          </span>
        </div>
      )}
      <div
        style={{ width: `${config.width}px`, maxWidth: '100%', height: `${config.height}px` }}
        className="flex items-center justify-center overflow-hidden rounded-lg bg-black/[0.02] dark:bg-white/[0.02]"
      >
        <iframe
          title={`Banglabook Sponsored Ad ${config.width}x${config.height}`}
          srcDoc={iframeSrcDoc}
          width={config.width}
          height={config.height}
          className="border-0 max-w-full"
          style={{ width: `${config.width}px`, height: `${config.height}px`, overflow: 'hidden' }}
          scrolling="no"
          loading="lazy"
        />
      </div>
    </div>
  );
});
