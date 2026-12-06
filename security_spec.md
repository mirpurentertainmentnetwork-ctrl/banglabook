# Banglabook Security Specification

## 1. Data Invariants
1. **PII Isolation**: User emails are stored strictly in `/users_private/{userId}` and readable only by `request.auth.uid == userId`. Public profiles in `/users/{userId}` contain zero PII.
2. **Identity Integrity**: Every created `Post`, `Story`, `PostComment`, `PostReaction`, `Message`, `Notification`, `MarketplaceListing`, `Group`, and `GroupPost` must bind its author/sender/actor UID strictly to `request.auth.uid`.
3. **Audience Enforcement**: Public posts live in `/posts/{postId}` (`audience == 'Public'`), Friends-only posts live in `/users/{userId}/friends_posts/{postId}` (readable only by owner or accepted friends in `/friendships/{pairId}`), and Only Me posts live in `/users/{userId}/private_posts/{postId}` (readable only by owner).
4. **Friendship & Messenger Access**: Conversations and messages in `/conversations/{conversationId}` are strictly restricted to the 2 participant UIDs stored in `participants`.
5. **Temporal Integrity**: All `createdAt` and `updatedAt` fields must equal `request.time` on creation and `updatedAt == request.time` on update, with `createdAt` immutable.
6. **Shadow Field Rejection**: Every entity enforces `keys().hasAll(...)` and `keys().hasOnly(...)` inside a standalone `isValid[Entity]()` helper called on both `create` and `update`, paired with `affectedKeys().hasOnly(...)` on every update action.

## 2. The "Dirty Dozen" Attack Payloads
1. **Shadow Field Injection on User Profile**: `{ uid: "u1", name: "Test", isAdmin: true, ... }` -> Rejected (`keys().hasOnly` excludes `isAdmin`).
2. **PII Leak Attempt on `users_private`**: Non-owner requests `get /users_private/u2` -> Rejected (`isOwner(userId)`).
3. **Identity Spoofing on Post Create**: User `u1` creates post with `authorId: "u2"` -> Rejected (`incoming().authorId == request.auth.uid`).
4. **Cross-Author Post Edit**: User `u2` edits `text` on `u1`'s post -> Rejected (`existing().authorId == request.auth.uid` required for `text` edits).
5. **Client Timestamp Forgery**: User submits `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time` -> Rejected (`incoming().createdAt == request.time`).
6. **Oversized ID Poisoning**: Document ID of 300+ chars or invalid chars `../../admin` -> Rejected (`isValidId` regex & length bound).
7. **Unbounded Text / DoS Payload**: Post `text` > 5000 chars or `media` > 10 items -> Rejected (`size()` bounds).
8. **Messenger Eavesdropping**: User `u3` reads or writes `/conversations/u1_u2/messages/m1` -> Rejected (`request.auth.uid in participants`).
9. **Unauthorized Friend Request Accept**: Requester `u1` updates their own pending request to `status: "accepted"` -> Rejected (only `recipientId` may accept pending requests).
10. **Fake Notification Actor**: User `u1` sends notification claiming `actorId: "u2"` -> Rejected (`incoming().actorId == request.auth.uid`).
11. **Non-Owner Notification Deletion**: User `u2` tries to delete `u1`'s notification -> Rejected (`existing().recipientId == request.auth.uid`).
12. **Private Post Scraping**: User `u2` lists `/users/u1/private_posts` -> Rejected (`request.auth.uid == userId`).
