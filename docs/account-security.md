# Account and import changes

Signup now reserves a username and writes journal settings in the same transaction as the account. Existing users keep their credentials and settings. New users add photos from their profile. Before deploying, check that old browser tabs are refreshed after the backend update. Old signup clients lack the new required fields.

## Password recovery

Set the following on each Convex deployment where recovery should be available. Keep the API key out of Vite and browser configuration.

- `RESEND_API_KEY` — a sending key for the verified sender domain
- `AUTH_EMAIL_FROM` — the verified sender address
- `SITE_URL` — the canonical HTTPS application origin

The sign-in form shows Forgot password when all three values are configured. Test in staging with an approved test mailbox before enabling production. Confirm that a code works once, expires after ten minutes, that the previous password fails, and other sessions are invalidated. Automated tests intercept delivery and use an ephemeral signing key.

## Privacy and storage

Tags and notes are independent opt-ins. Both profile routes share a projection. Avatar uploads are authenticated, bound to the owner and limited to 2 MB. Unattached new uploads expire after a day. Existing untracked images stay available and are deliberately retained on replacement because ownership cannot be verified.

## Imports

A worker reads CSV and ZIP files up to 20 MiB. ZIP processing limits archives to 2,000 members and the supported CSVs to 32 MiB combined after decompression. Larger exports can be split into separate CSV imports.
