# Core Athletes (athletes.corelearning.co.za)

Sign-in and home page for Chris's online-coached athletes.

## What this touches, and what it doesn't

- **Uses** the sign-in part of the shared Firebase project `core-coaching-login`.
- **Never touches** Firestore (`users/...` course records, payments, module unlocks), Cloud Functions, any course page, the Signups sheet or the Student Tracker.
- Athlete data lives in its own Google Sheet, **Core Athletes**, through its own Apps Script.
- Signing out here doesn't sign anyone out of a course site.

## Files

| File | What it is |
| --- | --- |
| `index.html` | Home page. Signed out: tiles locked. Signed in and on the list: tiles open. |
| `login.html` | Google sign-in or an emailed sign-in link. No passwords. |
| `hub.js` | Shared sign-in code. **Paste the Apps Script URL into `HUB_API_URL`.** |
| `hub.css` | Shared styles (Core Learning design). |
| `CNAME`, `robots.txt` | Domain, and keeps the hub out of search results. |
| `apps-script/Code.gs` | Goes in the Core Athletes sheet, not on GitHub Pages (safe to keep in the repo: no secrets). |

## Setup, in order

### 1. Google Sheet and Apps Script (about 10 min)
1. Create a Google Sheet called **Core Athletes**.
2. Extensions → Apps Script. Replace the starter code with `apps-script/Code.gs`.
3. In `COACH_EMAILS`, put the email you'll sign in with yourself.
4. Run `setupSheet` once and accept the permissions. It creates the **Athletes**, **Links** and **Access log** tabs.
5. Deploy → New deployment → Web app. Execute as: **Me**. Who has access: **Anyone**. Copy the URL ending in `/exec`.
6. Paste that URL into `HUB_API_URL` in `hub.js`.
7. Later code changes: Deploy → Manage deployments → Edit → **New version**, so the URL stays the same.

### 2. Firebase console, project core-coaching-login (about 3 min)
1. Authentication → Sign-in method → **Email/Password** → turn on **Email link (passwordless sign-in)**. Leave Email/Password itself on: the courses use it.
2. Google is already on (the courses use it). Nothing to change.
3. Authentication → Settings → Authorized domains → **Add domain** → `athletes.corelearning.co.za`.

Neither change alters how the course sites sign people in.

### 3. GitHub Pages
1. New repo `callan-sketch/core-athletes`. Upload every file in this folder.
2. Settings → Pages → Deploy from branch `main`, folder `/ (root)`. Custom domain `athletes.corelearning.co.za`.

### 4. GoDaddy DNS
1. Add a **CNAME** record: name `athletes`, value `callan-sketch.github.io`.
2. Once GitHub shows the domain as working, tick **Enforce HTTPS**.

### 5. Test
1. On the **Athletes** tab, add yourself with Active = `Yes`.
2. Sign in with Google, sign out, then sign in with the email link.
3. Sign in with an email that isn't listed: you should see "isn't on Chris's athlete list yet".
4. Check the Access log tab shows each attempt.

## Day to day

- **Add an athlete:** new row on Athletes: Email (the one they'll sign in with), Name, Parent email, Age group, Discipline, Active = `Yes`, and their Everfit and season plan links.
- **Remove access:** set Active to `No`.
- **Add or change a tile's link:** fill the URL on the Links tab. Empty = "Coming soon". A per-athlete Everfit or season plan link overrides the Links tab.
- First sign-in, Last sign-in and Firebase UID fill in automatically.

## If something goes wrong

- **"Couldn't load your hub":** open the Apps Script → Executions. "Token lookup refused 403" means the Firebase API key has website restrictions that block Apps Script. Paste the error into the chat with Claude rather than loosening the key, which the courses also use.
- **Email link not arriving:** it comes from `noreply@core-coaching-login.firebaseapp.com` and may land in spam. A custom sender domain can be set up later.
- **Google sign-in does nothing on a phone:** the athlete is in an in-app browser (Gmail, Instagram, WhatsApp). Open in Chrome or Safari, or use the email link.

## Forms: one answer, several tabs

Hub forms (starting with `goals.html`) save through the `saveForm` action in `apps-script/Code.gs`.
The `FORMS` map at the top of the forms section says where every answer goes:

- `tabs`: one row per athlete, updated on each save. The same answer can be listed under
  several tabs. For example, goals answers fill both **Goals** and **Mental**. Each form only writes its
  own columns, so later forms (check-in, recovery, Mindset) can add columns to the same row
  without wiping each other.
- `lists`: one row per item (e.g. each event on **Events**), replaced on each save.
- `athlete`: copied onto the athlete's row on **Athletes** (e.g. Discipline).
- The full answers are also kept on **Form data**, so the form reopens with the last answers.

To add a form: add an entry to `FORMS`, build the page, and redeploy as a new version.
