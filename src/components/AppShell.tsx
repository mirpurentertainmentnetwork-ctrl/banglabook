import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Bell, Home, MessageCircle, ShoppingBag, Tv, Users, UsersRound, X } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { t } from '../utils/i18n';
import { AdsterraGlobalScripts } from './AdsterraGlobalScripts';
import { FloatingChats } from './FloatingChats';
import { GlobalCallOverlay } from './GlobalCallOverlay';
import { OfflineIndicator } from './OfflineIndicator';
import { TopNav } from './TopNav';

export function AppShell({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const { language, notifications } = useApp();
  const [showNotifPrompt, setShowNotifPrompt] = useState(false);
  const [permissionState, setPermissionState] = useState<NotificationPermission>(
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'denied'
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission === 'default') {
      const timer = setTimeout(() => {
        setShowNotifPrompt(true);
      }, 2500);
      return () => clearTimeout(timer);
    }
  }, []);

  const requestNotificationPermission = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    try {
      const res = await Notification.requestPermission();
      setPermissionState(res);
      setShowNotifPrompt(false);
      if (res === 'granted') {
        new Notification('Banglabook Notifications Enabled', {
          body: 'You will now receive real-time alerts for messages, likes, and calls like Facebook.',
          icon: '/icon.svg',
        });
      }
    } catch {}
  };

  // Real-time browser notification dispatch for new unread notifications
  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    if (!notifications || notifications.length === 0) return;

    const latest = notifications[0];
    if (latest && !latest.read) {
      const lastShownId = localStorage.getItem('bb_last_notified_id');
      if (lastShownId !== latest.id) {
        localStorage.setItem('bb_last_notified_id', latest.id);
        try {
          new Notification(latest.actorName ? `${latest.actorName} · Banglabook` : 'Banglabook Notification', {
            body: latest.message || 'You have a new update on Banglabook.',
            icon: '/icon.svg',
            tag: latest.id,
          });
        } catch {}
      }
    }
  }, [notifications]);

  const mobileTabs = [
    { path: '/', label: t(language, 'home'), icon: Home },
    { path: '/friends', label: t(language, 'friends'), icon: Users },
    { path: '/watch', label: t(language, 'watch'), icon: Tv },
    { path: '/marketplace', label: t(language, 'marketplace'), icon: ShoppingBag },
    { path: '/groups', label: t(language, 'groups'), icon: UsersRound },
    { path: '/messages', label: t(language, 'messenger'), icon: MessageCircle },
  ];

  return (
    <div className="min-h-screen bg-[#F0F2F5] dark:bg-[#18191A] text-[#050505] dark:text-[#E4E6EB] pt-14 pb-14 md:pb-0">
      <TopNav />

      {/* Facebook-style Browser Notification Permission Banner */}
      {showNotifPrompt && permissionState === 'default' && (
        <div className="bg-[#0866FF] text-white px-4 py-2.5 flex items-center justify-between shadow-md z-50 sticky top-14">
          <div className="flex items-center gap-3 text-sm font-semibold">
            <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center shrink-0">
              <Bell className="w-4 h-4 text-white" />
            </div>
            <span>Enable Banglabook push notifications to stay updated on messages, likes, and calls instantly!</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void requestNotificationPermission()}
              className="bg-white text-[#0866FF] px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-white/90 shadow"
            >
              Turn On
            </button>
            <button
              type="button"
              onClick={() => setShowNotifPrompt(false)}
              className="text-white/80 hover:text-white p-1"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <AdsterraGlobalScripts />
      <main>{children}</main>
      <FloatingChats />
      <GlobalCallOverlay />
      <OfflineIndicator />

      {/* Mobile Bottom Navigation (48px height) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 h-12 bg-white dark:bg-[#242526] border-t border-black/10 dark:border-white/10 grid grid-cols-6"
      >
        {mobileTabs.map((tab) => {
          const Icon = tab.icon;
          const active =
            tab.path === '/'
              ? location.pathname === '/'
              : location.pathname.startsWith(tab.path);
          return (
            <Link
              key={tab.path}
              to={tab.path}
              aria-label={tab.label}
              className={`flex items-center justify-center ${
                active ? 'text-[#0866FF]' : 'text-[#65676B] dark:text-[#B0B3B8]'
              }`}
            >
              <Icon className="w-5 h-5" />
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
