import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { t } from '../utils/i18n';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { language } = useApp();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.matchMedia('(display-mode: standalone)').matches;
  });

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  if (installed || !deferredPrompt) return null;

  async function handleInstall() {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setInstalled(true);
    }
    setDeferredPrompt(null);
  }

  return (
    <button
      type="button"
      onClick={handleInstall}
      className={
        compact
          ? 'w-full flex items-center gap-3 px-2.5 py-2 rounded-lg text-sm font-semibold text-[#0866FF] hover:bg-[#E7F3FF] dark:hover:bg-[#1E2E42] transition-colors'
          : 'inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#E7F3FF] dark:bg-[#1E2E42] text-[#0866FF] text-sm font-semibold hover:brightness-95 transition-all'
      }
    >
      <Download className="w-4 h-4 shrink-0" />
      <span>{t(language, 'installApp')}</span>
    </button>
  );
}
