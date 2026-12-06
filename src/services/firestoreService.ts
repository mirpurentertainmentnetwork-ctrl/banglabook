import {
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
  AudienceType,
  BanglabookPage,
  GroupItem,
  LanguageCode,
  Listing,
  ListingCondition,
  MarketplaceListing,
  MediaAttachment,
  NotificationItem,
  PagePost,
  Post,
  PostComment,
  ReactionCounts,
  ReactionType,
  SavedItem,
  SavedItemType,
  Story,
  ThemeMode,
  UserProfile,
  VideoComment,
  VideoItem,
  VideoKind,
} from '../types/banglabook';
import {
  applyReactionDelta,
  getConversationId,
  getPairId,
  sanitizeUsername,
} from '../utils/banglabookLogic';
import { backupPostToTelegram, deleteTelegramBackupMessages } from './api';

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
  const privatePath = `users_private/${params.uid}`;

  try {
    const snap = await getDoc(doc(db, 'users', params.uid));
    if (snap.exists()) {
      await updateDoc(doc(db, 'users', params.uid), {
        lastActiveAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return snap.data() as UserProfile;
    }

    const cleanName = (params.name || params.email.split('@')[0] || 'Banglabook User').slice(0, 100);
    const profile: UserProfile = {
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
      handleFirestoreError(privErr, OperationType.WRITE, privatePath);
    }

    return profile;
  } catch (err) {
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
  if (params.feeling) payload.feeling = params.feeling.slice(0, 80);
  if (typeof telegramMessageId === 'number') payload.telegramBackupMessageId = telegramMessageId;

  if (params.sharedPost) {
    payload.sharedPostId = params.sharedPost.id;
    payload.sharedPostAuthorName = params.sharedPost.authorName.slice(0, 100);
    payload.sharedPostText = params.sharedPost.text.slice(0, 1000);
    if (params.sharedPost.media[0]?.fileId) {
      payload.sharedPostMediaFileId = params.sharedPost.media[0].fileId;
    }
  }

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

    return {
      ...(payload as unknown as Post),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `${colPath}/${postRef.id}`);
  }
}

export async function editPostText(
  post: Post,
  newText: string,
  newFeeling?: string
): Promise<void> {
  const colPath = getPostCollectionPath(post.audience, post.authorId);
  try {
    const updates: Record<string, unknown> = {
      text: newText.trim().slice(0, 5000),
      updatedAt: serverTimestamp(),
    };
    if (typeof newFeeling === 'string') {
      updates.feeling = newFeeling.slice(0, 80);
    }
    await updateDoc(doc(db, colPath, post.id), updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${colPath}/${post.id}`);
  }
}

export async function deletePostAndMedia(post: Post): Promise<void> {
  const colPath = getPostCollectionPath(post.audience, post.authorId);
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
    }
    if (msgIds.length > 0) {
      await deleteTelegramBackupMessages(msgIds);
    }
  } catch (err) {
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
  type: 'image' | 'text';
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
    createdAt: serverTimestamp(),
  };
  if (params.author.avatarFileId) payload.authorAvatarFileId = params.author.avatarFileId;
  if (params.mediaFileId) payload.mediaFileId = params.mediaFileId;
  if (typeof params.telegramMessageId === 'number') {
    payload.telegramMessageId = params.telegramMessageId;
  }

  try {
    await setDoc(storyRef, payload);
    return {
      ...(payload as unknown as Story),
      createdAt: Date.now(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `stories/${storyRef.id}`);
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
}): Promise<string> {
  const cid = getConversationId(params.sender.uid, params.recipient.uid);
  const convRef = doc(db, 'conversations', cid);
  const participants =
    params.sender.uid < params.recipient.uid
      ? [params.sender.uid, params.recipient.uid]
      : [params.recipient.uid, params.sender.uid];
  const cleanText = params.text.trim().slice(0, 2000);
  const preview = cleanText || (params.media ? `Sent a ${params.media.type}` : '');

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
  try {
    const publicQ = query(
      collection(db, 'posts'),
      where('authorId', '==', targetUid),
      limit(50)
    );
    const promises = [getDocs(publicQ)];
    if (viewerUid === targetUid || isFriend) {
      promises.push(
        getDocs(query(collection(db, 'users', targetUid, 'friends_posts'), orderBy('createdAt', 'desc'), limit(30)))
      );
    }
    if (viewerUid === targetUid) {
      promises.push(
        getDocs(query(collection(db, 'users', targetUid, 'private_posts'), orderBy('createdAt', 'desc'), limit(30)))
      );
    }
    const snaps = await Promise.all(promises);
    const all: Post[] = [];
    for (const s of snaps) {
      for (const d of s.docs) {
        all.push(d.data() as Post);
      }
    }
    return all;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `posts/${targetUid}`);
  }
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
    return { ...(payload as unknown as GroupItem), createdAt: Date.now(), updatedAt: Date.now() };
  } catch (err) {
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
  if (typeof telegramBackupMessageId === 'number') payload.telegramBackupMessageId = telegramBackupMessageId;

  try {
    await setDoc(ref, payload);
  } catch (err) {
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
  try {
    await deleteDoc(doc(db, 'groups', groupId, 'posts', post.id));
    const msgIds: number[] = [];
    if (typeof post.telegramBackupMessageId === 'number') msgIds.push(post.telegramBackupMessageId);
    for (const m of post.media || []) {
      if (typeof m.telegramMessageId === 'number') msgIds.push(m.telegramMessageId);
    }
    if (msgIds.length > 0) await deleteTelegramBackupMessages(msgIds);
  } catch (err) {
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

  try {
    await setDoc(ref, payload);
    return {
      ...(payload as unknown as VideoItem),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `videos/${ref.id}`);
  }
}

export async function deleteVideoAndMedia(video: VideoItem): Promise<void> {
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

  try {
    await setDoc(ref, payload);
    return { ...(payload as unknown as Listing), createdAt: Date.now(), updatedAt: Date.now() };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `listings/${ref.id}`);
  }
}

export async function toggleListingStatus(listing: Listing): Promise<void> {
  try {
    await updateDoc(doc(db, 'listings', listing.id), {
      status: listing.status === 'available' ? 'sold' : 'available',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `listings/${listing.id}`);
  }
}

export async function deleteListingAndMedia(listing: Listing): Promise<void> {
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

  try {
    await setDoc(ref, payload);
    await setDoc(doc(db, 'pages', ref.id, 'followers', params.owner.uid), {
      uid: params.owner.uid,
      name: params.owner.name.slice(0, 100),
      followedAt: serverTimestamp(),
    });
    return { ...(payload as unknown as BanglabookPage), createdAt: Date.now(), updatedAt: Date.now() };
  } catch (err) {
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


