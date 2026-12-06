import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, MessageCircle, UserMinus, UserPlus, Users, X } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import {
  acceptFriendRequest,
  removeFriendship,
  sendFriendRequest,
} from '../services/firestoreService';
import { t } from '../utils/i18n';

type FriendsTab = 'requests' | 'suggestions' | 'all';

export function FriendsPage() {
  const { profile } = useAuth();
  const {
    language,
    allUsers,
    usersById,
    acceptedFriendIds,
    incomingFriendRequests,
    outgoingFriendRequests,
    openChatWithUser,
  } = useApp();

  const [tab, setTab] = useState<FriendsTab>(
    incomingFriendRequests.length > 0 ? 'requests' : 'suggestions'
  );

  const outgoingTargetIds = useMemo(
    () => new Set(outgoingFriendRequests.map((r) => r.recipientId)),
    [outgoingFriendRequests]
  );
  const incomingSenderIds = useMemo(
    () => new Set(incomingFriendRequests.map((r) => r.requesterId)),
    [incomingFriendRequests]
  );

  const suggestions = useMemo(() => {
    if (!profile) return [];
    return allUsers.filter(
      (u) =>
        u.uid !== profile.uid &&
        !acceptedFriendIds.has(u.uid) &&
        !incomingSenderIds.has(u.uid)
    );
  }, [allUsers, profile, acceptedFriendIds, incomingSenderIds]);

  const friendsList = useMemo(
    () => allUsers.filter((u) => acceptedFriendIds.has(u.uid)),
    [allUsers, acceptedFriendIds]
  );

  if (!profile) return null;

  return (
    <div className="max-w-5xl mx-auto px-3 sm:px-6 py-5">
      <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h1 className="text-2xl font-extrabold flex items-center gap-2">
            <Users className="w-6 h-6 text-[#0866FF]" />
            {t(language, 'friends')}
          </h1>

          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C]">
            <button
              type="button"
              onClick={() => setTab('requests')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === 'requests'
                  ? 'bg-white dark:bg-[#242526] text-[#0866FF] shadow-xs'
                  : 'text-[#65676B] dark:text-[#B0B3B8]'
              }`}
            >
              {t(language, 'friendRequests')} ({incomingFriendRequests.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('suggestions')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === 'suggestions'
                  ? 'bg-white dark:bg-[#242526] text-[#0866FF] shadow-xs'
                  : 'text-[#65676B] dark:text-[#B0B3B8]'
              }`}
            >
              {t(language, 'peopleYouMayKnow')} ({suggestions.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('all')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === 'all'
                  ? 'bg-white dark:bg-[#242526] text-[#0866FF] shadow-xs'
                  : 'text-[#65676B] dark:text-[#B0B3B8]'
              }`}
            >
              {t(language, 'allFriends')} ({friendsList.length})
            </button>
          </div>
        </div>

        {tab === 'requests' && (
          <div>
            {incomingFriendRequests.length === 0 ? (
              <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] py-8 text-center">
                No pending friend requests right now.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {incomingFriendRequests.map((req) => {
                  const sender = usersById[req.requesterId];
                  const senderName = sender?.name || 'Banglabook Member';
                  return (
                    <div
                      key={req.id}
                      className="rounded-xl border border-black/10 dark:border-white/10 p-4 flex flex-col gap-3"
                    >
                      <Link
                        to={`/profile/${req.requesterId}`}
                        className="flex items-center gap-3"
                      >
                        <Avatar
                          name={senderName}
                          fileId={sender?.avatarFileId}
                          size="lg"
                        />
                        <div className="min-w-0">
                          <p className="font-bold text-sm truncate">{senderName}</p>
                          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] truncate">
                            {sender?.hometown || `@${sender?.username || 'member'}`}
                          </p>
                        </div>
                      </Link>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => acceptFriendRequest(profile, req.requesterId)}
                          className="py-2 px-3 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-xs font-semibold flex items-center justify-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          {t(language, 'confirm')}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFriendship(profile.uid, req.requesterId)}
                          className="py-2 px-3 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] text-xs font-semibold flex items-center justify-center gap-1"
                        >
                          <X className="w-3.5 h-3.5" />
                          {t(language, 'deleteRequest')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'suggestions' && (
          <div>
            {suggestions.length === 0 ? (
              <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] py-8 text-center">
                No new friend suggestions available yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {suggestions.map((u) => {
                  const isSent = outgoingTargetIds.has(u.uid);
                  return (
                    <div
                      key={u.uid}
                      className="rounded-xl border border-black/10 dark:border-white/10 p-4 flex flex-col gap-3"
                    >
                      <Link to={`/profile/${u.uid}`} className="flex items-center gap-3">
                        <Avatar name={u.name} fileId={u.avatarFileId} size="lg" />
                        <div className="min-w-0">
                          <p className="font-bold text-sm truncate">{u.name}</p>
                          <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] truncate">
                            {u.hometown || `@${u.username}`}
                          </p>
                        </div>
                      </Link>
                      {isSent ? (
                        <button
                          type="button"
                          onClick={() => removeFriendship(profile.uid, u.uid)}
                          className="w-full py-2 px-3 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] text-xs font-semibold"
                        >
                          {t(language, 'cancelRequest')}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => sendFriendRequest(profile, u.uid)}
                          className="w-full py-2 px-3 rounded-lg bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF] hover:bg-[#DBEAFE] text-xs font-semibold flex items-center justify-center gap-1.5"
                        >
                          <UserPlus className="w-4 h-4" />
                          {t(language, 'addFriend')}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'all' && (
          <div>
            {friendsList.length === 0 ? (
              <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] py-8 text-center">
                You haven&apos;t added any friends yet. Check People You May Know to connect!
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {friendsList.map((u) => (
                  <div
                    key={u.uid}
                    className="rounded-xl border border-black/10 dark:border-white/10 p-4 flex flex-col gap-3"
                  >
                    <Link to={`/profile/${u.uid}`} className="flex items-center gap-3">
                      <Avatar name={u.name} fileId={u.avatarFileId} size="lg" />
                      <div className="min-w-0">
                        <p className="font-bold text-sm truncate">{u.name}</p>
                        <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] truncate">
                          @{u.username}
                        </p>
                      </div>
                    </Link>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => openChatWithUser(u.uid)}
                        className="py-2 px-3 rounded-lg bg-[#0866FF] text-white text-xs font-semibold flex items-center justify-center gap-1"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        {t(language, 'message')}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeFriendship(profile.uid, u.uid)}
                        className="py-2 px-3 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] text-xs font-semibold flex items-center justify-center gap-1"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                        {t(language, 'unfriend')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
