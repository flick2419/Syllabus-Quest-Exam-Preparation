# Cloud API contract (2.1)

All authenticated actions are POST /api/sq, same-origin JSON. The browser supplies the secure session cookie automatically; the server checks the active identity. The public account identifier in accountId must match that identity. GET /api/sq is a read-only schema health check. No auth secret is included in a profile.

| Action | Required body (in addition to action/accountId where applicable) | Result |
|---|---|---|
| session | none | user + progress, or user:null for confirmed unauthenticated |
| guest | name, publicName (optional) | session/profile/progress |
| register | username, name, password, publicName (optional) | upgraded/new/reused account |
| login | username or account ID, password, code when MFA enabled | rotated session/profile/progress |
| logout | accountId | revoke this session |
| password-change | currentPassword, newPassword, code when enrolled | revoke all old sessions; new session |
| logout-all | currentPassword, code when enrolled | revoke all sessions; clear cookie |
| mfa-start | currentPassword, existing code when replacing (recent recovery login exception) | temporary setup key; expires after 10 minutes |
| mfa-confirm | code for pending setup key | activate factor, rotate sessions, one-time recoveryCodes |
| sync | generation, state, imported (optional) | validated merged study history (not competitive proof) |
| leaderboard | offset (optional) | public completion history |
| privacy | publicName | updated profile |
| admin-list / admin-detail / admin-bans | search/offset, target public id | role-restricted records |
| admin-delete / admin-reset / admin-ban / admin-unban | target or ip, currentPassword, code when enrolled | verified privileged action, audited |

All credentials, enrollment keys and recovery responses are no-store. Never log request bodies. Generic sign-in failure uses 401; 403 cross-origin/role/banned IP; 409 stale account, generation or enrollment; 429 rate limit. A network failure is not a confirmed logout. A valid 2FA activation returns recovery codes only once.
