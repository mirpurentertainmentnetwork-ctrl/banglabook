import { useEffect } from 'react';

const GLOBAL_AD_SCRIPTS = [
  'https://bicea.org/14/cb9dabab1e0066b4e998dfc375fcb6b3', // SocialBar 1
  'https://bicea.org/14/6fc89a99138e381c43abd7637c0545f2', // SocialBar 2
  'https://afders.org/1/b7076a41b10210c932a9a077041257a0', // Popunder 1
  'https://afders.org/1/2ba65b962b089377faa6ce0d7d7aebf8', // Popunder 2
];

export function AdsterraGlobalScripts() {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    for (const src of GLOBAL_AD_SCRIPTS) {
      if (document.querySelector(`script[src="${src}"]`)) continue;
      const script = document.createElement('script');
      script.setAttribute('data-cfasync', 'false');
      script.async = true;
      script.src = src;
      script.onerror = () => {
        // Silently catch adblocker or network blocks
      };
      document.body.appendChild(script);
    }
  }, []);

  return null;
}
