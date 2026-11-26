# BME Management Meeting System — SvelteKit + Supabase

This is the v5.8 single-file BME Meeting System rebuilt as a SvelteKit 3 + TypeScript app. All records are stored in
Supabase, and access to each meeting function is enforced in the database with row-level security (RLS).

## 1. Create the database

1. Open your Supabase project → **SQL Editor** → **New query**.
2. Paste the whole of `supabase/schema.sql` and click **Run**. It is safe to run again later.

This creates the tables, the RLS policies, the helper functions (`claim_person`, `bootstrap_system_admin`,
`function_stats` and others) and a private Storage bucket called `attachments` (50 MB per file).

## 2. Configure authentication

In **Authentication → URL Configuration**:

- **Site URL**: where the app runs, e.g. `http://localhost:5173` while developing and your production URL later.
- **Redirect URLs**: add `<your-url>/login` (needed for email confirmation and password reset links).

**Authentication → Providers → Email** is on by default. With **Confirm email** on, new users have to click the link
in their confirmation email before they can sign in.

## 3. Run the app

```bash
npm install
# .env already holds the project URL; paste your key into VITE_SUPABASE_KEY
#   (Project Settings → API Keys → "Publishable key", or the legacy "anon public" key)
npm run dev        # http://localhost:5173
npm run build      # static site in ./build (deploy to Vercel, Netlify, Cloudflare Pages, any static host)
```

Never put the `service_role` / secret key in `.env`. The key in this file is sent to every browser.

## 4. First use

1. Open the app and choose **Create your account** (email + password).
2. The People Master is empty at this point, so you are shown **First-time setup**. This makes you the System Admin
   and the Secretary of the first meeting function.
3. Add people in **People Master**. A person gets access by creating an account with the **same email** you
   recorded for them.
4. Use **Meeting Functions** to set who belongs to each function (P&C group) and who is its Secretary.

## Roles

| Role | Can do |
|---|---|
| System Admin (`people.access = 'Admin'`) | Manage people, meeting functions and memberships; export the audit trail |
| Secretary (per function) | Create and edit meetings, type and structure minutes, sync actions, use the recycle bin |
| Member / PIC | View their functions; on points where they are named or delegated: change status, comment, attach files, delegate |

These rules are enforced in Postgres (RLS policies plus guard triggers), not just in the UI.

## Project layout

```
supabase/schema.sql           Database: tables, RLS, RPCs, storage bucket + policies
src/app.css                   Global stylesheet (all v5.8 styles consolidated)
src/app.html                  HTML shell
src/routes/+layout.svelte     Header, navigation, P&C banner, toasts, undo bar, auth gate
src/routes/+page.svelte       Dashboard
src/routes/login/             Sign in / create account / reset password / first-time setup
src/routes/live/              Live Meeting (meeting details + structured minutes)
src/routes/actions/           Master Action Tracker
src/routes/meetings/          Meetings & Minutes archive
src/routes/people/            People Master
src/routes/followup/          Follow-up Centre (email drafts)
src/routes/m365/              Microsoft 365 Setup
src/routes/bin/               Recycle Bin
src/routes/functions/         Meeting Functions (System Admin)
src/lib/supabase.ts           Supabase client
src/lib/store.svelte.ts       App state, data loading, permission helpers
src/lib/api.ts                People, functions, meetings, actions, comments
src/lib/minutes.ts            Outline numbering / hierarchy helpers (pure functions)
src/lib/minutes-api.ts        Minutes row edits, PIC updates, delegation, sync to tracker
src/lib/recycle.ts            Delete-to-bin, undo, restore, purge
src/lib/attachments.ts        Supabase Storage uploads and downloads
src/lib/export.ts             HTML minutes, print/PDF, CSV, audit, JSON backup, mailto drafts
src/lib/components/           MinutesGrid, OwnerPicker, PointUpdates, AttachBlock, ActionForm, PersonChip
```

SvelteKit 3 notes: the configuration lives in `vite.config.ts` (there is no `svelte.config.js`), and library
imports use `#lib/...`, which is mapped in the `imports` field of `package.json`.

## Changes from the single-file version

- **Sign-in**: Supabase email + password replaces the per-browser PIN. "Reset PIN" becomes "Forgot password".
- **Backup / Restore**: Backup now exports the current function's records as JSON. Restore-from-file has been removed,
  because the shared database is backed up by Supabase (Dashboard → Database → Backups).
- **Collapsed / expanded points**: remembered per browser rather than shared, so one person folding the minutes
  does not fold them for everyone else.
- **Attachments**: stored in Supabase Storage rather than the browser, so every member can open them.
