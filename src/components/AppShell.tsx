import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Home, MessageCircle, ShoppingBag, Tv, Users, UsersRound } from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { t } from '../utils/i18n';
import { FloatingChats } from './FloatingChats';
import { GlobalCallOverlay } from './GlobalCallOverlay';
import { OfflineIndicator } from './OfflineIndicator';
import { TopNav } from './TopNav';

export function AppShell({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const { language } = useApp();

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
      <main>{children}</main>
      <FloatingChats />
      <GlobalCallOverlay />
      <OfflineIndicator />

      {/* Mobile Bottom Navigation (48px height, keeping total sticky <= 12.5% on 844px) */}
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
