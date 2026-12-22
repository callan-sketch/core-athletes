// Core Athletes — Advanced Climbing Assessment results (second script file).
//
// READ-ONLY on the assessment workbook "Advanced Climbing Assessment — New
// Data System". It only reads the "2 - Clean Data" tab and never writes to
// that workbook, its form or its report script.
//
// Matching records to hub athletes
//  - A "record person" is one email + name pair on Clean Data.
//  - Records under the athlete's sign-in email show automatically, unless
//    that email has been used for more than one person (e.g. a coach or
//    parent email). Then only the rows whose name matches the athlete do.
//  - The coach links or hides any other record person in the coach view.
//    Those choices go on the "Assessment links" tab of the Core Athletes sheet.
//  - Anyone signed in (hub athlete or not) can see the records under their own
//    verified email, e.g. from the assessment form's confirmation screen.
//  - Athletes only ever get their own records. Group averages are only shown
//    when the group has at least MIN_GROUP people.

const ASSESS_SHEET_ID = '1fuawJFXVSWh-A3uwWLCqpWfuj0J6FDqgoMMVqO7_zN4';
const ASSESS_TAB = '2 - Clean Data';
const TAB_ASSESS_LINKS = 'Assessment links';
const ASSESS_LINK_HEADERS = ['Hub email', 'Record email', 'Record name', 'Action', 'By', 'When'];
const MIN_GROUP = 5;

// Sections and metrics, by Clean Data header. compare:false = no "better than" line.
const ASSESS_SECTIONS = [
  { id: 'body', title: 'Body', notes: [], metrics: [
    { key: 'Height_cm', label: 'Height', unit: 'cm', compare: false, positive: true },
    { key: 'Weight_kg', label: 'Weight', unit: 'kg', compare: false, positive: true },
    { key: 'Wingspan_cm', label: 'Wingspan', unit: 'cm', compare: false, positive: true },
    { key: 'Ape_index', label: 'Ape index (wingspan − height)', unit: 'cm', compare: false, derived: true },
    { key: 'Max_Vert_Reach_cm', label: 'Standing reach', unit: 'cm', compare: false, positive: true } ] },
  { id: 'pull', title: 'Pulling strength', notes: ['PullUp_Notes'], metrics: [
    { key: 'Max_Pullups_reps', label: 'Max pull-ups', unit: 'reps' },
    { key: '2RM_Pullup_kg', label: '2RM weighted pull-up', unit: 'kg added' } ] },
  { id: 'push', title: 'Pushing & jump', notes: ['Pushup_Notes', 'Jump_Notes'], metrics: [
    { key: 'Pushups_per_min', label: 'Push-ups in 1 min', unit: 'reps' },
    { key: 'Jump_Height_cm', label: 'Jump height', unit: 'cm' } ] },
  { id: 'core', title: 'Core', notes: ['Core_Notes'], metrics: [
    { key: 'L_Sit_sec', label: 'L-sit', unit: 's' },
    { key: 'Hollow_Body_sec', label: 'Hollow body', unit: 's' },
    { key: 'Plank_sec', label: 'Plank', unit: 's' } ] },
  { id: 'finger', title: 'Finger strength', notes: ['Tindeq_Notes', 'MaxHang_Notes'], metrics: [
    { key: 'MaxHang_20mm_kg', label: 'Max hang 20 mm', unit: 'kg' },
    { key: 'MVC_Left_kg', label: 'Peak force left', unit: 'kg' },
    { key: 'MVC_Right_kg', label: 'Peak force right', unit: 'kg' },
    { key: 'RFD_Left', label: 'Rate of force left', unit: '' },
    { key: 'RFD_Right', label: 'Rate of force right', unit: '' },
    { key: 'CF_Left', label: 'Critical force left', unit: '' },
    { key: 'CF_Right', label: 'Critical force right', unit: '' } ] },
  { id: 'endurance', title: 'Finger endurance', notes: ['Loaded_Rep_Notes', 'BW_Endurance_Notes', 'Jug_Notes', '1Arm_Notes'], metrics: [
    { key: 'Loaded_Repeaters_sec', label: 'Loaded repeaters', unit: 's' },
    { key: 'BW_Hang_20mm_sec', label: 'Hang 20 mm', unit: 's' },
    { key: 'BW_Repeaters_sec', label: 'Repeaters', unit: 's' },
    { key: 'Jug_90deg_sec', label: 'Jug hang, 90° arms', unit: 's' },
    { key: '1Arm_Hang_L_sec', label: 'One-arm hang left', unit: 's' },
    { key: '1Arm_Hang_R_sec', label: 'One-arm hang right', unit: 's' } ] },
  { id: 'power', title: 'Power', notes: ['Campus_Notes'], metrics: [
    { key: 'Campus_L_cm', label: 'Campus reach left', unit: 'cm' },
    { key: 'Campus_R_cm', label: 'Campus reach right', unit: 'cm' } ] },
  { id: 'legs', title: 'Legs & mobility', notes: [], metrics: [
    { key: 'Cossack_L', label: 'Cossack squat left', unit: '/ 4', scale: true },
    { key: 'Cossack_R', label: 'Cossack squat right', unit: '/ 4', scale: true },
    { key: 'BoxStep_L_inch', label: 'Box step-up left', unit: 'inch' },
    { key: 'BoxStep_R_inch', label: 'Box step-up right', unit: 'inch' } ] }
];
const ASSESS_CONTEXT = { 'PullUp_Type': 'Pull-up test', 'Finger_Grip_Pos': 'Grip', 'Finger_Equipment': 'Finger test kit' };

// Actions added to doPost (see the default branch in Code.gs). Season plan
// actions (myPlan, coachPlan, coachSavePlan) live in Plan.gs.
const EXTRA_ACTIONS_ = {
  myAssessments: (who) => {
    const acc = access_(who);
    // Open to anyone signed in: only records under their own verified email (or linked by the coach).
    return Object.assign(assessResults_(who.email, acc.name || who.name, false), { hubAthlete: acc.ok });
  },
  coachAssessments: (who, body) => coachOnly_(who, () => {
    const email = lower_(body.email);
    return assessResults_(email, hubName_(email), true);
  }),
  assessmentWho: (who) => { const acc = access_(who); return { ok: true, hubAthlete: acc.ok, name: acc.name || who.name || '' }; }, coachAssessmentRecords: (who, body) => coachOnly_(who, () => assessRecordsFor_(lower_(body.email))),
  coachLinkAssessment: (who, body) => coachOnly_(who, () => assessLink_(who, body)), myPlan: (who) => planMine_(who), coachPlan: (who, body) => coachOnly_(who, () => planCoachGet_(lower_(body.email))), coachSavePlan: (who, body) => coachOnly_(who, () => planCoachSave_(who, body))
};

// ---------------------------------------------------------------- reading the workbook

function normName_(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z\s'-]/g, ' ').replace(/\s+/g, ' ').trim();
}
function personKey_(email, name) { return lower_(email) + '|' + normName_(name); }

function parseWhen_(v) {
  if (v instanceof Date) return v;
  const m = String(v || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  return new Date(+m[3], +m[1] - 1, +m[2], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
}
function ymd_(d) {
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
}
function num_(v, metric) {
  if (v === '' || v === null || v === undefined) return null;
  if (metric && metric.scale) { const m = String(v).match(/^\s*(\d)/); return m ? +m[1] : null; }
  const n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
  if (!isFinite(n)) return null;
  if (metric && metric.positive && n <= 0) return null;
  return Math.round(n * 100) / 100;
}
function bracket_(age) {
  if (!isFinite(age)) return '';
  if (age <= 13) return '≤13';
  if (age < 16) return '14–15';
  if (age < 18) return '16–17';
  return '18+';
}

// One session per person per day (the last one sent that day wins, so a
// form sent twice by mistake counts once).
function readAssessments_() {
  const sh = SpreadsheetApp.openById(ASSESS_SHEET_ID).getSheetByName(ASSESS_TAB);
  if (!sh) throw new Error('Assessment tab missing');
  const values = sh.getDataRange().getValues();
  let h = -1;
  for (let i = 0; i < Math.min(5, values.length); i++) {
    if (values[i].map(String).indexOf('Email') !== -1) { h = i; break; }
  }
  if (h === -1) throw new Error('Assessment headers not found');
  const head = values[h].map(String);
  const col = k => head.indexOf(k);
  const ci = { when: col('Timestamp'), email: col('Email'), first: col('First_Name'), last: col('Surname'),
    gender: col('Gender'), yob: col('Year_of_Birth'), age: col('Age') };
  const byKey = {};
  for (let r = h + 1; r < values.length; r++) {
    const row = values[r];
    const email = lower_(row[ci.email]);
    if (!email) continue;
    const when = parseWhen_(row[ci.when]);
    if (!when) continue;
    const name = (String(row[ci.first] || '').trim() + ' ' + String(row[ci.last] || '').trim()).trim();
    const key = personKey_(email, name);
    const p = byKey[key] || (byKey[key] = { key: key, email: email, name: name, gender: '', yob: '', days: {} });
    const day = ymd_(when);
    const prev = p.days[day];
    if (prev && prev.when > when) continue;
    const vals = {}, text = {}, notes = {}, ctx = {};
    ASSESS_SECTIONS.forEach(sec => {
      sec.metrics.forEach(m => {
        if (m.derived) return;
        const c = col(m.key); if (c === -1) return;
        const n = num_(row[c], m);
        if (n !== null) vals[m.key] = n;
        if (m.scale && String(row[c] || '').trim()) text[m.key] = String(row[c]).trim();
      });
      const ns = sec.notes.map(k => col(k) === -1 ? '' : String(row[col(k)] || '').trim()).filter(Boolean);
      if (ns.length) notes[sec.id] = ns.join(' · ').slice(0, 400);
    });
    if (vals.Height_cm && vals.Wingspan_cm) vals.Ape_index = Math.round((vals.Wingspan_cm - vals.Height_cm) * 10) / 10;
    Object.keys(ASSESS_CONTEXT).forEach(k => { const c = col(k); if (c !== -1 && String(row[c] || '').trim()) ctx[k] = String(row[c]).trim(); });
    const age = num_(row[ci.age], null);
    p.gender = String(row[ci.gender] || p.gender || '').trim();
    p.yob = String(row[ci.yob] || p.yob || '').trim();
    p.days[day] = { when: when, date: day, age: age, values: vals, text: text, notes: notes, context: ctx };
  }
  return Object.keys(byKey).map(k => {
    const p = byKey[k];
    p.sessions = Object.keys(p.days).sort().map(d => p.days[d]);
    delete p.days;
    return p;
  });
}

// ---------------------------------------------------------------- links

function readAssessLinks_() {
  const sh = ensureSheet_(TAB_ASSESS_LINKS, ASSESS_LINK_HEADERS);
  if (sh.getLastRow() < 2) return [];
  const values = sh.getDataRange().getValues();
  const head = values[0].map(String);
  const i = k => head.indexOf(k);
  const out = [];
  for (let r = 1; r < values.length; r++) {
    const hub = lower_(values[r][i('Hub email')]);
    if (!hub) continue;
    out.push({ rowNumber: r + 1, hub: hub, key: personKey_(values[r][i('Record email')], values[r][i('Record name')]),
      action: lower_(values[r][i('Action')]) });
  }
  return out;
}

function hubName_(email) {
  const a = findAthlete_(email);
  if (a && String(a.row['Name'] || '').trim()) return String(a.row['Name']).trim();
  const f = findRow_(ss_().getSheetByName(TAB_FORM_DATA), email);
  return f ? String(f.row['Name'] || '').trim() : '';
}

// Which record people belong to this hub email, and why.
function resolvePeople_(hubEmail, hubName, people, links) {
  const mine = links.filter(l => l.hub === hubEmail);
  const hidden = {}, linked = {};
  mine.forEach(l => { if (l.action === 'hide') hidden[l.key] = true; else if (l.action === 'link') linked[l.key] = true; });
  const sameEmail = people.filter(p => p.email === hubEmail);
  const names = {};
  sameEmail.forEach(p => { names[normName_(p.name)] = true; });
  const shared = Object.keys(names).length > 1;
  const nn = normName_(hubName);
  const out = [];
  people.forEach(p => {
    let how = '';
    if (linked[p.key]) how = 'linked';
    else if (p.email === hubEmail && (!shared || (nn && normName_(p.name) === nn))) how = 'auto';
    if (how && !hidden[p.key]) out.push({ person: p, how: how });
  });
  return { list: out, shared: shared, hiddenKeys: Object.keys(hidden) };
}

// ---------------------------------------------------------------- results

function assessResults_(hubEmail, hubName, forCoach) {
  const people = readAssessments_();
  const res = resolvePeople_(hubEmail, hubName, people, readAssessLinks_());
  const sessions = [];
  res.list.forEach(x => x.person.sessions.forEach(s => sessions.push(s)));
  sessions.sort((a, b) => a.when - b.when);
  // Two linked records on the same day: keep the later one.
  const byDay = {};
  sessions.forEach(s => { byDay[s.date] = s; });
  const ordered = Object.keys(byDay).sort().map(d => byDay[d]);
  const base = { ok: true, name: hubName || (res.list[0] ? res.list[0].person.name : ''), sections: sectionsOut_(), context: ASSESS_CONTEXT };
  if (!ordered.length) return Object.assign(base, { sessions: [], groups: {}, group: '', shared: forCoach ? res.shared : undefined });

  // Each test's most recent result, from whichever session it was done in.
  const latest = { values: {}, dates: {}, text: {} };
  ordered.forEach(s => Object.keys(s.values).forEach(k => {
    latest.values[k] = s.values[k]; latest.dates[k] = s.date;
    if (s.text[k]) latest.text[k] = s.text[k]; else delete latest.text[k];
  }));
  let gender = '';
  res.list.forEach(x => { if (x.person.gender) gender = x.person.gender; });
  const br = bracket_(ordered[ordered.length - 1].age);
  const groups = groupStats_(people, gender, br, res.list.map(x => x.person.key), latest);
  const out = Object.assign(base, {
    gender: gender, group: (gender ? (/^f/i.test(gender) ? 'Females' : 'Males') + ' ' : '') + br,
    groups: groups, latest: latest,
    sessions: ordered.map(s => ({ date: s.date, age: s.age, values: s.values, text: s.text, notes: s.notes, context: s.context }))
  });
  if (forCoach) {
    out.shared = res.shared;
    out.records = res.list.map(x => ({ email: x.person.email, name: x.person.name, tests: x.person.sessions.length, how: x.how }));
  }
  return out;
}

function sectionsOut_() {
  return ASSESS_SECTIONS.map(s => ({ id: s.id, title: s.title,
    metrics: s.metrics.map(m => ({ key: m.key, label: m.label, unit: m.unit, compare: m.compare !== false, scale: !!m.scale })) }));
}

// Group = same gender and age bracket, one value per person (their latest
// test in that bracket), the athlete themselves left out. Body measurements
// (height, weight etc.) are never compared with a group.
function groupStats_(people, gender, br, ownKeys, latest) {
  const out = {};
  if (!gender || !br) return out;
  const g = /^f/i.test(gender) ? 'f' : 'm';
  const pools = {};
  people.forEach(p => {
    if (ownKeys.indexOf(p.key) !== -1) return;
    if ((/^f/i.test(p.gender) ? 'f' : 'm') !== g || !p.gender) return;
    const inBr = p.sessions.filter(s => bracket_(s.age) === br);
    if (!inBr.length) return;
    const seen = {};
    for (let i = inBr.length - 1; i >= 0; i--) {
      Object.keys(inBr[i].values).forEach(k => {
        if (seen[k]) return;
        seen[k] = true;
        (pools[k] = pools[k] || []).push(inBr[i].values[k]);
      });
    }
  });
  const noGroup = {};
  ASSESS_SECTIONS.forEach(sec => sec.metrics.forEach(m => { if (m.compare === false) noGroup[m.key] = true; }));
  Object.keys(pools).forEach(k => {
    if (noGroup[k]) return;
    const v = pools[k];
    if (v.length < MIN_GROUP) return;
    const avg = v.reduce((a, b) => a + b, 0) / v.length;
    const mine = latest.values[k];
    const o = { avg: Math.round(avg * 10) / 10, n: v.length };
    if (mine !== undefined) o.pct = Math.round(100 * v.filter(x => x < mine).length / v.length);
    out[k] = o;
  });
  return out;
}

// ---------------------------------------------------------------- coach: records and links

function assessRecordsFor_(hubEmail) {
  if (!hubEmail) return { ok: false, error: 'no-athlete' };
  const people = readAssessments_();
  const hubName = hubName_(hubEmail);
  const links = readAssessLinks_();
  const res = resolvePeople_(hubEmail, hubName, people, links);
  const mine = {};
  res.list.forEach(x => { mine[x.person.key] = x.how; });
  const nn = normName_(hubName);
  const parts = nn.split(' ');
  const first = parts[0] || '', last = parts.length > 1 ? parts[parts.length - 1] : '';
  const local = hubEmail.split('@')[0].replace(/[^a-z]/g, '');
  const summary = p => {
    const s = p.sessions[p.sessions.length - 1];
    return { email: p.email, name: p.name, gender: p.gender, yob: p.yob, tests: p.sessions.length, last: s ? s.date : '' };
  };
  const suggested = [];
  people.forEach(p => {
    if (mine[p.key] || res.hiddenKeys.indexOf(p.key) !== -1) return;
    const pn = normName_(p.name);
    const pp = pn.split(' ');
    const why = [];
    if (nn && pn === nn) why.push('same name');
    else if (last && pp[pp.length - 1] === last && first && pp[0] && pp[0][0] === first[0]) why.push('similar name');
    if (p.email === hubEmail) why.push('same email, different name');
    else if (local.length >= 4 && p.email.split('@')[0].replace(/[^a-z]/g, '') === local) why.push('similar email');
    if (why.length) suggested.push(Object.assign(summary(p), { why: why.join(', ') }));
  });
  const all = people.map(summary).sort((a, b) => a.name.localeCompare(b.name));
  return { ok: true, name: hubName, shared: res.shared,
    linked: res.list.map(x => Object.assign(summary(x.person), { how: x.how })),
    hidden: people.filter(p => res.hiddenKeys.indexOf(p.key) !== -1).map(summary),
    suggested: suggested.slice(0, 15), all: all };
}

// action: 'link' | 'hide' | 'reset' (reset removes the coach's choice).
function assessLink_(who, body) {
  const hub = lower_(body.email);
  const recEmail = lower_(body.recordEmail);
  const recName = String(body.recordName || '').trim().slice(0, 120);
  const action = String(body.linkAction || '');
  if (!hub || !recEmail || ['link', 'hide', 'reset'].indexOf(action) === -1) return { ok: false, error: 'bad-request' };
  const key = personKey_(recEmail, recName);
  const exists = readAssessments_().some(p => p.key === key);
  if (!exists) return { ok: false, error: 'no-record' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, error: 'busy' };
  try {
    const sh = ensureSheet_(TAB_ASSESS_LINKS, ASSESS_LINK_HEADERS);
    const rows = readAssessLinks_().filter(l => l.hub === hub && l.key === key).map(l => l.rowNumber).sort((a, b) => b - a);
    rows.forEach(r => sh.deleteRow(r));
    if (action !== 'reset') {
      const head = headerRow_(sh);
      const row = head.map(h => ({ 'Hub email': hub, 'Record email': recEmail, 'Record name': clean_(recName),
        'Action': action === 'link' ? 'Link' : 'Hide', 'By': who.email, 'When': new Date() })[h] || '');
      sh.appendRow(row);
    }
  } finally { lock.releaseLock(); }
  return assessRecordsFor_(hub);
}
