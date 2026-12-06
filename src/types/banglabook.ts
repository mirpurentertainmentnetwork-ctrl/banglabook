export type AudienceType = 'Public' | 'Friends' | 'Only Me';
export type ReactionType = 'like' | 'love' | 'care' | 'haha' | 'wow' | 'sad' | 'angry';
export type MediaKind = 'image' | 'video' | 'audio';
export type LanguageCode = 'en' | 'bn';
export type ThemeMode = 'light' | 'dark';

export interface MediaAttachment {
  fileId: string;
  type: MediaKind;
  mimeType: string;
  telegramMessageId: number;
}

export interface ReactionCounts {
  like?: number;
  love?: number;
  care?: number;
  haha?: number;
  wow?: number;
  sad?: number;
  angry?: number;
}

export interface UserProfile {
  uid: string;
  name: string;
  nameLower: string;
  username: string;
  avatarFileId?: string;
  coverFileId?: string;
  bio?: string;
  work?: string;
  education?: string;
  hometown?: string;
  relationshipStatus?: string;
  defaultAudience?: AudienceType;
  language?: LanguageCode;
  theme?: ThemeMode;
  visibility: 'public';
  lastActiveAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Friendship {
  id: string;
  users: [string, string];
  requesterId: string;
  recipientId: string;
  status: 'pending' | 'accepted';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Post {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatarFileId?: string;
  text: string;
  media: MediaAttachment[];
  hasVideo: boolean;
  feeling?: string;
  audience: AudienceType;
  sharedPostId?: string;
  sharedPostAuthorName?: string;
  sharedPostText?: string;
  sharedPostMediaFileId?: string;
  telegramBackupMessageId?: number;
  reactionCounts: ReactionCounts;
  commentCount: number;
  shareCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PostReaction {
  userId: string;
  userName: string;
  postAuthorId: string;
  type: ReactionType;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PostComment {
  id: string;
  postId: string;
  postAuthorId: string;
  authorId: string;
  authorName: string;
  authorAvatarFileId?: string;
  text: string;
  imageFileId?: string;
  parentCommentId?: string;
  createdAt?: unknown;
}

export interface Story {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatarFileId?: string;
  type: 'image' | 'text';
  text: string;
  bgColor: string;
  mediaFileId?: string;
  telegramMessageId?: number;
  createdAt?: unknown;
}

export interface Conversation {
  id: string;
  participants: [string, string];
  participantNames: Record<string, string>;
  participantAvatars: Record<string, string>;
  lastMessage: string;
  lastMessageAt?: unknown;
  lastSenderId?: string;
  unreadBy: string[];
  typingBy: Record<string, boolean>;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  text: string;
  mediaFileId?: string;
  mediaType: '' | MediaKind;
  telegramMessageId?: number;
  readBy: string[];
  createdAt?: unknown;
}

export interface NotificationItem {
  id: string;
  recipientId: string;
  actorId: string;
  actorName: string;
  actorAvatarFileId?: string;
  type: 'friend_request' | 'friend_accept' | 'reaction' | 'comment' | 'share' | 'message';
  targetId: string;
  targetType: 'post' | 'user' | 'conversation';
  message: string;
  read: boolean;
  createdAt?: unknown;
}

export interface MarketplaceListing {
  id: string;
  sellerId: string;
  sellerName: string;
  sellerAvatarFileId?: string;
  title: string;
  price: number;
  currency: 'BDT' | 'USD';
  category: string;
  location: string;
  description: string;
  imageFileId?: string;
  telegramMessageId?: number;
  status: 'available' | 'sold';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ListingCondition = 'New' | 'Used - Like New' | 'Used - Good' | 'Used - Fair';

export interface Listing {
  id: string;
  sellerId: string;
  sellerName: string;
  sellerAvatarFileId?: string;
  title: string;
  price: number;
  currency: 'BDT' | 'USD';
  condition: ListingCondition;
  category: string;
  location: string;
  description: string;
  photos: MediaAttachment[];
  imageFileId?: string;
  telegramMessageId?: number;
  status: 'available' | 'sold';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GroupItem {
  id: string;
  name: string;
  description: string;
  category: string;
  privacy: 'Public' | 'Private';
  coverFileId?: string;
  coverTelegramMessageId?: number;
  requiresPostApproval?: boolean;
  creatorId: string;
  creatorName: string;
  memberCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface GroupMember {
  uid: string;
  name: string;
  avatarFileId?: string;
  role: 'admin' | 'member';
  joinedAt?: unknown;
}

export interface GroupPost {
  id: string;
  groupId: string;
  authorId: string;
  authorName: string;
  authorAvatarFileId?: string;
  text: string;
  media: MediaAttachment[];
  status?: 'approved' | 'pending';
  telegramBackupMessageId?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BanglabookPage {
  id: string;
  ownerId: string;
  ownerName: string;
  name: string;
  category: string;
  bio: string;
  avatarFileId?: string;
  avatarTelegramMessageId?: number;
  coverFileId?: string;
  coverTelegramMessageId?: number;
  followerCount: number;
  visibility: 'public';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PageFollower {
  uid: string;
  name: string;
  followedAt?: unknown;
}

export interface PagePost {
  id: string;
  pageId: string;
  pageName: string;
  pageAvatarFileId?: string;
  authorId: string;
  text: string;
  media: MediaAttachment[];
  telegramBackupMessageId?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SavedItemType = 'post' | 'video' | 'listing';

export interface SavedItem {
  id: string;
  itemId: string;
  itemType: SavedItemType;
  collectionName: string;
  title: string;
  subtitle: string;
  mediaFileId?: string;
  authorName?: string;
  priceText?: string;
  sourceUrl: string;
  savedAt?: unknown;
}

export type VideoKind = 'watch' | 'reel';

export interface VideoItem {
  id: string;
  authorId: string;
  authorName: string;
  authorAvatarFileId?: string;
  kind: VideoKind;
  title: string;
  caption: string;
  category: string;
  videoFileId: string;
  thumbnailFileId?: string;
  telegramMessageId: number;
  thumbnailTelegramMessageId?: number;
  durationSec: number;
  viewCount: number;
  reactionCounts: ReactionCounts;
  commentCount: number;
  shareCount: number;
  visibility: 'public';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VideoReaction {
  userId: string;
  userName: string;
  type: ReactionType;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VideoComment {
  id: string;
  videoId: string;
  authorId: string;
  authorName: string;
  authorAvatarFileId?: string;
  text: string;
  createdAt?: unknown;
}

export interface SavedVideo {
  videoId: string;
  savedAt?: unknown;
}
