import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { useApp } from '../contexts/AppContext';

export function OfflineIndicator() {
  const { language } = useApp();
  const [online, setOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  if (online) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-[90] flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#242526] text-white text-xs font-semibold shadow-xl border border-white/15"
    >
      <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
      <span>
        {language === 'bn'
          ? 'আপনি এখন অফলাইনে আছেন। ক্যাশ করা কনটেন্ট দেখানো হচ্ছে।'
          : 'You are currently offline. Viewing cached Banglabook data.'}
      </span>
    </div>
  );
}
