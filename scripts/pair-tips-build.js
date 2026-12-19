#!/usr/bin/env node
/**
 * Daily pair tips v2: validates the content library and regenerates everything derived from it.
 *
 *   - supabase/migrations/20261208100100_pair_tips_v2_seed.sql   content (replaces all rows)
 *   - supabase/migrations/20261208100200_pair_tips_v2_check.sql  SQL rules vs the fixture + content counts
 *   - lib/__tests__/fixtures/pairTipsV2-fixture.json             Jest + SQL cases
 *   - docs/pair-tips-review.md                                   every tip, for copy review
 *
 *   node scripts/pair-tips-build.js           # validate + regenerate
 *   node scripts/pair-tips-build.js --check   # validate only
 *
 * Content: supabase/content/pair-tips/<trait>.json ({ high|low: { <type>: [tips] } }) and
 * balanced.json ({ <type>: [tips] }). {name} = the other person's first name.
 * Rules: same as lib/pairTipsV2.ts and the SQL functions in
 * supabase/migrations/20261208100000_pair_tips_v2.sql (change all three together; a rule
 * change also needs a new migration replacing the SQL function).
 */
/* global __dirname */
const fs = require('fs');
const { findUsSpellings } = require('./lib/britishSpelling');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CONTENT_DIR = path.join(ROOT, 'supabase', 'content', 'pair-tips');
const COACHING_LIBRARY = path.join(ROOT, 'supabase', 'content', 'coaching', 'library.json');
const SEED_FILE = path.join(ROOT, 'supabase', 'migrations', '20261208100100_pair_tips_v2_seed.sql');
const CHECK_FILE = path.join(ROOT, 'supabase', 'migrations', '20261208100200_pair_tips_v2_check.sql');
const FIXTURE_FILE = path.join(ROOT, 'lib', '__tests__', 'fixtures', 'pairTipsV2-fixture.json');
const REVIEW_FILE = path.join(ROOT, 'docs', 'pair-tips-review.md');

const TRAITS = ['social', 'curiosity', 'organization', 'kindness', 'chill'];
const LEVELS = ['high', 'low'];
const TYPES = ['lover', 'business_partner', 'family'];
const TYPE_LABELS = { lover: 'Lover', business_partner: 'Business partner', family: 'Family' };
const TRAIT_LABELS = {
  social: { high: 'Social: high (energised by people)', low: 'Social: low (recharges alone)' },
  curiosity: { high: 'Curiosity: high (loves the new)', low: 'Curiosity: low (likes the familiar)' },
  organization: { high: 'Organization: high (planner)', low: 'Organization: low (spontaneous)' },
  kindness: { high: 'Kindness: high (warm, gives a lot)', low: 'Kindness: low (direct, practical)' },
  chill: { high: 'Chill: high (easygoing)', low: 'Chill: low (intense)' },
};
const BALANCED = 'balanced';
const MIN_TRAIT_TIPS = 30;
const MIN_BALANCED_TIPS = 20;
const MAX_LENGTH = 140;

// ---------------------------------------------------------------------------
// Rules (keep in sync with lib/pairTipsV2.ts and the SQL functions)
// ---------------------------------------------------------------------------

const STANDOUT_MIN_TENTHS = 100;

function hash(key) {
  let value = 0x811c9dc5;
  for (let index = 0; index < key.length; index += 1) {
    value ^= key.charCodeAt(index);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value >>> 0;
}

function slots(traits) {
  const standouts = TRAITS.flatMap((trait, index) => {
    const score = traits[trait];
    if (typeof score !== 'number') return [];
    const tenths = Math.round(score * 10);
    const deviation = Math.abs(tenths - 500);
    return deviation >= STANDOUT_MIN_TENTHS ? [{ pool: `${trait}.${tenths > 500 ? 'high' : 'low'}`, deviation, index }] : [];
  })
    .sort((a, b) => b.deviation - a.deviation || a.index - b.index)
    .slice(0, 2)
    .map(item => item.pool);
  if (standouts.length === 0) return [BALANCED];
  if (standouts.length === 1) return [standouts[0], BALANCED];
  return standouts;
}

function offsets(items) {
  const result = {};
  const used = new Map();
  [...items]
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .forEach(({ key, group, count }) => {
      if (count <= 0 || key in result) return;
      const taken = used.get(group) ?? new Set();
      let offset = hash(key) % count;
      for (let tries = 0; taken.has(offset) && tries < count; tries += 1) offset = (offset + 1) % count;
      taken.add(offset);
      used.set(group, taken);
      result[key] = offset;
    });
  return result;
}

function choice(day, slotCount, offset, poolSize) {
  if (slotCount <= 0 || poolSize <= 0) return null;
  return [day % slotCount, (Math.floor(day / slotCount) + offset) % poolSize];
}

function dayNumber(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / 86400000;
}

// ---------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(CONTENT_DIR, file), 'utf8'));
}

/** { pool: { type: [tips] } } with pools "social.high" … and "balanced". */
function loadLibrary() {
  const library = {};
  for (const trait of TRAITS) {
    const data = readJson(`${trait}.json`);
    for (const level of LEVELS) library[`${trait}.${level}`] = data[level] ?? {};
  }
  library[BALANCED] = readJson(`${BALANCED}.json`);
  return library;
}

const POOLS = [...TRAITS.flatMap(trait => LEVELS.map(level => `${trait}.${level}`)), BALANCED];

// ---------------------------------------------------------------------------
// Validation (tone rules: same family as personal insights and coaching)
// ---------------------------------------------------------------------------

const SAMPLE_NAME = 'Alexandra';
const GENDERED = /\b(he|she|him|her|his|hers|himself|herself|he's|she's|boyfriend|girlfriend|husband|wife)\b/i;
const MYSTIC = /\b(zodiac\w*|horoscopes?|astrolog\w*|signs?|stars?|planets?|retrograde|mercury|destiny|fate|fated|cosmic|universe|manifest\w*|karma|soulmates?|vibes?|magic\w*|mystic\w*|spells?|psychic\w*|tarot|crystals?|aura|auras|spirit\w*|omens?|luck\w*)\b/i;
const THERAPY = /\b(therapy|therapist|therapeutic|diagnos\w*|disorder|trauma\w*|cure|heal(s|ing)?|medic\w*|depress\w*|anxiety|anxious|mental health|toxic|narcissis\w*|codependen\w*|attachment style)\b/i;
const TOGETHER = /together/i;
const EMOJI = /\p{Extended_Pictographic}/u;

function normalize(text) {
  return text.toLowerCase().replace(/\{name\}/g, '').replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function words(text) {
  return new Set(normalize(text).split(' ').filter(word => word.length > 2));
}

function similarity(a, b) {
  const intersection = [...a].filter(word => b.has(word)).length;
  const union = new Set([...a, ...b]).size;
  return union === 0 ? 0 : intersection / union;
}

/** Coaching actions (paid plan): pair tips must not reuse them. */
function loadCoachingActions() {
  const lib = JSON.parse(fs.readFileSync(COACHING_LIBRARY, 'utf8'));
  const actions = [];
  for (const focus of Object.values(lib.focuses ?? {})) {
    for (const list of Object.values(focus.actions ?? {})) list.forEach(([action]) => actions.push(action));
  }
  return actions;
}

function validate(library) {
  const errors = [];
  const seen = new Map();
  const coaching = loadCoachingActions().map(text => ({ text, normalized: normalize(text), words: words(text) }));

  for (const pool of POOLS) {
    const min = pool === BALANCED ? MIN_BALANCED_TIPS : MIN_TRAIT_TIPS;
    const unknownTypes = Object.keys(library[pool]).filter(type => !TYPES.includes(type));
    if (unknownTypes.length) errors.push(`${pool}: unknown relationship type ${unknownTypes.join(', ')}`);
    for (const type of TYPES) {
      const tips = library[pool][type];
      if (!Array.isArray(tips) || tips.length < min) {
        errors.push(`${pool}.${type}: needs at least ${min} tips (has ${Array.isArray(tips) ? tips.length : 0})`);
        continue;
      }
      tips.forEach((tip, index) => {
        const where = `${pool}.${type}[${index + 1}]`;
        if (typeof tip !== 'string' || !tip.trim()) {
          errors.push(`${where}: missing`);
          return;
        }
        const measured = tip.split('{name}').join(SAMPLE_NAME);
        if (measured.length > MAX_LENGTH) errors.push(`${where}: ${measured.length} chars (max ${MAX_LENGTH}): ${tip}`);
        if (!tip.includes('{name}')) errors.push(`${where}: should mention {name}: ${tip}`);
        const unknown = (tip.match(/\{[^}]*\}/g) ?? []).filter(token => token !== '{name}');
        if (unknown.length) errors.push(`${where}: unknown placeholder ${unknown.join(', ')}`);
        for (const [pattern, message] of [
          [GENDERED, 'use they / the name, never he or she'],
          [MYSTIC, 'no signs, fate, magic or mysticism'],
          [THERAPY, 'no therapy or medical claims'],
        ]) {
          const match = tip.match(pattern);
          if (match) errors.push(`${where}: uses "${match[0]}" (${message}): ${tip}`);
        }
        for (const us of findUsSpellings(tip)) errors.push(`${where}: US spelling "${us.word}" (use British: ${us.suggestion}): ${tip}`);
        if (TOGETHER.test(tip)) errors.push(`${where}: uses "together" (not allowed): ${tip}`);
        if (EMOJI.test(tip)) errors.push(`${where}: contains an emoji`);
        if (!/[.!?]["”]?$/.test(tip)) errors.push(`${where}: should end with a full stop or question mark: ${tip}`);
        const key = normalize(tip);
        if (seen.has(key)) errors.push(`${where}: same text as ${seen.get(key)}`);
        else seen.set(key, where);
        const tipWords = words(tip);
        const copied = coaching.find(item => item.normalized === key || similarity(item.words, tipWords) >= 0.6);
        if (copied) errors.push(`${where}: too close to a coaching action ("${copied.text}"): ${tip}`);
      });
    }
  }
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

const NEUTRAL = { social: 50, curiosity: 50, organization: 50, kindness: 50, chill: 50 };

function buildFixture(library) {
  const random = makeRandom(20261208);
  const randomTraits = () => Object.fromEntries(TRAITS.map(trait => [trait, Math.round(random() * 1000) / 10]));
  const randomKey = () =>
    '00000000-0000-4000-8000-000000000000'.replace(/0/g, () => Math.floor(random() * 16).toString(16));

  const slotCases = [
    ['all neutral: balanced', NEUTRAL],
    ['one standout high: it + balanced', { ...NEUTRAL, social: 85 }],
    ['one standout low: it + balanced', { ...NEUTRAL, chill: 12 }],
    ['exactly 60 counts', { ...NEUTRAL, curiosity: 60 }],
    ['exactly 40 counts (low)', { ...NEUTRAL, kindness: 40 }],
    ['59.9 does not count', { ...NEUTRAL, curiosity: 59.9 }],
    ['40.1 does not count', { ...NEUTRAL, organization: 40.1 }],
    ['two standouts: biggest first', { ...NEUTRAL, social: 70, organization: 5 }],
    ['three standouts: top 2', { ...NEUTRAL, social: 90, curiosity: 20, kindness: 99 }],
    ['ties: trait order', { ...NEUTRAL, chill: 80, curiosity: 20 }],
    ['high and low tie: trait order', { ...NEUTRAL, social: 25, kindness: 75 }],
    ['extremes 0 and 100', { social: 0, curiosity: 100, organization: 0, kindness: 100, chill: 0 }],
    ['50.1 is not high, 49.9 not low (balanced)', { ...NEUTRAL, social: 50.1, chill: 49.9 }],
  ].map(([name, traits]) => ({ name, traits, expected: slots(traits) }));
  for (let index = 1; index <= 8; index += 1) {
    const traits = randomTraits();
    slotCases.push({ name: `random ${index}`, traits, expected: slots(traits) });
  }

  const hashKeys = ['', 'a', 'abc', '3f2b1c9e-6f4a-4d7e-9b1a-0c5e7d2a8b41', 'ffffffff-ffff-ffff-ffff-ffffffffffff'];
  for (let index = 0; index < 5; index += 1) hashKeys.push(randomKey());
  const hashes = hashKeys.map(key => ({ key, expected: hash(key) }));

  const sharedGroup = 'lover|social.high,balanced';
  const offsetCases = [
    {
      name: 'same group: different offsets',
      items: ['u1', 'u2', 'u3', 'u4'].map(key => ({ key, group: sharedGroup, count: 20 })),
    },
    {
      name: 'collisions wrap around a tiny pool',
      items: ['a', 'b', 'c'].map(key => ({ key, group: 'family|balanced', count: 2 })),
    },
    {
      name: 'different groups are independent',
      items: [
        { key: 'u1', group: 'lover|chill.low,balanced', count: 30 },
        { key: 'u2', group: 'family|chill.low,balanced', count: 30 },
        { key: 'u3', group: 'lover|chill.low,balanced', count: 30 },
      ],
    },
    {
      name: 'order of input does not matter',
      items: ['zz', 'aa', 'mm'].map(key => ({ key, group: sharedGroup, count: 30 })),
    },
    { name: 'zero count is skipped', items: [{ key: 'u1', group: 'x', count: 0 }] },
    { name: 'random uuids', items: Array.from({ length: 6 }, () => ({ key: randomKey(), group: sharedGroup, count: 20 })) },
  ].map(item => ({ ...item, expected: offsets(item.items) }));

  const choiceCases = [];
  for (const [day, slotCount, offset, poolSize] of [
    [0, 1, 0, 20],
    [10, 2, 3, 30],
    [11, 2, 3, 30],
    [20795, 2, 17, 30],
    [20796, 2, 17, 30],
    [20795, 1, 5, 20],
    [59, 2, 29, 30],
    [12, 2, 0, 0],
  ]) {
    choiceCases.push({ day, slotCount, offset, poolSize, expected: choice(day, slotCount, offset, poolSize) });
  }

  const days = ['1970-01-01', '2026-01-01', '2026-12-07', '2026-12-08', '2028-02-29'].map(date => ({ date, expected: dayNumber(date) }));

  // Whole picks (Jest only: the SQL check covers the pieces), with the real pool sizes.
  const size = (pool, type) => library[pool]?.[type]?.length ?? 0;
  const pickMatches = [
    { key: 'u-1', relationshipType: 'lover', traits: { ...NEUTRAL, social: 90, chill: 10 } },
    { key: 'u-2', relationshipType: 'lover', traits: { ...NEUTRAL, social: 90, chill: 10 } },
    { key: 'u-3', relationshipType: 'family', traits: NEUTRAL },
    { key: 'u-4', relationshipType: 'business_partner', traits: { ...NEUTRAL, organization: 75 } },
    { key: 'u-5', relationshipType: 'lover', traits: null },
  ];
  const picks = ['2026-12-07', '2026-12-08', '2027-01-15'].map(date => {
    const day = dayNumber(date);
    const prepared = pickMatches.map(match => {
      const matchSlots = match.traits ? slots(match.traits).filter(pool => size(pool, match.relationshipType) > 0) : [];
      return { match, matchSlots, sizes: matchSlots.map(pool => size(pool, match.relationshipType)) };
    });
    const matchOffsets = offsets(
      prepared
        .filter(item => item.matchSlots.length > 0)
        .map(item => ({
          key: item.match.key,
          group: `${item.match.relationshipType}|${item.matchSlots.join(',')}`,
          count: Math.min(...item.sizes),
        })),
    );
    const expected = {};
    prepared.forEach(({ match, matchSlots, sizes }) => {
      if (matchSlots.length === 0) {
        expected[match.key] = null;
        return;
      }
      const slotIndex = day % matchSlots.length;
      const picked = choice(day, matchSlots.length, matchOffsets[match.key] ?? 0, sizes[slotIndex]);
      expected[match.key] = { pool: matchSlots[slotIndex], position: picked[1] };
    });
    return { date, matches: pickMatches, expected };
  });

  const poolSizes = {};
  for (const pool of POOLS) poolSizes[pool] = Object.fromEntries(TYPES.map(type => [type, size(pool, type)]));

  return { slots: slotCases, hashes, offsets: offsetCases, choices: choiceCases, days, poolSizes, picks };
}

// ---------------------------------------------------------------------------
// SQL output
// ---------------------------------------------------------------------------

function sql(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function sqlJson(value) {
  return `${sql(JSON.stringify(value))}::jsonb`;
}

function buildSeed(library) {
  const rows = [];
  for (const pool of POOLS) {
    for (const type of TYPES) {
      library[pool][type].forEach((tip, index) => rows.push(`  (${sql(pool)}, ${sql(type)}, ${index + 1}, ${sql(tip)})`));
    }
  }
  return `-- Daily pair tips v2: content.
-- GENERATED by node scripts/pair-tips-build.js from supabase/content/pair-tips/*.json.
-- Don't edit by hand: edit the JSON, re-run the script and run this file again.
--
-- Replaces every row (the day's tip is picked by position, nothing else points at a row).
-- Run in the Supabase SQL editor after 20261208100000_pair_tips_v2.sql.

begin;

delete from public.pair_tip_texts;

insert into public.pair_tip_texts (pool, relationship_type, position, tip) values
${rows.join(',\n')};

commit;
`;
}

function buildCheck(fixture) {
  const slotRows = fixture.slots.map(item => `    (${sql(item.name)}, ${sqlJson(item.traits)}, ${sqlJson(item.expected)})`);
  const hashRows = fixture.hashes.map(item => `    (${sql(item.key)}, ${item.expected}::bigint)`);
  const offsetRows = fixture.offsets.map(item => `    (${sql(item.name)}, ${sqlJson(item.items)}, ${sqlJson(item.expected)})`);
  const choiceRows = fixture.choices.map(
    item => `    (${item.day}, ${item.slotCount}, ${item.offset}, ${item.poolSize}, ${item.expected ? sqlJson(item.expected) : 'null::jsonb'})`
  );
  const countRows = [];
  for (const [pool, sizes] of Object.entries(fixture.poolSizes)) {
    for (const [type, count] of Object.entries(sizes)) countRows.push(`    (${sql(pool)}, ${sql(type)}, ${count})`);
  }
  return `-- Daily pair tips v2: checks the SQL rules against the shared fixture, and the content counts.
-- GENERATED by node scripts/pair-tips-build.js (same cases as
-- lib/__tests__/fixtures/pairTipsV2-fixture.json, which Jest checks against lib/pairTipsV2.ts).
-- Don't edit by hand.
--
-- Read-only: raises an exception (and changes nothing) if any case differs.
-- Run in the Supabase SQL editor after 20261208100100_pair_tips_v2_seed.sql.

do $$
declare
  c record;
  v_got jsonb;
  failures text[] := array[]::text[];
  checked integer := 0;
begin
  -- Slots (standout traits).
  for c in
    select * from (values
${slotRows.join(',\n')}
    ) as t(name, traits, expected)
  loop
    v_got := to_jsonb(public.pair_tip_slots(c.traits));
    if v_got is distinct from c.expected then
      failures := failures || format('slots "%s": expected %s, got %s', c.name, c.expected, v_got);
    end if;
    checked := checked + 1;
  end loop;

  -- FNV-1a hash.
  for c in
    select * from (values
${hashRows.join(',\n')}
    ) as t(key, expected)
  loop
    if public.pair_tip_hash(c.key) is distinct from c.expected then
      failures := failures || format('hash "%s": expected %s, got %s', c.key, c.expected, public.pair_tip_hash(c.key));
    end if;
    checked := checked + 1;
  end loop;

  -- Offsets.
  for c in
    select * from (values
${offsetRows.join(',\n')}
    ) as t(name, items, expected)
  loop
    v_got := public.pair_tip_offsets(c.items);
    if v_got is distinct from c.expected then
      failures := failures || format('offsets "%s": expected %s, got %s', c.name, c.expected, v_got);
    end if;
    checked := checked + 1;
  end loop;

  -- Day choice.
  for c in
    select * from (values
${choiceRows.join(',\n')}
    ) as t(day, slot_count, day_offset, pool_size, expected)
  loop
    v_got := to_jsonb(public.pair_tip_choice(c.day, c.slot_count, c.day_offset, c.pool_size));
    if v_got is distinct from c.expected then
      failures := failures || format('choice (%s, %s, %s, %s): expected %s, got %s', c.day, c.slot_count, c.day_offset, c.pool_size, c.expected, v_got);
    end if;
    checked := checked + 1;
  end loop;

  -- Content: same counts as the library, positions 1..n, every tip mentions {name}.
  for c in
    select * from (values
${countRows.join(',\n')}
    ) as t(pool, relationship_type, expected)
  loop
    if (select count(*) from public.pair_tip_texts p
         where p.pool = c.pool and p.relationship_type = c.relationship_type
           and p.position between 1 and c.expected) <> c.expected then
      failures := failures || format('content %s / %s: expected %s tips at positions 1..%s', c.pool, c.relationship_type, c.expected, c.expected);
    end if;
    checked := checked + 1;
  end loop;
  if exists (select 1 from public.pair_tip_texts p where position('{name}' in p.tip) = 0) then
    failures := failures || 'content: a tip has no {name}'::text;
  end if;

  if cardinality(failures) > 0 then
    raise exception 'pair tips v2 check: % of % failed:%', cardinality(failures), checked, E'\\n' || array_to_string(failures, E'\\n');
  end if;
  raise notice 'pair tips v2 check: all % cases passed', checked;
end;
$$;
`;
}

// ---------------------------------------------------------------------------
// Review doc
// ---------------------------------------------------------------------------

function buildReview(library) {
  const total = POOLS.reduce((sum, pool) => sum + TYPES.reduce((inner, type) => inner + library[pool][type].length, 0), 0);
  const lines = [
    '# Daily pair tips v2: copy review',
    '',
    '<!-- GENERATED by node scripts/pair-tips-build.js from supabase/content/pair-tips/*.json. Edit the JSON, not this file. -->',
    '',
    `${total} tips. Home's "Today with your matches" shows one per match per day, free.`,
    '',
    '**How a tip is picked** (`get_daily_pair_tips`, same rule as `lib/pairTipsV2.ts`):',
    '',
    "- The **other person's** traits: latest v2 quiz, else their animal's profile.",
    '- Their 2 most standout traits (|score − 50| ≥ 10) give 2 pools, e.g. "Social: high" and "Chill: low". The pools alternate day by day. With only one standout trait, it alternates with "Balanced"; with none, it\'s always "Balanced".',
    '- Within a pool, the tip moves on by one each time that pool comes up, starting at an offset per match (from their user id), so two people with the same profile get different tips on the same day. With 30 tips and 2 pools, a tip comes back after about 60 days.',
    '- `{name}` is their first name. Shown as "Alexandra" below when counting length (max 140).',
    '',
    '**Tone rules** (checked by the script): coach first, witty second; one line; about understanding or connecting with that person today. No he/she (they / the name), no "together", no signs, fate, magic or mysticism, no therapy or medical claims, no emoji. Not a copy of a coaching action (the paid plan).',
    '',
  ];
  const section = (title, pool) => {
    lines.push(`## ${title}`, '');
    for (const type of TYPES) {
      const tips = library[pool][type];
      lines.push(`### ${TYPE_LABELS[type]} (${tips.length})`, '');
      tips.forEach((tip, index) => lines.push(`${index + 1}. ${tip.replace(/\{name\}/g, '**{name}**')}`));
      lines.push('');
    }
  };
  for (const trait of TRAITS) for (const level of LEVELS) section(TRAIT_LABELS[trait][level], `${trait}.${level}`);
  section('Balanced (no trait stands out)', BALANCED);
  return lines.join('\n').trimEnd();
}

// ---------------------------------------------------------------------------

function main() {
  const library = loadLibrary();
  const errors = validate(library);
  if (errors.length) {
    console.error(`Pair tips library: ${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  const total = POOLS.reduce((sum, pool) => sum + TYPES.reduce((inner, type) => inner + library[pool][type].length, 0), 0);
  console.log(`Pair tips library OK: ${POOLS.length} pools x ${TYPES.length} types, ${total} tips.`);
  if (process.argv.includes('--check')) return;

  const fixture = buildFixture(library);
  fs.mkdirSync(path.dirname(FIXTURE_FILE), { recursive: true });
  fs.writeFileSync(FIXTURE_FILE, `${JSON.stringify(fixture, null, 2)}\n`);
  fs.writeFileSync(SEED_FILE, buildSeed(library));
  fs.writeFileSync(CHECK_FILE, buildCheck(fixture));
  fs.writeFileSync(REVIEW_FILE, `${buildReview(library)}\n`);
  for (const file of [FIXTURE_FILE, SEED_FILE, CHECK_FILE, REVIEW_FILE]) console.log(`Wrote ${path.relative(ROOT, file)}`);
}

main();
