# Authentication architecture (2.1)

## Trust boundaries
The browser is untrusted; localStorage is a device-side study cache, never identity or a role. The same-origin JSON API obtains identity from a random 256-bit HttpOnly, Secure, SameSite=Strict, host-only session cookie. The database stores the SHA-256 digest, role at issue, authentication epoch, absolute expiry, activity timestamp, and MFA assurance. Every request checks these against the active account. Sensitive writes lock the account and session in one transaction. Sessions rotate at login, guest upgrade, password change and confirmed MFA setup. A role change revokes all sessions through a DB trigger.

New guest/student sessions expire after 30 days and 7 days idle; new admin sessions expire after 12 hours and 30 minutes idle. Existing sessions retain their original expiry; the migration starts their idle/security age at deployment for compatibility. Session activity updates are throttled to once per minute. Sessions can be revoked by logging out or by verified sign-out-all/password change. An in-flight request authorized before revocation may finish; sensitive writes recheck inside the transaction.

The persistent random browser credential preserves a guest lineage and supports explicit guest resumption. It is not proof of identity for a registered account. A signed-out registered user must prove the original credentials; an administrator must use normal login, never re-register to bypass MFA. Browser data clearing defeats device linking. A physical device/IP is not a trust boundary.

## Passwords
Scrypt uses a random 16-byte salt and 64-byte output, N=32768, r=8, p=3, maxmem=64 MiB. This is an OWASP-listed fallback configuration without adding an external dependency. Password verification computes scrypt for unknown accounts and uses constant-time comparison. New passwords require at least 15 Unicode code points and no more than 128 UTF-8 bytes; existing passwords retain compatibility. The same password is rejected on rotation. No arbitrary complexity policy is imposed. An account/IP/browser rate limit plus generic login errors mitigate enumeration and brute force; username uniqueness and differing timing cannot eliminate enumeration. Breached-password screening and stronger bot defense remain pending.

## MFA
TOTP uses a random 160-bit Base32 seed, 30-second step, HMAC-SHA1, six digits and a ±1-step window. The last accepted step is advanced atomically; a replay is rejected. The seed is encrypted under AES-256-GCM with a random nonce, version and user-bound associated data. A dedicated 32-byte server environment key is never shared with the database. Pending enrollment is bound to the verified session digest and expires in ten minutes. A verified new factor activates the account and revokes old sessions. Ten random 128-bit one-use recovery codes are shown once and stored as hashes; code consumption is atomic. A recent recovery-authenticated session may initiate replacement with the current password, but cannot bypass second-factor verification for moderation/password changes. Old authenticators and codes remain valid until the replacement is confirmed.

No password-reset flow is safe without a verified independent recovery identifier. Administrator factors are optional until safe enrollment is complete; no silent disable. If both password and recovery/authenticator access are lost, use a documented owner-supervised out-of-band recovery procedure, not a public reset endpoint.

## Sources
- OWASP Password Storage Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html
- OWASP Authentication Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
- OWASP Session Management Cheat Sheet: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- RFC 6238: https://www.rfc-editor.org/rfc/rfc6238
