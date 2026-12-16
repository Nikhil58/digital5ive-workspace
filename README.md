# Digital5ive Workspace

The project dashboard I designed and built to run [Digital5ive](https://digital5ive.com): client work on a Kanban board, a schedule, monthly reports with attendance, notes, messages and an admin view of the team. Live at **[workspace.digital5ive.com](https://workspace.digital5ive.com)** (sign-in required).

![Work board](docs/board.png)

**Stack:** React 18 · Vite 6 · Tailwind CSS · Firebase Auth + Cloud Firestore · Netlify Functions (Gemini AI proxy) · Vitest

---

React + Vite + Tailwind project dashboard (Kanban board, schedule, monthly report with
login/logout attendance, notes, admin member overview) backed by Firebase Auth + Cloud Firestore.

## Scripts

```sh
npm install      # Node 22+
npm run dev      # local dev server
npm test         # unit tests (dates, deadlines, typo engine, report maths)
npm run build    # production build into dist/
```

## One-time Firebase setup (required - data will NOT save until this is done)

1. **Authentication → Sign-in method**: enable *Email/Password* and *Google*.
2. **Authentication → Settings → Authorized domains**: add your Netlify domain / custom domain.
3. **Firestore Database**: create it if needed, then publish the rules in `firestore.rules`
   (Rules tab → paste → Publish, or `npx firebase-tools deploy --only firestore:rules`).
   Each user can only read/write `users/{their uid}`; the verified admin can read all members.
4. **Realtime Database is no longer used.** The old test-mode rules expire on 22 Nov 2026.

Data lives in `users/{uid}` (keyed by Firebase UID, not by email).

## Admin account

The admin is `pillinikhil5@gmail.com` (change `ADMIN_EMAIL` in `digital5ive_workspace.tsx` **and**
`firestore.rules` together). Admin features require a **verified** email: sign in with Google, or
sign up with email/password and click the verification link Firebase emails you.

## Optional: AI features (Gemini)

The Gemini key is never shipped to the browser. Add `GEMINI_API_KEY` in Netlify → Site settings →
Environment variables; the `netlify/functions/ai.js` proxy verifies the user's Firebase token
before calling Gemini. Without the key the app uses built-in templates.

## Deploy to Netlify

Import the repo; `netlify.toml` sets the build command, publish dir, functions dir and security headers.
