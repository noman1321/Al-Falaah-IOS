# Security and Privacy Requirements

## 1. Authentication and Authorization
- Use Supabase Auth for administrator identity.
- Admin authorization must be enforced on the server side for every request. It is enforced inside the database: each `admin_*` function looks up the caller's active role before doing anything, and the app has no other way to write. The role is never taken from the app or from the sign-in token.
- Map authenticated user IDs to active `admin_profiles` roles.
- Support role-based capabilities: owner, admin, editor.
- An in-app PIN may be used as an additional convenience lock, but not as the only authentication or authorization mechanism.
- Store any local PIN-derived material using iOS Keychain-backed secure storage and use a proper server-side authentication/authorization design for privileged actions.
- Do not place a shared committee PIN in the app bundle.
- The "Admin sign in" option is visible to every user. It must reveal nothing about admin accounts: use the same generic error for a wrong email and a wrong password.
- Administrators sign in with a dedicated admin email address and password. Use one account per administrator so the audit log identifies the actor.
- Disable public sign-up in Supabase Auth. Only the owner creates admin accounts; the first owner account is created by the operator during setup (`backend/scripts/bootstrap.py`).
- Rate-limit sign-in attempts and password-reset requests.

## 2. Secrets
- Supabase service-role key, APNs credentials, signing credentials, and any other secret must never be included in the iOS app.
- The Supabase secret key is kept in two places only: Supabase Vault, where the database reads it to create admin accounts, and the operator's own `backend/.env`. The database password is kept only in `backend/.env`. After either is rotated, run `python -m scripts.store_secrets` from `backend/`.
- No function that the app can call returns a Vault secret, and the functions that read Vault cannot be called through the Data API.
- Commit `.env.example`, never real `.env` files.
- Add `.env`, signing files, and private keys to `.gitignore`.
- Public Supabase anon key may be present in the client only when RLS is correctly configured.

## 3. Database Security
- Enable RLS on all exposed tables.
- Public read access must be limited to published records and the configured masjid.
- Admin write access must be scoped to the user's assigned masjid and role.
- Prevent users from elevating their own role.
- Validate role changes and owner actions server-side.
- Test RLS using anonymous, ordinary, editor, admin, and owner identities.
- No table can be written through the Data API. Only the functions listed in `API_CONTRACT.md` can be called; the tests fail if another function becomes callable or if an admin function does not check the caller first.

## 4. Auditability
Record:
- Actor.
- Action.
- Entity.
- Before/after values where appropriate.
- Timestamp.
- Request/correlation ID where practical.

Do not permit an admin UI action to bypass the audit trail.

## 5. Privacy
- Do not require accounts for ordinary worshippers in the first release.
- Keep display and reminder preferences local unless synchronization is explicitly required.
- Do not collect continuous location.
- Use location only for Qibla bearing and cache only what is needed.
- Avoid collecting sensitive religious practice or attendance analytics.
- Provide clear privacy disclosures for location, notifications, and diagnostics.
- Define data retention and deletion procedures before release.
- Push registration rows (`notification_devices`) are deleted by an hourly database job 30 days after push is switched off for that installation, and 365 days after the installation last checked in. The app checks in about every 30 days while push is on.
- The record of a sent push keeps its title, who asked for it and how many phones it went to, for 30 days. It does not keep the message body or any push token.
- When a push is sent, the push token, the title and the body go to Expo's push service and from there to Apple. Nothing else about the phone is sent.

## 6. Operational Safeguards
- Confirmation screen for high-impact timing changes.
- Show effective date, last editor, and last published timestamp.
- Consider a preview/diff before publishing.
- Keep database backups and a documented recovery process. Supabase's free plan makes no backups, so the operator runs `python -m scripts.backup` from `backend/` regularly and keeps the file outside the repository. The file holds admin email addresses, password hashes and push tokens and must be treated as a secret.
- Provide an emergency correction workflow.
