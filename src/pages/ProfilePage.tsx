import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Briefcase,
  Camera,
  Check,
  Edit3,
  GraduationCap,
  Heart,
  Home,
  MessageCircle,
  UserCheck,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Avatar } from '../components/Avatar';
import { PostCard } from '../components/PostCard';
import { PostComposer } from '../components/PostComposer';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { uploadMediaFile } from '../services/api';
import {
  acceptFriendRequest,
  fetchUserPostsForProfile,
  removeFriendship,
  sendFriendRequest,
  updateUserProfileFields,
} from '../services/firestoreService';
import type { Post, UserProfile } from '../types/banglabook';
import { getMediaUrl, getPairId, timestampToMs, validateProfileUpdate } from '../utils/banglabookLogic';
import { t } from '../utils/i18n';

const DEFAULT_COVER = '/src/assets/images/default_cover_banner_1796558979164.jpg';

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
      try {
        const cached = usersById[targetUid];
        if (cached) {
          if (!cancelled) setTargetUser(cached);
        } else {
          const snap = await getDoc(doc(db, 'users', targetUid));
          if (!cancelled) setTargetUser(snap.exists() ? (snap.data() as UserProfile) : null);
        }

        const userPosts = await fetchUserPostsForProfile(targetUid, myProfile!.uid, isFriend);
        if (!cancelled) {
          setPosts(
            userPosts.sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt))
          );
        }
      } catch (err) {
        if (!cancelled) {
          handleFirestoreError(err, OperationType.GET, `users/${targetUid}`);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [targetUid, myProfile, usersById, isFriend]);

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
                      }}
                    />
                  </label>
                )}
              </div>

              <div className="pb-1">
                <h1 className="text-2xl sm:text-3xl font-extrabold text-[#050505] dark:text-[#E4E6EB]">
                  {targetUser.name}
                </h1>
                <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">
                  @{targetUser.username}
                </p>
                {targetUser.bio && (
                  <p className="text-sm text-[#050505] dark:text-[#E4E6EB] mt-1 max-w-xl">
                    {targetUser.bio}
                  </p>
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
                <PostComposer onPostCreated={(p) => setPosts((prev) => [p, ...prev])} />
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
            <h2 className="text-xl font-bold">About {targetUser.name}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">Work</p>
                <p className="mt-0.5">{targetUser.work || 'Not added yet'}</p>
              </div>
              <div>
                <p className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">Education</p>
                <p className="mt-0.5">{targetUser.education || 'Not added yet'}</p>
              </div>
              <div>
                <p className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">Places Lived</p>
                <p className="mt-0.5">{targetUser.hometown || 'Not added yet'}</p>
              </div>
              <div>
                <p className="text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8]">Relationship</p>
                <p className="mt-0.5">{targetUser.relationshipStatus || 'Not added yet'}</p>
              </div>
            </div>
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
            <h2 className="text-lg font-bold mb-4">Photos ({photoItems.length})</h2>
            {photoItems.length === 0 ? (
              <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">No photos uploaded yet.</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                {photoItems.map((m) => (
                  <img
                    key={m.fileId}
                    src={getMediaUrl(m.fileId)}
                    alt="User photo"
                    referrerPolicy="no-referrer"
                    className="aspect-square w-full object-cover rounded-lg border border-black/10 dark:border-white/10"
                  />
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
    </div>
  );
}
