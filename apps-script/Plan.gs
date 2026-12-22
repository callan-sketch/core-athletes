// Core Athletes — season plans (third script file).
//
// The coach builds each athlete's plan in plan-builder.html and saves a draft
// or publishes it. Athletes only ever see the PUBLISHED plan (plan.html).
//  - Whole plan (draft + published) is kept on the Form data tab, form "seasonPlan".
//  - Publishing also writes one row per block to the "Season plan" tab, and a
//    short summary to the Goals and Coach review tabs (one answer, several tabs).
// Actions are listed in EXTRA_ACTIONS_ (Assess.gs).

const PLAN_FORM = 'seasonPlan';
const TAB_PLAN = 'Season plan';
const PLAN_PHASES = {
  base: 'Base & capacity', strength: 'Strength', power: 'Power', powerEndurance: 'Power endurance',
  rebuild: 'Rebuild', peak: 'Peak & taper', compete: 'Competition', recover: 'Recovery'
};
const PLAN_COLS = [
  ['Block', 'n'], ['Start', 'start'], ['End', 'end'], ['Weeks', 'weeks'], ['Phase', 'phaseName'],
  ['Focus', 'focus'], ['Deload weeks', 'deloads'], ['Test weeks', 'tests'], ['Notes', 'notes']
];

function planRead_(email) {
  const f = findRow_(ss_().getSheetByName(TAB_FORM_DATA), email, PLAN_FORM);
  if (!f) return null;
  try { return JSON.parse(f.row['Answers'] || 'null'); } catch (err) { return null; }
}

function planDate_(s) {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return isNaN(d) ? null : d;
}
function planIso_(d) {
  return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
}
function planText_(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max); }

// Checks and tidies a plan from the browser. Returns null if it isn't valid.
function planClean_(p) {
  if (!p || typeof p !== 'object') return null;
  const start = planDate_(p.start);
  if (!start || start.getDay() !== 1) return null;
  if (!Array.isArray(p.blocks) || !p.blocks.length || p.blocks.length > 30) return null;
  let total = 0;
  const blocks = [];
  for (let i = 0; i < p.blocks.length; i++) {
    const b = p.blocks[i] || {};
    const weeks = Math.round(Number(b.weeks));
    if (!PLAN_PHASES[b.phase] || !(weeks >= 1 && weeks <= 12)) return null;
    total += weeks;
    const weekList = a => (Array.isArray(a) ? a : []).map(Number).filter(n => n >= 1 && n <= weeks && n === Math.round(n))
      .filter((n, k, arr) => arr.indexOf(n) === k).sort((x, y) => x - y);
    blocks.push({
      phase: b.phase, weeks: weeks,
      focus: (Array.isArray(b.focus) ? b.focus : []).slice(0, 3).map(f => planText_(f, 40)).filter(Boolean),
      notes: planText_(b.notes, 400),
      deloads: weekList(b.deloads), tests: weekList(b.tests)
    });
  }
  if (total > 60) return null;
  const events = (Array.isArray(p.events) ? p.events : []).slice(0, 20).map(e => ({
    name: planText_(e && e.name, 80), date: planDate_(e && e.date) ? e.date : '',
    priority: ['A', 'B', 'C'].indexOf(e && e.priority) !== -1 ? e.priority : 'C'
  })).filter(e => e.name && e.date);
  return { start: planIso_(start), blocks: blocks, events: events };
}

// Athlete: their published plan only.
function planMine_(who) {
  const acc = access_(who);
  if (!acc.ok) return { ok: false, error: 'not-approved' };
  const stored = planRead_(who.email);
  return { ok: true, name: acc.name || who.name || '', plan: stored && stored.published ? stored.published : null,
    publishedAt: stored && stored.publishedAt || '' };
}

// Coach: draft and published plan for one athlete.
function planCoachGet_(email) {
  if (!email) return { ok: false, error: 'no-athlete' };
  const stored = planRead_(email) || {};
  return { ok: true, draft: stored.draft || null, published: stored.published || null,
    publishedAt: stored.publishedAt || '', updatedAt: stored.updatedAt || '' };
}

// Coach: save a draft, publish it, or take the published plan down.
// body: { email, plan, publish: bool, unpublish: bool }
function planCoachSave_(who, body) {
  const email = lower_(body.email);
  if (!email) return { ok: false, error: 'no-athlete' };
  const athlete = findAthlete_(email);
  const name = hubName_(email);
  if (!athlete && !findRow_(ss_().getSheetByName(TAB_FORM_DATA), email)) return { ok: false, error: 'no-athlete' };

  const plan = body.unpublish ? null : planClean_(body.plan);
  if (!body.unpublish && !plan) return { ok: false, error: 'bad-plan' };

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'busy' };
  try {
    const now = new Date();
    const base = { email: email, name: name, now: now };
    const stored = planRead_(email) || {};
    if (plan) { stored.draft = plan; stored.updatedAt = now.toISOString(); }

    if (body.publish && plan) {
      stored.published = plan;
      stored.publishedAt = now.toISOString();
      const start = planDate_(plan.start);
      let offset = 0;
      const rows = plan.blocks.map((b, i) => {
        const s = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset * 7);
        const e = new Date(s.getFullYear(), s.getMonth(), s.getDate() + b.weeks * 7 - 1);
        offset += b.weeks;
        return { n: i + 1, start: planIso_(s), end: planIso_(e), weeks: b.weeks, phaseName: PLAN_PHASES[b.phase],
          focus: b.focus.join(', '), deloads: b.deloads.join(', '), tests: b.tests.join(', '), notes: b.notes };
      });
      replaceList_(TAB_PLAN, base, PLAN_COLS, rows);
      const summary = rows.map(r => r.phaseName + ' ' + r.weeks + 'w').join(' > ');
      upsertRow_('Goals', base, [['Coach: plan published', planIso_(now)], ['Coach: plan', summary]]);
      upsertRow_('Coach review', base, [['Plan published', planIso_(now)]]);
    } else if (body.unpublish) {
      stored.published = null;
      stored.publishedAt = '';
      replaceList_(TAB_PLAN, base, PLAN_COLS, []);
      upsertRow_('Goals', base, [['Coach: plan published', ''], ['Coach: plan', '']]);
      upsertRow_('Coach review', base, [['Plan published', '']]);
    }

    const raw = JSON.stringify(stored);
    if (raw.length > MAX_RAW) return { ok: false, error: 'too-big' };
    upsertRow_(TAB_FORM_DATA, base, [['Form', PLAN_FORM], ['Answers', raw]], PLAN_FORM);
    log_(who.email, (body.publish ? 'published' : body.unpublish ? 'unpublished' : 'saved draft') + ' plan for ' + email);
    return Object.assign({ ok: true }, planCoachGet_(email));
  } finally {
    lock.releaseLock();
  }
}
