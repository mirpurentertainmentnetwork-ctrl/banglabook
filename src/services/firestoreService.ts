import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  increment,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AiMessage,
  AudienceType,
  AudioRoomItem,
  AudioRoomParticipant,
  BanglabookPage,
  CallSession,
  CallStatus,
  CallType,
  GroupItem,
  GroupPost,
  LanguageCode,
  LinkPreviewData,
  Listing,
  ListingCondition,
  LiveCoHostRequest,
  LiveComment,
  LiveReaction,
  LiveStreamItem,
  MarketplaceListing,
  MediaAttachment,
  NotificationItem,
  PagePost,
  Post,
  PostComment,
  PostPoll,
  ReactionCounts,
  ReactionType,
  RoomItem,
  RoomMessage,
  RoomParticipant,
  SavedItem,
  SavedItemType,
  StarTransaction,
  Story,
  StoryHighlight,
  ThemeMode,
  UserProfile,
  UserSessionInfo,
  VerificationRequest,
  VideoComment,
  VideoItem,
  VideoKind,
} from '../types/banglabook';
import {
  applyPollVote,
  applyReactionDelta,
  getConversationId,
  getPairId,
  isValidFirebaseId,
  matchesUserSearch,
  normalizeSearchQuery,
  sanitizeUsername,
  timestampToMs,
} from '../utils/banglabookLogic';
import {
  buildCallChannelName,
  formatCallDuration,
  mapUidToAgoraNumber,
} from '../utils/agoraLogic';
import { backupMessageToTelegram, backupPostToTelegram, deleteTelegramBackupMessages } from './api';
import {
  getCachedUsersList,
  getLocalPosts,
  isFirestoreUnavailableError,
  patchCachedUserProfile,
  removeLocalGroupPost,
  removeLocalListing,
  removeLocalPost,
  removeLocalVideo,
  saveLocalGroup,
  saveLocalGroupPost,
  saveLocalListing,
  saveLocalPage,
  saveLocalPost,
  saveLocalStory,
  saveLocalVideo,
  updateLocalListingStatus,
  updateLocalPost,
  upsertCachedUserProfile,
} from '../utils/localCache';

export function getPostCollectionPath(audience: AudienceType, authorId: string): string {
  if (audience === 'Friends') return `users/${authorId}/friends_posts`;
  if (audience === 'Only Me') return `users/${authorId}/private_posts`;
  return 'posts';
}

export async function ensureUserProfile(params: {
  uid: string;
  name: string;
  email: string;
}): Promise<UserProfile> {
  const userPath = `users/${params.uid}`;
  const cleanName =
    (params.name || params.email.split('@')[0] || 'Banglabook User').trim().slice(0, 100) ||
    'Banglabook User';
  const fallbackProfile: UserProfile = {
    uid: params.uid,
    name: cleanName,
    nameLower: cleanName.toLowerCase(),
    username: sanitizeUsername(cleanName, params.uid),
    avatarFileId: '',
    coverFileId: '',
    bio: '',
    work: '',
    education: '',
    hometown: '',
    relationshipStatus: '',
    defaultAudience: 'Public',
    language: 'en',
    theme: 'light',
    visibility: 'public',
  };

  try {
    const snap = await getDoc(doc(db, 'users', params.uid));
    if (snap.exists()) {
      const existing = snap.data() as UserProfile;
      const resolvedName = (existing.name || cleanName).trim().slice(0, 100) || cleanName;
      const resolvedLower = resolvedName.toLowerCase();
      const resolvedUsername = existing.username || sanitizeUsername(resolvedName, params.uid);

      const patchPayload: Record<string, unknown> = {
        lastActiveAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (!existing.name) patchPayload.name = resolvedName;
      if (existing.nameLower !== resolvedLower) patchPayload.nameLower = resolvedLower;
      if (!existing.username) patchPayload.username = resolvedUsername;

      try {
        await updateDoc(doc(db, 'users', params.uid), patchPayload);
      } catch (updateErr) {
        console.warn('Non-fatal user profile touch error:', updateErr);
      }

      return upsertCachedUserProfile({
        ...existing,
        uid: params.uid,
        name: resolvedName,
        nameLower: resolvedLower,
        username: resolvedUsername,
        visibility: existing.visibility || 'public',
      });
    }

    const profile: UserProfile = {
      ...fallbackProfile,
      lastActiveAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(doc(db, 'users', params.uid), profile);

    try {
      await setDoc(doc(db, 'users_private', params.uid), {
        uid: params.uid,
        email: (params.email || 'user@banglabook.local').slice(0, 254),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (privErr) {
      console.warn('Non-fatal users_private write error:', privErr);
    }

    return upsertCachedUserProfile(profile);
  } catch (err) {
    if (isFirestoreUnavailableError(err)) {
      console.warn('Firestore unavailable during ensureUserProfile; using cached profile:', err);
      const cached = getCachedUsersList().find((u) => u.uid === params.uid);
      return upsertCachedUserProfile(cached ? { ...fallbackProfile, ...cached } : fallbackProfile);
    }
    handleFirestoreError(err, OperationType.WRITE, userPath);
  }
}

export async function updateUserProfileFields(
  uid: string,
  updates: Partial<{
    name: string;
    avatarFileId: string;
    coverFileId: string;
    bio: string;
    work: string;
    education: string;
    hometown: string;
    relationshipStatus: string;
    defaultAudience: AudienceType;
    language: LanguageCode;
    theme: ThemeMode;
  }>
): Promise<void> {
  const path = `users/${uid}`;
  patchCachedUserProfile(uid, updates);
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (typeof updates.name === 'string') {
      const clean = updates.name.trim().slice(0, 100);
      payload.name = clean;
      payload.nameLower = clean.toLowerCase();
    }
    if (typeof updates.avatarFileId === 'string') payload.avatarFileId = updates.avatarFileId.slice(0, 256);
    if (typeof updates.coverFileId === 'string') payload.coverFileId = updates.coverFileId.slice(0, 256);
    if (typeof updates.bio === 'string') payload.bio = updates.bio.slice(0, 500);
    if (typeof updates.work === 'string') payload.work = updates.work.slice(0, 160);
    if (typeof updates.education === 'string') payload.education = updates.education.slice(0, 160);
    if (typeof updates.hometown === 'string') payload.hometown = updates.hometown.slice(0, 120);
    if (typeof updates.relationshipStatus === 'string') {
      payload.relationshipStatus = updates.relationshipStatus.slice(0, 60);
    }
    if (updates.defaultAudience) payload.defaultAudience = updates.defaultAudience;
    if (updates.language) payload.language = updates.language;
    if (updates.theme) payload.theme = updates.theme;

    await updateDoc(doc(db, 'users', uid), payload);
  } catch (err) {
    if (isFirestoreUnavailableError(err)) {
      console.warn('Firestore offline during profile update; saved locally:', err);
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createNotification(params: {
  recipientId: string;
  actor: UserProfile;
  type: NotificationItem['type'];
  targetId: string;
  targetType: NotificationItem['targetType'];
  message: string;
}): Promise<void> {
  if (!params.recipientId || params.recipientId === params.actor.uid) return;
  const colRef = collection(db, 'notifications');
  const notifRef = doc(colRef);
  try {
    const payload: Record<string, unknown> = {
      id: notifRef.id,
      recipientId: params.recipientId,
      actorId: params.actor.uid,
      actorName: params.actor.name.slice(0, 100),
      type: params.type,
      targetId: params.targetId.slice(0, 260),
      targetType: params.targetType,
      message: params.message.slice(0, 300),
      read: false,
      createdAt: serverTimestamp(),
    };
    if (params.actor.avatarFileId) {
      payload.actorAvatarFileId = params.actor.avatarFileId;
    }
    await setDoc(notifRef, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `notifications/${notifRef.id}`);
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function createPost(params: {
  author: UserProfile;
  text: string;
  media: MediaAttachment[];
  feeling?: string;
  audience: AudienceType;
  poll?: PostPoll;
  linkPreview?: LinkPreviewData;
  scheduledAtMs?: number;
  sharedPost?: Post;
}): Promise<Post> {
  const colPath = getPostCollectionPath(params.audience, params.author.uid);
  const colRef = collection(db, colPath);
  const postRef = doc(colRef);
  const cleanText = params.text.trim().slice(0, 5000);
  const hasVideo = params.media.some((m) => m.type === 'video');

  const telegramMessageId = await backupPostToTelegram({
    postId: postRef.id,
    authorName: params.author.name,
    audience: params.audience,
    text: cleanText,
    mediaFileIds: params.media.map((m) => m.fileId),
  });

  const payload: Record<string, unknown> = {
    id: postRef.id,
    authorId: params.author.uid,
    authorName: params.author.name.slice(0, 100),
    text: cleanText,
    media: params.media.slice(0, 10),
    hasVideo,
    audience: params.audience,
    reactionCounts: {},
    commentCount: 0,
    shareCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (params.author.avatarFileId) payload.authorAvatarFileId = params.author.avatarFileId;
  if (params.author.isVerified) payload.authorVerified = true;
  if (params.feeling) payload.feeling = params.feeling.slice(0, 80);
  if (params.poll) payload.poll = params.poll;
  if (params.linkPreview) payload.linkPreview = params.linkPreview;
  if (typeof params.scheduledAtMs === 'number' && params.scheduledAtMs > 0) {
    payload.scheduledAtMs = params.scheduledAtMs;
  }
  if (typeof telegramMessageId === 'number') payload.telegramBackupMessageId = telegramMessageId;

  if (params.sharedPost) {
    payload.sharedPostId = params.sharedPost.id;
    payload.sharedPostAuthorName = params.sharedPost.authorName.slice(0, 100);
    payload.sharedPostText = params.sharedPost.text.slice(0, 1000);
    if (params.sharedPost.media[0]?.fileId) {
      payload.sharedPostMediaFileId = params.sharedPost.media[0].fileId;
    }
  }

  const createdPost: Post = {
    ...(payload as unknown as Post),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  try {
    await setDoc(postRef, payload);

    if (params.sharedPost && params.sharedPost.authorId !== params.author.uid) {
      const origColPath = getPostCollectionPath(
        params.sharedPost.audience,
        params.sharedPost.authorId
      );
      await updateDoc(doc(db, origColPath, params.sharedPost.id), {
        shareCount: increment(1),
        updatedAt: serverTimestamp(),
      });
      await createNotification({
        recipientId: params.sharedPost.authorId,
        actor: params.author,
        type: 'share',
        targetId: params.sharedPost.id,
        targetType: 'post',
        message: `${params.author.name} shared your post.`,
      });
    }

    saveLocalPost(createdPost);
    return createdPost;
  } catch (err) {
    if (isFirestoreUnavailableError(err)) {
      console.warn('Firestore offline during createPost; saved post locally:', err);
      saveLocalPost(createdPost);
      return createdPost;
    }
    handleFirestoreError(err, OperationType.CREATE, `${colPath}/${postRef.id}`);
  }
}

export async function editPostText(
  post: Post,
  newText: string,
  newFeeling?: string
): Promise<void> {
  const colPath = getPostCollectionPath(post.audience, post.authorId);
  const cleanText = newText.trim().slice(0, 5000);
  updateLocalPost(post.id, {
    text: cleanText,
    ...(typeof newFeeling === 'string' ? { feeling: newFeeling.slice(0, 80) } : {}),
  });
  try {
    const updates: Record<string, unknown> = {
      text: cleanText,
      updatedAt: serverTimestamp(),
    };
    if (typeof newFeeling === 'string') {
      updates.feeling = newFeeling.slice(0, 80);
    }
    await updateDoc(doc(db, colPath, post.id), updates);
  } catch (err) {
    if (isFirestoreUnavailableError(err)) {
      console.warn('Firestore offline during editPostText; updated locally:', err);
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, `${colPath}/${post.id}`);
  }
}

export async function deletePostAndMedia(post: Post): Promise<void> {
  const colPath = getPostCollectionPath(post.audience, post.authorId);
  removeLocalPost(post.id);
  try {
    await deleteDoc(doc(db, colPath, post.id));
    const msgIds: number[] = [];
    if (typeof post.telegramBackupMessageId === 'number') {
      msgIds.push(post.telegramBackupMessageId);
    }
    for (const m of post.media || []) {
      if (typeof m.telegramMessageId === 'number') {
        msgIds.push(m.telegramMessageId);
      }
      for (const cid of m.chunkMessageIds || []) {
        if (typeof cid === 'number') msgIds.push(cid);
      }
    }
    if (msgIds.length > 0) {
      await deleteTelegramBackupMessages(msgIds);
    }
  } catch (err) {
    if (isFirestoreUnavailableError(err)) {
      console.warn('Firestore offline during deletePostAndMedia; removed locally:', err);
      return;
    }
    handleFirestoreError(err, OperationType.DELETE, `${colPath}/${post.id}`);
  }
}

export async function togglePostReaction(params: {
  post: Post;
  user: UserProfile;
  prevType: ReactionType | null;
  nextType: ReactionType | null;
}): Promise<ReactionCounts> {
  const reactionPath = `post_interactions/${params.post.id}/reactions/${params.user.uid}`;
  const reactionRef = doc(db, 'post_interactions', params.post.id, 'reactions', params.user.uid);
  const postColPath = getPostCollectionPath(params.post.audience, params.post.authorId);
  const postRef = doc(db, postColPath, params.post.id);
  const updatedCounts = applyReactionDelta(
    params.post.reactionCounts,
    params.prevType,
    params.nextType
  );

  try {
    if (params.nextType === null) {
      await deleteDoc(reactionRef);
    } else if (params.prevType === null) {
      await setDoc(reactionRef, {
        userId: params.user.uid,
        userName: params.user.name.slice(0, 100),
        postAuthorId: params.post.authorId,
        type: params.nextType,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(reactionRef, {
        type: params.nextType,
        userName: params.user.name.slice(0, 100),
        updatedAt: serverTimestamp(),
      });
    }

    await updateDoc(postRef, {
      reactionCounts: updatedCounts,
      updatedAt: serverTimestamp(),
    });

    if (params.nextType && params.prevType !== params.nextType && params.post.authorId !== params.user.uid) {
      await createNotification({
        recipientId: params.post.authorId,
        actor: params.user,
        type: 'reaction',
        targetId: params.post.id,
        targetType: 'post',
        message: `${params.user.name} reacted (${params.nextType}) to your post.`,
      });
    }

    return updatedCounts;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, reactionPath);
  }
}

export async function addPostComment(params: {
  post: Post;
  author: UserProfile;
  text: string;
  imageFileId?: string;
  stickerId?: string;
  parentCommentId?: string;
}): Promise<PostComment> {
  const commentsCol = collection(db, 'post_interactions', params.post.id, 'comments');
  const commentRef = doc(commentsCol);
  const postColPath = getPostCollectionPath(params.post.audience, params.post.authorId);
  const postRef = doc(db, postColPath, params.post.id);

  const payload: Record<string, unknown> = {
    id: commentRef.id,
    postId: params.post.id,
    postAuthorId: params.post.authorId,
    authorId: params.author.uid,
    authorName: params.author.name.slice(0, 100),
    text: params.text.trim().slice(0, 2000),
    createdAt: serverTimestamp(),
  };
  if (params.author.avatarFileId) payload.authorAvatarFileId = params.author.avatarFileId;
  if (params.imageFileId) payload.imageFileId = params.imageFileId;
  if (params.stickerId) payload.stickerId = params.stickerId.slice(0, 64);
  if (params.parentCommentId) payload.parentCommentId = params.parentCommentId;

  try {
    await setDoc(commentRef, payload);
    await updateDoc(postRef, {
      commentCount: increment(1),
      updatedAt: serverTimestamp(),
    });

    if (params.post.authorId !== params.author.uid) {
      await createNotification({
        recipientId: params.post.authorId,
        actor: params.author,
        type: 'comment',
        targetId: params.post.id,
        targetType: 'post',
        message: `${params.author.name} commented on your post.`,
      });
    }

    return {
      ...(payload as unknown as PostComment),
      createdAt: Date.now(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `post_interactions/${params.post.id}/comments/${commentRef.id}`);
  }
}

export async function deletePostComment(post: Post, commentId: string): Promise<void> {
  const postColPath = getPostCollectionPath(post.audience, post.authorId);
  try {
    await deleteDoc(doc(db, 'post_interactions', post.id, 'comments', commentId));
    await updateDoc(doc(db, postColPath, post.id), {
      commentCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `post_interactions/${post.id}/comments/${commentId}`);
  }
}

export async function createStory(params: {
  author: UserProfile;
  type: 'image' | 'video' | 'text';
  text: string;
  bgColor: string;
  mediaFileId?: string;
  telegramMessageId?: number;
}): Promise<Story> {
  const storyRef = doc(collection(db, 'stories'));
  const payload: Record<string, unknown> = {
    id: storyRef.id,
    authorId: params.author.uid,
    authorName: params.author.name.slice(0, 100),
    type: params.type,
    text: params.text.trim().slice(0, 400),
    bgColor: params.bgColor.slice(0, 40),
    viewers: [],
    createdAt: serverTimestamp(),
  };
  if (params.author.avatarFileId) payload.authorAvatarFileId = params.author.avatarFileId;
  if (params.mediaFileId) payload.mediaFileId = params.mediaFileId;
  if (typeof params.telegramMessageId === 'number') {
    payload.telegramMessageId = params.telegramMessageId;
  }

  const createdStory: Story = {
    ...(payload as unknown as Story),
    createdAt: Date.now(),
  };

  try {
    await setDoc(storyRef, payload);
    saveLocalStory(createdStory);
    return createdStory;
  } catch (err) {
    if (isFirestoreUnavailableError(err)) {
      console.warn('Firestore offline during createStory; saved locally:', err);
      saveLocalStory(createdStory);
      return createdStory;
    }
    handleFirestoreError(err, OperationType.CREATE, `stories/${storyRef.id}`);
  }
}

export async function recordStoryView(storyId: string, viewerUid: string): Promise<void> {
  if (!storyId || !viewerUid) return;
  try {
    await updateDoc(doc(db, 'stories', storyId), {
      viewers: arrayUnion(viewerUid),
    });
  } catch {
    // Non-blocking view metric update
  }
}

export async function sendFriendRequest(requester: UserProfile, recipientUid: string): Promise<void> {
  const pairId = getPairId(requester.uid, recipientUid);
  const users = requester.uid < recipientUid ? [requester.uid, recipientUid] : [recipientUid, requester.uid];
  try {
    await setDoc(doc(db, 'friendships', pairId), {
      id: pairId,
      users,
      requesterId: requester.uid,
      recipientId: recipientUid,
      status: 'pending',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await createNotification({
      recipientId: recipientUid,
      actor: requester,
      type: 'friend_request',
      targetId: requester.uid,
      targetType: 'user',
      message: `${requester.name} sent you a friend request.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `friendships/${pairId}`);
  }
}

export async function acceptFriendRequest(accepter: UserProfile, requesterUid: string): Promise<void> {
  const pairId = getPairId(accepter.uid, requesterUid);
  try {
    await updateDoc(doc(db, 'friendships', pairId), {
      status: 'accepted',
      updatedAt: serverTimestamp(),
    });
    await createNotification({
      recipientId: requesterUid,
      actor: accepter,
      type: 'friend_accept',
      targetId: accepter.uid,
      targetType: 'user',
      message: `${accepter.name} accepted your friend request.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `friendships/${pairId}`);
  }
}

export async function removeFriendship(uidA: string, uidB: string): Promise<void> {
  const pairId = getPairId(uidA, uidB);
  try {
    await deleteDoc(doc(db, 'friendships', pairId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `friendships/${pairId}`);
  }
}

export async function sendDirectMessage(params: {
  sender: UserProfile;
  recipient: UserProfile;
  text: string;
  media?: MediaAttachment;
  stickerId?: string;
  isVideoNote?: boolean;
  audioDurationSec?: number;
  replyToId?: string;
  replyToText?: string;
  replyToSenderId?: string;
  forwardedFrom?: string;
}): Promise<string> {
  const cid = getConversationId(params.sender.uid, params.recipient.uid);
  const convRef = doc(db, 'conversations', cid);
  const participants =
    params.sender.uid < params.recipient.uid
      ? [params.sender.uid, params.recipient.uid]
      : [params.recipient.uid, params.sender.uid];
  const cleanText = params.text.trim().slice(0, 2000);
  const preview =
    cleanText ||
    (params.stickerId
      ? 'Sent a sticker'
      : params.isVideoNote
        ? 'Sent a video note'
        : params.media?.type === 'audio'
          ? 'Sent a voice note'
          : params.media
            ? `Sent a ${params.media.type}`
            : '');

  try {
    const convSnap = await getDoc(convRef);
    const participantNames = {
      [params.sender.uid]: params.sender.name,
      [params.recipient.uid]: params.recipient.name,
    };
    const participantAvatars = {
      [params.sender.uid]: params.sender.avatarFileId || '',
      [params.recipient.uid]: params.recipient.avatarFileId || '',
    };

    if (!convSnap.exists()) {
      await setDoc(convRef, {
        id: cid,
        participants,
        participantNames,
        participantAvatars,
        lastMessage: preview.slice(0, 500),
        lastMessageAt: serverTimestamp(),
        lastSenderId: params.sender.uid,
        unreadBy: [params.recipient.uid],
        typingBy: { [params.sender.uid]: false, [params.recipient.uid]: false },
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(convRef, {
        participantNames,
        participantAvatars,
        lastMessage: preview.slice(0, 500),
        lastMessageAt: serverTimestamp(),
        lastSenderId: params.sender.uid,
        unreadBy: [params.recipient.uid],
        typingBy: { ...(convSnap.data().typingBy || {}), [params.sender.uid]: false },
        updatedAt: serverTimestamp(),
      });
    }

    const msgRef = doc(collection(db, 'conversations', cid, 'messages'));
    const msgPayload: Record<string, unknown> = {
      id: msgRef.id,
      senderId: params.sender.uid,
      text: cleanText,
      mediaType: params.media ? params.media.type : '',
      readBy: [params.sender.uid],
      createdAt: serverTimestamp(),
    };
    if (params.media) {
      msgPayload.mediaFileId = params.media.fileId;
      msgPayload.telegramMessageId = params.media.telegramMessageId;
    }
    if (params.stickerId) msgPayload.stickerId = params.stickerId.slice(0, 64);
    if (params.isVideoNote) msgPayload.isVideoNote = true;
    if (typeof params.audioDurationSec === 'number' && params.audioDurationSec >= 0) {
      msgPayload.audioDurationSec = Math.round(params.audioDurationSec);
    }
    if (params.replyToId) msgPayload.replyToId = params.replyToId.slice(0, 128);
    if (params.replyToText) msgPayload.replyToText = params.replyToText.slice(0, 500);
    if (params.replyToSenderId) msgPayload.replyToSenderId = params.replyToSenderId.slice(0, 128);
    if (params.forwardedFrom) msgPayload.forwardedFrom = params.forwardedFrom.slice(0, 100);
    const telegramBackupMsgId = await backupMessageToTelegram({
      conversationId: cid,
      senderName: params.sender.name,
      recipientName: params.recipient.name,
      text: cleanText || (params.media ? `[Media: ${params.media.type}]` : '[Sticker]'),
      mediaFileIds: params.media ? [params.media.fileId] : [],
    });
    if (telegramBackupMsgId) {
      msgPayload.telegramMessageId = telegramBackupMsgId;
    }
    await setDoc(msgRef, msgPayload);

    return cid;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `conversations/${cid}`);
  }
}

export async function markConversationRead(cid: string, myUid: string, currentUnreadBy: string[]): Promise<void> {
  if (!currentUnreadBy.includes(myUid)) return;
  try {
    await updateDoc(doc(db, 'conversations', cid), {
      unreadBy: currentUnreadBy.filter((id) => id !== myUid),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${cid}`);
  }
}

export async function setTypingStatus(
  cid: string,
  myUid: string,
  isTyping: boolean,
  currentTypingBy: Record<string, boolean>
): Promise<void> {
  if (Boolean(currentTypingBy[myUid]) === isTyping) return;
  try {
    await updateDoc(doc(db, 'conversations', cid), {
      typingBy: { ...currentTypingBy, [myUid]: isTyping },
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Best-effort typing indicator
  }
}

export async function fetchUserPostsForProfile(
  targetUid: string,
  viewerUid: string,
  isFriend: boolean
): Promise<Post[]> {
  const localMatches = getLocalPosts().filter(
    (p) =>
      p.authorId === targetUid &&
      (p.audience === 'Public' ||
        viewerUid === targetUid ||
        (p.audience === 'Friends' && isFriend))
  );
  try {
    const publicQ = query(
      collection(db, 'posts'),
      where('authorId', '==', targetUid),
      limit(100)
    );
    const queries = [getDocs(publicQ).catch(() => null)];
    if (viewerUid === targetUid || isFriend) {
      queries.push(
        getDocs(query(collection(db, 'users', targetUid, 'friends_posts'), orderBy('createdAt', 'desc'), limit(40))).catch(() => null)
      );
    }
    if (viewerUid === targetUid) {
      queries.push(
        getDocs(query(collection(db, 'users', targetUid, 'private_posts'), orderBy('createdAt', 'desc'), limit(40))).catch(() => null)
      );
    }
    const snaps = await Promise.all(queries);
    const byId = new Map<string, Post>();
    for (const s of snaps) {
      if (!s) continue;
      for (const d of s.docs) {
        const post = d.data() as Post;
        byId.set(post.id, post);
      }
    }
    for (const lp of localMatches) {
      if (!byId.has(lp.id)) {
        byId.set(lp.id, lp);
      }
    }
    return Array.from(byId.values()).sort(
      (a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt)
    );
  } catch (err) {
    if (isFirestoreUnavailableError(err)) {
      console.warn('Firestore offline during fetchUserPostsForProfile; returning local posts:', err);
      return localMatches;
    }
    handleFirestoreError(err, OperationType.LIST, `posts/${targetUid}`);
  }
}

export async function searchPublicUsers(rawQuery: string): Promise<UserProfile[]> {
  const trimmed = (rawQuery || '').trim();
  const noAt = normalizeSearchQuery(trimmed);

  const byUid = new Map<string, UserProfile>();
  for (const cached of getCachedUsersList()) {
    if (cached?.uid) byUid.set(cached.uid, cached);
  }

  const queryPromises: Promise<unknown>[] = [
    getDocs(query(collection(db, 'users'), where('visibility', '==', 'public'), limit(300))).catch(() => null),
    getDocs(
      query(
        collection(db, 'users'),
        where('visibility', '==', 'public'),
        orderBy('createdAt', 'desc'),
        limit(120)
      )
    ).catch(() => null),
  ];

  if (noAt) {
    queryPromises.push(
      getDocs(
        query(
          collection(db, 'users'),
          where('visibility', '==', 'public'),
          where('nameLower', '>=', noAt),
          where('nameLower', '<=', `${noAt}\uf8ff`),
          limit(40)
        )
      ).catch(() => null),
      getDocs(
        query(
          collection(db, 'users'),
          where('visibility', '==', 'public'),
          where('username', '>=', noAt),
          where('username', '<=', `${noAt}\uf8ff`),
          limit(30)
        )
      ).catch(() => null)
    );
  }

  let directUserSnap: Awaited<ReturnType<typeof getDoc>> | null = null;
  if (trimmed && isValidFirebaseId(trimmed) && trimmed.length >= 16) {
    directUserSnap = await getDoc(doc(db, 'users', trimmed)).catch(() => null);
  }

  const snaps = await Promise.all(queryPromises);
  for (const snap of snaps) {
    if (!snap || typeof snap !== 'object' || !('docs' in snap)) continue;
    const docs = (snap as { docs: Array<{ data: () => unknown }> }).docs;
    for (const d of docs) {
      const user = d.data() as UserProfile;
      if (!user?.uid) continue;
      const saved = upsertCachedUserProfile(user);
      byUid.set(saved.uid, { ...(byUid.get(saved.uid) || {}), ...saved });
    }
  }

  if (directUserSnap && directUserSnap.exists()) {
    const user = directUserSnap.data() as UserProfile;
    if (user?.uid) {
      const saved = upsertCachedUserProfile(user);
      byUid.set(saved.uid, { ...(byUid.get(saved.uid) || {}), ...saved });
    }
  }

  const all = Array.from(byUid.values());
  if (!noAt) {
    return all.sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt)).slice(0, 100);
  }
  return all.filter((u) => matchesUserSearch(u, trimmed));
}

export async function fetchPublicPostsForSearch(maxCount = 80): Promise<Post[]> {
  const [orderedSnap, unorderedSnap] = await Promise.all([
    getDocs(query(collection(db, 'posts'), orderBy('createdAt', 'desc'), limit(maxCount))).catch(() => null),
    getDocs(query(collection(db, 'posts'), limit(maxCount))).catch(() => null),
  ]);

  const byId = new Map<string, Post>();
  for (const snap of [orderedSnap, unorderedSnap]) {
    if (!snap) continue;
    for (const d of snap.docs) {
      const p = d.data() as Post;
      if (p?.id) byId.set(p.id, p);
    }
  }
  for (const lp of getLocalPosts()) {
    if (lp?.id && !byId.has(lp.id)) {
      byId.set(lp.id, lp);
    }
  }

  return Array.from(byId.values()).sort(
    (a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt)
  );
}

export async function createMarketplaceListing(params: {
  seller: UserProfile;
  title: string;
  price: number;
  currency: 'BDT' | 'USD';
  category: string;
  location: string;
  description: string;
  media?: MediaAttachment;
}): Promise<MarketplaceListing> {
  const ref = doc(collection(db, 'marketplace_listings'));
  const payload: Record<string, unknown> = {
    id: ref.id,
    sellerId: params.seller.uid,
    sellerName: params.seller.name.slice(0, 100),
    title: params.title.trim().slice(0, 120),
    price: Math.max(0, Number(params.price) || 0),
    currency: params.currency,
    category: params.category.slice(0, 60),
    location: params.location.trim().slice(0, 100),
    description: params.description.trim().slice(0, 2000),
    status: 'available',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.seller.avatarFileId) payload.sellerAvatarFileId = params.seller.avatarFileId;
  if (params.media) {
    payload.imageFileId = params.media.fileId;
    payload.telegramMessageId = params.media.telegramMessageId;
  }

  try {
    await setDoc(ref, payload);
    return { ...(payload as unknown as MarketplaceListing), createdAt: Date.now(), updatedAt: Date.now() };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `marketplace_listings/${ref.id}`);
  }
}

export async function createGroup(params: {
  creator: UserProfile;
  name: string;
  description: string;
  category: string;
  privacy: 'Public' | 'Private';
  requiresPostApproval?: boolean;
  coverMedia?: MediaAttachment;
}): Promise<GroupItem> {
  const ref = doc(collection(db, 'groups'));
  const payload: Record<string, unknown> = {
    id: ref.id,
    name: params.name.trim().slice(0, 100),
    description: params.description.trim().slice(0, 1000),
    category: params.category.slice(0, 60),
    privacy: params.privacy,
    requiresPostApproval: Boolean(params.requiresPostApproval),
    creatorId: params.creator.uid,
    creatorName: params.creator.name.slice(0, 100),
    memberCount: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.coverMedia) {
    payload.coverFileId = params.coverMedia.fileId;
    payload.coverTelegramMessageId = params.coverMedia.telegramMessageId;
  }

  const createdGroup: GroupItem = {
    ...(payload as unknown as GroupItem),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  try {
    await setDoc(ref, payload);
    const memberPayload: Record<string, unknown> = {
      uid: params.creator.uid,
      name: params.creator.name.slice(0, 100),
      role: 'admin',
      joinedAt: serverTimestamp(),
    };
    if (params.creator.avatarFileId) memberPayload.avatarFileId = params.creator.avatarFileId;
    await setDoc(doc(db, 'groups', ref.id, 'members', params.creator.uid), memberPayload);
    saveLocalGroup(createdGroup);
    return createdGroup;
  } catch (err) {
    if (isFirestoreUnavailableError(err)) {
      console.warn('Firestore offline during createGroup; saved locally:', err);
      saveLocalGroup(createdGroup);
      return createdGroup;
    }
    handleFirestoreError(err, OperationType.CREATE, `groups/${ref.id}`);
  }
}

export async function toggleGroupApprovalSetting(
  groupId: string,
  requiresPostApproval: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'groups', groupId), {
      requiresPostApproval,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `groups/${groupId}`);
  }
}

export async function joinGroup(groupId: string, user: UserProfile): Promise<void> {
  try {
    const memberPayload: Record<string, unknown> = {
      uid: user.uid,
      name: user.name.slice(0, 100),
      role: 'member',
      joinedAt: serverTimestamp(),
    };
    if (user.avatarFileId) memberPayload.avatarFileId = user.avatarFileId;
    await setDoc(doc(db, 'groups', groupId, 'members', user.uid), memberPayload);
    await updateDoc(doc(db, 'groups', groupId), {
      memberCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `groups/${groupId}/members/${user.uid}`);
  }
}

export async function leaveGroup(groupId: string, uid: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'groups', groupId, 'members', uid));
    await updateDoc(doc(db, 'groups', groupId), {
      memberCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `groups/${groupId}/members/${uid}`);
  }
}

export async function createGroupPost(params: {
  groupId: string;
  author: UserProfile;
  text: string;
  media: MediaAttachment[];
  poll?: PostPoll;
  status?: 'approved' | 'pending';
}): Promise<void> {
  const ref = doc(collection(db, 'groups', params.groupId, 'posts'));
  const telegramBackupMessageId = await backupPostToTelegram({
    postId: ref.id,
    authorName: params.author.name,
    audience: `Group:${params.groupId}`,
    text: params.text.trim(),
    mediaFileIds: params.media.map((m) => m.fileId),
  });

  const payload: Record<string, unknown> = {
    id: ref.id,
    groupId: params.groupId,
    authorId: params.author.uid,
    authorName: params.author.name.slice(0, 100),
    text: params.text.trim().slice(0, 5000),
    media: params.media.slice(0, 10),
    status: params.status || 'approved',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.author.avatarFileId) payload.authorAvatarFileId = params.author.avatarFileId;
  if (params.poll) payload.poll = params.poll;
  if (typeof telegramBackupMessageId === 'number') payload.telegramBackupMessageId = telegramBackupMessageId;

  const localGroupPost: GroupPost = {
    ...(payload as unknown as GroupPost),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  try {
    await setDoc(ref, payload);
    saveLocalGroupPost(localGroupPost);
  } catch (err) {
    if (isFirestoreUnavailableError(err)) {
      console.warn('Firestore offline during createGroupPost; saved locally:', err);
      saveLocalGroupPost(localGroupPost);
      return;
    }
    handleFirestoreError(err, OperationType.CREATE, `groups/${params.groupId}/posts/${ref.id}`);
  }
}

export async function approveGroupPost(groupId: string, postId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'groups', groupId, 'posts', postId), {
      status: 'approved',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `groups/${groupId}/posts/${postId}`);
  }
}

export async function deleteGroupPost(groupId: string, post: { id: string; media?: MediaAttachment[]; telegramBackupMessageId?: number }): Promise<void> {
  removeLocalGroupPost(post.id);
  try {
    await deleteDoc(doc(db, 'groups', groupId, 'posts', post.id));
    const msgIds: number[] = [];
    if (typeof post.telegramBackupMessageId === 'number') msgIds.push(post.telegramBackupMessageId);
    for (const m of post.media || []) {
      if (typeof m.telegramMessageId === 'number') msgIds.push(m.telegramMessageId);
      for (const cid of m.chunkMessageIds || []) {
        if (typeof cid === 'number') msgIds.push(cid);
      }
    }
    if (msgIds.length > 0) await deleteTelegramBackupMessages(msgIds);
  } catch (err) {
    if (isFirestoreUnavailableError(err)) {
      console.warn('Firestore offline during deleteGroupPost; removed locally:', err);
      return;
    }
    handleFirestoreError(err, OperationType.DELETE, `groups/${groupId}/posts/${post.id}`);
  }
}

export async function createVideoItem(params: {
  author: UserProfile;
  kind: VideoKind;
  title: string;
  caption: string;
  category: string;
  videoFileId: string;
  telegramMessageId: number;
  thumbnailFileId?: string;
  thumbnailTelegramMessageId?: number;
  durationSec: number;
}): Promise<VideoItem> {
  const ref = doc(collection(db, 'videos'));
  const cleanTitle = params.title.trim().slice(0, 160);
  const cleanCaption = params.caption.trim().slice(0, 2000);
  const cleanCategory = (params.category || 'Entertainment').trim().slice(0, 60);

  await backupPostToTelegram({
    postId: ref.id,
    authorName: params.author.name,
    audience: params.kind === 'reel' ? 'Reel' : 'Watch',
    text: [cleanTitle, cleanCaption].filter(Boolean).join(' — ') || 'Video upload',
    mediaFileIds: [params.videoFileId],
  });

  const payload: Record<string, unknown> = {
    id: ref.id,
    authorId: params.author.uid,
    authorName: params.author.name.slice(0, 100),
    kind: params.kind,
    title: cleanTitle,
    caption: cleanCaption,
    category: cleanCategory,
    videoFileId: params.videoFileId.slice(0, 256),
    telegramMessageId: params.telegramMessageId,
    durationSec: Math.max(0, Math.round(params.durationSec || 0)),
    viewCount: 0,
    reactionCounts: {},
    commentCount: 0,
    shareCount: 0,
    visibility: 'public',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (params.author.avatarFileId) payload.authorAvatarFileId = params.author.avatarFileId;
  if (params.thumbnailFileId) payload.thumbnailFileId = params.thumbnailFileId.slice(0, 256);
  if (typeof params.thumbnailTelegramMessageId === 'number' && params.thumbnailTelegramMessageId > 0) {
    payload.thumbnailTelegramMessageId = params.thumbnailTelegramMessageId;
  }

  const createdVideo: VideoItem = {
    ...(payload as unknown as VideoItem),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  try {
    await setDoc(ref, payload);
    saveLocalVideo(createdVideo);
    return createdVideo;
  } catch (err) {
    if (isFirestoreUnavailableError(err)) {
      console.warn('Firestore offline during createVideoItem; saved locally:', err);
      saveLocalVideo(createdVideo);
      return createdVideo;
    }
    handleFirestoreError(err, OperationType.CREATE, `videos/${ref.id}`);
  }
}

export async function deleteVideoAndMedia(video: VideoItem): Promise<void> {
  removeLocalVideo(video.id);
  try {
    await deleteDoc(doc(db, 'videos', video.id));
    const msgIds: number[] = [];
    if (typeof video.telegramMessageId === 'number' && video.telegramMessageId > 0) {
      msgIds.push(video.telegramMessageId);
    }
    if (typeof video.thumbnailTelegramMessageId === 'number' && video.thumbnailTelegramMessageId > 0) {
      msgIds.push(video.thumbnailTelegramMessageId);
    }
    if (msgIds.length > 0) {
      await deleteTelegramBackupMessages(msgIds);
    }
  } catch (err) {
    if (isFirestoreUnavailableError(err)) {
      console.warn('Firestore offline during deleteVideoAndMedia; removed locally:', err);
      return;
    }
    handleFirestoreError(err, OperationType.DELETE, `videos/${video.id}`);
  }
}

export async function incrementVideoView(videoId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'videos', videoId), {
      viewCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking view telemetry update
  }
}

export async function toggleVideoReaction(params: {
  video: VideoItem;
  user: UserProfile;
  prevType: ReactionType | null;
  nextType: ReactionType | null;
}): Promise<ReactionCounts> {
  const reactionPath = `video_interactions/${params.video.id}/reactions/${params.user.uid}`;
  const reactionRef = doc(db, 'video_interactions', params.video.id, 'reactions', params.user.uid);
  const videoRef = doc(db, 'videos', params.video.id);
  const updatedCounts = applyReactionDelta(
    params.video.reactionCounts,
    params.prevType,
    params.nextType
  );

  try {
    if (params.nextType === null) {
      await deleteDoc(reactionRef);
    } else if (params.prevType === null) {
      await setDoc(reactionRef, {
        userId: params.user.uid,
        userName: params.user.name.slice(0, 100),
        type: params.nextType,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(reactionRef, {
        type: params.nextType,
        userName: params.user.name.slice(0, 100),
        updatedAt: serverTimestamp(),
      });
    }

    await updateDoc(videoRef, {
      reactionCounts: updatedCounts,
      updatedAt: serverTimestamp(),
    });

    if (params.nextType && params.prevType !== params.nextType && params.video.authorId !== params.user.uid) {
      await createNotification({
        recipientId: params.video.authorId,
        actor: params.user,
        type: 'reaction',
        targetId: params.video.id,
        targetType: 'post',
        message: `${params.user.name} reacted (${params.nextType}) to your ${params.video.kind === 'reel' ? 'reel' : 'video'}.`,
      });
    }

    return updatedCounts;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, reactionPath);
  }
}

export async function addVideoComment(params: {
  video: VideoItem;
  author: UserProfile;
  text: string;
}): Promise<VideoComment> {
  const cleanText = params.text.trim().slice(0, 2000);
  const commentsCol = collection(db, 'video_interactions', params.video.id, 'comments');
  const commentRef = doc(commentsCol);
  const videoRef = doc(db, 'videos', params.video.id);

  const payload: Record<string, unknown> = {
    id: commentRef.id,
    videoId: params.video.id,
    authorId: params.author.uid,
    authorName: params.author.name.slice(0, 100),
    text: cleanText,
    createdAt: serverTimestamp(),
  };
  if (params.author.avatarFileId) payload.authorAvatarFileId = params.author.avatarFileId;

  try {
    await setDoc(commentRef, payload);
    await updateDoc(videoRef, {
      commentCount: increment(1),
      updatedAt: serverTimestamp(),
    });

    if (params.video.authorId !== params.author.uid) {
      await createNotification({
        recipientId: params.video.authorId,
        actor: params.author,
        type: 'comment',
        targetId: params.video.id,
        targetType: 'post',
        message: `${params.author.name} commented on your ${params.video.kind === 'reel' ? 'reel' : 'video'}.`,
      });
    }

    return {
      ...(payload as unknown as VideoComment),
      createdAt: Date.now(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `video_interactions/${params.video.id}/comments/${commentRef.id}`);
  }
}

export async function deleteVideoComment(videoId: string, commentId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'video_interactions', videoId, 'comments', commentId));
    await updateDoc(doc(db, 'videos', videoId), {
      commentCount: increment(-1),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `video_interactions/${videoId}/comments/${commentId}`);
  }
}

export async function toggleSavedVideo(
  uid: string,
  videoId: string,
  currentlySaved: boolean
): Promise<void> {
  const path = `users/${uid}/saved_videos/${videoId}`;
  const ref = doc(db, 'users', uid, 'saved_videos', videoId);
  try {
    if (currentlySaved) {
      await deleteDoc(ref);
    } else {
      await setDoc(ref, {
        videoId,
        savedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function shareVideoToFeed(author: UserProfile, video: VideoItem): Promise<Post> {
  const text =
    [video.title, video.caption].filter(Boolean).join(' — ') ||
    `Shared ${video.authorName}'s ${video.kind === 'reel' ? 'reel' : 'video'}`;

  const created = await createPost({
    author,
    text,
    media: [
      {
        fileId: video.videoFileId,
        type: 'video',
        mimeType: 'video/mp4',
        telegramMessageId: video.telegramMessageId,
      },
    ],
    audience: 'Public',
  });

  try {
    await updateDoc(doc(db, 'videos', video.id), {
      shareCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    if (video.authorId !== author.uid) {
      await createNotification({
        recipientId: video.authorId,
        actor: author,
        type: 'share',
        targetId: video.id,
        targetType: 'post',
        message: `${author.name} shared your ${video.kind === 'reel' ? 'reel' : 'video'} to their feed.`,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `videos/${video.id}`);
  }

  return created;
}

export async function createListing(params: {
  seller: UserProfile;
  title: string;
  price: number;
  currency: 'BDT' | 'USD';
  condition: ListingCondition;
  category: string;
  location: string;
  description: string;
  photos: MediaAttachment[];
}): Promise<Listing> {
  const ref = doc(collection(db, 'listings'));
  const cleanPhotos = params.photos.slice(0, 6);
  const payload: Record<string, unknown> = {
    id: ref.id,
    sellerId: params.seller.uid,
    sellerName: params.seller.name.slice(0, 100),
    title: params.title.trim().slice(0, 120),
    price: Math.max(0, Number(params.price) || 0),
    currency: params.currency,
    condition: params.condition,
    category: params.category.trim().slice(0, 60),
    location: params.location.trim().slice(0, 100),
    description: params.description.trim().slice(0, 2000),
    photos: cleanPhotos,
    status: 'available',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.seller.avatarFileId) payload.sellerAvatarFileId = params.seller.avatarFileId;
  if (cleanPhotos[0]?.fileId) {
    payload.imageFileId = cleanPhotos[0].fileId;
    payload.telegramMessageId = cleanPhotos[0].telegramMessageId;
  }

  const createdListing: Listing = {
    ...(payload as unknown as Listing),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  try {
    await setDoc(ref, payload);
    saveLocalListing(createdListing);
    return createdListing;
  } catch (err) {
    if (isFirestoreUnavailableError(err)) {
      console.warn('Firestore offline during createListing; saved locally:', err);
      saveLocalListing(createdListing);
      return createdListing;
    }
    handleFirestoreError(err, OperationType.CREATE, `listings/${ref.id}`);
  }
}

export async function toggleListingStatus(listing: Listing): Promise<void> {
  const nextStatus = listing.status === 'available' ? 'sold' : 'available';
  updateLocalListingStatus(listing.id, nextStatus);
  try {
    await updateDoc(doc(db, 'listings', listing.id), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    if (isFirestoreUnavailableError(err)) {
      console.warn('Firestore offline during toggleListingStatus; updated locally:', err);
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, `listings/${listing.id}`);
  }
}

export async function deleteListingAndMedia(listing: Listing): Promise<void> {
  removeLocalListing(listing.id);
  try {
    await deleteDoc(doc(db, 'listings', listing.id));
    const msgIds: number[] = [];
    for (const p of listing.photos || []) {
      if (typeof p.telegramMessageId === 'number') msgIds.push(p.telegramMessageId);
    }
    if (typeof listing.telegramMessageId === 'number' && !msgIds.includes(listing.telegramMessageId)) {
      msgIds.push(listing.telegramMessageId);
    }
    if (msgIds.length > 0) await deleteTelegramBackupMessages(msgIds);
  } catch (err) {
    if (isFirestoreUnavailableError(err)) {
      console.warn('Firestore offline during deleteListingAndMedia; removed locally:', err);
      return;
    }
    handleFirestoreError(err, OperationType.DELETE, `listings/${listing.id}`);
  }
}

export async function createBanglabookPage(params: {
  owner: UserProfile;
  name: string;
  category: string;
  bio: string;
  avatarMedia?: MediaAttachment;
  coverMedia?: MediaAttachment;
}): Promise<BanglabookPage> {
  const ref = doc(collection(db, 'pages'));
  const payload: Record<string, unknown> = {
    id: ref.id,
    ownerId: params.owner.uid,
    ownerName: params.owner.name.slice(0, 100),
    name: params.name.trim().slice(0, 100),
    category: params.category.trim().slice(0, 60),
    bio: params.bio.trim().slice(0, 1000),
    followerCount: 1,
    visibility: 'public',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.avatarMedia) {
    payload.avatarFileId = params.avatarMedia.fileId;
    payload.avatarTelegramMessageId = params.avatarMedia.telegramMessageId;
  }
  if (params.coverMedia) {
    payload.coverFileId = params.coverMedia.fileId;
    payload.coverTelegramMessageId = params.coverMedia.telegramMessageId;
  }

  const createdPage: BanglabookPage = {
    ...(payload as unknown as BanglabookPage),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  try {
    await setDoc(ref, payload);
    await setDoc(doc(db, 'pages', ref.id, 'followers', params.owner.uid), {
      uid: params.owner.uid,
      name: params.owner.name.slice(0, 100),
      followedAt: serverTimestamp(),
    });
    saveLocalPage(createdPage);
    return createdPage;
  } catch (err) {
    if (isFirestoreUnavailableError(err)) {
      console.warn('Firestore offline during createBanglabookPage; saved locally:', err);
      saveLocalPage(createdPage);
      return createdPage;
    }
    handleFirestoreError(err, OperationType.CREATE, `pages/${ref.id}`);
  }
}

export async function toggleFollowPage(
  pageId: string,
  user: UserProfile,
  currentlyFollowing: boolean
): Promise<void> {
  const followerRef = doc(db, 'pages', pageId, 'followers', user.uid);
  try {
    if (currentlyFollowing) {
      await deleteDoc(followerRef);
    } else {
      await setDoc(followerRef, {
        uid: user.uid,
        name: user.name.slice(0, 100),
        followedAt: serverTimestamp(),
      });
    }
    await updateDoc(doc(db, 'pages', pageId), {
      followerCount: increment(currentlyFollowing ? -1 : 1),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `pages/${pageId}/followers/${user.uid}`);
  }
}

export async function createPagePost(params: {
  page: BanglabookPage;
  authorId: string;
  text: string;
  media: MediaAttachment[];
}): Promise<PagePost> {
  const ref = doc(collection(db, 'pages', params.page.id, 'posts'));
  const cleanText = params.text.trim().slice(0, 5000);
  const telegramBackupMessageId = await backupPostToTelegram({
    postId: ref.id,
    authorName: `${params.page.name} (Page)`,
    audience: 'Public',
    text: cleanText,
    mediaFileIds: params.media.map((m) => m.fileId),
  });

  const payload: Record<string, unknown> = {
    id: ref.id,
    pageId: params.page.id,
    pageName: params.page.name.slice(0, 100),
    authorId: params.authorId,
    text: cleanText,
    media: params.media.slice(0, 10),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.page.avatarFileId) payload.pageAvatarFileId = params.page.avatarFileId;
  if (typeof telegramBackupMessageId === 'number') payload.telegramBackupMessageId = telegramBackupMessageId;

  try {
    await setDoc(ref, payload);
    return { ...(payload as unknown as PagePost), createdAt: Date.now(), updatedAt: Date.now() };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `pages/${params.page.id}/posts/${ref.id}`);
  }
}

export async function deletePagePost(pageId: string, post: PagePost): Promise<void> {
  try {
    await deleteDoc(doc(db, 'pages', pageId, 'posts', post.id));
    const msgIds: number[] = [];
    if (typeof post.telegramBackupMessageId === 'number') msgIds.push(post.telegramBackupMessageId);
    for (const m of post.media || []) {
      if (typeof m.telegramMessageId === 'number') msgIds.push(m.telegramMessageId);
    }
    if (msgIds.length > 0) await deleteTelegramBackupMessages(msgIds);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `pages/${pageId}/posts/${post.id}`);
  }
}

export async function toggleSavedItem(
  uid: string,
  input: {
    itemId: string;
    itemType: SavedItemType;
    collectionName?: string;
    title: string;
    subtitle: string;
    mediaFileId?: string;
    authorName?: string;
    priceText?: string;
    sourceUrl: string;
  },
  currentlySaved: boolean
): Promise<boolean> {
  const savedId = `${input.itemType}_${input.itemId}`;
  const path = `users/${uid}/saved_items/${savedId}`;
  const ref = doc(db, 'users', uid, 'saved_items', savedId);
  try {
    if (currentlySaved) {
      await deleteDoc(ref);
      return false;
    }
    const payload: Record<string, unknown> = {
      id: savedId,
      itemId: input.itemId,
      itemType: input.itemType,
      collectionName: (input.collectionName || 'Favorites').slice(0, 60),
      title: input.title.slice(0, 200),
      subtitle: input.subtitle.slice(0, 300),
      sourceUrl: input.sourceUrl.slice(0, 260),
      savedAt: serverTimestamp(),
    };
    if (input.mediaFileId) payload.mediaFileId = input.mediaFileId.slice(0, 256);
    if (input.authorName) payload.authorName = input.authorName.slice(0, 100);
    if (input.priceText) payload.priceText = input.priceText.slice(0, 40);
    await setDoc(ref, payload);
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateSavedItemCollection(
  uid: string,
  savedId: string,
  collectionName: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'saved_items', savedId), {
      collectionName: collectionName.trim().slice(0, 60) || 'Favorites',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/saved_items/${savedId}`);
  }
}

export async function removeSavedItem(uid: string, item: SavedItem): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid, 'saved_items', item.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/saved_items/${item.id}`);
  }
}

export async function fetchMyMemoryPosts(uid: string): Promise<Post[]> {
  return fetchUserPostsForProfile(uid, uid, true);
}

export async function voteOnPostPoll(post: Post, uid: string, optionId: string): Promise<PostPoll | undefined> {
  if (!post.poll) return undefined;
  const nextPoll = applyPollVote(post.poll, uid, optionId);
  const colPath = getPostCollectionPath(post.audience, post.authorId);
  try {
    await updateDoc(doc(db, colPath, post.id), {
      poll: nextPoll,
      updatedAt: serverTimestamp(),
    });
    return nextPoll;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${colPath}/${post.id}`);
  }
}

export async function voteOnGroupPoll(
  groupId: string,
  postId: string,
  currentPoll: PostPoll,
  uid: string,
  optionId: string
): Promise<PostPoll> {
  const nextPoll = applyPollVote(currentPoll, uid, optionId);
  try {
    await updateDoc(doc(db, 'groups', groupId, 'posts', postId), {
      poll: nextPoll,
      updatedAt: serverTimestamp(),
    });
    return nextPoll;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `groups/${groupId}/posts/${postId}`);
  }
}

export async function unsendDirectMessage(cid: string, msgId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'conversations', cid, 'messages', msgId), {
      deletedForEveryone: true,
      text: '',
      mediaFileId: '',
      mediaType: '',
      stickerId: '',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${cid}/messages/${msgId}`);
  }
}

export async function updateConversationSettings(
  cid: string,
  updates: Partial<{
    themeColor: string;
    quickEmoji: string;
    nicknames: Record<string, string>;
    vanishMode: boolean;
    pinnedMessageId: string;
    pinnedMessageText: string;
  }>
): Promise<void> {
  const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (typeof updates.themeColor === 'string') payload.themeColor = updates.themeColor.slice(0, 40);
  if (typeof updates.quickEmoji === 'string') payload.quickEmoji = updates.quickEmoji.slice(0, 16);
  if (updates.nicknames) payload.nicknames = updates.nicknames;
  if (typeof updates.vanishMode === 'boolean') payload.vanishMode = updates.vanishMode;
  if (typeof updates.pinnedMessageId === 'string') payload.pinnedMessageId = updates.pinnedMessageId.slice(0, 128);
  if (typeof updates.pinnedMessageText === 'string') payload.pinnedMessageText = updates.pinnedMessageText.slice(0, 500);
  try {
    await updateDoc(doc(db, 'conversations', cid), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `conversations/${cid}`);
  }
}

export async function markMessageReadWithVanish(
  cid: string,
  msgId: string,
  currentReadBy: string[],
  myUid: string,
  hasReadAtMs: boolean
): Promise<void> {
  if (currentReadBy.includes(myUid) && hasReadAtMs) return;
  const nextReadBy = currentReadBy.includes(myUid) ? currentReadBy : [...currentReadBy, myUid].slice(0, 2);
  try {
    await updateDoc(doc(db, 'conversations', cid, 'messages', msgId), {
      readBy: nextReadBy,
      readAtMs: Date.now(),
    });
  } catch {
    // non-blocking read receipt
  }
}

export async function createCallSession(params: {
  caller: UserProfile;
  callee: UserProfile;
  callType: CallType;
}): Promise<CallSession> {
  const ref = doc(collection(db, 'calls'));
  const channelName = buildCallChannelName(ref.id);
  const participants: [string, string] =
    params.caller.uid < params.callee.uid
      ? [params.caller.uid, params.callee.uid]
      : [params.callee.uid, params.caller.uid];

  const payload: Record<string, unknown> = {
    id: ref.id,
    callerId: params.caller.uid,
    callerName: params.caller.name.slice(0, 100),
    calleeId: params.callee.uid,
    calleeName: params.callee.name.slice(0, 100),
    participants,
    channelName,
    callType: params.callType,
    status: 'ringing',
    durationSec: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.caller.avatarFileId) payload.callerAvatarFileId = params.caller.avatarFileId;
  if (params.callee.avatarFileId) payload.calleeAvatarFileId = params.callee.avatarFileId;

  try {
    await setDoc(ref, payload);
    await createNotification({
      recipientId: params.callee.uid,
      actor: params.caller,
      type: 'call',
      targetId: ref.id,
      targetType: 'call',
      message: `${params.caller.name} started a ${params.callType} call.`,
    });
    return { ...(payload as unknown as CallSession), createdAt: Date.now(), updatedAt: Date.now() };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `calls/${ref.id}`);
  }
}

export async function updateCallStatus(params: {
  call: CallSession;
  nextStatus: CallStatus;
  durationSec?: number;
  actorProfile?: UserProfile;
  peerProfile?: UserProfile;
}): Promise<void> {
  const duration = Math.max(0, Math.round(params.durationSec ?? params.call.durationSec ?? 0));
  try {
    await updateDoc(doc(db, 'calls', params.call.id), {
      status: params.nextStatus,
      durationSec: duration,
      updatedAt: serverTimestamp(),
    });
    if (
      (params.nextStatus === 'ended' || params.nextStatus === 'declined' || params.nextStatus === 'missed') &&
      params.actorProfile &&
      params.peerProfile
    ) {
      const icon = params.call.callType === 'video' ? '📹' : '📞';
      const summary =
        params.nextStatus === 'ended' && duration > 0
          ? `${icon} ${params.call.callType === 'video' ? 'Video' : 'Audio'} call (${formatCallDuration(duration)})`
          : `${icon} Missed ${params.call.callType} call`;
      await sendDirectMessage({
        sender: params.actorProfile,
        recipient: params.peerProfile,
        text: summary,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `calls/${params.call.id}`);
  }
}

export async function createRoom(params: {
  host: UserProfile;
  title: string;
  topic: string;
  roomType: 'video' | 'audio';
}): Promise<RoomItem> {
  const ref = doc(collection(db, 'rooms'));
  const channelName = `bb_room_${ref.id.slice(0, 28)}`;
  const payload: Record<string, unknown> = {
    id: ref.id,
    hostId: params.host.uid,
    hostName: params.host.name.slice(0, 100),
    title: params.title.trim().slice(0, 120),
    topic: params.topic.trim().slice(0, 200),
    channelName,
    roomType: params.roomType,
    status: 'active',
    participantCount: 1,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.host.avatarFileId) payload.hostAvatarFileId = params.host.avatarFileId;

  try {
    await setDoc(ref, payload);
    const pPayload: Record<string, unknown> = {
      uid: params.host.uid,
      name: params.host.name.slice(0, 100),
      agoraUid: mapUidToAgoraNumber(params.host.uid),
      muted: false,
      cameraOn: params.roomType === 'video',
      handRaised: false,
      joinedAt: serverTimestamp(),
    };
    if (params.host.avatarFileId) pPayload.avatarFileId = params.host.avatarFileId;
    await setDoc(doc(db, 'rooms', ref.id, 'participants', params.host.uid), pPayload);
    return { ...(payload as unknown as RoomItem), createdAt: Date.now(), updatedAt: Date.now() };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `rooms/${ref.id}`);
  }
}

export async function joinRoom(
  roomId: string,
  user: UserProfile,
  cameraOn: boolean
): Promise<void> {
  const pRef = doc(db, 'rooms', roomId, 'participants', user.uid);
  const existing = await getDoc(pRef);
  const payload: Record<string, unknown> = {
    uid: user.uid,
    name: user.name.slice(0, 100),
    agoraUid: mapUidToAgoraNumber(user.uid),
    muted: false,
    cameraOn,
    handRaised: false,
    joinedAt: serverTimestamp(),
  };
  if (user.avatarFileId) payload.avatarFileId = user.avatarFileId;
  try {
    await setDoc(pRef, payload);
    if (!existing.exists()) {
      await updateDoc(doc(db, 'rooms', roomId), {
        participantCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `rooms/${roomId}/participants/${user.uid}`);
  }
}

export async function leaveRoom(roomId: string, uid: string): Promise<void> {
  try {
    const pRef = doc(db, 'rooms', roomId, 'participants', uid);
    const snap = await getDoc(pRef);
    if (snap.exists()) {
      await deleteDoc(pRef);
      await updateDoc(doc(db, 'rooms', roomId), {
        participantCount: increment(-1),
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
  } catch {
    // non-blocking cleanup
  }
}

export async function updateRoomParticipantState(
  roomId: string,
  uid: string,
  updates: Partial<Pick<RoomParticipant, 'muted' | 'cameraOn' | 'handRaised'>>
): Promise<void> {
  try {
    await updateDoc(doc(db, 'rooms', roomId, 'participants', uid), updates);
  } catch {
    // best-effort state sync
  }
}

export async function sendRoomMessage(
  roomId: string,
  sender: UserProfile,
  text: string
): Promise<RoomMessage> {
  const ref = doc(collection(db, 'rooms', roomId, 'messages'));
  const clean = text.trim().slice(0, 1000);
  const payload = {
    id: ref.id,
    roomId,
    senderId: sender.uid,
    senderName: sender.name.slice(0, 100),
    text: clean,
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(ref, payload);
    return { ...(payload as unknown as RoomMessage), createdAt: Date.now() };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `rooms/${roomId}/messages/${ref.id}`);
  }
}

export async function endRoom(roomId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'rooms', roomId), {
      status: 'ended',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `rooms/${roomId}`);
  }
}

export async function createLiveStream(params: {
  host: UserProfile;
  title: string;
  page?: BanglabookPage;
}): Promise<LiveStreamItem> {
  const ref = doc(collection(db, 'live_streams'));
  const channelName = `bb_live_${ref.id.slice(0, 28)}`;
  const payload: Record<string, unknown> = {
    id: ref.id,
    hostId: params.host.uid,
    hostName: params.host.name.slice(0, 100),
    title: params.title.trim().slice(0, 160),
    channelName,
    status: 'live',
    viewerCount: 1,
    starCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.host.avatarFileId) payload.hostAvatarFileId = params.host.avatarFileId;
  if (params.page) {
    payload.pageId = params.page.id;
    payload.pageName = params.page.name.slice(0, 100);
  }

  try {
    await setDoc(ref, payload);
    return { ...(payload as unknown as LiveStreamItem), createdAt: Date.now(), updatedAt: Date.now() };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `live_streams/${ref.id}`);
  }
}

export async function endLiveStream(params: {
  streamId: string;
  replayVideoId?: string;
  replayFileId?: string;
}): Promise<void> {
  const payload: Record<string, unknown> = {
    status: 'ended',
    updatedAt: serverTimestamp(),
  };
  if (params.replayVideoId) payload.replayVideoId = params.replayVideoId;
  if (params.replayFileId) payload.replayFileId = params.replayFileId;
  try {
    await updateDoc(doc(db, 'live_streams', params.streamId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `live_streams/${params.streamId}`);
  }
}

export async function updateLiveViewerCount(streamId: string, delta: 1 | -1): Promise<void> {
  try {
    await updateDoc(doc(db, 'live_streams', streamId), {
      viewerCount: increment(delta),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // non-blocking viewer metric
  }
}

export async function addLiveComment(params: {
  streamId: string;
  author: UserProfile;
  text: string;
  isStarGift?: boolean;
  starAmount?: number;
}): Promise<LiveComment> {
  const ref = doc(collection(db, 'live_streams', params.streamId, 'comments'));
  const payload: Record<string, unknown> = {
    id: ref.id,
    streamId: params.streamId,
    authorId: params.author.uid,
    authorName: params.author.name.slice(0, 100),
    text: params.text.trim().slice(0, 600),
    createdAt: serverTimestamp(),
  };
  if (params.author.avatarFileId) payload.authorAvatarFileId = params.author.avatarFileId;
  if (params.isStarGift) payload.isStarGift = true;
  if (typeof params.starAmount === 'number' && params.starAmount > 0) {
    payload.starAmount = params.starAmount;
  }
  try {
    await setDoc(ref, payload);
    return { ...(payload as unknown as LiveComment), createdAt: Date.now() };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `live_streams/${params.streamId}/comments/${ref.id}`);
  }
}

export async function sendLiveReaction(streamId: string, uid: string, emoji: string): Promise<void> {
  const ref = doc(collection(db, 'live_streams', streamId, 'reactions'));
  try {
    await setDoc(ref, {
      id: ref.id,
      streamId,
      userId: uid,
      emoji: emoji.slice(0, 16),
      createdAt: serverTimestamp(),
    });
  } catch {
    // best-effort live reaction
  }
}

export async function requestLiveCoHost(streamId: string, user: UserProfile): Promise<void> {
  const payload: Record<string, unknown> = {
    uid: user.uid,
    name: user.name.slice(0, 100),
    status: 'requested',
    createdAt: serverTimestamp(),
  };
  if (user.avatarFileId) payload.avatarFileId = user.avatarFileId;
  try {
    await setDoc(doc(db, 'live_streams', streamId, 'requests', user.uid), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `live_streams/${streamId}/requests/${user.uid}`);
  }
}

export async function updateCoHostRequest(
  streamId: string,
  targetUid: string,
  status: LiveCoHostRequest['status']
): Promise<void> {
  try {
    await updateDoc(doc(db, 'live_streams', streamId, 'requests', targetUid), { status });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `live_streams/${streamId}/requests/${targetUid}`);
  }
}

export async function createAudioRoom(params: {
  host: UserProfile;
  title: string;
  topic: string;
}): Promise<AudioRoomItem> {
  const ref = doc(collection(db, 'audio_rooms'));
  const channelName = `bb_audio_${ref.id.slice(0, 26)}`;
  const payload: Record<string, unknown> = {
    id: ref.id,
    hostId: params.host.uid,
    hostName: params.host.name.slice(0, 100),
    title: params.title.trim().slice(0, 120),
    topic: params.topic.trim().slice(0, 200),
    channelName,
    status: 'live',
    speakerCount: 1,
    listenerCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.host.avatarFileId) payload.hostAvatarFileId = params.host.avatarFileId;

  try {
    await setDoc(ref, payload);
    const pPayload: Record<string, unknown> = {
      uid: params.host.uid,
      name: params.host.name.slice(0, 100),
      role: 'host',
      handRaised: false,
      muted: false,
      joinedAt: serverTimestamp(),
    };
    if (params.host.avatarFileId) pPayload.avatarFileId = params.host.avatarFileId;
    await setDoc(doc(db, 'audio_rooms', ref.id, 'participants', params.host.uid), pPayload);
    return { ...(payload as unknown as AudioRoomItem), createdAt: Date.now(), updatedAt: Date.now() };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `audio_rooms/${ref.id}`);
  }
}

export async function joinAudioRoom(
  roomId: string,
  user: UserProfile,
  asHost = false
): Promise<void> {
  const pRef = doc(db, 'audio_rooms', roomId, 'participants', user.uid);
  const existing = await getDoc(pRef);
  const role: AudioRoomParticipant['role'] = asHost ? 'host' : 'listener';
  const payload: Record<string, unknown> = {
    uid: user.uid,
    name: user.name.slice(0, 100),
    role,
    handRaised: false,
    muted: !asHost,
    joinedAt: serverTimestamp(),
  };
  if (user.avatarFileId) payload.avatarFileId = user.avatarFileId;
  try {
    await setDoc(pRef, payload);
    if (!existing.exists() && !asHost) {
      await updateDoc(doc(db, 'audio_rooms', roomId), {
        listenerCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `audio_rooms/${roomId}/participants/${user.uid}`);
  }
}

export async function leaveAudioRoom(roomId: string, uid: string): Promise<void> {
  try {
    const pRef = doc(db, 'audio_rooms', roomId, 'participants', uid);
    const snap = await getDoc(pRef);
    if (snap.exists()) {
      const data = snap.data() as AudioRoomParticipant;
      await deleteDoc(pRef);
      await updateDoc(doc(db, 'audio_rooms', roomId), {
        ...(data.role === 'listener'
          ? { listenerCount: increment(-1) }
          : { speakerCount: increment(-1) }),
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
    }
  } catch {
    // non-blocking cleanup
  }
}

export async function updateAudioParticipantRole(
  roomId: string,
  targetUid: string,
  nextRole: 'speaker' | 'listener'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'audio_rooms', roomId, 'participants', targetUid), {
      role: nextRole,
      handRaised: false,
      muted: nextRole === 'listener',
    });
    await updateDoc(doc(db, 'audio_rooms', roomId), {
      speakerCount: increment(nextRole === 'speaker' ? 1 : -1),
      listenerCount: increment(nextRole === 'speaker' ? -1 : 1),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `audio_rooms/${roomId}/participants/${targetUid}`);
  }
}

export async function toggleAudioHandRaise(
  roomId: string,
  uid: string,
  handRaised: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'audio_rooms', roomId, 'participants', uid), { handRaised });
  } catch {
    // best effort
  }
}

export async function toggleAudioMute(roomId: string, uid: string, muted: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'audio_rooms', roomId, 'participants', uid), { muted });
  } catch {
    // best effort
  }
}

export async function endAudioRoom(roomId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'audio_rooms', roomId), {
      status: 'ended',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `audio_rooms/${roomId}`);
  }
}

export async function saveAiThreadMessage(
  uid: string,
  msg: { role: 'user' | 'assistant'; text: string; mediaFileId?: string; persona?: string }
): Promise<AiMessage> {
  const ref = doc(collection(db, 'users', uid, 'ai_messages'));
  const payload: Record<string, unknown> = {
    id: ref.id,
    role: msg.role,
    text: msg.text.slice(0, 5000),
    createdAt: serverTimestamp(),
  };
  if (msg.mediaFileId) payload.mediaFileId = msg.mediaFileId.slice(0, 256);
  if (msg.persona) payload.persona = msg.persona.slice(0, 40);
  try {
    await setDoc(ref, payload);
    return { ...(payload as unknown as AiMessage), createdAt: Date.now() };
  } catch (err) {
    if (isFirestoreUnavailableError(err)) {
      return { ...(payload as unknown as AiMessage), createdAt: Date.now() };
    }
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/ai_messages/${ref.id}`);
  }
}

export async function clearAiThread(uid: string): Promise<void> {
  try {
    const snap = await getDocs(collection(db, 'users', uid, 'ai_messages'));
    await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
  } catch (err) {
    if (isFirestoreUnavailableError(err)) {
      return;
    }
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/ai_messages`);
  }
}

export async function createStoryHighlight(params: {
  uid: string;
  title: string;
  storyIds: string[];
  coverFileId?: string;
}): Promise<StoryHighlight> {
  const ref = doc(collection(db, 'users', params.uid, 'highlights'));
  const payload: Record<string, unknown> = {
    id: ref.id,
    uid: params.uid,
    title: params.title.trim().slice(0, 60),
    storyIds: params.storyIds.slice(0, 50),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (params.coverFileId) payload.coverFileId = params.coverFileId.slice(0, 256);
  try {
    await setDoc(ref, payload);
    return { ...(payload as unknown as StoryHighlight), createdAt: Date.now(), updatedAt: Date.now() };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${params.uid}/highlights/${ref.id}`);
  }
}

export async function deleteStoryHighlight(uid: string, highlightId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'users', uid, 'highlights', highlightId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/highlights/${highlightId}`);
  }
}

export async function sendBanglabookStars(params: {
  sender: UserProfile;
  recipientId: string;
  recipientName: string;
  targetType: 'live' | 'reel' | 'post';
  targetId: string;
  amount: number;
}): Promise<StarTransaction> {
  const safeAmount = Math.max(1, Math.min(10000, Math.round(params.amount)));
  const ref = doc(collection(db, 'star_transactions'));
  const payload: Record<string, unknown> = {
    id: ref.id,
    senderId: params.sender.uid,
    senderName: params.sender.name.slice(0, 100),
    recipientId: params.recipientId,
    recipientName: params.recipientName.slice(0, 100),
    targetType: params.targetType,
    targetId: params.targetId,
    amount: safeAmount,
    createdAt: serverTimestamp(),
  };
  try {
    await setDoc(ref, payload);
    await updateDoc(doc(db, 'users', params.recipientId), {
      starBalance: increment(safeAmount),
      updatedAt: serverTimestamp(),
    });
    if (params.targetType === 'live') {
      await updateDoc(doc(db, 'live_streams', params.targetId), {
        starCount: increment(safeAmount),
        updatedAt: serverTimestamp(),
      });
      await addLiveComment({
        streamId: params.targetId,
        author: params.sender,
        text: `Sent ${safeAmount} Banglabook Stars ⭐!`,
        isStarGift: true,
        starAmount: safeAmount,
      });
    }
    if (params.recipientId !== params.sender.uid) {
      await createNotification({
        recipientId: params.recipientId,
        actor: params.sender,
        type: 'stars',
        targetId: params.targetId,
        targetType: params.targetType === 'live' ? 'live' : 'post',
        message: `${params.sender.name} sent you ${safeAmount} Stars ⭐!`,
      });
    }
    return { ...(payload as unknown as StarTransaction), createdAt: Date.now() };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `star_transactions/${ref.id}`);
  }
}

export async function submitVerificationRequest(params: {
  uid: string;
  name: string;
  targetType: 'user' | 'page';
  targetId: string;
  category: string;
  reason: string;
}): Promise<VerificationRequest> {
  const ref = doc(collection(db, 'verification_requests'));
  const payload: Record<string, unknown> = {
    id: ref.id,
    uid: params.uid,
    name: params.name.trim().slice(0, 100),
    targetType: params.targetType,
    targetId: params.targetId,
    category: params.category.trim().slice(0, 60),
    reason: params.reason.trim().slice(0, 500),
    status: 'pending',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(ref, payload);
    return { ...(payload as unknown as VerificationRequest), createdAt: Date.now(), updatedAt: Date.now() };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `verification_requests/${ref.id}`);
  }
}

export async function reviewVerificationRequest(params: {
  request: VerificationRequest;
  status: 'approved' | 'rejected';
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'verification_requests', params.request.id), {
      status: params.status,
      updatedAt: serverTimestamp(),
    });
    const col = params.request.targetType === 'page' ? 'pages' : 'users';
    await updateDoc(doc(db, col, params.request.targetId), {
      isVerified: params.status === 'approved',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `verification_requests/${params.request.id}`);
  }
}

export async function toggleVerifiedDirect(
  targetType: 'user' | 'page',
  targetId: string,
  isVerified: boolean
): Promise<void> {
  const col = targetType === 'page' ? 'pages' : 'users';
  try {
    await updateDoc(doc(db, col, targetId), {
      isVerified,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${col}/${targetId}`);
  }
}

export async function upsertUserSession(
  uid: string,
  session: Pick<UserSessionInfo, 'id' | 'deviceLabel' | 'browser' | 'platform'>
): Promise<void> {
  const ref = doc(db, 'users', uid, 'sessions', session.id);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        deviceLabel: session.deviceLabel.slice(0, 120),
        lastActiveAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: session.id,
        uid,
        deviceLabel: session.deviceLabel.slice(0, 120),
        browser: session.browser.slice(0, 80),
        platform: session.platform.slice(0, 80),
        revoked: false,
        lastActiveAt: serverTimestamp(),
        createdAt: serverTimestamp(),
      });
    }
  } catch {
    // non-blocking session heartbeat
  }
}

export async function revokeUserSession(uid: string, sessionId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'sessions', sessionId), {
      revoked: true,
      lastActiveAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/sessions/${sessionId}`);
  }
}

export async function exportUserInformationJson(uid: string): Promise<Record<string, unknown>> {
  try {
    const [
      profileSnap,
      privateSnap,
      posts,
      storiesSnap,
      savedSnap,
      highlightsSnap,
      starsSentSnap,
      starsRecSnap,
      sessionsSnap,
    ] = await Promise.all([
      getDoc(doc(db, 'users', uid)),
      getDoc(doc(db, 'users_private', uid)),
      fetchUserPostsForProfile(uid, uid, true),
      getDocs(query(collection(db, 'stories'), where('authorId', '==', uid), limit(100))),
      getDocs(collection(db, 'users', uid, 'saved_items')),
      getDocs(collection(db, 'users', uid, 'highlights')),
      getDocs(query(collection(db, 'star_transactions'), where('senderId', '==', uid), limit(100))),
      getDocs(query(collection(db, 'star_transactions'), where('recipientId', '==', uid), limit(100))),
      getDocs(collection(db, 'users', uid, 'sessions')),
    ]);

    return {
      exportedAt: new Date().toISOString(),
      platform: 'Banglabook',
      profile: profileSnap.exists() ? profileSnap.data() : null,
      account: privateSnap.exists() ? privateSnap.data() : null,
      posts,
      stories: storiesSnap.docs.map((d) => d.data()),
      highlights: highlightsSnap.docs.map((d) => d.data()),
      savedItems: savedSnap.docs.map((d) => d.data()),
      starsSent: starsSentSnap.docs.map((d) => d.data()),
      starsReceived: starsRecSnap.docs.map((d) => d.data()),
      activeSessions: sessionsSnap.docs.map((d) => d.data()),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }
}



