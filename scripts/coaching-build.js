#!/usr/bin/env node
/**
 * Coaching plans: validates the content library and regenerates everything derived from it.
 *
 *   - supabase/migrations/20261206100200_coaching_seed.sql   content (upserts by key / id)
 *   - supabase/migrations/20261206100300_coaching_check.sql  SQL functions vs the fixture
 *   - lib/__tests__/fixtures/coaching-fixture.json           Jest + SQL cases
 *   - docs/coaching-review.md                                every text, for copy review
 *
 *   node scripts/coaching-build.js           # validate + regenerate
 *   node scripts/coaching-build.js --check   # validate only
 *
 * Content: supabase/content/coaching/library.json. Same rules as lib/coaching.ts and the
 * SQL functions in supabase/migrations/20261206100100_coaching.sql (change all three
 * together; a rule change also needs a new migration replacing the SQL function).
 */
const fs = require('fs');
const { findUsSpellings } = require('./lib/britishSpelling');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const LIBRARY_FILE = path.join(ROOT, 'supabase', 'content', 'coaching', 'library.json');
const SEED_FILE = path.join(ROOT, 'supabase', 'migrations', '20261206100200_coaching_seed.sql');
const CHECK_FILE = path.join(ROOT, 'supabase', 'migrations', '20261206100300_coaching_check.sql');
const FIXTURE_FILE = path.join(ROOT, 'lib', '__tests__', 'fixtures', 'coaching-fixture.json');
const REVIEW_FILE = path.join(ROOT, 'docs', 'coaching-review.md');

const FOCUSES = ['conflict', 'communication', 'appreciation', 'routine_change', 'planning', 'quality_time', 'giving_space', 'decisions'];
const TYPES = ['lover', 'business_partner', 'family'];
const TYPE_LABELS = { lover: 'Lover', business_partner: 'Business partner', family: 'Family' };
const TRAITS = ['social', 'curiosity', 'organization', 'kindness', 'chill'];
const AREAS = ['communication', 'energy', 'conflict', 'values'];

// ---------------------------------------------------------------------------
// Rules (keep in sync with lib/coaching.ts and the SQL functions)
// ---------------------------------------------------------------------------

const RULES = { bigGap: 20, low: 40 };
const OVERLAP_RISKS = ['organization', 'kindness', 'chill'];
const AREA_FOCUS = { communication: 'communication', energy: 'quality_time', conflict: 'conflict', values: 'decisions' };
const DEFAULT_FOCUS_ORDER = {
  lover: ['communication', 'appreciation', 'quality_time', 'conflict', 'planning', 'decisions', 'routine_change', 'giving_space'],
  business_partner: ['communication', 'decisions', 'planning', 'conflict', 'appreciation', 'routine_change', 'giving_space', 'quality_time'],
  family: ['appreciation', 'communication', 'quality_time', 'conflict', 'planning', 'decisions', 'giving_space', 'routine_change'],
};
const PLAN_DAYS = 14;
const WEEK_DAYS = 7;

const tenths = value => Math.round(value * 10);

function focusForTrait(trait, gap) {
  if (trait === 'social') return gap > 0 ? 'quality_time' : 'giving_space';
  return { curiosity: 'routine_change', organization: 'planning', kindness: 'appreciation', chill: 'conflict' }[trait];
}

// Typical area scores (AREA_TYPICAL_SCORES in lib/compatibilityV2.ts, compatibility_area_rank_key() in SQL).
const AREA_TYPICAL = { communication: 65, energy: 78, conflict: 54, values: 66 };
const areaRankKey = (area, score) => tenths(score) - AREA_TYPICAL[area] * 10;

function suggest(me, them, areas, type) {
  const candidates = [];
  TRAITS.forEach((trait, index) => {
    const M = tenths(me[trait]);
    const T = tenths(them[trait]);
    const gap = T - M;
    if (Math.abs(gap) >= RULES.bigGap * 10) candidates.push({ focus: focusForTrait(trait, gap), weight: Math.abs(gap), index });
    else if (OVERLAP_RISKS.includes(trait) && M < RULES.low * 10 && T < RULES.low * 10) {
      candidates.push({ focus: focusForTrait(trait, gap), weight: 1000 - (M + T), index });
    }
  });
  const challenges = candidates.sort((a, b) => b.weight - a.weight || a.index - b.index).map(item => item.focus);
  const result = [];
  const add = (focus, reason) => {
    if (focus && result.length < 3 && !result.some(item => item.focus === focus)) result.push({ focus, reason });
  };
  add(challenges[0], 'challenge');
  if (areas) {
    // Weakest = furthest below the area's typical score (getWeakestArea in lib/compatibilityV2.ts).
    const weakest = AREAS.map((area, index) => ({ area, index, value: areaRankKey(area, areas[area]) })).sort((a, b) => a.value - b.value || a.index - b.index)[0];
    add(AREA_FOCUS[weakest.area], 'area');
  }
  challenges.slice(1).forEach(focus => add(focus, 'challenge'));
  DEFAULT_FOCUS_ORDER[type].forEach(focus => add(focus, 'default'));
  return result;
}

function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b);
}

function actionPosition(seed, day, n) {
  const multipliers = [];
  for (let a = 1; a <= Math.max(n - 1, 1); a += 1) if (gcd(a, n) === 1) multipliers.push(a);
  const block = Math.floor(day / n);
  const r = day % n;
  const a = multipliers[(seed + block) % multipliers.length];
  const b = (seed + 7 * block) % n;
  return ((a * r + b) % n) + 1;
}

function checkinWeek(day, answered) {
  const week = Math.floor(day / WEEK_DAYS);
  if (week < 1 || answered.includes(week)) return null;
  return { week, isEndOfCycle: week % (PLAN_DAYS / WEEK_DAYS) === 0 };
}

function streak(doneDays, day) {
  const done = new Set(doneDays);
  let current = done.has(day) ? day : day - 1;
  let count = 0;
  while (current >= 0 && done.has(current)) {
    count += 1;
    current -= 1;
  }
  return count;
}

// ---------------------------------------------------------------------------
// Validation (tone rules: same as personal insights)
// ---------------------------------------------------------------------------

// Name rules (keep in sync with possessiveName() / fillCoachingText() in lib/coaching.ts and the SQL
// functions coaching_possessive() / coaching_fill()).
function possessiveName(name) {
  if (!name) return '';
  return /[sS]$/.test(name) ? `${name}'` : `${name}'s`;
}

function fillText(text, name, focus) {
  const cleanName = name.replace(/[\u0001\u0002]/g, '');
  const filled = text
    .split('{focus}').join(focus)
    .split('{name_possessive}').join('\u0001')
    .split('{name}').join('\u0002')
    .split('\u0001').join(possessiveName(cleanName))
    .split('\u0002').join(cleanName);
  return filled.charAt(0).toUpperCase() + filled.slice(1);
}

const SAMPLE = { '{name_possessive}': "Alexandra's", '{name}': 'Alexandra', '{focus}': 'balancing routine and change', '{done}': '14', '{days}': '14' };
const GENDERED = /\b(he|she|him|her|his|hers|himself|herself|he's|she's|boyfriend|girlfriend|husband|wife)\b/i;
const ZODIAC = /\b(zodiac\w*|horoscopes?|astrolog\w*|signs?|stars?|planets?|retrograde|mercury|destiny|fate|fated|cosmic|universe|manifest\w*|karma|soulmates?|vibes?)\b/i;
const THERAPY = /\b(therapy|therapist|diagnos\w*|disorder|trauma|cure|heal(s|ing)?|medic\w*|depress\w*|anxiety)\b/i;
const TOGETHER = /together/i;
const EMOJI = /\p{Extended_Pictographic}/u;
// An action must be doable today, without waiting for something to happen: no "next time", "if",
// "when", "before/after" openers. Prepare, agree, ask, plan or reflect instead.
const CONDITIONAL_OPENER = /^(next time|if\b|when\b|whenever\b|once\b|after\b|before\b|while\b|during\b|in your next|in the next|in today's|at the next|at your next|for your next|on your next|the next time)/i;
const CONDITIONAL_PHRASE = /\b(if you (have|are|were|get|see|mostly)|next time|the next time|if a |if an |if the |when you (disagree|need)|unless)\b/i;
// Lover actions must also work for couples who live apart.
const LIVING_TOGETHER = /\b(tonight|this evening|at the table|you see \{name\}|at home with)\b/i;
const MAX = { label: 24, phrase: 32, blurb: 80, action: 120, why: 110, reason: 40, short: 24, title: 70, text: 130 };

function validate(lib) {
  const errors = [];
  const seen = new Map();
  function check(where, text, kind, placeholders = []) {
    if (typeof text !== 'string' || !text.trim()) {
      errors.push(`${where}: missing`);
      return;
    }
    let measured = text;
    for (const [token, sample] of Object.entries(SAMPLE)) measured = measured.split(token).join(sample);
    if (measured.length > MAX[kind]) errors.push(`${where}: ${measured.length} chars (max ${MAX[kind]}): ${text}`);
    for (const [pattern, message] of [
      [GENDERED, 'keep it gender-neutral'],
      [ZODIAC, 'no signs, fate or mysticism'],
      [THERAPY, 'no therapy or medical claims'],
    ]) {
      const match = text.match(pattern);
      if (match) errors.push(`${where}: uses "${match[0]}" (${message}): ${text}`);
    }
    if (/routine lovers?/i.test(text)) errors.push(`${where}: say "someone who likes routine", not "routine lover": ${text}`);
    for (const us of findUsSpellings(text)) errors.push(`${where}: US spelling "${us.word}" (use British: ${us.suggestion}): ${text}`);
    if (TOGETHER.test(text)) errors.push(`${where}: uses "together" (not allowed): ${text}`);
    if (EMOJI.test(text)) errors.push(`${where}: contains an emoji`);
    const unknown = (text.match(/\{[^}]*\}/g) ?? []).filter(token => !placeholders.includes(token));
    if (unknown.length) errors.push(`${where}: unknown placeholder ${unknown.join(', ')}`);
    if ((kind === 'action' || kind === 'why' || kind === 'text') && !/[.!?]["”]?$/.test(text)) {
      errors.push(`${where}: should end with a full stop or question mark: ${text}`);
    }
    if (kind === 'action' || kind === 'why') {
      const key = text.toLowerCase();
      if (seen.has(key)) errors.push(`${where}: same text as ${seen.get(key)}`);
      else seen.set(key, where);
    }
  }

  if (lib.plan_days !== PLAN_DAYS) errors.push(`plan_days must be ${PLAN_DAYS} (lib/coaching.ts COACHING_PLAN_DAYS)`);
  const keys = Object.keys(lib.focuses ?? {});
  if (keys.join() !== FOCUSES.join()) errors.push(`focuses: keys must be ${FOCUSES.join(', ')} (in that order)`);
  for (const focus of FOCUSES) {
    const item = lib.focuses?.[focus];
    check(`${focus}.label`, item?.label, 'label');
    check(`${focus}.phrase`, item?.phrase, 'phrase');
    check(`${focus}.blurb`, item?.blurb, 'text');
    if (typeof item?.blurb === 'string' && item.blurb.length > MAX.blurb) errors.push(`${focus}.blurb: max ${MAX.blurb} chars`);
    if (typeof item?.phrase === 'string' && item.phrase !== item.phrase.toLowerCase()) errors.push(`${focus}.phrase: lowercase (used mid-sentence)`);
    for (const type of TYPES) {
      const actions = item?.actions?.[type];
      if (!Array.isArray(actions) || actions.length < PLAN_DAYS) {
        errors.push(`${focus}.${type}: needs at least ${PLAN_DAYS} actions (has ${actions?.length ?? 0})`);
        continue;
      }
      actions.forEach((entry, index) => {
        const where = `${focus}.${type}[${index + 1}]`;
        if (!Array.isArray(entry) || entry.length !== 2) {
          errors.push(`${where}: must be [action, why]`);
          return;
        }
        check(`${where}.action`, entry[0], 'action', ['{name}', '{name_possessive}']);
        check(`${where}.why`, entry[1], 'why');
        const action = String(entry[0]);
        if (CONDITIONAL_OPENER.test(action) || CONDITIONAL_PHRASE.test(action)) {
          errors.push(`${where}.action: depends on an event ("next time", "if", "when"...). Make it doable today: ${action}`);
        }
        if (type === 'lover' && LIVING_TOGETHER.test(action)) {
          errors.push(`${where}.action: assumes you live together or see each other daily (add "or by call/message" or rephrase): ${action}`);
        }
        if (/ of \{name\}/.test(action)) errors.push(`${where}.action: use {name_possessive} instead of "of {name}": ${action}`);
        if (/\{name\}'s/.test(action)) errors.push(`${where}.action: use {name_possessive} instead of "{name}'s": ${action}`);
      });
    }
  }
  // The same quoted question must not be repeated across actions ("advice or just listen?").
  const quoted = new Map();
  for (const focus of FOCUSES) {
    for (const type of TYPES) {
      (lib.focuses?.[focus]?.actions?.[type] ?? []).forEach((entry, index) => {
        for (const match of String(entry[0]).matchAll(/"([^"]{25,})"/g)) {
          const key = match[1].toLowerCase();
          const where = `${focus}.${type}[${index + 1}]`;
          if (quoted.has(key)) errors.push(`${where}.action: same quoted line as ${quoted.get(key)}: "${match[1]}"`);
          else quoted.set(key, where);
        }
      });
    }
  }
  for (const reason of ['challenge', 'area', 'default']) check(`reasons.${reason}`, lib.reasons?.[reason], 'reason');
  const checkin = lib.checkin ?? {};
  check('checkin.question', checkin.question, 'text', ['{focus}', '{name}']);
  if (!Array.isArray(checkin.scale) || checkin.scale.length !== 5) errors.push('checkin.scale: needs 5 labels (1-5)');
  else checkin.scale.forEach((label, index) => check(`checkin.scale[${index + 1}]`, label, 'short'));
  check('checkin.keep', checkin.keep, 'short');
  check('checkin.switch', checkin.switch, 'short');
  for (const level of ['low', 'mid', 'high']) check(`checkin.feedback_${level}`, checkin[`feedback_${level}`], 'text');
  const end = lib.end ?? {};
  check('end.title', end.title, 'title', ['{focus}', '{name}']);
  check('end.body', end.body, 'text', ['{done}', '{days}']);
  for (const key of ['keep', 'switch', 'stop']) check(`end.${key}`, end[key], 'short');
  check('end.keep_hint', end.keep_hint, 'text', ['{focus}']);
  check('end.switch_hint', end.switch_hint, 'text', ['{name}']);
  check('end.stop_hint', end.stop_hint, 'text');
  return errors;
}

// ---------------------------------------------------------------------------
// Fixture (deterministic)
// ---------------------------------------------------------------------------

function makeRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function buildFixture() {
  const random = makeRandom(20261206);
  const score = () => Math.round(random() * 1000) / 10;
  const traits = () => Object.fromEntries(TRAITS.map(trait => [trait, score()]));
  const flat = value => Object.fromEntries(TRAITS.map(trait => [trait, value]));
  const suggestions = [];
  const addCase = (name, me, them, areas, type) => suggestions.push({ name, me, them, areas, type, expected: suggest(me, them, areas, type) });

  addCase('no differences, no areas: defaults (lover)', flat(50), flat(50), null, 'lover');
  addCase('no differences, no areas: defaults (business_partner)', flat(50), flat(50), null, 'business_partner');
  addCase('no differences, no areas: defaults (family)', flat(50), flat(50), null, 'family');
  addCase('they are more social: quality time', flat(50), { ...flat(50), social: 80 }, null, 'lover');
  addCase('they are less social: giving space', flat(50), { ...flat(50), social: 20 }, null, 'lover');
  addCase('gap exactly 20 counts', flat(50), { ...flat(50), curiosity: 70 }, null, 'family');
  addCase('gap 19.9 does not count', flat(50), { ...flat(50), curiosity: 69.9 }, null, 'family');
  addCase('both low chill (39.9): conflict', { ...flat(50), chill: 39.9 }, { ...flat(50), chill: 39.9 }, null, 'business_partner');
  addCase('both at 40: not low', { ...flat(50), chill: 40 }, { ...flat(50), chill: 40 }, null, 'business_partner');
  addCase('both low social is not a risk', { ...flat(50), social: 10 }, { ...flat(50), social: 10 }, null, 'lover');
  addCase('weakest area second', flat(50), { ...flat(50), organization: 90 }, { communication: 70, energy: 30, conflict: 60, values: 55 }, 'lover');
  addCase('area ties: first in area order', flat(50), flat(50), { communication: 40, energy: 40, conflict: 40, values: 40 }, 'family');
  addCase('area focus same as challenge: no duplicate', flat(50), { ...flat(50), chill: 10 }, { communication: 70, energy: 70, conflict: 20, values: 70 }, 'lover');
  addCase('weight ties: first in trait order', flat(50), { ...flat(50), curiosity: 80, kindness: 20 }, null, 'lover');
  addCase('more than 3 challenges', flat(10), flat(90), { communication: 10, energy: 10, conflict: 10, values: 5 }, 'business_partner');
  addCase('extremes 0 and 100', flat(0), flat(100), { communication: 0, energy: 0, conflict: 100, values: 100 }, 'family');
  for (let index = 0; index < 48; index += 1) {
    const type = TYPES[index % 3];
    const areas = index % 4 === 0 ? null : Object.fromEntries(AREAS.map(area => [area, score()]));
    addCase(`random ${index + 1}`, traits(), traits(), areas, type);
  }

  const positions = [];
  for (const [seed, n] of [[0, 14], [1, 14], [6, 14], [13, 14], [999999, 14], [424242, 13], [77, 1], [5, 2], [31, 15]]) {
    const days = [];
    for (let day = 0; day < Math.max(3 * n, 30); day += 1) days.push(actionPosition(seed, day, n));
    positions.push({ seed, n, days });
  }

  const streaks = [
    { name: 'nothing done', done: [], day: 3 },
    { name: 'today done', done: [3], day: 3 },
    { name: 'today open, yesterday done', done: [0, 1, 2], day: 3 },
    { name: 'today done, gap before', done: [0, 2, 3], day: 3 },
    { name: 'yesterday missed', done: [0, 1], day: 3 },
    { name: 'first day open', done: [], day: 0 },
    { name: 'long run', done: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14], day: 14 },
  ].map(item => ({ ...item, expected: streak(item.done, item.day) }));

  const checkins = [
    { name: 'day 0', day: 0, answered: [] },
    { name: 'day 6', day: 6, answered: [] },
    { name: 'day 7: week 1 due', day: 7, answered: [] },
    { name: 'day 9, week 1 answered', day: 9, answered: [1] },
    { name: 'day 13, week 1 open', day: 13, answered: [] },
    { name: 'day 14: end of cycle', day: 14, answered: [1] },
    { name: 'day 16, week 2 answered', day: 16, answered: [1, 2] },
    { name: 'day 21: week 3', day: 21, answered: [1, 2] },
    { name: 'day 28: end of cycle 2', day: 28, answered: [1, 2, 3] },
    { name: 'day 30, missed weeks: latest only', day: 30, answered: [] },
  ].map(item => ({ ...item, expected: checkinWeek(item.day, item.answered) }));

  const fillCases = [
    ['plain name', 'Send {name} a note.', 'Bibo', 'x'],
    ['possessive', 'Take a task off {name_possessive} plate.', 'Bibo', 'x'],
    ['name ending in s', 'Respect {name_possessive} privacy.', 'James', 'x'],
    ['name ending in capital S', 'Respect {name_possessive} privacy.', 'JAMES', 'x'],
    ['both placeholders', 'Ask {name} about {name_possessive} week.', 'Alex', 'x'],
    ['possessive at the start is capitalized', '{name_possessive} turn: say thanks.', 'Sam', 'x'],
    ['lowercase start is capitalized', 'ask {name} how they are.', 'Ana', 'x'],
    ['focus', 'How did {focus} go with {name}?', 'Ana', 'handling conflict'],
    ['empty name', 'Thank {name_possessive} team.', '', 'x'],
    ['a name can not inject {focus}', 'Hi {name}.', '{focus}', 'handling conflict'],
    ['a name can not inject {name}', 'Hi {name_possessive} friend.', '{name}', 'x'],
    ['accents and spaces', 'Call {name_possessive} mother.', 'María José', 'x'],
    ['no placeholder', 'Take three slow breaths.', 'Ana', 'x'],
  ].map(([name, text, personName, focus]) => ({ name, text, personName, focus, expected: fillText(text, personName, focus) }));

  return { generatedBy: 'scripts/coaching-build.js', suggestions, positions, streaks, checkins, fills: fillCases };
}

// ---------------------------------------------------------------------------
// Outputs
// ---------------------------------------------------------------------------

const sql = text => `'${String(text).replace(/'/g, "''")}'`;
const sqlJson = value => (value === null ? 'null::jsonb' : `${sql(JSON.stringify(value))}::jsonb`);
const sqlIntArray = values => `array[${values.join(',')}]::integer[]`;

function textRows(lib) {
  const rows = [
    ['reason.challenge', lib.reasons.challenge],
    ['reason.area', lib.reasons.area],
    ['reason.default', lib.reasons.default],
    ['checkin.question', lib.checkin.question],
    ...lib.checkin.scale.map((label, index) => [`checkin.scale.${index + 1}`, label]),
    ['checkin.keep', lib.checkin.keep],
    ['checkin.switch', lib.checkin.switch],
    ['checkin.feedback_low', lib.checkin.feedback_low],
    ['checkin.feedback_mid', lib.checkin.feedback_mid],
    ['checkin.feedback_high', lib.checkin.feedback_high],
  ];
  for (const key of ['title', 'body', 'keep', 'keep_hint', 'switch', 'switch_hint', 'stop', 'stop_hint']) rows.push([`end.${key}`, lib.end[key]]);
  return rows;
}

function buildSeed(lib) {
  const focusRows = FOCUSES.map((focus, index) => {
    const item = lib.focuses[focus];
    return `  (${sql(focus)}, ${index + 1}, ${sql(item.label)}, ${sql(item.phrase)}, ${sql(item.blurb)})`;
  });
  const actionRows = [];
  for (const focus of FOCUSES) {
    for (const type of TYPES) {
      lib.focuses[focus].actions[type].forEach(([action, why], index) => {
        const id = `${focus}.${type}.${String(index + 1).padStart(2, '0')}`;
        actionRows.push(`  (${sql(id)}, ${sql(focus)}, ${sql(type)}, ${index + 1}, ${sql(action)}, ${sql(why)})`);
      });
    }
  }
  const texts = textRows(lib).map(([key, text]) => `  (${sql(key)}, ${sql(text)})`);
  return `-- Coaching plans: content (focuses, daily actions, check-in and end-of-plan texts).
-- GENERATED by node scripts/coaching-build.js from supabase/content/coaching/library.json.
-- Don't edit by hand: edit the JSON, re-run the script and run this file again.
--
-- Upserts by key / id, so it can run again after copy changes. Never delete or renumber
-- actions of a focus that live plans use: the day's action is picked by position.
-- Run in the Supabase SQL editor after 20261206100100_coaching.sql.

begin;

insert into public.coaching_focuses (key, sort_order, label, phrase, blurb) values
${focusRows.join(',\n')}
on conflict (key) do update set
  sort_order = excluded.sort_order,
  label = excluded.label,
  phrase = excluded.phrase,
  blurb = excluded.blurb;

insert into public.coaching_actions (id, focus, relationship_type, position, action_text, why_text) values
${actionRows.join(',\n')}
on conflict (id) do update set
  focus = excluded.focus,
  relationship_type = excluded.relationship_type,
  position = excluded.position,
  action_text = excluded.action_text,
  why_text = excluded.why_text;

insert into public.coaching_texts (key, text) values
${texts.join(',\n')}
on conflict (key) do update set text = excluded.text;

-- Every focus needs a full pool for each relationship type (one action per plan day).
do $$
declare
  v_missing text;
begin
  select string_agg(f.key || '/' || t.type, ', ') into v_missing
  from public.coaching_focuses f
  cross join (values ('lover'), ('business_partner'), ('family')) as t (type)
  where (
    select count(*) from public.coaching_actions a
    where a.focus = f.key and a.relationship_type = t.type
  ) < ${PLAN_DAYS};
  if v_missing is not null then
    raise exception 'coaching seed: fewer than ${PLAN_DAYS} actions for %', v_missing;
  end if;
end $$;

commit;
`;
}

function buildCheck(fixture) {
  const suggestionRows = fixture.suggestions.map(
    item => `    (${sql(item.name)}, ${sqlJson(item.me)}, ${sqlJson(item.them)}, ${item.areas ? sqlJson(item.areas) : 'null::jsonb'}, ${sql(item.type)}, ${sqlJson(item.expected)})`
  );
  const positionRows = fixture.positions.map(item => `    (${item.seed}, ${item.n}, ${sqlIntArray(item.days)})`);
  const streakRows = fixture.streaks.map(item => `    (${sql(item.name)}, ${sqlIntArray(item.done)}, ${item.day}, ${item.expected})`);
  const fillRows = fixture.fills.map(
    item => `    (${sql(item.name)}, ${sql(item.text)}, ${sql(item.personName)}, ${sql(item.focus)}, ${sql(item.expected)})`
  );
  const checkinRows = fixture.checkins.map(
    item => `    (${sql(item.name)}, ${item.day}, ${sqlIntArray(item.answered)}, ${item.expected ? sqlJson({ week: item.expected.week, is_end_of_cycle: item.expected.isEndOfCycle }) : 'null::jsonb'})`
  );
  return `-- Coaching plans: checks the SQL rules against the shared fixture.
-- GENERATED by node scripts/coaching-build.js (same cases as
-- lib/__tests__/fixtures/coaching-fixture.json, which Jest checks against lib/coaching.ts).
-- Don't edit by hand.
--
-- Read-only: raises an exception (and changes nothing) if any case differs.
-- Run in the Supabase SQL editor after 20261206100200_coaching_seed.sql and
-- 20261219100000_coaching_name_possessive.sql (it checks coaching_fill()).

do $$
declare
  c record;
  v_got jsonb;
  v_day integer;
  v_text text;
  failures text[] := array[]::text[];
  checked integer := 0;
begin
  -- Focus suggestions.
  for c in
    select * from (values
${suggestionRows.join(',\n')}
    ) as t (name, me, them, areas, relationship_type, expected)
  loop
    v_got := public.coaching_suggest_focuses(c.me, c.them, c.areas, c.relationship_type);
    checked := checked + 1;
    if v_got is distinct from c.expected then
      failures := failures || format(E'suggest %s\\n  got:      %s\\n  expected: %s', c.name, v_got, c.expected);
    end if;
  end loop;

  -- Daily action positions.
  for c in
    select * from (values
${positionRows.join(',\n')}
    ) as t (seed, n, days)
  loop
    for v_day in 0 .. cardinality(c.days) - 1 loop
      checked := checked + 1;
      if public.coaching_action_position(c.seed, v_day, c.n) is distinct from c.days[v_day + 1] then
        failures := failures || format('position seed=%s n=%s day=%s: got %s, expected %s',
          c.seed, c.n, v_day, public.coaching_action_position(c.seed, v_day, c.n), c.days[v_day + 1]);
      end if;
    end loop;
  end loop;

  -- Streaks.
  for c in
    select * from (values
${streakRows.join(',\n')}
    ) as t (name, done, day, expected)
  loop
    checked := checked + 1;
    if public.coaching_streak_from(c.done, c.day) is distinct from c.expected then
      failures := failures || format('streak %s: got %s, expected %s', c.name, public.coaching_streak_from(c.done, c.day), c.expected);
    end if;
  end loop;

  -- Check-ins due.
  for c in
    select * from (values
${checkinRows.join(',\n')}
    ) as t (name, day, answered, expected)
  loop
    v_got := public.coaching_checkin_week(c.day, c.answered);
    checked := checked + 1;
    if v_got is distinct from c.expected then
      failures := failures || format('check-in %s: got %s, expected %s', c.name, v_got, c.expected);
    end if;
  end loop;

  -- Text filling ({name}, {name_possessive}, {focus}).
  for c in
    select * from (values
${fillRows.join(',\n')}
    ) as t (name, text, person_name, focus, expected)
  loop
    v_text := public.coaching_fill(c.text, c.person_name, c.focus);
    checked := checked + 1;
    if v_text is distinct from c.expected then
      failures := failures || format('fill %s: got %s, expected %s', c.name, v_text, c.expected);
    end if;
  end loop;

  if cardinality(failures) > 0 then
    raise exception E'coaching check: % of % cases differ:\\n%', cardinality(failures), checked, array_to_string(failures[1:5], E'\\n');
  end if;
  raise notice 'coaching check: all % cases match', checked;
end $$;
`;
}

function buildReview(lib) {
  const lines = [];
  lines.push('# Coaching plans: copy review');
  lines.push('');
  lines.push('<!-- GENERATED by node scripts/coaching-build.js from supabase/content/coaching/library.json. Edit the JSON, not this file. -->');
  lines.push('');
  lines.push('Every text the coaching plan can show. `{name}` is the other person\'s first name, `{name_possessive}` its possessive');
  lines.push('("Bibo\'s", "James\'"; use it instead of "the X of {name}"), `{focus}` the focus phrase');
  lines.push('(e.g. "handling conflict"), `{done}` / `{days}` the actions done and the plan length.');
  lines.push('');
  lines.push('Rules (checked by the script): practical and specific, doable today in under 10 minutes without waiting for an');
  lines.push('event (no "next time", "if", "when" openers), lover actions that also work long-distance, one-line "why";');
  lines.push('no signs, fate or mysticism, no therapy or medical claims, no "together", no he/she, no emoji.');
  lines.push('');
  const total = FOCUSES.reduce((sum, focus) => sum + TYPES.reduce((inner, type) => inner + lib.focuses[focus].actions[type].length, 0), 0);
  lines.push(`${FOCUSES.length} focuses × ${TYPES.length} relationship types, ${total} actions in total.`);
  lines.push('');
  lines.push('## Contents');
  lines.push('');
  lines.push('- [Focuses](#focuses)');
  lines.push('- [Check-in and end of plan](#check-in-and-end-of-plan)');
  for (const focus of FOCUSES) lines.push(`- [${lib.focuses[focus].label}](#${lib.focuses[focus].label.toLowerCase().replace(/[^a-z0-9 -]/g, '').replace(/ /g, '-')})`);
  lines.push('');
  lines.push('## Focuses');
  lines.push('');
  lines.push('| Key | Label | Phrase | Blurb |');
  lines.push('| --- | --- | --- | --- |');
  for (const focus of FOCUSES) {
    const item = lib.focuses[focus];
    lines.push(`| \`${focus}\` | ${item.label} | ${item.phrase} | ${item.blurb} |`);
  }
  lines.push('');
  lines.push('Suggestion reasons (shown under each suggested focus):');
  lines.push('');
  for (const reason of ['challenge', 'area', 'default']) lines.push(`- **${reason}**: ${lib.reasons[reason]}`);
  lines.push('');
  lines.push('How the 3 suggestions are picked: the strongest pair challenge (a trait gap of 20+ points, or both below 40 on');
  lines.push('organization / kindness / chill), then the weakest of the 4 areas, then the other challenges, then a default order');
  lines.push('per relationship type. Trait → focus: social (they\'re more social) → Quality time, social (they\'re less social) →');
  lines.push('Giving space, curiosity → Routine vs change, organization → Planning, kindness → Appreciation, chill → Handling conflict.');
  lines.push('Area → focus: communication → Communication, energy → Quality time, conflict → Handling conflict, values → Decisions.');
  lines.push('');
  lines.push('## Check-in and end of plan');
  lines.push('');
  lines.push(`- **Question** (every 7 days): ${lib.checkin.question}`);
  lines.push(`- **Scale 1-5**: ${lib.checkin.scale.join(' / ')}`);
  lines.push(`- **Buttons**: ${lib.checkin.keep} / ${lib.checkin.switch}`);
  lines.push(`- **Feedback 1-2**: ${lib.checkin.feedback_low}`);
  lines.push(`- **Feedback 3**: ${lib.checkin.feedback_mid}`);
  lines.push(`- **Feedback 4-5**: ${lib.checkin.feedback_high}`);
  lines.push('');
  lines.push('After 14 days (the week-2 check-in):');
  lines.push('');
  lines.push(`- **Title**: ${lib.end.title}`);
  lines.push(`- **Body**: ${lib.end.body}`);
  lines.push(`- **${lib.end.keep}**: ${lib.end.keep_hint}`);
  lines.push(`- **${lib.end.switch}**: ${lib.end.switch_hint}`);
  lines.push(`- **${lib.end.stop}**: ${lib.end.stop_hint}`);
  lines.push('');
  for (const focus of FOCUSES) {
    const item = lib.focuses[focus];
    lines.push(`## ${item.label}`);
    lines.push('');
    lines.push(`_${item.blurb}_`);
    lines.push('');
    for (const type of TYPES) {
      lines.push(`### ${item.label} · ${TYPE_LABELS[type]}`);
      lines.push('');
      lines.push('| # | Action | Why |');
      lines.push('| --- | --- | --- |');
      item.actions[type].forEach(([action, why], index) => {
        lines.push(`| ${index + 1} | ${action.replace(/\|/g, '\\|')} | ${why.replace(/\|/g, '\\|')} |`);
      });
      lines.push('');
    }
  }
  return lines.join('\n');
}

function main() {
  const lib = JSON.parse(fs.readFileSync(LIBRARY_FILE, 'utf8'));
  const errors = validate(lib);
  if (errors.length) {
    console.error(`Coaching library: ${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  const actionCount = FOCUSES.reduce((sum, focus) => sum + TYPES.reduce((inner, type) => inner + lib.focuses[focus].actions[type].length, 0), 0);
  console.log(`Coaching library OK: ${FOCUSES.length} focuses, ${actionCount} actions.`);
  if (process.argv.includes('--check')) return;

  const fixture = buildFixture();
  fs.writeFileSync(FIXTURE_FILE, `${JSON.stringify(fixture, null, 2)}\n`);
  fs.writeFileSync(SEED_FILE, buildSeed(lib));
  fs.writeFileSync(CHECK_FILE, buildCheck(fixture));
  fs.writeFileSync(REVIEW_FILE, `${buildReview(lib)}\n`);
  for (const file of [FIXTURE_FILE, SEED_FILE, CHECK_FILE, REVIEW_FILE]) console.log(`Wrote ${path.relative(ROOT, file)}`);
}

main();
