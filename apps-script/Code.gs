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
// The Core Athletes sheet. Opened by ID because the "active" spreadsheet
// sometimes throws "Sheet 0 not found" after the first tab was removed.
const SHEET_ID = '1zeo7o52fYdwR-4VPB2oKs30QrcNgDhgRNXYrqiUqt60';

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
  ['plan', 'Season plan', '', 'Leave empty: plan.html is used. A per-athlete "Season plan link" still overrides it.'],
  ['goals', 'Season goals', '', 'goals.html once the goals form is live.'],
  ['checkin', 'Weekly check-in', '', ''],
  ['mindset', 'Mental skills', '', 'Mindset app URL.'],
  ['recovery', 'Recovery', '', 'Recovery app URL.'],
  ['testing', 'Testing & results', '', 'Leave empty: the hub results page (testing.html) is used.']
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
      case 'getForm':
        return json_(handleGetForm_(who, body));
      case 'saveForm':
        return json_(handleSaveForm_(who, body));
      case 'coachList':
        return json_(coachOnly_(who, () => handleCoachList_()));
      case 'coachAthlete':
        return json_(coachOnly_(who, () => handleCoachAthlete_(body)));
      case 'coachUpdateAthlete':
        return json_(coachOnly_(who, () => handleCoachUpdateAthlete_(body)));
      case 'coachSaveReview':
        return json_(coachOnly_(who, () => handleCoachSaveReview_(body)));
      default:
        // Actions from other script files (e.g. Assess.gs).
        if (typeof EXTRA_ACTIONS_ !== 'undefined' && Object.prototype.hasOwnProperty.call(EXTRA_ACTIONS_, body.action)) {
          return json_(EXTRA_ACTIONS_[body.action](who, body));
        }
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

// ---------------------------------------------------------------- forms
//
// One answer can fill more than one tab. Each form lists the tabs it writes
// to and, for each tab, [column heading, answer key]. The same answer key can
// sit under several tabs: a goals answer lands on Goals AND Mental, and later
// forms (check-in, recovery, Mindset) can add their own columns to the same
// per-athlete rows without wiping what other forms wrote.
//
// Tabs in `tabs` keep ONE row per athlete (updated each time they save).
// Tabs in `lists` keep one row per item (e.g. each event), replaced on save.
// `athlete` copies answers onto the athlete's row on the Athletes tab.
// The whole answer set is also kept on the Form data tab so the form can
// reopen with the athlete's last answers.

const FORMS = {
  goals: {
    tabs: {
      'Goals': [
        ['Discipline', 'discipline'], ['Training days a week', 'days'],
        ['Went well last season', 'wentWell'], ['Held back by', 'heldBack'],
        ['Events', 'eventsSummary'], ['A events', 'aEvents'],
        ['Realistic results', 'realisticResults'], ['Stretch results', 'stretchResults'],
        ['Happy with the day if', 'happyIf'],
        ['Rate: slab & footwork', 'rate_slab'], ['Rate: dynamic & coordination', 'rate_dyno'],
        ['Rate: steep & power', 'rate_steep'], ['Rate: finger strength', 'rate_fingers'],
        ['Rate: pull, push & core', 'rate_strength'], ['Rate: endurance', 'rate_endurance'],
        ['Rate: mobility', 'rate_mobility'], ['Rate: reading & tactics', 'rate_tactics'],
        ['Rate: nerves & pressure', 'rate_nerves'],
        ['Skill goal 1', 'skill1'], ['Skill goal 2', 'skill2'],
        ['Strength goal 1', 'strength1'], ['Strength goal 2', 'strength2'],
        ['Control goal 1', 'control1'], ['Control goal 2', 'control2'], ['Control goal 3', 'control3'],
        ['Control goal 4', 'control4'], ['Control goal 5', 'control5'],
        ['Hard times', 'hardTimes'], ['Likely obstacles', 'obstacles'],
        ['Needs from Chris', 'needs'], ['Notes', 'notes'],
        ['Top: result', 'topResult'], ['Top: skill or strength', 'topSkill'], ['Top: control', 'topControl']
      ],
      'Mental': [
        ['Next A event', 'nextAEvent'], ['Result goal', 'topResult'],
        ['Performance goal', 'topSkill'], ['Process goals', 'processGoals'],
        ['Happy with the day if', 'happyIf'], ['Nerves & pressure (1-5)', 'rate_nerves'],
        ['Held back by', 'heldBack'], ['Likely obstacles', 'obstacles']
      ]
    },
    lists: {
      'Events': {
        from: 'events',
        cols: [['Event', 'name'], ['Date', 'date'], ['Priority', 'priority'], ['Status', 'status'],
               ['Realistic result', 'realistic'], ['Stretch result', 'stretch']]
      }
    },
    athlete: [['Discipline', 'discipline']]
  },

  // Filled in by the coach on coach.html, saved against the ATHLETE's email.
  coachReview: {
    tabs: {
      'Coach review': [
        ['Peak events', 'peakEvents'], ['Goals changed', 'goalsChanged'],
        ['Tests needed', 'tests'], ['First block focus', 'focus'],
        ['Review date', 'reviewDate'], ['Coach notes', 'coachNotes']
      ],
      'Goals': [
        ['Coach: peak events', 'peakEvents'], ['Coach: first block focus', 'focus'],
        ['Coach: review date', 'reviewDate']
      ],
      'Mental': [['Coach: peak events', 'peakEvents']]
    }
  }
};

const TAB_FORM_DATA = 'Form data';
const MAX_TEXT = 600;
const MAX_LIST_ROWS = 20;
const MAX_RAW = 40000;

function access_(who) {
  const isCoach = COACH_EMAILS.map(lower_).indexOf(who.email) !== -1;
  const athlete = findAthlete_(who.email);
  const active = athlete && /^(yes|y|true|1)$/i.test(String(athlete.row['Active']).trim());
  const name = athlete ? String(athlete.row['Name'] || '').trim() : who.name;
  return { ok: !!(active || isCoach), athlete: athlete, name: name || '' };
}

function handleGetForm_(who, body) {
  const form = FORMS[body.form];
  if (!form) return { ok: false, error: 'unknown-form' };
  if (!access_(who).ok) return { ok: false, error: 'not-approved' };
  const found = findRow_(ss_().getSheetByName(TAB_FORM_DATA), who.email, body.form);
  if (!found) return { ok: true, answers: null };
  let raw = null;
  try { raw = JSON.parse(found.row['Answers'] || 'null'); } catch (err) { raw = null; }
  return { ok: true, answers: raw, updated: found.row['Updated'] || '' };
}

function handleSaveForm_(who, body) {
  if (!FORMS[body.form] || body.form === 'coachReview') return { ok: false, error: 'unknown-form' };
  const acc = access_(who);
  if (!acc.ok) return { ok: false, error: 'not-approved' };
  return saveFormFor_(who.email, acc.name, acc.athlete, body.form, body, who.email);
}

// Writes one form's answers for one athlete (by email) to every tab it maps to.
function saveFormFor_(email, name, athlete, formId, body, byEmail) {
  const form = FORMS[formId];
  const answers = (body.answers && typeof body.answers === 'object') ? body.answers : {};
  const lists = (body.lists && typeof body.lists === 'object') ? body.lists : {};
  let raw = '';
  try { raw = JSON.stringify(body.raw || {}); } catch (err) { raw = '{}'; }
  if (raw.length > MAX_RAW) return { ok: false, error: 'too-big' };

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'busy' };
  try {
    const now = new Date();
    const base = { email: email, name: name, now: now };

    Object.keys(form.tabs).forEach(tab => {
      upsertRow_(tab, base, form.tabs[tab].map(c => [c[0], answers[c[1]]]));
    });

    Object.keys(form.lists || {}).forEach(tab => {
      const spec = form.lists[tab];
      const items = Array.isArray(lists[spec.from]) ? lists[spec.from].slice(0, MAX_LIST_ROWS) : [];
      replaceList_(tab, base, spec.cols, items);
    });

    if (athlete && form.athlete) {
      const sh = sheet_(TAB_ATHLETES);
      form.athlete.forEach(c => {
        const v = clean_(answers[c[1]]);
        const col = athlete.headers.indexOf(c[0]);
        if (v && col !== -1) sh.getRange(athlete.rowNumber, col + 1).setValue(v);
      });
    }

    upsertRow_(TAB_FORM_DATA, base, [['Form', formId], ['Answers', raw]], formId);
    log_(byEmail, 'saved ' + formId + (byEmail !== email ? ' for ' + email : ''));
    return { ok: true, saved: now.toISOString() };
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------- coach view
// Only the COACH_EMAILS can use these.

const COACH_EDITABLE = ['Name', 'Parent email', 'Age group', 'Discipline', 'Active',
  'Everfit link', 'Season plan link', 'Notes'];

function coachOnly_(who, fn) {
  if (COACH_EMAILS.map(lower_).indexOf(who.email) === -1) return { ok: false, error: 'not-coach' };
  return fn();
}

function handleCoachList_() {
  const values = sheet_(TAB_ATHLETES).getDataRange().getValues();
  const head = values[0].map(String);
  const fd = ss_().getSheetByName(TAB_FORM_DATA);
  const fdVals = fd && fd.getLastRow() > 1 ? fd.getDataRange().getValues() : [];
  const fdHead = fdVals.length ? fdVals[0].map(String) : [];
  const saved = {};
  for (let r = 1; r < fdVals.length; r++) {
    const e = lower_(fdVals[r][fdHead.indexOf('Email')]);
    saved[e + '|' + fdVals[r][fdHead.indexOf('Form')]] = fdVals[r][fdHead.indexOf('Updated')];
  }
  const athletes = [];
  for (let r = 1; r < values.length; r++) {
    const row = {};
    head.forEach((h, i) => { row[h] = values[r][i]; });
    const email = lower_(row['Email']);
    if (!email) continue;
    athletes.push({
      email: email, name: String(row['Name'] || ''), active: String(row['Active'] || ''),
      ageGroup: String(row['Age group'] || ''), discipline: String(row['Discipline'] || ''),
      lastSignIn: row['Last sign-in'] || '', goals: saved[email + '|goals'] || '',
      review: saved[email + '|coachReview'] || ''
    });
  }
  // People who have sent a form but aren't on the Athletes tab (e.g. coaches
  // testing the forms) still show, so nothing anyone sends goes missing.
  const listed = {};
  athletes.forEach(a => { listed[a.email] = true; });
  for (let r = 1; r < fdVals.length; r++) {
    const e = lower_(fdVals[r][fdHead.indexOf('Email')]);
    if (!e || listed[e]) continue;
    listed[e] = true;
    const isCoach = COACH_EMAILS.map(lower_).indexOf(e) !== -1;
    athletes.push({
      email: e, name: String(fdVals[r][fdHead.indexOf('Name')] || ''), active: isCoach ? 'Coach' : '',
      notListed: true, ageGroup: '', discipline: '', lastSignIn: '',
      goals: saved[e + '|goals'] || '', review: saved[e + '|coachReview'] || ''
    });
  }
  return { ok: true, athletes: athletes };
}

function handleCoachAthlete_(body) {
  const email = lower_(body.email);
  const athlete = findAthlete_(email);
  const read = formId => {
    const f = findRow_(ss_().getSheetByName(TAB_FORM_DATA), email, formId);
    if (!f) return null;
    try { return { answers: JSON.parse(f.row['Answers'] || 'null'), updated: f.row['Updated'] }; }
    catch (err) { return null; }
  };
  const goals = read('goals'), review = read('coachReview');
  if (!athlete && !goals && !review) return { ok: false, error: 'no-athlete' };
  const profile = {};
  COACH_EDITABLE.concat(['Email', 'First sign-in', 'Last sign-in']).forEach(h => { profile[h] = athlete ? (athlete.row[h] || '') : ''; });
  if (!athlete) {
    const f = findRow_(ss_().getSheetByName(TAB_FORM_DATA), email);
    profile['Name'] = f ? String(f.row['Name'] || '') : '';
    profile['Email'] = email;
  }
  return { ok: true, profile: profile, notListed: !athlete,
    isCoach: COACH_EMAILS.map(lower_).indexOf(email) !== -1, goals: goals, review: review };
}

function handleCoachUpdateAthlete_(body) {
  const email = lower_(body.email);
  const fields = (body.fields && typeof body.fields === 'object') ? body.fields : {};
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, error: 'busy' };
  try {
    const athlete = findAthlete_(email);
    if (!athlete) return { ok: false, error: 'no-athlete' };
    const sh = sheet_(TAB_ATHLETES);
    Object.keys(fields).forEach(h => {
      if (COACH_EDITABLE.indexOf(h) === -1) return;
      let v = clean_(fields[h]);
      if (h === 'Active' && ['Yes', 'No', ''].indexOf(v) === -1) return;
      if (/link$/.test(h) && v && !/^https:\/\//i.test(v) && !/^[a-z0-9_\-\/]+\.html/i.test(v)) return;
      const c = athlete.headers.indexOf(h);
      if (c !== -1) sh.getRange(athlete.rowNumber, c + 1).setValue(v);
    });
    if (fields['Active'] === 'Yes' || fields['Active'] === 'No') {
      sh.getRange(athlete.rowNumber, 1, 1, athlete.headers.length).setBackground(null);
    }
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function handleCoachSaveReview_(body) {
  const email = lower_(body.email);
  const athlete = findAthlete_(email);
  let name = athlete ? String(athlete.row['Name'] || '').trim() : '';
  if (!athlete) {
    const f = findRow_(ss_().getSheetByName(TAB_FORM_DATA), email);
    if (!f) return { ok: false, error: 'no-athlete' };
    name = String(f.row['Name'] || '').trim();
  }
  return saveFormFor_(email, name, athlete, 'coachReview', body, 'coach');
}

// One row per athlete (per form, for Form data). Only this form's columns are
// written; columns that other forms own are left as they are.
function upsertRow_(tabName, base, pairs, formKey) {
  const headers = ['Email', 'Name', 'Updated'].concat(pairs.map(p => p[0]));
  const sh = ensureSheet_(tabName, headers);
  const head = headerRow_(sh);
  const found = findRow_(sh, base.email, formKey);
  const rowNumber = found ? found.rowNumber : sh.getLastRow() + 1;
  const row = found ? head.map(h => found.row[h]) : head.map(() => '');
  const put = (h, v) => { const i = head.indexOf(h); if (i !== -1) row[i] = v; };
  put('Email', base.email);
  if (base.name) put('Name', base.name);
  put('Updated', base.now);
  pairs.forEach(p => put(p[0], p[0] === 'Answers' ? String(p[1] || '') : clean_(p[1])));
  sh.getRange(rowNumber, 1, 1, head.length).setValues([row]);
}

// Many rows per athlete: their old rows are removed and the new set added.
function replaceList_(tabName, base, cols, items) {
  const headers = ['Email', 'Name', 'Updated'].concat(cols.map(c => c[0]));
  const sh = ensureSheet_(tabName, headers);
  const head = headerRow_(sh);
  const values = sh.getDataRange().getValues();
  const ec = head.indexOf('Email');
  for (let r = values.length - 1; r >= 1; r--) {
    if (lower_(values[r][ec]) === base.email) sh.deleteRow(r + 1);
  }
  const rows = items.filter(it => it && typeof it === 'object').map(it => {
    const row = head.map(() => '');
    const put = (h, v) => { const i = head.indexOf(h); if (i !== -1) row[i] = v; };
    put('Email', base.email); put('Name', base.name); put('Updated', base.now);
    cols.forEach(c => put(c[0], clean_(it[c[1]])));
    return row;
  });
  if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, head.length).setValues(rows);
}

function ensureSheet_(name, headers) {
  const ss = ss_();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers])
      .setFontWeight('bold').setBackground('#1b2a3a').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    return sh;
  }
  const head = headerRow_(sh);
  const missing = headers.filter(h => head.indexOf(h) === -1);
  if (missing.length) {
    sh.getRange(1, head.length + 1, 1, missing.length).setValues([missing])
      .setFontWeight('bold').setBackground('#1b2a3a').setFontColor('#ffffff');
  }
  return sh;
}

function headerRow_(sh) {
  const n = sh.getLastColumn();
  return n ? sh.getRange(1, 1, 1, n).getValues()[0].map(String) : [];
}

// Finds an athlete's row by Email (and Form, on the Form data tab).
function findRow_(sh, email, formKey) {
  if (!sh || sh.getLastRow() < 2) return null;
  const values = sh.getDataRange().getValues();
  const head = values[0].map(String);
  const ec = head.indexOf('Email'), fc = head.indexOf('Form');
  for (let r = 1; r < values.length; r++) {
    if (lower_(values[r][ec]) !== email) continue;
    if (formKey && fc !== -1 && String(values[r][fc]) !== formKey) continue;
    const row = {};
    head.forEach((h, i) => { row[h] = values[r][i]; });
    return { rowNumber: r + 1, row: row };
  }
  return null;
}

// Plain text only: no formulas, no control characters, capped length.
function clean_(v) {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) v = v.join(', ');
  let s = String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, MAX_TEXT);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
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
    const url = ss_().getUrl();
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

let ss__ = null;
function ss_() { return ss__ || (ss__ = SpreadsheetApp.openById(SHEET_ID)); }

function sheet_(name) {
  const sh = ss_().getSheetByName(name);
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
  const ss = ss_();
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
