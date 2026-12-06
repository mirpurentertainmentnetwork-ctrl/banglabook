import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { useApp } from '../contexts/AppContext';
import { markNotificationRead } from '../services/firestoreService';
import { formatRelativeTime, timestampToMs } from '../utils/banglabookLogic';
import { t } from '../utils/i18n';

export function NotificationsPage() {
  const { language, notifications } = useApp();
  const navigate = useNavigate();

  async function handleMarkAllRead() {
    const unread = notifications.filter((n) => !n.read);
    await Promise.all(unread.map((n) => markNotificationRead(n.id)));
  }

  return (
    <div className="max-w-3xl mx-auto px-3 sm:px-6 py-5">
      <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 pb-4 border-b border-black/10 dark:border-white/10">
          <h1 className="text-2xl font-extrabold flex items-center gap-2">
            <Bell className="w-6 h-6 text-[#0866FF]" />
            {t(language, 'notifications')}
          </h1>
          {notifications.some((n) => !n.read) && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="px-3 py-1.5 rounded-lg bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF] text-xs font-semibold flex items-center gap-1.5"
            >
              <CheckCheck className="w-4 h-4" />
              {t(language, 'markAllRead')}
            </button>
          )}
        </div>

        <div className="mt-3 space-y-1.5">
          {notifications.length === 0 ? (
            <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] py-10 text-center">
              {t(language, 'noNotifications')}
            </p>
          ) : (
            notifications.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={async () => {
                  if (!n.read) await markNotificationRead(n.id);
                  if (n.targetType === 'user') navigate(`/profile/${n.targetId}`);
                  else if (n.targetType === 'conversation') navigate('/messages');
                  else navigate('/');
                }}
                className={`w-full flex items-center gap-3 p-3 rounded-xl text-left transition-colors ${
                  n.read
                    ? 'hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
                    : 'bg-[#E7F3FF]/60 dark:bg-[#0866FF]/15 hover:bg-[#E7F3FF]'
                }`}
              >
                <Avatar name={n.actorName} fileId={n.actorAvatarFileId} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{n.message}</p>
                  <p className="text-xs text-[#0866FF] font-semibold mt-0.5">
                    {formatRelativeTime(timestampToMs(n.createdAt), language)}
                  </p>
                </div>
                {!n.read && <span className="w-3 h-3 rounded-full bg-[#0866FF] shrink-0" />}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
