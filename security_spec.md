# Security Specification — SofNest Studio Cloud Monitor

## 1. Data Invariants
1. A `WorkspaceMonitor` document at `/users/{userId}/workspaces/{workspaceId}` can only be read, listed, created, updated, or deleted by its authenticated owner (`request.auth.uid == userId`).
2. `ownerId` MUST match `request.auth.uid` on creation and remain immutable forever (`incoming().ownerId == existing().ownerId`).
3. Write operations require a verified email (`request.auth.token.email_verified == true`) and valid path IDs (`^[a-zA-Z0-9_-]+$`, `<= 128` chars).
4. Timestamps `createdAt` (immutable after create) and `updatedAt` MUST equal `request.time`.
5. Numeric roll/metric values must stay within physical production bounds; strings must satisfy `.size()` limits; arrays `panels` (`<= 30`) and `assets` (`<= 50`) are strictly bounded.
6. Update payloads must only touch whitelisted mutable fields via `affectedKeys().hasOnly(...)` (cannot mutate `ownerId` or `createdAt`).

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read (`get` on `/users/u1/workspaces/live` without auth).
2. Unauthenticated write (`create` without auth).
3. Cross-user read (`uid=u2` tries `get` on `/users/u1/workspaces/live`).
4. Cross-user list (`uid=u2` tries `list` on `/users/u1/workspaces`).
5. Identity spoofing (`uid=u1` creates doc with `ownerId: "u2"`).
6. Unverified email write (`email_verified: false` attempts `create`/`update`).
7. Shadow/Ghost field injection (`create` includes extra undeclared key `isAdmin: true`).
8. Immortal field tampering (`update` attempts to change `ownerId` or `createdAt`).
9. Spoofed client timestamp (`create` or `update` sets `updatedAt` to client `Date` instead of `request.time`).
10. Resource poisoning / oversized ID (`workspaceId` length 200 chars or invalid chars `../hack`).
11. Unbounded array flood (`panels` array length 50 > max 30).
12. Value type/size poisoning (`shopName` 500 chars > max 120, or negative `rollWidthCm`).
