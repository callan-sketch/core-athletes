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
| `testing.html` | Testing & results: the athlete's Advanced Climbing Assessment results. Coaches open it as `testing.html?email=…`. |
| `coach.html` | Coach view: approvals, athlete details, goals, coach review, assessment records. |
| `apps-script/Code.gs` | Goes in the Core Athletes sheet, not on GitHub Pages (safe to keep in the repo: no secrets). |
| `plan.html` | Season plan: the athlete's published plan (timeline, this week, coming up, key dates). |
| `plan-builder.html` | Coach only: build a plan from goals + coach review, edit blocks, save draft, publish. |
| `plan-lib.js` | Shared plan logic: phase descriptions (edit the athlete-facing text here), the draft generator, timeline. |
| `apps-script/Plan.gs` | Third file in the Apps Script project: saves and reads plans. |
| `apps-script/Assess.gs` | Second file in the same Apps Script project: reads assessment results. |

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

## Assessment results (read only)

`Assess.gs` reads the **2 - Clean Data** tab of "Advanced Climbing Assessment — New Data System". It never writes to that workbook, its form or its report script.

- Records under an athlete's sign-in email show on their Testing & results page automatically. If that email was used on the form for more than one person (a coach's or parent's email), only rows with the athlete's name show.
- In the coach view, the **Assessment records** card links other records (different email, misspelt name) or marks one "Not theirs". Those choices go on the **Assessment links** tab of the Core Athletes sheet.
- Athletes only ever see their own records. Group averages are by gender and age bracket (≤13, 14–15, 16–17, 18+), use each climber's latest result, leave out the athlete, and only show when at least 5 climbers did that test. Height, weight and other body measurements are never compared with a group.
- If the same person sent the form twice on one day, the later one counts.
- Anyone signed in with a verified email can open `testing.html` and see the records under that email, even if they aren't a hub athlete (e.g. coming from the assessment form). They aren't added to the Athletes tab and you aren't emailed. Hub-only links are swapped for "Back to Core Learning".
- `login.html?next=testing.html` signs people in and sends them straight to their results instead of the hub home page.

## Season plans

- Coach view → athlete → **Open plan builder**. "Build draft from goals" works back from each A event (coach review peak events; otherwise the athlete's own A events): competition week, 1-week taper, 3 weeks power (boulder) or power endurance (lead), up to 4 weeks strength, base before that, 1 recovery week after. Every 4th week of a training block is lighter (every 3rd for U14 and younger). Block 1 uses the coach review's first-block focus ("Return from injury" makes it a Rebuild block). Test weeks: week 1 and the end of strength blocks, if the review lists tests.
- Edit any block (phase, length, focus, lighter weeks, test weeks, a note for the athlete). Warnings show if an A event isn't in a Competition block or there are 6 hard weeks in a row.
- **Save draft** keeps it private. **Publish** shows it on the athlete's Season plan tile, writes one row per block to the **Season plan** tab, and a summary to the Goals and Coach review tabs. **Take down** hides it again.
- Events always come from the athlete's latest goals form, so a new competition shows up the next time you open the builder.
