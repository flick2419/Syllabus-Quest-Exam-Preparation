# Changelog

## 2.1.0 — Authentication and administrator protection
- Password changes with current credential verification; account-wide session revocation, stronger requirements for new passwords.
- Server-side session epochs, role binding, inactivity/absolute timeouts, rotation and revocation; existing account popup behavior retained.
- Optional administrator TOTP with authenticated encryption, replay detection and one-time recovery codes, verified enrollment and recovery re-enrollment.
- Reauthentication for destructive moderation, runtime role assignment restrictions, append-only security and admin audit grants.
- Account-scoped local caches retained when a session is revoked, and cross-tab identity refresh.
- Additive database migration and isolated tests; existing educational content, student histories and leaderboard rows unchanged.
- 2.2 competitive integrity, 2.3 supply-chain/infrastructure/privacy and 2.4 comprehensive testing are still separate releases.
