# Database schema and deployment

PostgreSQL schema `sq`, owned by `sq_owner`; application role `sq_runtime`. The release changes are additive.

| Relation | Purpose |
|---|---|
| users | Account identity, role, password hash, visibility, progress generation, auth_epoch and mfa_enabled |
| sessions | Hashed tokens with role/epoch binding, expiry, activity, MFA/recovery assurance |
| admin_mfa | Per-account encrypted confirmed/pending seed, last accepted TOTP step, hashed one-time recovery codes |
| browser_accounts | Hashed browser-to-first-account credential |
| progress | Existing lesson records, attempts and completion timestamps; unchanged by migration |
| rate_limits | Hashed buckets and fixed request windows |
| banned_ips | Admin-configured cloud access blocks |
| audit_log | Admin action history; runtime insert/read only |
| security_events | Auth/account/role events; runtime append-only, owner review |

Apply migration `db/003_auth_hardening.sql` as owner in a transaction using the direct Neon connection on the isolated development branch before production. Existing sessions receive the role/epoch and current migration timestamp; no student history or leaderboard row is changed. The session trigger fills role/epoch for older client inserts for unenrolled identities, and rejects an enrolled identity's password-only session. An owner role-change trigger revokes sessions and records the event. Runtime can update designated user columns but not assign roles or modify immutable identifiers; it cannot edit/delete administrative or security events. It still has relational access necessary to operate the API; row-level policies and narrower grants are 2.2 scope.

Keep the additive schema in place if a code rollback is needed. Do not drop columns/tables or regrant role/audit mutations; that would undo security or destroy forensic data. A pre-2.1 application does not enforce step-up/idle/MFA checks; it is not a safe post-enrollment rollback. Prefer a forward fix or a known secure 2.1 deployment. Legacy code can continue using compatible password hashes and existing progress while rollout occurs, and the insert trigger prevents password-only issuance for an enrolled account.
