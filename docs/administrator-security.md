# Administrator security

1. Sign in with the existing password, open Settings & backup → Account security (also in Administration).
2. Choose **Set up two-factor authentication** and verify the current password. On a trusted device, manually add the displayed key to a reputable authenticator as a time-based six-digit account (30 seconds).
3. Enter the current code; activation occurs only after successful verification. Save all ten one-time codes in a trusted password manager or offline secure location. They are not displayed again. Never send them or the setup key to support/chat.
4. A new login requires password plus TOTP (or one unused recovery code). During login, enter the code in the optional authenticator/recovery-code field. A code cannot be reused; wait for the next time step if necessary.
5. To replace a lost authenticator, sign in using password and a recovery code, then choose Replace authenticator within ten minutes; password verification is still required. Confirm the new authenticator before old codes are invalidated. Other security actions require a distinct unused factor.
6. Sensitive moderation (delete/reset/ban/unban) requires current credentials on each operation. Admins cannot change their own privilege or delete other administrators through the app. Confirm targets carefully; reset/delete is intentionally destructive when explicitly invoked.
7. Use Sign out all devices and change password if you suspect session theft. Keep the encryption key in a secure server-only secret store; a missing key prevents TOTP verification, but valid recovery codes still work. Do not rotate this key without a migration plan.

If both password and recovery path are lost, contact the project owner outside this application. Verify identity in an independent trusted channel, preserve backups, and perform a documented owner-authorized recovery with a new credential; never reveal an existing password/hash/seed. Do not disable 2FA for an existing administrator as a convenience. No enrollment, password changes or destructive admin actions were performed against real administrator/student accounts as part of this release.
