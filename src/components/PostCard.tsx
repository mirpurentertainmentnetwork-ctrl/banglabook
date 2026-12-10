import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bookmark,
  CalendarClock,
  Edit2,
  Globe,
  ImagePlus,
  Lock,
  MessageSquare,
  MoreHorizontal,
  Send,
  Share2,
  Smile,
  ThumbsUp,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { db } from '../firebase';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { uploadMediaFile } from '../services/api';
import {
  addPostComment,
  createPost,
  deletePostAndMedia,
  deletePostComment,
  editPostText,
  togglePostReaction,
  toggleSavedItem,
  voteOnPostPoll,
} from '../services/firestoreService';
import type { Post, PostComment, PostReaction, ReactionType } from '../types/banglabook';
import {
  aggregateReactions,
  formatRelativeTime,
  getMediaUrl,
  REACTION_META,
  timestampToMs,
} from '../utils/banglabookLogic';
import { findStickerById } from '../utils/stickers';
import { t } from '../utils/i18n';
import { Avatar } from './Avatar';
import { LinkPreviewCard } from './LinkPreviewCard';
import { PollCard } from './PollCard';
import { StickerPicker } from './StickerPicker';
import { VerifiedBadge } from './VerifiedBadge';

interface PostCardProps {
  post: Post;
  onDeleted?: (postId: string) => void;
  onUpdated?: (post: Post) => void;
}

const REACTION_LIST: ReactionType[] = ['like', 'love', 'care', 'haha', 'wow', 'sad', 'angry'];

export function PostCard({ post, onDeleted, onUpdated }: PostCardProps) {
  const { profile, authReady } = useAuth();
  const { language, usersById, savedItemIds } = useApp();

  const [menuOpen, setMenuOpen] = useState(false);
  const [savingBookmark, setSavingBookmark] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(post.text);
  const [savingEdit, setSavingEdit] = useState(false);

  const [reactionPickerOpen, setReactionPickerOpen] = useState(false);
  const [myReaction, setMyReaction] = useState<ReactionType | null>(null);
  const [localCounts, setLocalCounts] = useState(post.reactionCounts);
  const [showComments, setShowComments] = useState(false);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [commentImage, setCommentImage] = useState<File | null>(null);
  const [commentStickerOpen, setCommentStickerOpen] = useState(false);
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const [sendingComment, setSendingComment] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [failedMedia, setFailedMedia] = useState<Record<string, boolean>>({});

  const pickerTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    setLocalCounts(post.reactionCounts);
  }, [post.reactionCounts]);

  useEffect(() => {
    setFailedMedia({});
  }, [post.media]);

  // Listen to reactions on this post
  useEffect(() => {
    if (!authReady || !profile) return;
    const unsub = onSnapshot(
      collection(db, 'post_interactions', post.id, 'reactions'),
      (snap) => {
        const mine = snap.docs.find((d) => d.id === profile.uid);
        setMyReaction(mine ? (mine.data() as PostReaction).type : null);
      },
      (err) => console.warn('Reactions listener offline:', err)
    );
    return unsub;
  }, [authReady, profile, post.id]);

  // Listen to comments when expanded
  useEffect(() => {
    if (!authReady || !profile || !showComments) return;
    const unsub = onSnapshot(
      query(collection(db, 'post_interactions', post.id, 'comments'), orderBy('createdAt', 'asc')),
      (snap) => {
        setComments(snap.docs.map((d) => d.data() as PostComment));
      },
      (err) => console.warn('Comments listener offline:', err)
    );
    return unsub;
  }, [authReady, profile, post.id, showComments]);

  const author = usersById[post.authorId];
  const authorName = author?.name || post.authorName;
  const authorAvatar = author?.avatarFileId ?? post.authorAvatarFileId;
  const isAuthor = profile?.uid === post.authorId;
  const isSaved = savedItemIds.has(`post_${post.id}`);

  const reactionSummary = aggregateReactions(localCounts);

  async function handleToggleBookmark() {
    if (!profile || savingBookmark) return;
    setSavingBookmark(true);
    try {
      await toggleSavedItem(
        profile.uid,
        {
          itemId: post.id,
          itemType: 'post',
          collectionName: 'Favorites',
          title: post.text?.trim() || `${authorName}'s post`,
          subtitle: `${authorName} · ${post.audience}`,
          mediaFileId: post.media?.[0]?.fileId || post.sharedPostMediaFileId,
          authorName,
          sourceUrl: `/profile/${post.authorId}`,
        },
        isSaved
      );
    } finally {
      setSavingBookmark(false);
    }
  }

  async function handleSelectReaction(type: ReactionType) {
    if (!profile) return;
    setReactionPickerOpen(false);
    const nextType = myReaction === type ? null : type;
    const updated = await togglePostReaction({
      post: { ...post, reactionCounts: localCounts },
      user: profile,
      prevType: myReaction,
      nextType,
    });
    setMyReaction(nextType);
    setLocalCounts(updated);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editText.trim() && post.media.length === 0) return;
    setSavingEdit(true);
    try {
      await editPostText(post, editText);
      setEditing(false);
      onUpdated?.({ ...post, text: editText });
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDelete() {
    setMenuOpen(false);
    await deletePostAndMedia(post);
    onDeleted?.(post.id);
  }

  async function handleAddComment(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    if (!commentText.trim() && !commentImage) return;

    setSendingComment(true);
    try {
      let imageFileId: string | undefined;
      if (commentImage) {
        const uploaded = await uploadMediaFile(commentImage, 'comment');
        imageFileId = uploaded.fileId;
      }
      await addPostComment({
        post,
        author: profile,
        text: commentText,
        imageFileId,
        parentCommentId: replyToId || undefined,
      });
      setCommentText('');
      setCommentImage(null);
      setReplyToId(null);
    } finally {
      setSendingComment(false);
    }
  }

  async function handleSendStickerComment(stickerId: string) {
    if (!profile || sendingComment) return;
    setSendingComment(true);
    try {
      await addPostComment({
        post,
        author: profile,
        text: '',
        stickerId,
        parentCommentId: replyToId || undefined,
      });
      setReplyToId(null);
      setCommentStickerOpen(false);
    } finally {
      setSendingComment(false);
    }
  }

  async function handleShareToFeed() {
    if (!profile || sharing) return;
    setSharing(true);
    try {
      await createPost({
        author: profile,
        text: `Shared ${authorName}'s post`,
        media: [],
        audience: 'Public',
        sharedPost: post,
      });
    } finally {
      setSharing(false);
    }
  }

  const rootComments = comments.filter((c) => !c.parentCommentId);
  const repliesByParent = comments.reduce<Record<string, PostComment[]>>((acc, c) => {
    if (c.parentCommentId) {
      acc[c.parentCommentId] = acc[c.parentCommentId] || [];
      acc[c.parentCommentId].push(c);
    }
    return acc;
  }, {});

  return (
    <article className="bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-xs mb-4">
      {/* Header */}
      <div className="flex items-start justify-between px-4 pt-3 pb-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Link to={`/profile/${post.authorId}`} className="shrink-0">
            <Avatar name={authorName} fileId={authorAvatar} size="md" />
          </Link>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1 text-sm">
              <Link
                to={`/profile/${post.authorId}`}
                className="font-bold text-[#050505] dark:text-[#E4E6EB] hover:underline truncate"
              >
                {authorName}
              </Link>
              {(author?.isVerified || post.authorVerified) && <VerifiedBadge />}
              {post.feeling && (
                <span className="text-[#65676B] dark:text-[#B0B3B8]">
                  is feeling {post.feeling}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-xs text-[#65676B] dark:text-[#B0B3B8]">
              <span>{formatRelativeTime(timestampToMs(post.createdAt), language)}</span>
              <span aria-hidden="true">·</span>
              <span title={post.audience} className="inline-flex items-center">
                {post.audience === 'Public' && <Globe className="w-3.5 h-3.5" />}
                {post.audience === 'Friends' && <Users className="w-3.5 h-3.5" />}
                {post.audience === 'Only Me' && <Lock className="w-3.5 h-3.5" />}
              </span>
              {post.scheduledAtMs && Date.now() < post.scheduledAtMs && (
                <span className="ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-600 dark:text-purple-300 font-semibold text-[11px]">
                  <CalendarClock className="w-3 h-3" />
                  <span>Scheduled: {new Date(post.scheduledAtMs).toLocaleString()}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {profile && (
            <button
              type="button"
              disabled={savingBookmark}
              aria-label={isSaved ? 'Remove post from Saved' : 'Save post'}
              title={isSaved ? 'Saved' : 'Save post'}
              onClick={handleToggleBookmark}
              className={`w-9 h-9 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center transition-colors ${
                isSaved ? 'text-[#0866FF]' : 'text-[#65676B] dark:text-[#B0B3B8]'
              }`}
            >
              <Bookmark className="w-4 h-4" fill={isSaved ? 'currentColor' : 'none'} />
            </button>
          )}

          {isAuthor && (
            <div className="relative">
              <button
                type="button"
                aria-label={`Post options for ${post.id}`}
                onClick={() => setMenuOpen((o) => !o)}
                className="w-9 h-9 rounded-full hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] flex items-center justify-center text-[#65676B] dark:text-[#B0B3B8]"
              >
                <MoreHorizontal className="w-5 h-5" />
              </button>
              {menuOpen && (
                <div className="absolute right-0 mt-1 w-44 bg-white dark:bg-[#242526] rounded-xl border border-black/10 dark:border-white/10 shadow-lg p-1.5 z-20">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setEditText(post.text);
                      setEditing(true);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-[#050505] dark:text-[#E4E6EB] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                  >
                    <Edit2 className="w-4 h-4" />
                    {t(language, 'editPost')}
                  </button>
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-[#E41E3F] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
                  >
                    <Trash2 className="w-4 h-4" />
                    {t(language, 'deletePost')}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Text Body or Inline Edit */}
      {editing ? (
        <form onSubmit={handleSaveEdit} className="px-4 pb-3 space-y-2">
          <textarea
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            rows={3}
            maxLength={5000}
            className="w-full p-2.5 rounded-lg bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-[#050505] dark:text-[#E4E6EB] focus:outline-none focus:ring-2 focus:ring-[#0866FF]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[#65676B] dark:text-[#B0B3B8] hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C]"
            >
              {t(language, 'cancel')}
            </button>
            <button
              type="submit"
              disabled={savingEdit}
              className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-[#0866FF] text-white"
            >
              {savingEdit ? 'Saving...' : t(language, 'save')}
            </button>
          </div>
        </form>
      ) : (
        <>
          {post.text && (
            <p className="px-4 pb-3 text-[15px] leading-relaxed text-[#050505] dark:text-[#E4E6EB] whitespace-pre-wrap break-words">
              {post.text}
            </p>
          )}
          {(post.linkPreview || post.text) && (
            <div className="px-4 pb-3">
              <LinkPreviewCard preview={post.linkPreview} textToScan={post.text} />
            </div>
          )}
          {post.poll && profile && (
            <div className="px-4 pb-3">
              <PollCard
                poll={post.poll}
                currentUid={profile.uid}
                onVote={async (optionId) => {
                  const updated = await voteOnPostPoll(post, profile.uid, optionId);
                  if (updated) onUpdated?.({ ...post, poll: updated });
                }}
              />
            </div>
          )}
        </>
      )}

      {/* Shared Post Preview */}
      {post.sharedPostId && (
        <div className="mx-4 mb-3 rounded-xl border border-black/10 dark:border-white/10 p-3 bg-[#F0F2F5]/60 dark:bg-[#18191A]/50">
          <p className="text-xs font-bold text-[#050505] dark:text-[#E4E6EB] mb-1">
            {post.sharedPostAuthorName}
          </p>
          {post.sharedPostText && (
            <p className="text-sm text-[#65676B] dark:text-[#B0B3B8] line-clamp-4">
              {post.sharedPostText}
            </p>
          )}
          {post.sharedPostMediaFileId && (
            <img
              src={getMediaUrl(post.sharedPostMediaFileId)}
              alt="Shared media"
              referrerPolicy="no-referrer"
              className="mt-2 w-full max-h-64 object-cover rounded-lg"
            />
          )}
        </div>
      )}

      {/* Media Grid */}
      {post.media && post.media.length > 0 && (
        <div
          className={`grid gap-0.5 bg-black/5 dark:bg-black/30 overflow-hidden ${
            post.media.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
          }`}
        >
          {post.media.map((item) => {
            const url = getMediaUrl(item.fileId);
            if (item.type === 'video') {
              return failedMedia[item.fileId] ? (
                <div
                  key={item.fileId}
                  className="h-56 flex flex-col items-center justify-center gap-2 bg-[#F0F2F5] dark:bg-[#3A3B3C] text-xs text-[#65676B] dark:text-[#B0B3B8] p-4"
                >
                  <span>Unable to load video stream</span>
                  <button
                    type="button"
                    onClick={() => setFailedMedia((prev) => ({ ...prev, [item.fileId]: false }))}
                    className="px-3 py-1 rounded-md bg-[#0866FF] text-white font-semibold"
                  >
                    Retry
                  </button>
                </div>
              ) : (
                <video
                  key={item.fileId}
                  src={url}
                  controls
                  playsInline
                  preload="metadata"
                  onError={() => setFailedMedia((prev) => ({ ...prev, [item.fileId]: true }))}
                  className="w-full max-h-[500px] bg-black"
                />
              );
            }
            if (item.type === 'audio') {
              return (
                <div key={item.fileId} className="p-4 bg-[#F0F2F5] dark:bg-[#3A3B3C]">
                  <audio src={url} controls className="w-full" />
                </div>
              );
            }
            return failedMedia[item.fileId] ? (
              <div
                key={item.fileId}
                className="h-56 flex flex-col items-center justify-center gap-2 bg-[#F0F2F5] dark:bg-[#3A3B3C] text-xs text-[#65676B] dark:text-[#B0B3B8] p-4"
              >
                <span>Image failed to load</span>
                <button
                  type="button"
                  onClick={() => setFailedMedia((prev) => ({ ...prev, [item.fileId]: false }))}
                  className="px-3 py-1 rounded-md bg-[#0866FF] text-white font-semibold"
                >
                  Retry
                </button>
              </div>
            ) : (
              <img
                key={item.fileId}
                src={url}
                alt={`Post media by ${authorName}`}
                referrerPolicy="no-referrer"
                onError={() => setFailedMedia((prev) => ({ ...prev, [item.fileId]: true }))}
                className="w-full max-h-[520px] object-cover"
              />
            );
          })}
        </div>
      )}

      {/* Reaction & Comment Counts Bar */}
      {(reactionSummary.total > 0 || post.commentCount > 0 || post.shareCount > 0) && (
        <div className="flex items-center justify-between px-4 py-2 text-xs text-[#65676B] dark:text-[#B0B3B8]">
          <div className="flex items-center gap-1.5">
            {reactionSummary.topTypes.length > 0 && (
              <span className="inline-flex items-center -space-x-1">
                {reactionSummary.topTypes.map((rt) => (
                  <span key={rt} className="text-sm leading-none">
                    {REACTION_META[rt].emoji}
                  </span>
                ))}
              </span>
            )}
            {reactionSummary.total > 0 && (
              <span className="tabular-nums">{reactionSummary.total}</span>
            )}
          </div>
          <div className="flex items-center gap-3 tabular-nums">
            {post.commentCount > 0 && (
              <button
                type="button"
                onClick={() => setShowComments((v) => !v)}
                className="hover:underline"
              >
                {post.commentCount} {t(language, 'comment').toLowerCase()}
              </button>
            )}
            {post.shareCount > 0 && (
              <span>
                {post.shareCount} {t(language, 'share').toLowerCase()}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Action Buttons Row */}
      <div className="mx-4 py-1 border-t border-black/10 dark:border-white/10 grid grid-cols-3 gap-1">
        {/* Like + Hover Reaction Picker */}
        <div
          className="relative"
          onMouseEnter={() => {
            if (pickerTimeoutRef.current) window.clearTimeout(pickerTimeoutRef.current);
            setReactionPickerOpen(true);
          }}
          onMouseLeave={() => {
            pickerTimeoutRef.current = window.setTimeout(() => setReactionPickerOpen(false), 220);
          }}
        >
          {reactionPickerOpen && (
            <div className="absolute bottom-full left-0 mb-1.5 flex items-center gap-1 bg-white dark:bg-[#242526] border border-black/10 dark:border-white/10 rounded-full shadow-lg px-2 py-1.5 z-30">
              {REACTION_LIST.map((rt) => (
                <button
                  key={rt}
                  type="button"
                  aria-label={REACTION_META[rt].labelEn}
                  onClick={() => handleSelectReaction(rt)}
                  className="w-8 h-8 rounded-full hover:scale-125 transition-transform flex items-center justify-center text-xl"
                >
                  {REACTION_META[rt].emoji}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => handleSelectReaction(myReaction || 'like')}
            className={`w-full py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              myReaction
                ? REACTION_META[myReaction].colorClass
                : 'text-[#65676B] dark:text-[#B0B3B8]'
            }`}
          >
            {myReaction ? (
              <>
                <span>{REACTION_META[myReaction].emoji}</span>
                <span>
                  {language === 'bn'
                    ? REACTION_META[myReaction].labelBn
                    : REACTION_META[myReaction].labelEn}
                </span>
              </>
            ) : (
              <>
                <ThumbsUp className="w-4 h-4" />
                <span>{t(language, 'like')}</span>
              </>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setShowComments((v) => !v)}
          className="w-full py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-sm font-semibold text-[#65676B] dark:text-[#B0B3B8] flex items-center justify-center gap-1.5 transition-colors"
        >
          <MessageSquare className="w-4 h-4" />
          <span>{t(language, 'comment')}</span>
        </button>

        <button
          type="button"
          disabled={sharing}
          onClick={handleShareToFeed}
          className="w-full py-2 rounded-lg hover:bg-[#F0F2F5] dark:hover:bg-[#3A3B3C] text-sm font-semibold text-[#65676B] dark:text-[#B0B3B8] flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
        >
          <Share2 className="w-4 h-4" />
          <span>{sharing ? 'Sharing...' : t(language, 'share')}</span>
        </button>
      </div>

      {/* Comments & Nested Replies Section */}
      {showComments && (
        <div className="px-4 pt-2 pb-3 border-t border-black/10 dark:border-white/10 space-y-3">
          {rootComments.map((c) => {
            const cAuthor = usersById[c.authorId];
            const replies = repliesByParent[c.id] || [];
            return (
              <div key={c.id} className="space-y-2">
                <div className="flex items-start gap-2">
                  <Link to={`/profile/${c.authorId}`}>
                    <Avatar
                      name={cAuthor?.name || c.authorName}
                      fileId={cAuthor?.avatarFileId ?? c.authorAvatarFileId}
                      size="xs"
                    />
                  </Link>
                  <div className="flex-1 min-w-0">
                    <div className="inline-block max-w-full rounded-2xl bg-[#F0F2F5] dark:bg-[#3A3B3C] px-3 py-2">
                      <Link
                        to={`/profile/${c.authorId}`}
                        className="text-xs font-bold text-[#050505] dark:text-[#E4E6EB] hover:underline block"
                      >
                        {cAuthor?.name || c.authorName}
                      </Link>
                      {c.text && (
                        <p className="text-sm text-[#050505] dark:text-[#E4E6EB] break-words">
                          {c.text}
                        </p>
                      )}
                      {(() => {
                        const stk = findStickerById(c.stickerId);
                        if (!stk) return null;
                        return (
                          <div className={`mt-1 inline-flex flex-col items-center px-4 py-2 rounded-xl bg-gradient-to-br ${stk.bg} text-white shadow-sm`}>
                            <span className="text-2xl">{stk.emoji}</span>
                            <span className="text-[11px] font-bold">{stk.text}</span>
                          </div>
                        );
                      })()}
                      {c.imageFileId && (
                        <img
                          src={getMediaUrl(c.imageFileId)}
                          alt="Comment attachment"
                          referrerPolicy="no-referrer"
                          className="mt-1.5 max-h-44 rounded-lg object-cover"
                        />
                      )}
                    </div>
                    <div className="flex items-center gap-3 px-2 mt-0.5 text-[11px] font-semibold text-[#65676B] dark:text-[#B0B3B8]">
                      <span>{formatRelativeTime(timestampToMs(c.createdAt), language)}</span>
                      <button
                        type="button"
                        onClick={() => setReplyToId(c.id)}
                        className="hover:underline"
                      >
                        {t(language, 'reply')}
                      </button>
                      {(c.authorId === profile?.uid || isAuthor) && (
                        <button
                          type="button"
                          onClick={() => deletePostComment(post, c.id)}
                          className="hover:underline text-[#E41E3F]"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Nested Replies */}
                {replies.length > 0 && (
                  <div className="pl-9 space-y-2">
                    {replies.map((r) => {
                      const rAuthor = usersById[r.authorId];
                      return (
                        <div key={r.id} className="flex items-start gap-2">
                          <Avatar
                            name={rAuthor?.name || r.authorName}
                            fileId={rAuthor?.avatarFileId ?? r.authorAvatarFileId}
                            size="xs"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="inline-block max-w-full rounded-2xl bg-[#F0F2F5] dark:bg-[#3A3B3C] px-3 py-1.5">
                              <Link
                                to={`/profile/${r.authorId}`}
                                className="text-xs font-bold text-[#050505] dark:text-[#E4E6EB] hover:underline block"
                              >
                                {rAuthor?.name || r.authorName}
                              </Link>
                              <p className="text-xs text-[#050505] dark:text-[#E4E6EB] break-words">
                                {r.text}
                              </p>
                              {r.imageFileId && (
                                <img
                                  src={getMediaUrl(r.imageFileId)}
                                  alt="Reply attachment"
                                  referrerPolicy="no-referrer"
                                  className="mt-1 max-h-36 rounded-lg object-cover"
                                />
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          {/* Comment Input */}
          <form onSubmit={handleAddComment} className="flex items-start gap-2 pt-1">
            <Avatar name={profile?.name} fileId={profile?.avatarFileId} size="xs" />
            <div className="flex-1 space-y-1.5">
              {replyToId && (
                <div className="flex items-center justify-between text-[11px] text-[#0866FF] px-2">
                  <span>Replying to comment</span>
                  <button
                    type="button"
                    onClick={() => setReplyToId(null)}
                    className="hover:underline"
                  >
                    Cancel
                  </button>
                </div>
              )}
              <div className="relative flex items-center gap-1.5 bg-[#F0F2F5] dark:bg-[#3A3B3C] rounded-full px-3 py-1.5">
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder={t(language, 'writeComment')}
                  className="flex-1 bg-transparent text-sm text-[#050505] dark:text-[#E4E6EB] placeholder-[#65676B] dark:placeholder-[#B0B3B8] focus:outline-none"
                />
                <button
                  type="button"
                  title="Stickers & Emoji"
                  onClick={() => setCommentStickerOpen((o) => !o)}
                  className="text-[#65676B] dark:text-[#B0B3B8] hover:text-[#0866FF]"
                >
                  <Smile className="w-4 h-4" />
                </button>
                <label
                  title="Attach image"
                  className="cursor-pointer text-[#65676B] dark:text-[#B0B3B8] hover:text-[#0866FF]"
                >
                  <ImagePlus className="w-4 h-4" />
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => setCommentImage(e.target.files?.[0] || null)}
                  />
                </label>
                <button
                  type="submit"
                  disabled={sendingComment}
                  aria-label="Send comment"
                  className="text-[#0866FF] disabled:opacity-40"
                >
                  <Send className="w-4 h-4" />
                </button>
                {commentStickerOpen && (
                  <div className="absolute bottom-full right-0 mb-2">
                    <StickerPicker
                      onSelectEmoji={(em) => setCommentText((prev) => prev + em)}
                      onSelectSticker={handleSendStickerComment}
                      onClose={() => setCommentStickerOpen(false)}
                    />
                  </div>
                )}
              </div>
              {commentImage && (
                <div className="flex items-center gap-2 text-xs text-[#65676B] dark:text-[#B0B3B8] px-2">
                  <span className="truncate">{commentImage.name}</span>
                  <button
                    type="button"
                    onClick={() => setCommentImage(null)}
                    className="text-[#E41E3F]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </form>
        </div>
      )}
    </article>
  );
}
