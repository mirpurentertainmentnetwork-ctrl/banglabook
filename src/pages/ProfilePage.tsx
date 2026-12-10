import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Briefcase,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit3,
  GraduationCap,
  Heart,
  History,
  Home,
  MessageCircle,
  Phone,
  Sparkles,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Video,
  X,
} from 'lucide-react';
import { collection, doc, getDoc, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { getCachedUsersList, getLocalPosts, mergeByIdSorted, upsertCachedUserProfile } from '../utils/localCache';
import { Avatar } from '../components/Avatar';
import { PostCard } from '../components/PostCard';
import { PostComposer } from '../components/PostComposer';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { useCall } from '../contexts/CallContext';
import { uploadMediaFile } from '../services/api';
import {
  acceptFriendRequest,
  deleteStoryHighlight,
  fetchUserPostsForProfile,
  removeFriendship,
  sendFriendRequest,
  updateUserProfileFields,
} from '../services/firestoreService';
import type { Post, Story, StoryHighlight, UserProfile } from '../types/banglabook';
import {
  getMediaUrl,
  getPairId,
  isPostPublishedNow,
  timestampToMs,
  validateProfileUpdate,
} from '../utils/banglabookLogic';
import { t } from '../utils/i18n';
import defaultCoverBanner from '../assets/images/default_cover_banner_1796558979164.jpg';

const DEFAULT_COVER = defaultCoverBanner;

type ProfileTab = 'posts' | 'about' | 'friends' | 'photos' | 'videos';

export function ProfilePage() {
  const { uid } = useParams<{ uid: string }>();
  const { profile: myProfile } = useAuth();
  const {
    language,
    usersById,
    allUsers,
    friendships,
    acceptedFriendIds,
    openChatWithUser,
  } = useApp();
  const { startCall } = useCall();

  const targetUid = uid || myProfile?.uid || '';
  const isOwnProfile = targetUid === myProfile?.uid;

  const [targetUser, setTargetUser] = useState<UserProfile | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [activeTab, setActiveTab] = useState<ProfileTab>('posts');
  const [loading, setLoading] = useState(true);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadError, setUploadError] = useState('');

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    name: '',
    bio: '',
    work: '',
    education: '',
    hometown: '',
    relationshipStatus: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);

  const [editingBio, setEditingBio] = useState(false);
  const [bioDraft, setBioDraft] = useState('');
  const [savingBio, setSavingBio] = useState(false);

  const [editingAbout, setEditingAbout] = useState(false);
  const [aboutDraft, setAboutDraft] = useState({
    work: '',
    education: '',
    hometown: '',
    relationshipStatus: '',
  });
  const [savingAbout, setSavingAbout] = useState(false);

  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [highlights, setHighlights] = useState<StoryHighlight[]>([]);
  const [userStories, setUserStories] = useState<Story[]>([]);
  const [activeHighlight, setActiveHighlight] = useState<StoryHighlight | null>(null);
  const [highlightStoryIdx, setHighlightStoryIdx] = useState(0);

  const isFriend = acceptedFriendIds.has(targetUid);
  const friendship = useMemo(() => {
    if (!myProfile || !targetUid || isOwnProfile) return undefined;
    const pid = getPairId(myProfile.uid, targetUid);
    return friendships.find((f) => f.id === pid);
  }, [friendships, myProfile, targetUid, isOwnProfile]);

  useEffect(() => {
    if (!targetUid || !myProfile) return;
    let cancelled = false;
    setLoading(true);

    async function load() {
      const localPosts = getLocalPosts().filter(
        (p) =>
          p.authorId === targetUid &&
          (p.audience === 'Public' ||
            isOwnProfile ||
            (p.audience === 'Friends' && isFriend))
      );
      try {
        const cached = isOwnProfile
          ? myProfile
          : usersById[targetUid] ||
            allUsers.find((u) => u.uid === targetUid) ||
            getCachedUsersList().find((u) => u.uid === targetUid) ||
            null;
        if (cached) {
          if (!cancelled) setTargetUser(cached);
        } else {
          try {
            const snap = await getDoc(doc(db, 'users', targetUid));
            if (!cancelled) {
              if (snap.exists()) {
                const fetched = upsertCachedUserProfile(snap.data() as UserProfile);
                setTargetUser(fetched);
              } else {
                setTargetUser(null);
              }
            }
          } catch {
            const fallbackUser =
              getCachedUsersList().find((u) => u.uid === targetUid) || null;
            if (!cancelled && fallbackUser) {
              setTargetUser(fallbackUser);
            }
          }
        }

        if (!cancelled && localPosts.length > 0) {
          setPosts(localPosts.filter((p) => isPostPublishedNow(p, myProfile?.uid)));
        }

        try {
          const userPosts = await fetchUserPostsForProfile(targetUid, myProfile!.uid, isFriend);
          if (!cancelled) {
            setPosts(
              mergeByIdSorted(userPosts, localPosts).filter((p) =>
                isPostPublishedNow(p, myProfile?.uid)
              )
            );
          }
        } catch (postsErr) {
          console.warn('Profile posts fetch offline, using local posts:', postsErr);
          if (!cancelled) {
            setPosts(localPosts.filter((p) => isPostPublishedNow(p, myProfile?.uid)));
          }
        }
      } catch (err) {
        console.warn('Profile load fallback activated:', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [targetUid, myProfile, usersById, allUsers, isFriend, isOwnProfile]);

  useEffect(() => {
    if (!targetUid || !myProfile) return;
    const unsubHighlights = onSnapshot(
      collection(db, 'users', targetUid, 'highlights'),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as StoryHighlight)
          .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));
        setHighlights(list);
      },
      () => setHighlights([])
    );
    const unsubStories = onSnapshot(
      query(collection(db, 'stories'), where('authorId', '==', targetUid)),
      (snap) => {
        setUserStories(snap.docs.map((d) => d.data() as Story));
      },
      () => setUserStories([])
    );
    return () => {
      unsubHighlights();
      unsubStories();
    };
  }, [targetUid, myProfile]);

  const activeHighlightStories = useMemo(() => {
    if (!activeHighlight) return [];
    const byId = new Map(userStories.map((s) => [s.id, s]));
    return activeHighlight.storyIds.map((id) => byId.get(id)).filter((s): s is Story => Boolean(s));
  }, [activeHighlight, userStories]);

  const photoItems = useMemo(() => {
    return posts.flatMap((p) => (p.media || []).filter((m) => m.type === 'image'));
  }, [posts]);

  const videoItems = useMemo(() => {
    return posts.flatMap((p) => (p.media || []).filter((m) => m.type === 'video'));
  }, [posts]);

  const profileFriends = useMemo(() => {
    if (!isOwnProfile) {
      return allUsers.filter((u) => u.uid !== targetUid && acceptedFriendIds.has(u.uid));
    }
    return allUsers.filter((u) => acceptedFriendIds.has(u.uid));
  }, [allUsers, acceptedFriendIds, isOwnProfile, targetUid]);

  async function handleCoverUpload(file: File) {
    if (!myProfile) return;
    setUploadError('');
    setUploadingCover(true);
    try {
      const uploaded = await uploadMediaFile(file, 'cover');
      await updateUserProfileFields(myProfile.uid, { coverFileId: uploaded.fileId });
      setTargetUser((prev) => (prev ? { ...prev, coverFileId: uploaded.fileId } : prev));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Cover upload failed.');
    } finally {
      setUploadingCover(false);
    }
  }

  async function handleAvatarUpload(file: File) {
    if (!myProfile) return;
    setUploadError('');
    setUploadingAvatar(true);
    try {
      const uploaded = await uploadMediaFile(file, 'avatar');
      await updateUserProfileFields(myProfile.uid, { avatarFileId: uploaded.fileId });
      setTargetUser((prev) => (prev ? { ...prev, avatarFileId: uploaded.fileId } : prev));
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Avatar upload failed.');
    } finally {
      setUploadingAvatar(false);
    }
  }

  async function handleSaveEditProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!myProfile) return;
    const check = validateProfileUpdate(editForm);
    if (!check.valid) {
      setUploadError(check.error || 'Invalid profile data.');
      return;
    }
    setSavingEdit(true);
    try {
      await updateUserProfileFields(myProfile.uid, editForm);
      setTargetUser((prev) => (prev ? { ...prev, ...editForm } : prev));
      setEditModalOpen(false);
    } finally {
      setSavingEdit(false);
    }
  }

  if (loading && !targetUser) {
    return (
      <div className="max-w-5xl mx-auto p-4">
        <div className="h-72 bg-white dark:bg-[#242526] rounded-xl animate-pulse" />
      </div>
    );
  }

  if (!targetUser) {
    return (
      <div className="max-w-3xl mx-auto p-8 text-center">
        <p className="text-lg font-bold">User profile not found.</p>
        <Link to="/" className="text-sm text-[#0866FF] hover:underline mt-2 inline-block">
          Return to News Feed
        </Link>
      </div>
    );
  }

  const coverSrc = targetUser.coverFileId ? getMediaUrl(targetUser.coverFileId) : DEFAULT_COVER;

  return (
    <div>
      {/* Top Profile Banner Container */}
      <div className="bg-white dark:bg-[#242526] border-b border-black/10 dark:border-white/10 shadow-xs">
        <div className="max-w-5xl mx-auto">
          {/* Cover Photo */}
          <div className="relative h-56 sm:h-80 w-full bg-[#E4E6EB] dark:bg-[#3A3B3C] sm:rounded-b-xl overflow-hidden">
            <img
              src={coverSrc}
              alt={`${targetUser.name} cover`}
              referrerPolicy="no-referrer"
              onError={(e) => {
                if (e.currentTarget.src !== window.location.origin + DEFAULT_COVER) {
                  e.currentTarget.src = DEFAULT_COVER;
                }
              }}
              className="w-full h-full object-cover"
            />
            {isOwnProfile && (
              <label className="absolute bottom-3 right-3 px-3 py-2 rounded-lg bg-white/90 dark:bg-[#242526]/90 hover:bg-white text-xs font-semibold text-[#050505] dark:text-[#E4E6EB] shadow flex items-center gap-1.5 cursor-pointer">
                <Camera className="w-4 h-4" />
                <span>{uploadingCover ? 'Uploading...' : 'Edit cover photo'}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleCoverUpload(f);
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </div>

          {/* Profile Info & Actions Row */}
          <div className="px-4 sm:px-6 pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-12 sm:-mt-8 relative z-10">
            <div className="flex flex-col sm:flex-row sm:items-end gap-4">
              <div className="relative inline-block w-fit">
                <div className="rounded-full ring-4 ring-white dark:ring-[#242526]">
                  <Avatar name={targetUser.name} fileId={targetUser.avatarFileId} size="xl" />
                </div>
                {isOwnProfile && (
                  <label
                    title="Upload profile photo"
                    className="absolute bottom-1 right-1 w-9 h-9 rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C] hover:bg-[#D8DADF] flex items-center justify-center cursor-pointer border-2 border-white dark:border-[#242526]"
                  >
                    <Camera className="w-4 h-4 text-[#050505] dark:text-[#E4E6EB]" />
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      disabled={uploadingAvatar}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) void handleAvatarUpload(f);
                        e.target.value = '';
                      }}
                    />
                  </label>
                )}
              </div>

              <div className="pb-1">
                <h1 className="text-2xl sm:text-3xl font-extrabold text-[#050505] dark:text-[#E4E6EB] flex items-center gap-2">
                  <span>{targetUser.name}</span>
                  {targetUser.isVerified && <VerifiedBadge className="w-6 h-6" />}
                </h1>
                <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">
                  @{targetUser.username}
                </p>
                {editingBio && isOwnProfile ? (
                  <div className="mt-2 max-w-md space-y-1.5">
                    <textarea
                      rows={2}
                      maxLength={500}
                      value={bioDraft}
                      onChange={(e) => setBioDraft(e.target.value)}
                      placeholder="Describe who you are..."
                      className="w-full px-3 py-1.5 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none focus:ring-2 focus:ring-[#0866FF]"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={savingBio}
                        onClick={async () => {
                          if (!myProfile) return;
                          setSavingBio(true);
                          try {
                            const nextBio = bioDraft.trim();
                            await updateUserProfileFields(myProfile.uid, { bio: nextBio });
                            setTargetUser((prev) => (prev ? { ...prev, bio: nextBio } : prev));
                            setEditingBio(false);
                          } finally {
                            setSavingBio(false);
                          }
                        }}
                        className="px-3 py-1 rounded-lg bg-[#0866FF] text-white text-xs font-semibold disabled:opacity-50"
                      >
                        {savingBio ? 'Saving...' : t(language, 'save')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingBio(false)}
                        className="px-3 py-1 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] text-xs font-semibold text-[#050505] dark:text-[#E4E6EB]"
                      >
                        {t(language, 'cancel')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    {targetUser.bio && (
                      <p className="text-sm text-[#050505] dark:text-[#E4E6EB] max-w-xl">
                        {targetUser.bio}
                      </p>
                    )}
                    {isOwnProfile && (
                      <button
                        type="button"
                        onClick={() => {
                          setBioDraft(targetUser.bio || '');
                          setEditingBio(true);
                        }}
                        className="text-xs font-semibold text-[#0866FF] hover:underline"
                      >
                        {targetUser.bio ? t(language, 'editBio') : t(language, 'addBio')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2 pb-1">
              {isOwnProfile ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditForm({
                      name: targetUser.name || '',
                      bio: targetUser.bio || '',
                      work: targetUser.work || '',
                      education: targetUser.education || '',
                      hometown: targetUser.hometown || '',
                      relationshipStatus: targetUser.relationshipStatus || '',
                    });
                    setEditModalOpen(true);
                  }}
                  className="px-4 py-2 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] hover:bg-[#D8DADF] text-sm font-semibold text-[#050505] dark:text-[#E4E6EB] flex items-center gap-1.5"
                >
                  <Edit3 className="w-4 h-4" />
                  {t(language, 'editProfile')}
                </button>
              ) : (
                <>
                  {!friendship && myProfile && (
                    <button
                      type="button"
                      onClick={() => sendFriendRequest(myProfile, targetUser.uid)}
                      className="px-4 py-2 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-sm font-semibold flex items-center gap-1.5"
                    >
                      <UserPlus className="w-4 h-4" />
                      {t(language, 'addFriend')}
                    </button>
                  )}

                  {friendship?.status === 'pending' &&
                    friendship.requesterId === myProfile?.uid && (
                      <button
                        type="button"
                        onClick={() => removeFriendship(myProfile.uid, targetUser.uid)}
                        className="px-4 py-2 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] text-sm font-semibold flex items-center gap-1.5"
                      >
                        <X className="w-4 h-4" />
                        {t(language, 'cancelRequest')}
                      </button>
                    )}

                  {friendship?.status === 'pending' &&
                    friendship.recipientId === myProfile?.uid && (
                      <>
                        <button
                          type="button"
                          onClick={() => acceptFriendRequest(myProfile, targetUser.uid)}
                          className="px-4 py-2 rounded-lg bg-[#0866FF] text-white text-sm font-semibold flex items-center gap-1.5"
                        >
                          <Check className="w-4 h-4" />
                          {t(language, 'confirm')}
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFriendship(myProfile.uid, targetUser.uid)}
                          className="px-4 py-2 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] text-sm font-semibold"
                        >
                          {t(language, 'deleteRequest')}
                        </button>
                      </>
                    )}

                  {friendship?.status === 'accepted' && myProfile && (
                    <button
                      type="button"
                      onClick={() => removeFriendship(myProfile.uid, targetUser.uid)}
                      className="px-4 py-2 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] text-sm font-semibold flex items-center gap-1.5"
                    >
                      <UserCheck className="w-4 h-4 text-[#0866FF]" />
                      Friends
                      <UserMinus className="w-3.5 h-3.5 ml-1 text-[#65676B]" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => openChatWithUser(targetUser.uid)}
                    className="px-4 py-2 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-sm font-semibold flex items-center gap-1.5"
                  >
                    <MessageCircle className="w-4 h-4" />
                    {t(language, 'message')}
                  </button>

                  <button
                    type="button"
                    aria-label="Audio call"
                    onClick={() => void startCall(targetUser, 'audio')}
                    className="px-3 py-2 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] hover:bg-[#D8DADF] text-[#050505] dark:text-[#E4E6EB] text-sm font-semibold flex items-center gap-1.5"
                  >
                    <Phone className="w-4 h-4 text-[#0866FF]" />
                    <span className="hidden sm:inline">Audio</span>
                  </button>

                  <button
                    type="button"
                    aria-label="Video call"
                    onClick={() => void startCall(targetUser, 'video')}
                    className="px-3 py-2 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] hover:bg-[#D8DADF] text-[#050505] dark:text-[#E4E6EB] text-sm font-semibold flex items-center gap-1.5"
                  >
                    <Video className="w-4 h-4 text-[#0866FF]" />
                    <span className="hidden sm:inline">Video</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {uploadError && (
            <p className="mx-6 mb-3 text-xs font-medium text-[#E41E3F] bg-[#E41E3F]/10 px-3 py-2 rounded-lg">
              {uploadError}
            </p>
          )}

          {/* Profile Tabs */}
          <div className="px-4 sm:px-6 border-t border-black/10 dark:border-white/10 flex items-center gap-1 overflow-x-auto">
            {(['posts', 'about', 'friends', 'photos', 'videos'] as ProfileTab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`px-4 py-3 text-sm font-semibold capitalize whitespace-nowrap border-b-[3px] transition-colors ${
                  activeTab === tab
                    ? 'border-[#0866FF] text-[#0866FF]'
                    : 'border-transparent text-[#65676B] dark:text-[#B0B3B8] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] rounded-t-lg'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Story Highlights Shelf */}
      {(highlights.length > 0 || isOwnProfile) && (
        <div className="max-w-5xl mx-auto px-3 sm:px-6 pt-4">
          <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 px-4 py-3">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#0866FF]" />
                <span>Story Highlights</span>
              </h2>
              {isOwnProfile && (
                <Link
                  to="/archive"
                  className="text-xs font-semibold text-[#0866FF] hover:underline flex items-center gap-1"
                >
                  <History className="w-3.5 h-3.5" />
                  <span>Manage in Story Archive</span>
                </Link>
              )}
            </div>
            {highlights.length === 0 ? (
              <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                Pin past stories from your Story Archive to showcase highlights on your profile.
              </p>
            ) : (
              <div className="flex items-center gap-4 overflow-x-auto pb-1">
                {highlights.map((hl) => (
                  <div key={hl.id} className="shrink-0 flex flex-col items-center gap-1 group relative">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveHighlight(hl);
                        setHighlightStoryIdx(0);
                      }}
                      className="w-16 h-16 rounded-full p-0.5 border-2 border-[#0866FF] bg-white dark:bg-[#242526] overflow-hidden"
                    >
                      {hl.coverFileId ? (
                        <img
                          src={getMediaUrl(hl.coverFileId)}
                          alt={hl.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full rounded-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full rounded-full bg-[#E7F3FF] dark:bg-[#3A3B3C] flex items-center justify-center text-[#0866FF] font-bold text-sm">
                          {hl.title.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                    </button>
                    {isOwnProfile && (
                      <button
                        type="button"
                        aria-label={`Delete highlight ${hl.title}`}
                        onClick={() => myProfile && void deleteStoryHighlight(myProfile.uid, hl.id)}
                        className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-black/70 text-white opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                    <span className="text-xs font-medium text-[#050505] dark:text-[#E4E6EB] max-w-[72px] truncate">
                      {hl.title}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab Content Area */}
      <div className="max-w-5xl mx-auto px-3 sm:px-6 py-5">
        {activeTab === 'posts' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Intro Card */}
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-4 space-y-3">
                <h2 className="text-lg font-bold text-[#050505] dark:text-[#E4E6EB]">Intro</h2>
                {targetUser.bio && (
                  <p className="text-sm text-[#050505] dark:text-[#E4E6EB]">{targetUser.bio}</p>
                )}
                <div className="space-y-2 text-sm text-[#050505] dark:text-[#E4E6EB]">
                  {targetUser.work && (
                    <div className="flex items-center gap-2.5">
                      <Briefcase className="w-4 h-4 text-[#65676B] shrink-0" />
                      <span>Works at {targetUser.work}</span>
                    </div>
                  )}
                  {targetUser.education && (
                    <div className="flex items-center gap-2.5">
                      <GraduationCap className="w-4 h-4 text-[#65676B] shrink-0" />
                      <span>Studied at {targetUser.education}</span>
                    </div>
                  )}
                  {targetUser.hometown && (
                    <div className="flex items-center gap-2.5">
                      <Home className="w-4 h-4 text-[#65676B] shrink-0" />
                      <span>From {targetUser.hometown}</span>
                    </div>
                  )}
                  {targetUser.relationshipStatus && (
                    <div className="flex items-center gap-2.5">
                      <Heart className="w-4 h-4 text-[#65676B] shrink-0" />
                      <span>{targetUser.relationshipStatus}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Posts Feed */}
            <div className="lg:col-span-7">
              {isOwnProfile && (
                <PostComposer
                  onPostCreated={(p) =>
                    setPosts((prev) => [p, ...prev.filter((item) => item.id !== p.id)])
                  }
                />
              )}
              {posts.length === 0 ? (
                <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-6 text-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
                  No posts visible yet.
                </div>
              ) : (
                posts.map((p) => (
                  <PostCard
                    key={p.id}
                    post={p}
                    onDeleted={(id) => setPosts((prev) => prev.filter((item) => item.id !== id))}
                    onUpdated={(up) =>
                      setPosts((prev) => prev.map((item) => (item.id === up.id ? up : item)))
                    }
                  />
                ))
              )}
            </div>
          </div>
        )}

        {activeTab === 'about' && (
          <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xl font-bold">
                {t(language, 'about')} {targetUser.name}
              </h2>
              {isOwnProfile && !editingAbout && (
                <button
                  type="button"
                  onClick={() => {
                    setAboutDraft({
                      work: targetUser.work || '',
                      education: targetUser.education || '',
                      hometown: targetUser.hometown || '',
                      relationshipStatus: targetUser.relationshipStatus || '',
                    });
                    setEditingAbout(true);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] text-xs font-semibold flex items-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  {t(language, 'editProfile')}
                </button>
              )}
            </div>

            {editingAbout && isOwnProfile ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!myProfile) return;
                  setSavingAbout(true);
                  try {
                    await updateUserProfileFields(myProfile.uid, aboutDraft);
                    setTargetUser((prev) => (prev ? { ...prev, ...aboutDraft } : prev));
                    setEditingAbout(false);
                  } finally {
                    setSavingAbout(false);
                  }
                }}
                className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm"
              >
                <div>
                  <label className="block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                    {t(language, 'work')}
                  </label>
                  <input
                    type="text"
                    value={aboutDraft.work}
                    onChange={(e) => setAboutDraft((d) => ({ ...d, work: e.target.value }))}
                    placeholder="e.g., Software Engineer at Dhaka Tech"
                    className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                    {t(language, 'education')}
                  </label>
                  <input
                    type="text"
                    value={aboutDraft.education}
                    onChange={(e) => setAboutDraft((d) => ({ ...d, education: e.target.value }))}
                    placeholder="e.g., University of Dhaka"
                    className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                    {t(language, 'hometown')}
                  </label>
                  <input
                    type="text"
                    value={aboutDraft.hometown}
                    onChange={(e) => setAboutDraft((d) => ({ ...d, hometown: e.target.value }))}
                    placeholder="e.g., Dhaka, Bangladesh"
                    className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] mb-1">
                    {t(language, 'relationship')}
                  </label>
                  <input
                    type="text"
                    value={aboutDraft.relationshipStatus}
                    onChange={(e) =>
                      setAboutDraft((d) => ({ ...d, relationshipStatus: e.target.value }))
                    }
                    placeholder="e.g., Single, Married"
                    className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm"
                  />
                </div>
                <div className="sm:col-span-2 flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setEditingAbout(false)}
                    className="px-4 py-1.5 rounded-lg bg-[#E4E6EB] dark:bg-[#3A3B3C] text-xs font-semibold"
                  >
                    {t(language, 'cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={savingAbout}
                    className="px-4 py-1.5 rounded-lg bg-[#0866FF] text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {savingAbout ? 'Saving...' : t(language, 'save')}
                  </button>
                </div>
              </form>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                    {t(language, 'work')}
                  </p>
                  <p className="mt-0.5">{targetUser.work || 'Not added yet'}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                    {t(language, 'education')}
                  </p>
                  <p className="mt-0.5">{targetUser.education || 'Not added yet'}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                    {t(language, 'hometown')}
                  </p>
                  <p className="mt-0.5">{targetUser.hometown || 'Not added yet'}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                    {t(language, 'relationship')}
                  </p>
                  <p className="mt-0.5">{targetUser.relationshipStatus || 'Not added yet'}</p>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'friends' && (
          <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-5">
            <h2 className="text-lg font-bold mb-4">Friends ({profileFriends.length})</h2>
            {profileFriends.length === 0 ? (
              <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">No friends added yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {profileFriends.map((f) => (
                  <Link
                    key={f.uid}
                    to={`/profile/${f.uid}`}
                    className="flex items-center gap-3 p-3 rounded-xl border border-black/10 dark:border-white/10 hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                  >
                    <Avatar name={f.name} fileId={f.avatarFileId} size="lg" />
                    <div className="min-w-0">
                      <p className="font-bold text-sm truncate">{f.name}</p>
                      <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] truncate">
                        @{f.username}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'photos' && (
          <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-5">
            <h2 className="text-lg font-bold mb-4">
              {t(language, 'photos')} ({photoItems.length})
            </h2>
            {photoItems.length === 0 ? (
              <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">No photos uploaded yet.</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                {photoItems.map((m, idx) => (
                  <button
                    key={`${m.fileId}-${idx}`}
                    type="button"
                    onClick={() => setLightboxIndex(idx)}
                    className="aspect-square w-full overflow-hidden rounded-lg border border-black/10 dark:border-white/10 group focus:outline-none focus:ring-2 focus:ring-[#0866FF]"
                  >
                    <img
                      src={getMediaUrl(m.fileId)}
                      alt={`User photo ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'videos' && (
          <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-5">
            <h2 className="text-lg font-bold mb-4">Videos ({videoItems.length})</h2>
            {videoItems.length === 0 ? (
              <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">No videos uploaded yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {videoItems.map((m) => (
                  <video
                    key={m.fileId}
                    src={getMediaUrl(m.fileId)}
                    controls
                    preload="metadata"
                    className="w-full rounded-lg bg-black max-h-72"
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Edit Profile Modal */}
      {editModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit profile"
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-black/10 dark:border-white/10">
              <h3 className="text-base font-bold">{t(language, 'editProfile')}</h3>
              <button
                type="button"
                aria-label="Close edit profile"
                onClick={() => setEditModalOpen(false)}
                className="w-8 h-8 rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditProfile} className="p-4 space-y-3 max-h-[75vh] overflow-y-auto">
              <div>
                <label className="block text-xs font-semibold mb-1">Full Name</label>
                <input
                  type="text"
                  value={editForm.name}
                  onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                  required
                  className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Bio</label>
                <textarea
                  rows={2}
                  value={editForm.bio}
                  onChange={(e) => setEditForm((f) => ({ ...f, bio: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Work</label>
                <input
                  type="text"
                  value={editForm.work}
                  onChange={(e) => setEditForm((f) => ({ ...f, work: e.target.value }))}
                  placeholder="e.g., Software Engineer at Dhaka Tech"
                  className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Education</label>
                <input
                  type="text"
                  value={editForm.education}
                  onChange={(e) => setEditForm((f) => ({ ...f, education: e.target.value }))}
                  placeholder="e.g., University of Dhaka"
                  className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Hometown</label>
                <input
                  type="text"
                  value={editForm.hometown}
                  onChange={(e) => setEditForm((f) => ({ ...f, hometown: e.target.value }))}
                  placeholder="e.g., Dhaka, Bangladesh"
                  className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Relationship Status</label>
                <input
                  type="text"
                  value={editForm.relationshipStatus}
                  onChange={(e) =>
                    setEditForm((f) => ({ ...f, relationshipStatus: e.target.value }))
                  }
                  placeholder="e.g., Single, Married"
                  className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-sm font-semibold text-[#65676B] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                >
                  {t(language, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 rounded-lg bg-[#0866FF] text-white text-sm font-semibold"
                >
                  {savingEdit ? 'Saving...' : t(language, 'save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Photo Lightbox Modal */}
      {lightboxIndex !== null && photoItems[lightboxIndex] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Photo lightbox"
          onClick={() => setLightboxIndex(null)}
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
        >
          <button
            type="button"
            aria-label="Close photo lightbox"
            onClick={() => setLightboxIndex(null)}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>

          {photoItems.length > 1 && (
            <button
              type="button"
              aria-label="Previous photo"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIndex((i) =>
                  i === null ? 0 : (i - 1 + photoItems.length) % photoItems.length
                );
              }}
              className="w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center mr-3"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          )}

          <img
            src={getMediaUrl(photoItems[lightboxIndex].fileId)}
            alt="Full size view"
            referrerPolicy="no-referrer"
            onClick={(e) => e.stopPropagation()}
            className="max-w-[85vw] max-h-[85vh] object-contain rounded-lg shadow-2xl"
          />

          {photoItems.length > 1 && (
            <button
              type="button"
              aria-label="Next photo"
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIndex((i) => (i === null ? 0 : (i + 1) % photoItems.length));
              }}
              className="w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center ml-3"
            >
              <ChevronRight className="w-6 h-6" />
            </button>
          )}
        </div>
      )}

      {/* Story Highlight Lightbox Modal */}
      {activeHighlight && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Highlight ${activeHighlight.title}`}
          onClick={() => setActiveHighlight(null)}
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#18191A] rounded-2xl border border-white/10 overflow-hidden shadow-2xl text-white"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
              <div>
                <h3 className="text-sm font-bold">{activeHighlight.title}</h3>
                <p className="text-[11px] text-[#B0B3B8]">
                  {activeHighlightStories.length > 0
                    ? `${highlightStoryIdx + 1} / ${activeHighlightStories.length}`
                    : 'No archived stories found'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close highlight viewer"
                onClick={() => setActiveHighlight(null)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="relative aspect-[9/14] max-h-[70vh] bg-black flex items-center justify-center">
              {activeHighlightStories[highlightStoryIdx] ? (
                activeHighlightStories[highlightStoryIdx].type === 'video' &&
                activeHighlightStories[highlightStoryIdx].mediaFileId ? (
                  <video
                    src={getMediaUrl(activeHighlightStories[highlightStoryIdx].mediaFileId)}
                    controls
                    autoPlay
                    className="w-full h-full object-contain"
                  />
                ) : activeHighlightStories[highlightStoryIdx].mediaFileId ? (
                  <img
                    src={getMediaUrl(activeHighlightStories[highlightStoryIdx].mediaFileId)}
                    alt={activeHighlightStories[highlightStoryIdx].text || activeHighlight.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#0866FF] to-[#833AB4] flex items-center justify-center p-6 text-center">
                    <p className="text-lg font-bold text-white whitespace-pre-wrap">
                      {activeHighlightStories[highlightStoryIdx].text || activeHighlight.title}
                    </p>
                  </div>
                )
              ) : (
                <p className="text-sm text-[#B0B3B8]">Stories unavailable.</p>
              )}
              {activeHighlightStories.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous highlight story"
                    onClick={() =>
                      setHighlightStoryIdx((i) => (i - 1 + activeHighlightStories.length) % activeHighlightStories.length)
                    }
                    className="absolute left-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/60 hover:bg-black/80 flex items-center justify-center"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next highlight story"
                    onClick={() =>
                      setHighlightStoryIdx((i) => (i + 1) % activeHighlightStories.length)
                    }
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/60 hover:bg-black/80 flex items-center justify-center"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
