import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  BarChart2,
  Check,
  Clock,
  Globe,
  ImagePlus,
  Lock,
  Plus,
  Radio,
  ShieldCheck,
  Trash2,
  UsersRound,
  Video,
  X,
} from 'lucide-react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase';
import { getLocalGroupPosts, getLocalGroups, mergeByIdSorted } from '../utils/localCache';
import { Avatar } from '../components/Avatar';
import { PollCard } from '../components/PollCard';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { uploadMediaFile } from '../services/api';
import {
  approveGroupPost,
  createGroup,
  createGroupPost,
  deleteGroupPost,
  joinGroup,
  leaveGroup,
  toggleGroupApprovalSetting,
  voteOnGroupPoll,
} from '../services/firestoreService';
import type { GroupItem, GroupMember, GroupPost, MediaAttachment, PostPoll } from '../types/banglabook';
import { formatRelativeTime, getMediaUrl, timestampToMs, validatePollInput } from '../utils/banglabookLogic';
import { t } from '../utils/i18n';

export function GroupsPage() {
  const { groupId: routeGroupId } = useParams<{ groupId?: string }>();
  const { profile, authReady } = useAuth();
  const { language, usersById } = useApp();

  const [groups, setGroups] = useState<GroupItem[]>(() => getLocalGroups());
  const [selectedGroupId, setSelectedGroupId] = useState<string>(
    routeGroupId || getLocalGroups()[0]?.id || ''
  );
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [groupPosts, setGroupPosts] = useState<GroupPost[]>([]);
  const [activeTab, setActiveTab] = useState<'feed' | 'members' | 'pending'>('feed');

  const [postText, setPostText] = useState('');
  const [postPhotos, setPostPhotos] = useState<File[]>([]);
  const [pollOpen, setPollOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [posting, setPosting] = useState(false);
  const [pendingNotice, setPendingNotice] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [groupCategory, setGroupCategory] = useState('Community');
  const [groupPrivacy, setGroupPrivacy] = useState<'Public' | 'Private'>('Public');
  const [requiresApproval, setRequiresApproval] = useState(false);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  useEffect(() => {
    if (routeGroupId) {
      setSelectedGroupId(routeGroupId);
    }
  }, [routeGroupId]);

  useEffect(() => {
    if (!authReady || !profile) return;
    const unsub = onSnapshot(
      query(collection(db, 'groups'), orderBy('createdAt', 'desc'), limit(40)),
      (snap) => {
        const list = mergeByIdSorted(snap.docs.map((d) => d.data() as GroupItem), getLocalGroups());
        setGroups(list);
        setSelectedGroupId((prev) => {
          if (routeGroupId && list.some((g) => g.id === routeGroupId)) return routeGroupId;
          if (prev && list.some((g) => g.id === prev)) return prev;
          return list[0]?.id || '';
        });
      },
      (err) => {
        console.warn('Groups listener offline, using local groups:', err);
        const local = getLocalGroups();
        setGroups(local);
        setSelectedGroupId((prev) => prev || local[0]?.id || '');
      }
    );
    return unsub;
  }, [authReady, profile, routeGroupId]);

  const selectedGroup = useMemo(
    () => groups.find((g) => g.id === selectedGroupId) || null,
    [groups, selectedGroupId]
  );

  // Live members list for selected group
  useEffect(() => {
    if (!authReady || !profile || !selectedGroup) {
      setMembers([]);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'groups', selectedGroup.id, 'members'), limit(100)),
      (snap) => {
        setMembers(snap.docs.map((d) => d.data() as GroupMember));
      },
      () => setMembers([])
    );
    return unsub;
  }, [authReady, profile, selectedGroup]);

  const myMemberRecord = useMemo(
    () => (profile ? members.find((m) => m.uid === profile.uid) : undefined),
    [members, profile]
  );
  const isMember = Boolean(myMemberRecord);
  const isAdmin = Boolean(
    profile && (selectedGroup?.creatorId === profile.uid || myMemberRecord?.role === 'admin')
  );

  // Reset tab when switching groups
  useEffect(() => {
    setActiveTab('feed');
    setPendingNotice('');
  }, [selectedGroupId]);

  // Live posts for selected group
  useEffect(() => {
    if (!authReady || !profile || !selectedGroup) {
      setGroupPosts([]);
      return;
    }
    if (selectedGroup.privacy === 'Public' || isMember || selectedGroup.creatorId === profile.uid) {
      const gid = selectedGroup.id;
      setGroupPosts(getLocalGroupPosts(gid));
      const unsub = onSnapshot(
        query(collection(db, 'groups', gid, 'posts'), orderBy('createdAt', 'desc'), limit(50)),
        (snap) => {
          setGroupPosts(mergeByIdSorted(snap.docs.map((d) => d.data() as GroupPost), getLocalGroupPosts(gid)));
        },
        () => setGroupPosts(getLocalGroupPosts(gid))
      );
      return unsub;
    }
    setGroupPosts([]);
  }, [authReady, profile, selectedGroup, isMember]);

  const approvedPosts = useMemo(
    () =>
      groupPosts.filter(
        (gp) => !gp.status || gp.status === 'approved' || gp.authorId === profile?.uid
      ),
    [groupPosts, profile?.uid]
  );

  const pendingPosts = useMemo(
    () => groupPosts.filter((gp) => gp.status === 'pending'),
    [groupPosts]
  );

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!profile || !groupName.trim()) return;
    setCreateError('');
    setCreating(true);
    try {
      let coverMedia: MediaAttachment | undefined;
      if (coverFile) {
        coverMedia = await uploadMediaFile(coverFile, 'group');
      }
      const created = await createGroup({
        creator: profile,
        name: groupName,
        description: groupDesc,
        category: groupCategory,
        privacy: groupPrivacy,
        requiresPostApproval: requiresApproval,
        coverMedia,
      });
      setGroups((prev) => [created, ...prev.filter((g) => g.id !== created.id)]);
      setCreateOpen(false);
      setGroupName('');
      setGroupDesc('');
      setCoverFile(null);
      setRequiresApproval(false);
      setSelectedGroupId(created.id);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create group.');
    } finally {
      setCreating(false);
    }
  }

  const pollCheck = useMemo(
    () => (pollOpen ? validatePollInput(pollQuestion, pollOptions) : null),
    [pollOpen, pollQuestion, pollOptions]
  );

  async function handlePostInGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!profile || !selectedGroup) return;
    if (pollOpen && (!pollCheck || !pollCheck.valid)) return;
    if (!postText.trim() && postPhotos.length === 0 && !pollOpen) return;
    setPosting(true);
    setPendingNotice('');
    try {
      const uploaded: MediaAttachment[] = [];
      for (const f of postPhotos.slice(0, 4)) {
        const res = await uploadMediaFile(f, 'group');
        uploaded.push(res);
      }
      let poll: PostPoll | undefined;
      if (pollOpen && pollCheck?.valid) {
        poll = {
          question: pollQuestion.trim().slice(0, 200),
          options: pollCheck.cleanOptions.map((optText, idx) => ({
            id: `opt_${idx + 1}`,
            text: optText.slice(0, 120),
            votes: 0,
          })),
          votedUids: [],
          votesByUid: {},
        };
      }
      const needsApproval = Boolean(selectedGroup.requiresPostApproval && !isAdmin);
      await createGroupPost({
        groupId: selectedGroup.id,
        author: profile,
        text: postText,
        media: uploaded,
        poll,
        status: needsApproval ? 'pending' : 'approved',
      });
      setGroupPosts((prev) => mergeByIdSorted(prev, getLocalGroupPosts(selectedGroup.id)));
      setPostText('');
      setPostPhotos([]);
      setPollOpen(false);
      setPollQuestion('');
      setPollOptions(['', '']);
      if (needsApproval) {
        setPendingNotice('Your post has been submitted and is awaiting admin approval.');
      }
    } finally {
      setPosting(false);
    }
  }

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-6 py-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Groups Directory */}
        <div className="lg:col-span-4 bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-4 space-y-3 h-fit">
          <div className="flex items-center justify-between">
            <h1 className="text-xl font-extrabold flex items-center gap-2 text-[#050505] dark:text-[#E4E6EB]">
              <UsersRound className="w-5 h-5 text-[#0866FF]" />
              {t(language, 'groups')}
            </h1>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF] text-xs font-semibold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              New group
            </button>
          </div>

          {groups.length === 0 ? (
            <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] py-6 text-center">
              No groups created yet. Create one to bring people together.
            </p>
          ) : (
            <div className="space-y-1.5">
              {groups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setSelectedGroupId(g.id)}
                  className={`w-full p-2.5 rounded-xl text-left border flex items-center gap-3 transition-colors ${
                    selectedGroup?.id === g.id
                      ? 'bg-[#E7F3FF] dark:bg-[#0866FF]/20 border-[#0866FF]/30'
                      : 'border-black/5 dark:border-white/5 hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
                  }`}
                >
                  <div className="w-11 h-11 rounded-lg bg-[#0866FF]/15 dark:bg-[#3A3B3C] overflow-hidden flex items-center justify-center shrink-0">
                    {g.coverFileId ? (
                      <img
                        src={getMediaUrl(g.coverFileId)}
                        alt={g.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <UsersRound className="w-5 h-5 text-[#0866FF]" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-sm truncate text-[#050505] dark:text-[#E4E6EB]">
                      {g.name}
                    </p>
                    <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] flex items-center gap-1.5 mt-0.5">
                      {g.privacy === 'Public' ? (
                        <Globe className="w-3 h-3" />
                      ) : (
                        <Lock className="w-3 h-3" />
                      )}
                      <span>{g.privacy}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{g.memberCount} members</span>
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Active Group Workspace */}
        <div className="lg:col-span-8 space-y-4">
          {!selectedGroup ? (
            <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-10 text-center">
              <UsersRound className="w-10 h-10 mx-auto text-[#0866FF] mb-2" />
              <p className="text-base font-bold text-[#050505] dark:text-[#E4E6EB]">
                Select or create a group
              </p>
            </div>
          ) : (
            <>
              {/* Group Banner + Header */}
              <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 overflow-hidden">
                <div className="h-44 sm:h-52 bg-gradient-to-r from-[#0866FF] to-[#3B82F6] relative overflow-hidden">
                  {selectedGroup.coverFileId && (
                    <img
                      src={getMediaUrl(selectedGroup.coverFileId)}
                      alt={`${selectedGroup.name} cover`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>

                <div className="p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-extrabold text-[#050505] dark:text-[#E4E6EB]">
                        {selectedGroup.name}
                      </h2>
                      <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-0.5">
                        {selectedGroup.privacy} group · {selectedGroup.category} ·{' '}
                        <span className="tabular-nums">{selectedGroup.memberCount} members</span>
                        {selectedGroup.requiresPostApproval ? ' · Post approval enabled' : ''}
                      </p>
                      {selectedGroup.description && (
                        <p className="text-sm text-[#050505] dark:text-[#E4E6EB] mt-2">
                          {selectedGroup.description}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isMember && (
                        <>
                          <Link
                            to="/rooms"
                            className="px-3 py-2 rounded-lg bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF] text-xs font-semibold flex items-center gap-1.5"
                          >
                            <Video className="w-4 h-4" />
                            <span>Start Group Call</span>
                          </Link>
                          <Link
                            to="/live"
                            className="px-3 py-2 rounded-lg bg-[#FDE8EC] dark:bg-[#E41E3F]/20 text-[#E41E3F] text-xs font-semibold flex items-center gap-1.5"
                          >
                            <Radio className="w-4 h-4" />
                            <span>Go Live</span>
                          </Link>
                        </>
                      )}

                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() =>
                            void toggleGroupApprovalSetting(
                              selectedGroup.id,
                              !selectedGroup.requiresPostApproval
                            )
                          }
                          className={`px-3 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 border ${
                            selectedGroup.requiresPostApproval
                              ? 'bg-[#E7F3FF] dark:bg-[#0866FF]/20 border-[#0866FF]/30 text-[#0866FF]'
                              : 'bg-[#F0F2F5] dark:bg-[#3A3B3C] border-transparent text-[#050505] dark:text-[#E4E6EB]'
                          }`}
                        >
                          <ShieldCheck className="w-4 h-4" />
                          <span>
                            Post Approval: {selectedGroup.requiresPostApproval ? 'ON' : 'OFF'}
                          </span>
                        </button>
                      )}

                      {profile && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (isMember) {
                              await leaveGroup(selectedGroup.id, profile.uid);
                            } else {
                              await joinGroup(selectedGroup.id, profile);
                            }
                          }}
                          className={`px-4 py-2 rounded-lg text-sm font-semibold ${
                            isMember
                              ? 'bg-[#E4E6EB] dark:bg-[#3A3B3C] text-[#050505] dark:text-[#E4E6EB]'
                              : 'bg-[#0866FF] hover:bg-[#0756D6] text-white'
                          }`}
                        >
                          {isMember ? 'Joined (Leave)' : 'Join Group'}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Group Sub-tabs */}
                  <div className="flex items-center gap-1 pt-2 border-t border-black/10 dark:border-white/10">
                    <button
                      type="button"
                      onClick={() => setActiveTab('feed')}
                      className={`px-4 py-1.5 rounded-lg text-sm font-semibold transition-colors ${
                        activeTab === 'feed'
                          ? 'bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF]'
                          : 'text-[#65676B] dark:text-[#B0B3B8] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
                      }`}
                    >
                      Discussion
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('members')}
                      className={`px-4 py-1.5 rounded-lg text-sm font-semibold tabular-nums transition-colors ${
                        activeTab === 'members'
                          ? 'bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF]'
                          : 'text-[#65676B] dark:text-[#B0B3B8] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
                      }`}
                    >
                      Members ({members.length})
                    </button>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('pending')}
                        className={`px-4 py-1.5 rounded-lg text-sm font-semibold tabular-nums transition-colors ${
                          activeTab === 'pending'
                            ? 'bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF]'
                            : 'text-[#65676B] dark:text-[#B0B3B8] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]'
                        }`}
                      >
                        Pending ({pendingPosts.length})
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Feed Tab */}
              {activeTab === 'feed' && (
                <>
                  {isMember && (
                    <form
                      onSubmit={handlePostInGroup}
                      className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-4 space-y-3"
                    >
                      <textarea
                        rows={2}
                        value={postText}
                        onChange={(e) => setPostText(e.target.value)}
                        placeholder={`Write something in ${selectedGroup.name}...`}
                        className="w-full p-2.5 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
                      />

                      {postPhotos.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {postPhotos.map((file, idx) => (
                            <div key={`${file.name}-${idx}`} className="relative w-16 h-16 rounded-lg overflow-hidden">
                              <img
                                src={URL.createObjectURL(file)}
                                alt={file.name}
                                className="w-full h-full object-cover"
                              />
                              <button
                                type="button"
                                aria-label="Remove photo"
                                onClick={() => setPostPhotos((p) => p.filter((_, i) => i !== idx))}
                                className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-black/70 text-white flex items-center justify-center"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {pollOpen && (
                        <div className="rounded-xl border border-[#0866FF]/30 bg-[#F7F8FA] dark:bg-[#18191A] p-3 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-[#0866FF]">Group Poll</span>
                            <button
                              type="button"
                              onClick={() => setPollOpen(false)}
                              className="text-xs text-[#65676B] hover:underline"
                            >
                              Remove
                            </button>
                          </div>
                          <input
                            type="text"
                            value={pollQuestion}
                            onChange={(e) => setPollQuestion(e.target.value)}
                            placeholder="Ask members a question..."
                            maxLength={200}
                            className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#242526] text-sm text-[#050505] dark:text-[#E4E6EB] border border-black/10 dark:border-white/10"
                          />
                          <div className="space-y-1.5">
                            {pollOptions.map((opt, idx) => (
                              <input
                                key={idx}
                                type="text"
                                value={opt}
                                onChange={(e) =>
                                  setPollOptions((prev) =>
                                    prev.map((v, i) => (i === idx ? e.target.value : v))
                                  )
                                }
                                placeholder={`Option ${idx + 1}`}
                                maxLength={120}
                                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#242526] text-xs text-[#050505] dark:text-[#E4E6EB] border border-black/10 dark:border-white/10"
                              />
                            ))}
                            {pollOptions.length < 4 && (
                              <button
                                type="button"
                                onClick={() => setPollOptions((prev) => [...prev, ''])}
                                className="text-xs font-semibold text-[#0866FF] hover:underline"
                              >
                                + Add option
                              </button>
                            )}
                          </div>
                          {pollCheck && !pollCheck.valid && (
                            <p className="text-[11px] text-[#E41E3F]">{pollCheck.error}</p>
                          )}
                        </div>
                      )}

                      {pendingNotice && (
                        <p className="text-xs text-[#0866FF] bg-[#E7F3FF] dark:bg-[#0866FF]/20 px-3 py-2 rounded-lg">
                          {pendingNotice}
                        </p>
                      )}

                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-1">
                          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] cursor-pointer">
                            <ImagePlus className="w-4 h-4 text-[#45BD62]" />
                            <span>Add photos</span>
                            <input
                              type="file"
                              accept="image/*"
                              multiple
                              className="sr-only"
                              onChange={(e) => {
                                const picked = Array.from(e.target.files || []);
                                setPostPhotos((prev) => [...prev, ...picked].slice(0, 4));
                              }}
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => setPollOpen((v) => !v)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                              pollOpen
                                ? 'bg-[#E7F3FF] dark:bg-[#0866FF]/20 text-[#0866FF]'
                                : 'hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-[#65676B] dark:text-[#B0B3B8]'
                            }`}
                          >
                            <BarChart2 className="w-4 h-4 text-[#0866FF]" />
                            <span>Poll</span>
                          </button>
                        </div>

                        <button
                          type="submit"
                          disabled={
                            posting ||
                            (pollOpen
                              ? !pollCheck?.valid
                              : !postText.trim() && postPhotos.length === 0)
                          }
                          className="px-4 py-1.5 rounded-lg bg-[#0866FF] text-white text-xs font-semibold disabled:opacity-50"
                        >
                          {posting ? 'Posting...' : 'Post to group'}
                        </button>
                      </div>
                    </form>
                  )}

                  {selectedGroup.privacy === 'Private' && !isMember ? (
                    <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-8 text-center">
                      <Lock className="w-8 h-8 mx-auto text-[#65676B] dark:text-[#B0B3B8] mb-2" />
                      <p className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB]">
                        This group is Private
                      </p>
                      <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] mt-1">
                        Join the group to view discussions and post with members.
                      </p>
                    </div>
                  ) : approvedPosts.length === 0 ? (
                    <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-8 text-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
                      No group posts yet.
                    </div>
                  ) : (
                    approvedPosts.map((gp) => {
                      const canDelete = Boolean(isAdmin || gp.authorId === profile?.uid);
                      return (
                        <div
                          key={gp.id}
                          className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-4 space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <Link to={`/profile/${gp.authorId}`}>
                                <Avatar
                                  name={usersById[gp.authorId]?.name || gp.authorName}
                                  fileId={usersById[gp.authorId]?.avatarFileId ?? gp.authorAvatarFileId}
                                  size="sm"
                                />
                              </Link>
                              <div>
                                <Link
                                  to={`/profile/${gp.authorId}`}
                                  className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB] hover:underline inline-flex items-center gap-1"
                                >
                                  <span>{usersById[gp.authorId]?.name || gp.authorName}</span>
                                  {usersById[gp.authorId]?.isVerified && (
                                    <VerifiedBadge className="w-3.5 h-3.5" />
                                  )}
                                </Link>
                                <p className="text-xs text-[#65676B] dark:text-[#B0B3B8] flex items-center gap-1.5">
                                  <span>{formatRelativeTime(timestampToMs(gp.createdAt), language)}</span>
                                  {gp.status === 'pending' && (
                                    <span className="text-[#F59E0B] font-semibold inline-flex items-center gap-0.5">
                                      · <Clock className="w-3 h-3" /> Pending approval
                                    </span>
                                  )}
                                </p>
                              </div>
                            </div>

                            {canDelete && (
                              <button
                                type="button"
                                aria-label="Delete group post"
                                onClick={() => void deleteGroupPost(selectedGroup.id, gp)}
                                className="p-1.5 rounded-lg text-[#E41E3F] hover:bg-[#E41E3F]/10"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>

                          {gp.text && (
                            <p className="text-sm text-[#050505] dark:text-[#E4E6EB] whitespace-pre-wrap">
                              {gp.text}
                            </p>
                          )}

                          {gp.poll && (
                            <PollCard
                              poll={gp.poll}
                              currentUid={profile?.uid || ''}
                              onVote={async (optionId) => {
                                if (!profile) return;
                                await voteOnGroupPoll(
                                  selectedGroup.id,
                                  gp.id,
                                  gp.poll!,
                                  profile.uid,
                                  optionId
                                );
                              }}
                            />
                          )}

                          {gp.media && gp.media.length > 0 && (
                            <div
                              className={`grid gap-1 rounded-xl overflow-hidden ${
                                gp.media.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                              }`}
                            >
                              {gp.media.map((m) => (
                                <img
                                  key={m.fileId}
                                  src={getMediaUrl(m.fileId)}
                                  alt="Group attachment"
                                  referrerPolicy="no-referrer"
                                  className="w-full max-h-80 object-cover"
                                />
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </>
              )}

              {/* Members Tab */}
              {activeTab === 'members' && (
                <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-4 space-y-3">
                  <h3 className="text-base font-bold text-[#050505] dark:text-[#E4E6EB]">
                    Group Members ({members.length})
                  </h3>
                  {members.length === 0 ? (
                    <p className="text-sm text-[#65676B] dark:text-[#B0B3B8]">No members yet.</p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {members.map((m) => {
                        const u = usersById[m.uid];
                        return (
                          <Link
                            key={m.uid}
                            to={`/profile/${m.uid}`}
                            className="flex items-center gap-3 p-2.5 rounded-xl border border-black/5 dark:border-white/5 hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] transition-colors"
                          >
                            <Avatar
                              name={u?.name || m.name}
                              fileId={u?.avatarFileId ?? m.avatarFileId}
                              size="md"
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB] truncate">
                                {u?.name || m.name}
                              </p>
                              <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                                {m.role === 'admin' || m.uid === selectedGroup.creatorId
                                  ? 'Group Admin'
                                  : 'Member'}
                              </p>
                            </div>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Admin Pending Approval Tab */}
              {activeTab === 'pending' && isAdmin && (
                <div className="space-y-3">
                  {pendingPosts.length === 0 ? (
                    <div className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-8 text-center text-sm text-[#65676B] dark:text-[#B0B3B8]">
                      No posts waiting for approval.
                    </div>
                  ) : (
                    pendingPosts.map((gp) => (
                      <div
                        key={gp.id}
                        className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <Avatar name={gp.authorName} fileId={gp.authorAvatarFileId} size="sm" />
                            <div>
                              <p className="text-sm font-bold text-[#050505] dark:text-[#E4E6EB]">
                                {gp.authorName}
                              </p>
                              <p className="text-xs text-[#65676B] dark:text-[#B0B3B8]">
                                {formatRelativeTime(timestampToMs(gp.createdAt), language)}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => void approveGroupPost(selectedGroup.id, gp.id)}
                              className="px-3 py-1.5 rounded-lg bg-[#0866FF] text-white text-xs font-semibold flex items-center gap-1"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => void deleteGroupPost(selectedGroup.id, gp)}
                              className="px-3 py-1.5 rounded-lg bg-[#E41E3F]/10 text-[#E41E3F] text-xs font-semibold flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Decline
                            </button>
                          </div>
                        </div>

                        {gp.text && (
                          <p className="text-sm text-[#050505] dark:text-[#E4E6EB] whitespace-pre-wrap">
                            {gp.text}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Create Group Modal */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create Group"
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-black/10 dark:border-white/10">
              <h2 className="text-base font-bold text-[#050505] dark:text-[#E4E6EB]">
                Create New Group
              </h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setCreateOpen(false)}
                className="w-8 h-8 rounded-full bg-[#E4E6EB] dark:bg-[#3A3B3C] flex items-center justify-center text-[#050505] dark:text-[#E4E6EB]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateGroup} className="p-4 space-y-3 max-h-[80vh] overflow-y-auto">
              <input
                type="text"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Group name"
                required
                className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
              />
              <textarea
                rows={3}
                value={groupDesc}
                onChange={(e) => setGroupDesc(e.target.value)}
                placeholder="What is this group about?"
                className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={groupCategory}
                  onChange={(e) => setGroupCategory(e.target.value)}
                  placeholder="Category"
                  className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
                />
                <select
                  value={groupPrivacy}
                  onChange={(e) => setGroupPrivacy(e.target.value as 'Public' | 'Private')}
                  className="w-full px-3 py-2 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none"
                >
                  <option value="Public">Public</option>
                  <option value="Private">Private</option>
                </select>
              </div>

              <label className="flex items-center gap-2 p-3 rounded-lg border border-dashed border-black/15 dark:border-white/15 cursor-pointer text-xs font-semibold text-[#050505] dark:text-[#E4E6EB]">
                <ImagePlus className="w-4 h-4 text-[#0866FF]" />
                <span className="truncate">
                  {coverFile ? coverFile.name : 'Upload group cover photo (optional)'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => setCoverFile(e.target.files?.[0] || null)}
                />
              </label>

              <label className="flex items-center gap-2 text-xs font-medium text-[#050505] dark:text-[#E4E6EB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={requiresApproval}
                  onChange={(e) => setRequiresApproval(e.target.checked)}
                  className="rounded accent-[#0866FF]"
                />
                <span>Require admin approval before member posts appear</span>
              </label>

              {createError && (
                <p className="text-xs text-[#E41E3F] bg-[#E41E3F]/10 px-3 py-2 rounded-lg">
                  {createError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 rounded-lg text-sm font-semibold text-[#65676B] dark:text-[#B0B3B8]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 rounded-lg bg-[#0866FF] hover:bg-[#0756D6] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {creating ? 'Creating...' : 'Create'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
