# Security audit — Release 2.1 scope

Baseline inspected: main de591473f546e9d7d31ed036e2ae62180f6e1787, Vercel production deployment matched; DB `restless-sun-05926344`, `sq` schema. No separate previous security-audit document or issue was present in the accessible repository; prior release security notes were revalidated. No private learner records were queried.

| Severity | Finding / evidence | Affected component | Remediation / state |
|---|---|---|---|
| High | Existing sessions had no idle limit, account epoch or role issuance check | API, sessions | Mitigated: bounded expiry, epoch, role binding, rotation, role-change trigger, all-session revocation |
| High | Admin moderation required only a valid bearer session | API, admin panel | Resolved in current API: current-password verification and second factor when enrolled per mutation |
| High | No administrator MFA | API, identity DB | Mitigated: optional encrypted TOTP, one-time recovery, enrollment and replay controls; existing admin must enroll manually |
| High | Runtime could mutate/delete audit_log and update/insert roles | DB grants | Mitigated: append-only event grants and column-level role protection; DB owner remains trusted |
| High | Progress and ranking could be fabricated by client-reported lesson flags | sync/leaderboard | Unresolved; history preserved; competitive integrity is 2.2 |
| High | Competitive answers and attempt data were available in client practice catalog | assets/data.js, mock API | Unresolved; separate protected exam mode is 2.2 |
| Medium | No password-change or sign-out-all interface | account/settings | Resolved in current API: password verification, 15-character new password policy, rotation and revocation |
| Medium | Login enumeration and credential stuffing controls incomplete | auth/API | Mitigated: constant-work unknown-password check, generic login failures, IP/browser/identity limits; unique signup constraints and timing remain observable |
| Medium | Revoked-session sync removed local account cache | assets/app.js | Resolved: preserve scoped cache, require matching authenticated identity; device-side cache not encrypted |
| Medium | Public immutable deployments may expose old code | Vercel | Pending infrastructure deployment protection verification; ensure non-current generated URLs are restricted before relying on MFA |
| Medium | No verified independent password recovery identifier | account | Accepted risk: no insecure reset endpoint; admin factors have one-time recovery codes |
| Medium | Runtime permission scope beyond chosen account rows; no RLS | DB | Unresolved; 2.2 least-privilege/RLS review |
| Medium | Lockfile, dependency/secret history scans and anti-bot protection incomplete | repo/infra | Unresolved; 2.3 |
| Low | Third-party font resources, local storage and CSP inline-style allowance | frontend | Further audit in 2.3, not changed here |
| Informational | No full penetration test, browser/SaaS abuse or load proof | platform | 2.4 and safe bounded tests; never guarantee prevention of automation |

Tests required for release: RFC 6238 and cryptographic helpers; simulated API/transaction handler tests for guest upgrade, session restore, password change, revocation, generic auth errors, authorization, CSRF, 2FA activation, replay, recovery and re-enrollment, admin step-up. Existing static/UI logic tests cover session-popup and course/run preservation. On isolated PostgreSQL use privilege assertions, session insert trigger and role-change transaction checks; preview smoke and production health are separate. Test details, PR/deployment and remaining limitations are recorded at release handoff. Synthetic test credentials only; no destructive production testing.
