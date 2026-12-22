// Core Athletes — season plan logic, shared by plan.html (athlete) and
// plan-builder.html (coach). No sign-in or network code here.
//
// A plan is:
//   { start: "YYYY-MM-DD" (a Monday),
//     events: [{ name, date: "YYYY-MM-DD", priority: "A"|"B"|"C" }],
//     blocks: [{ phase, weeks, focus: [..], notes, deloads: [week numbers], tests: [week numbers] }] }
// Blocks run back to back from `start`; week numbers inside a block start at 1.
//
// To change what athletes read about each phase, edit PHASES below.

export const PHASES = {
  base: {
    name: "Base & capacity", color: "#8fc1c1", loading: true,
    focus: ["Base / general", "Technique"],
    about: "Building the engine: general strength, plenty of easy-to-moderate climbing and technique work. It should feel steady, not maximal."
  },
  strength: {
    name: "Strength", color: "#1b2a3a", loading: true,
    focus: ["Finger strength", "Max strength"],
    about: "Getting stronger: heavy, short efforts for fingers and pulling, with full rest between sets. Quality over quantity, so stop before it gets sloppy."
  },
  power: {
    name: "Power", color: "#d9764a", loading: true,
    focus: ["Power"],
    about: "Turning strength into speed: limit bouldering, dynamic moves and explosive pulling. Short, fresh and high quality."
  },
  powerEndurance: {
    name: "Power endurance", color: "#b5577b", loading: true,
    focus: ["Power endurance"],
    about: "Holding on when pumped: intervals, 4x4s and route circuits. Hard and tiring, so recovery between sessions matters."
  },
  rebuild: {
    name: "Rebuild", color: "#7d9a5b", loading: true,
    focus: ["Return from injury"],
    about: "Rebuilding after injury: gradual, symptom-guided loading back to full training. Follow your rehab exactly and tell your coach about any pain."
  },
  peak: {
    name: "Peak & taper", color: "#e3a72f", loading: false,
    focus: ["Mental skills"],
    about: "Sharpening up: less volume, same intensity and competition-style practice. You should start to feel fresh and fast."
  },
  compete: {
    name: "Competition", color: "#c0392b", loading: false,
    focus: [],
    about: "Competition week: short, sharp sessions and rest. Trust the work you've done."
  },
  recover: {
    name: "Recovery", color: "#cfc8ba", loading: false,
    focus: ["Mobility"],
    about: "Recovery: easy, fun climbing and rest, so body and mind can reset before the next build."
  }
};
export const PHASE_ORDER = ["base", "strength", "power", "powerEndurance", "rebuild", "peak", "compete", "recover"];

export const WEEK_TEXT = {
  build: "Training week.",
  deload: "Lighter week: roughly half the usual volume, keep a little intensity. Use it to recover; don't add extra.",
  taper: "Taper week: less volume, stay sharp.",
  compete: "Competition week.",
  recover: "Easy week.",
  test: "Testing week: redo your assessment so progress can be tracked and the next block adjusted."
};

export const FOCUS = ["Base / general", "Finger strength", "Max strength", "Power", "Power endurance",
  "Endurance", "Technique", "Mobility", "Mental skills", "Return from injury"];

// ------------------------------------------------------------------ dates
export function parseDate(s) {
  const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}
export function fmtISO(d) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
export function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
export function mondayOf(d) { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); const wd = (x.getDay() + 6) % 7; return addDays(x, -wd); }
export function nextMonday(from = new Date()) { const m = mondayOf(from); return fmtISO(fmtISO(m) === fmtISO(from) ? m : addDays(m, 7)); }
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function fmtDay(d) { d = typeof d === "string" ? parseDate(d) : d; return d ? `${d.getDate()} ${MON[d.getMonth()]}` : ""; }
export function fmtDayYear(d) { d = typeof d === "string" ? parseDate(d) : d; return d ? `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}` : ""; }
function weekIndex(start, date) { return Math.round((mondayOf(date) - parseDate(start)) / (7 * 864e5)); }

// ------------------------------------------------------------------ expand
// One entry per week, with dates, phase, week type, tests and events.
export function expand(plan) {
  const out = [];
  const start = parseDate(plan.start);
  if (!start) return out;
  let i = 0;
  (plan.blocks || []).forEach((b, bi) => {
    const ph = PHASES[b.phase] || PHASES.base;
    for (let w = 1; w <= b.weeks; w++, i++) {
      const date = addDays(start, i * 7);
      let type = "build";
      if (b.phase === "compete") type = "compete";
      else if (b.phase === "peak") type = "taper";
      else if (b.phase === "recover") type = "recover";
      else if ((b.deloads || []).includes(w)) type = "deload";
      const end = addDays(date, 6);
      const events = (plan.events || []).filter(e => { const d = parseDate(e.date); return d && d >= date && d <= end; });
      out.push({ index: i, block: bi, weekInBlock: w, blockWeeks: b.weeks, date, phase: b.phase, phaseName: ph.name,
        color: ph.color, type, test: (b.tests || []).includes(w), events });
    }
  });
  return out;
}

export function blockDates(plan) {
  const start = parseDate(plan.start);
  let i = 0;
  return (plan.blocks || []).map(b => { const s = addDays(start, i * 7); i += b.weeks; return { start: s, end: addDays(s, b.weeks * 7 - 1) }; });
}

// ------------------------------------------------------------------ generate
// inputs: { start, events, discipline, ageGroup, firstFocus: [], tests: [] }
export function generate(inp) {
  const start = inp.start;
  const startD = parseDate(start);
  const events = (inp.events || []).filter(e => parseDate(e.date) && parseDate(e.date) >= startD)
    .sort((a, b) => a.date.localeCompare(b.date));
  const A = events.filter(e => e.priority === "A");
  const disc = String(inp.discipline || "");
  const lead = /lead/i.test(disc), boulder = /boulder/i.test(disc);
  const specific = lead && !boulder ? "powerEndurance" : "power";
  const specificFocus = lead && boulder ? ["Power", "Power endurance"] : null;
  const youth = /^U1[0-4]$/.test(String(inp.ageGroup || ""));

  const blocks = [];
  const push = (phase, weeks, focus) => { if (weeks > 0) blocks.push({ phase, weeks, focus: (focus || PHASES[phase].focus).slice(0, 2), notes: "", deloads: [], tests: [] }); };
  // Under-14s: blocks of up to 3 weeks (2 hard + 1 lighter); others up to 4 (3 + 1).
  const size = youth ? 3 : 4;
  // Base weeks in blocks of `size`; a short leftover (1 week, or 2 for adults) joins the last block.
  const pushBase = n => {
    if (n <= 0) return;
    const sizes = [];
    while (n >= size) { sizes.push(size); n -= size; }
    if (n > 0) { if (n >= size - 1 || !sizes.length) sizes.push(n); else sizes[sizes.length - 1] += n; }
    sizes.forEach(w => push("base", w));
  };

  let cursor = 0;
  if (!A.length) {
    pushBase(size); push("strength", size); push(specific, size, specificFocus);
  } else {
    A.forEach((ev, k) => {
      const e = weekIndex(start, parseDate(ev.date));
      if (e < cursor) return; // falls inside the previous competition/recovery
      const W = e - cursor + 1;
      const taper = W >= 3 ? 1 : 0;
      let rem = W - 1 - taper;
      const spec = Math.min(3, rem); rem -= spec;
      const str = Math.min(size, rem); rem -= str;
      pushBase(rem);
      push("strength", str);
      push(specific, spec, specificFocus);
      push("peak", taper);
      push("compete", 1);
      cursor = e + 1;
      const next = A[k + 1];
      const nextWeek = next ? weekIndex(start, parseDate(next.date)) : null;
      if (nextWeek === null || nextWeek > cursor + 1) { push("recover", 1); cursor += 1; }
    });
  }

  // First block: the coach's chosen focus; "Return from injury" makes it a rebuild block.
  const ff = (inp.firstFocus || []).filter(Boolean);
  if (blocks.length && ff.length) {
    if (ff.includes("Return from injury") && PHASES[blocks[0].phase].loading) blocks[0].phase = "rebuild";
    blocks[0].focus = ff.slice(0, 2);
  }

  // Deloads: every `size`th week of a loading block is lighter (week 4, or week 3
  // for under-14s), plus the last week if enough hard weeks are left over.
  // No deload right before a taper or competition: that does the same job.
  blocks.forEach((b, k) => {
    if (!PHASES[b.phase].loading) return;
    const next = blocks[k + 1];
    const tapering = next && (next.phase === "peak" || next.phase === "compete");
    for (let w = size; w <= b.weeks; w += size) if (!(tapering && w === b.weeks)) b.deloads.push(w);
    const left = b.weeks % size;
    if (b.weeks > size && left >= size - 1 && !tapering) b.deloads.push(b.weeks);
  });

  // Tests: week 1, then the last week of each strength block (if 8+ weeks since the last test).
  if ((inp.tests || []).length && blocks.length) {
    blocks[0].tests.push(1);
    let last = 0, i = 0;
    blocks.forEach(b => {
      if (b.phase === "strength" && i + b.weeks - 1 - last >= 8) { b.tests.push(b.weeks); last = i + b.weeks - 1; }
      i += b.weeks;
    });
  }
  return { start, events, blocks };
}

// ------------------------------------------------------------------ checks
export function warnings(plan) {
  const out = [];
  const weeks = expand(plan);
  if (!weeks.length) return ["The plan has no weeks yet."];
  const last = weeks[weeks.length - 1];
  (plan.events || []).filter(e => e.priority === "A").forEach(e => {
    const w = weeks.find(x => x.events.includes(e));
    if (!w) out.push(`${e.name} (${fmtDay(e.date)}) is outside the plan.`);
    else if (w.phase !== "compete") out.push(`${e.name} falls in a ${w.phaseName} week, not a Competition block.`);
  });
  let hard = 0;
  weeks.forEach(w => {
    if (w.type === "build" && PHASES[w.phase].loading) { hard++; if (hard === 6) out.push(`6 hard weeks in a row without a deload, from ${fmtDay(addDays(w.date, -35))}.`); }
    else hard = 0;
  });
  if (last && last.date < mondayOf(new Date())) out.push("The whole plan is in the past.");
  return out;
}

// ------------------------------------------------------------------ timeline
// A strip of weeks, coloured by phase, with markers for events, tests and today.
export function timelineHtml(plan, opts = {}) {
  const weeks = expand(plan);
  if (!weeks.length) return "";
  const today = mondayOf(new Date());
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let lastLabel = -9;
  const cells = weeks.map(w => {
    const showDate = (w.weekInBlock === 1 || w.index === 0) && w.index - lastLabel >= 3;
    if (showDate) lastLabel = w.index;
    const now = +w.date === +today;
    const ev = w.events.map(e => `<span class="tl-ev tl-${esc(e.priority)}" title="${esc(e.name)} ${esc(fmtDay(e.date))}">${e.priority === "A" ? "★" : "●"}</span>`).join("");
    const label = `${fmtDay(w.date)}: ${w.phaseName}${w.type === "deload" ? " (deload)" : ""}${w.test ? ", test" : ""}${w.events.length ? ", " + w.events.map(e => e.name).join(", ") : ""}`;
    return `<div class="tl-wk${now ? " tl-now" : ""}${w.type === "deload" ? " tl-deload" : ""}" style="--c:${w.color}" title="${esc(label)}" data-week="${w.index}">
      <div class="tl-bar"></div><div class="tl-marks">${ev}${w.test ? '<span class="tl-test" title="Testing week">T</span>' : ""}</div>
      ${showDate ? `<div class="tl-date">${esc(fmtDay(w.date))}</div>` : ""}</div>`;
  }).join("");
  const used = [...new Set(weeks.map(w => w.phase))];
  const legend = used.map(p => `<span class="tl-key"><i style="background:${PHASES[p].color}"></i>${esc(PHASES[p].name)}</span>`).join("") +
    `<span class="tl-key"><i class="tl-key-deload"></i>Deload</span><span class="tl-key"><b>★</b>A event</span><span class="tl-key"><b class="tl-test">T</b>Test</span>`;
  return `<div class="tl" ${opts.id ? `id="${opts.id}"` : ""}><div class="tl-row">${cells}</div></div><div class="tl-legend">${legend}</div>`;
}

export const TIMELINE_CSS = `
.tl{ overflow-x:auto; padding:22px 2px 4px; -webkit-overflow-scrolling:touch; }
.tl-row{ display:flex; gap:3px; min-width:min-content; }
.tl-wk{ position:relative; width:22px; flex:0 0 22px; }
.tl-bar{ height:34px; border-radius:4px; background:var(--c); }
.tl-deload .tl-bar{ opacity:.45; background:repeating-linear-gradient(135deg, var(--c) 0 4px, transparent 4px 7px); border:1px solid var(--c); }
.tl-now .tl-bar{ outline:3px solid var(--navy, #1b2a3a); outline-offset:2px; }
.tl-now::before{ content:"Now"; position:absolute; top:-20px; left:50%; transform:translateX(-50%); font-size:0.68rem; font-weight:700; color:var(--navy, #1b2a3a); }
.tl-marks{ height:16px; display:flex; justify-content:center; gap:1px; font-size:0.72rem; line-height:16px; }
.tl-ev.tl-A{ color:#c0392b; } .tl-ev.tl-B{ color:#d9764a; } .tl-ev.tl-C{ color:#8a8f8c; }
.tl-test{ font-weight:700; font-size:0.62rem; color:#fff; background:#3a8a8c; border-radius:3px; padding:0 2px; line-height:13px; height:13px; margin-top:1px; }
.tl-date{ position:absolute; top:52px; left:0; font-size:0.64rem; color:var(--ink-soft, #5a5f5c); white-space:nowrap; }
.tl-row{ padding-bottom:16px; }
.tl-legend{ display:flex; flex-wrap:wrap; gap:6px 14px; font-size:0.76rem; color:var(--ink-soft, #5a5f5c); margin-top:6px; }
.tl-key{ display:inline-flex; align-items:center; gap:5px; }
.tl-key i{ width:12px; height:12px; border-radius:3px; display:inline-block; }
.tl-key .tl-key-deload{ background:repeating-linear-gradient(135deg, #8fc1c1 0 3px, transparent 3px 5px); border:1px solid #8fc1c1; }
.tl-key b{ color:#c0392b; font-weight:700; }
.tl-key b.tl-test{ color:#fff; }
`;
