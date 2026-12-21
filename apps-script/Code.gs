// Core Athletes — Apps Script web app (bound to the "Core Athletes" Google Sheet).
//
// What it does
//  - Checks every request's Firebase sign-in (shared Core Learning project
//    core-coaching-login) with Google before doing anything.
//  - Lets in only emails listed on the Athletes tab with Active = Yes,
//    plus the coach emails below.
//  - Someone new who signs in is added to the Athletes tab with Active
//    empty (waiting), and the coach gets an email to approve them.
//  - Returns that athlete's hub links: the Links tab, overridden by the
//    athlete's own Everfit and season plan links.
//
// It never touches Firestore or any course sheet or script.
//
// Setup (once)
//  1. Paste this file into Extensions -> Apps Script of the Core Athletes sheet.
//  2. Run setupSheet() once and accept the permissions.
//  3. Deploy -> New deployment -> Web app. Execute as: Me.
//     Who has access: Anyone. Copy the /exec URL into HUB_API_URL in hub.js.
//  4. For later code changes: Deploy -> Manage deployments -> Edit -> New version,
//     so the URL stays the same.

// Public Firebase web API key (the same one in every Core Learning page). Not a secret.
const FIREBASE_API_KEY = 'AIzaSyAN9BVXDo15Mav2zketm5jhKRoBjs2yYX8';
const SITE_ORIGIN = 'https://athletes.corelearning.co.za';

// Emails that always get in, see every tile and (later) the coach view.
// Add the Google or email-link address you sign in with.
const COACH_EMAILS = ['callan@wam.co.za', 'info@corelearning.co.za'];

// Where "someone is waiting for approval" emails go.
const NOTIFY_EMAIL = 'callan@wam.co.za';
// Most new sign-ups added (and emailed about) per day.
const MAX_NEW_PER_DAY = 25;

const TAB_ATHLETES = 'Athletes';
const TAB_LINKS = 'Links';
const TAB_LOG = 'Access log';

const ATHLETE_HEADERS = [
  'Email', 'Name', 'Parent email', 'Age group', 'Discipline', 'Active',
  'Everfit link', 'Season plan link', 'Notes',
  'First sign-in', 'Last sign-in', 'Firebase UID'
];
const LINK_HEADERS = ['Key', 'Tile', 'URL', 'Notes'];
const LINK_ROWS = [
  ['training', 'Training', '', 'Everfit. Per-athlete "Everfit link" on Athletes overrides this.'],
  ['plan', 'Season plan', '', 'Usually per athlete: "Season plan link" on Athletes.'],
  ['goals', 'Season goals', '', 'goals.html once the goals form is live.'],
  ['checkin', 'Weekly check-in', '', ''],
  ['mindset', 'Mental skills', '', 'Mindset app URL.'],
  ['recovery', 'Recovery', '', 'Recovery app URL.'],
  ['testing', 'Testing & results', '', 'Leave empty until reports need a sign-in.']
];
const LOG_HEADERS = ['Time', 'Email', 'Result'];
const LOG_MAX_ROWS = 2000;

// ---------------------------------------------------------------- web app

function doGet() {
  return json_({ ok: true, service: 'Core Athletes' });
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const who = verifyIdToken_(body.idToken);
    if (!who) return json_({ ok: false, error: 'not-signed-in' });
    if (!who.emailVerified) return json_({ ok: false, error: 'email-not-verified' });

    switch (body.action) {
      case 'me':
        return json_(handleMe_(who));
      default:
        return json_({ ok: false, error: 'unknown-action' });
    }
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'server-error' });
  }
}

// ---------------------------------------------------------------- actions

function handleMe_(who) {
  const isCoach = COACH_EMAILS.map(lower_).indexOf(who.email) !== -1;
  const athlete = findAthlete_(who.email);
  const active = athlete && /^(yes|y|true|1)$/i.test(String(athlete.row['Active']).trim());

  if (!active && !isCoach) {
    if (!athlete) {
      const added = addPendingAthlete_(who);
      log_(who.email, added ? 'new, waiting for approval' : 'new, not added (daily limit)');
      return { ok: true, approved: false, status: 'pending' };
    }
    const said = String(athlete.row['Active']).trim();
    const switchedOff = /^(no|n|false|0)$/i.test(said);
    log_(who.email, switchedOff ? 'switched off' : 'waiting for approval');
    return { ok: true, approved: false, status: switchedOff ? 'inactive' : 'pending' };
  }

  if (athlete) recordSignIn_(athlete, who);
  log_(who.email, isCoach ? 'coach' : 'ok');

  const links = readLinks_();
  if (athlete) {
    const everfit = String(athlete.row['Everfit link'] || '').trim();
    const plan = String(athlete.row['Season plan link'] || '').trim();
    if (everfit) links.training = everfit;
    if (plan) links.plan = plan;
  }

  const name = athlete ? String(athlete.row['Name'] || '').trim() : '';
  return {
    ok: true,
    approved: true,
    role: isCoach ? 'coach' : 'athlete',
    profile: {
      name: name,
      firstName: name.split(/\s+/)[0] || '',
      ageGroup: athlete ? String(athlete.row['Age group'] || '') : '',
      discipline: athlete ? String(athlete.row['Discipline'] || '') : ''
    },
    links: links
  };
}

// ---------------------------------------------------------------- sign-in check

// Asks Google's Identity Toolkit who owns this Firebase ID token.
// A forged, expired or other-project token is refused there.
function verifyIdToken_(idToken) {
  if (!idToken || typeof idToken !== 'string' || idToken.length > 4096) return null;

  const cache = CacheService.getScriptCache();
  const key = 'tok_' + Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, idToken));
  const hit = cache.get(key);
  if (hit) return JSON.parse(hit);

  const res = UrlFetchApp.fetch(
    'https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + FIREBASE_API_KEY, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ idToken: idToken }),
      headers: { Referer: SITE_ORIGIN + '/' },
      muteHttpExceptions: true
    });
  if (res.getResponseCode() !== 200) {
    console.warn('Token lookup refused: ' + res.getResponseCode() + ' ' + res.getContentText().slice(0, 200));
    return null;
  }
  const user = (JSON.parse(res.getContentText()).users || [])[0];
  if (!user || !user.email) return null;

  const out = {
    uid: user.localId,
    email: lower_(user.email),
    emailVerified: !!user.emailVerified,
    name: String(user.displayName || '').trim().slice(0, 100)
  };
  cache.put(key, JSON.stringify(out), 300); // 5 minutes
  return out;
}

// ---------------------------------------------------------------- sheet helpers

function findAthlete_(email) {
  const sh = sheet_(TAB_ATHLETES);
  const values = sh.getDataRange().getValues();
  const headers = values[0].map(String);
  const emailCol = headers.indexOf('Email');
  if (emailCol === -1) throw new Error('Athletes tab has no Email column');
  for (let r = 1; r < values.length; r++) {
    if (lower_(values[r][emailCol]) === email) {
      const row = {};
      headers.forEach((h, i) => { row[h] = values[r][i]; });
      return { rowNumber: r + 1, headers: headers, row: row };
    }
  }
  return null;
}

function recordSignIn_(athlete, who) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return; // not worth failing the page over
  try {
    const sh = sheet_(TAB_ATHLETES);
    const now = new Date();
    const set = (header, value) => {
      const c = athlete.headers.indexOf(header);
      if (c !== -1) sh.getRange(athlete.rowNumber, c + 1).setValue(value);
    };
    if (!athlete.row['First sign-in']) set('First sign-in', now);
    set('Last sign-in', now);
    if (athlete.row['Firebase UID'] !== who.uid) set('Firebase UID', who.uid);
  } finally {
    lock.releaseLock();
  }
}

// First sign-in by someone not on the list: add them with Active empty
// (waiting) and email the coach. Capped per day so a stranger can't flood
// the sheet or the inbox.
function addPendingAthlete_(who) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return false;
  try {
    if (findAthlete_(who.email)) return true; // another request just added them

    const props = PropertiesService.getScriptProperties();
    const today = Utilities.formatDate(new Date(), 'Africa/Johannesburg', 'yyyy-MM-dd');
    const countKey = 'newSignups_' + today;
    const count = Number(props.getProperty(countKey) || 0);
    if (count >= MAX_NEW_PER_DAY) return false;
    props.setProperty(countKey, String(count + 1));

    const sh = sheet_(TAB_ATHLETES);
    const headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
    const now = new Date();
    const values = {
      'Email': who.email,
      'Name': who.name,
      'Active': '',
      'Notes': 'Signed up ' + Utilities.formatDate(now, 'Africa/Johannesburg', 'd MMM yyyy') +
               '. Choose Yes in Active to approve.',
      'First sign-in': now,
      'Last sign-in': now,
      'Firebase UID': who.uid
    };
    sh.appendRow(headers.map(h => (h in values ? values[h] : '')));
    sh.getRange(sh.getLastRow(), 1, 1, headers.length).setBackground('#fdf1e8');

    notifyCoach_(who);
    return true;
  } finally {
    lock.releaseLock();
  }
}

function notifyCoach_(who) {
  try {
    const url = SpreadsheetApp.getActiveSpreadsheet().getUrl();
    const label = who.name ? who.name + ' (' + who.email + ')' : who.email;
    MailApp.sendEmail({
      to: NOTIFY_EMAIL,
      subject: 'Core Athletes: ' + label + ' is waiting for approval',
      body:
        label + ' has just signed in to athletes.corelearning.co.za for the first time.\n\n' +
        'To let them in, open the Core Athletes sheet, find their row on the Athletes tab ' +
        '(shaded orange) and choose Yes in the Active column. Add their parent\'s email if ' +
        'they are under 18.\n\n' +
        'If you don\'t know them, choose No.\n\n' + url
    });
  } catch (err) {
    console.warn('Notify email failed: ' + err);
  }
}

function readLinks_() {
  const values = sheet_(TAB_LINKS).getDataRange().getValues();
  const headers = values[0].map(String);
  const k = headers.indexOf('Key'), u = headers.indexOf('URL');
  const links = {};
  for (let r = 1; r < values.length; r++) {
    const key = String(values[r][k] || '').trim();
    const url = String(values[r][u] || '').trim();
    if (key && url) links[key] = url;
  }
  return links;
}

function log_(email, result) {
  try {
    const sh = sheet_(TAB_LOG);
    sh.appendRow([new Date(), email, result]);
    const extra = sh.getLastRow() - 1 - LOG_MAX_ROWS;
    if (extra > 0) sh.deleteRows(2, extra);
  } catch (err) {
    console.warn('Log failed: ' + err);
  }
}

function sheet_(name) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sh) throw new Error('Missing tab "' + name + '". Run setupSheet() first.');
  return sh;
}

function lower_(v) { return String(v || '').trim().toLowerCase(); }

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ---------------------------------------------------------------- one-off setup

// Creates the tabs and headers. Safe to run again: it never deletes data.
function setupSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureTab_(ss, TAB_ATHLETES, ATHLETE_HEADERS, null);
  ensureTab_(ss, TAB_LINKS, LINK_HEADERS, LINK_ROWS);
  ensureTab_(ss, TAB_LOG, LOG_HEADERS, null);

  const athletes = ss.getSheetByName(TAB_ATHLETES);
  const activeCol = ATHLETE_HEADERS.indexOf('Active') + 1;
  athletes.getRange(2, activeCol, 999, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(['Yes', 'No'], true).build());

  const first = ss.getSheets()[0];
  if (first.getName() === 'Sheet1' && first.getLastRow() === 0) ss.deleteSheet(first);
}

function ensureTab_(ss, name, headers, rows) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers])
      .setFontWeight('bold').setBackground('#1b2a3a').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    if (rows && rows.length) sh.getRange(2, 1, rows.length, rows[0].length).setValues(rows);
    sh.autoResizeColumns(1, headers.length);
  }
  return sh;
}
