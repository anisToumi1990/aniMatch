/**
 * British English check for user-facing copy (pair tips, coaching, insights, daily aura, UI texts).
 *
 *   const { findUsSpellings } = require('./lib/britishSpelling');
 *   findUsSpellings('Organize the colour') → [{ word: 'Organize', suggestion: 'organise' }]
 *
 * Used by the content build scripts (validation) and lib/__tests__/britishSpelling-test.ts (which
 * also scans the content files and the strings in constants/, app/ and components/). Only
 * unambiguous US forms are listed: words that are also fine in British English (practice as a
 * noun, check, program for software, learned, draft, tire) are not.
 */

// -ize / -yze family: stems whose British spelling is -ise / -yse.
const IZE_STEMS = [
  'organ', 'social', 'apolog', 'recogn', 'real', 'priorit', 'summar', 'emphas', 'custom', 'personal', 'minim', 'maxim',
  'energ', 'critic', 'final', 'normal', 'memor', 'special', 'stabil', 'capital', 'author', 'sympath', 'visual', 'util',
  'general', 'mobil', 'harmon', 'popular', 'character', 'familiar', 'legal', 'modern', 'central', 'local', 'global',
  'hospital', 'subsid', 'standard', 'optim', 'fertil', 'itemi', 'idol', 'agon',
];
const IZE_SUFFIXES = '(?:e|ed|es|ing|ation|ations|er|ers)';

// [pattern, British form for the suggestion]. Patterns are matched case-insensitively on whole words.
const WORD_PAIRS = [
  [/\banaly(z)(e|ed|es|ing|er|ers)\b/i, 'analyse'],
  [/\bfavor(s|ed|ing|ite|ites|able)?\b/i, 'favour…'],
  [/\bneighbor(s|ing|hood|hoods)?\b/i, 'neighbour…'],
  [/\bbehavior(s|al)?\b/i, 'behaviour…'],
  [/\bcolor(s|ed|ing|ful)?\b/i, 'colour…'],
  [/\bhonor(s|ed|ing|able)?\b/i, 'honour…'],
  [/\bhumor(s|ous)?\b/i, 'humour…'],
  [/\blabor(s|ed|ing)?\b/i, 'labour…'],
  [/\bflavor(s|ed|ful)?\b/i, 'flavour…'],
  [/\brumor(s)?\b/i, 'rumour…'],
  [/\bcandor\b/i, 'candour'],
  [/\bvigor(ous)?\b/i, 'vigour…'],
  [/\bcenter(s|ed|ing)?\b/i, 'centre…'],
  [/\btheater(s)?\b/i, 'theatre'],
  [/\bgray\b/i, 'grey'],
  [/\bcozy\b/i, 'cosy'],
  [/\bjudgments?\b/i, 'judgement'],
  [/\bpracticing\b|\bpracticed\b/i, 'practising / practised'],
  [/\bdefenses?\b/i, 'defence'],
  [/\boffenses?\b/i, 'offence'],
  [/\btravel(?:ing|ed|er|ers)\b/i, 'travelling / travelled / traveller'],
  [/\bcancel(?:ed|ing)\b/i, 'cancelled / cancelling'],
  [/\blabel(?:ed|ing)\b/i, 'labelled / labelling'],
  [/\bmodel(?:ed|ing)\b/i, 'modelled / modelling'],
  [/\bfulfill(s|ed|ing)?\b/i, 'fulfil…'],
  [/\benroll(ed|ing|ment)?\b/i, 'enrol…'],
  [/\bskeptic(s|al)?\b/i, 'sceptic…'],
  [/\bmoms?\b/i, 'mum'],
  [/\bvacations?\b/i, 'holiday'],
  [/\btoward\b/i, 'towards'],
  [/\bafterward\b/i, 'afterwards'],
  [/\bgotten\b/i, 'got'],
  [/\bcatalog(s|ed)?\b/i, 'catalogue'],
  [/\bdialog(s)?\b/i, 'dialogue'],
  [/\baluminum\b/i, 'aluminium'],
  [/\bpajamas?\b/i, 'pyjamas'],
  [/\bjewelry\b/i, 'jewellery'],
  [/\bmaneuver(s|ed|ing)?\b/i, 'manoeuvre…'],
  [/\bmustache(s)?\b/i, 'moustache'],
  [/\bsulfur\b/i, 'sulphur'],
  [/\bplow(s|ed|ing)?\b/i, 'plough…'],
  [/\bairplanes?\b/i, 'aeroplane'],
  [/\bsidewalks?\b/i, 'pavement'],
];

const IZE_PATTERN = new RegExp(`\\b(${IZE_STEMS.join('|')})[a-z]*?iz${IZE_SUFFIXES}\\b`, 'i');
const IZE_WORD = new RegExp(`\\b(?:${IZE_STEMS.join('|')})[a-z]{0,6}?iz${IZE_SUFFIXES}\\b`, 'gi');

function britishForm(word) {
  return word.replace(/iz(e|ed|es|ing|ation|ations|er|ers)$/i, (_all, ending) => `is${ending}`);
}

// Words that are also code (CSS properties, HTTP headers, React props): skipped when scanning source files.
const CODE_WORDS = /^(color|colors|center|centers|centered|behavior|gray|authorization|authorize|authorized|authorise)$/i;

/**
 * US spellings in a text: [{ word, suggestion }]. Empty when the text is fine.
 * `forCode: true` skips words that are also code (color, center, behavior, authorization…), for
 * scanning the strings in .ts / .tsx source files.
 */
function findUsSpellings(text, { forCode = false } = {}) {
  const found = [];
  for (const match of String(text).matchAll(IZE_WORD)) {
    if (IZE_PATTERN.test(match[0])) found.push({ word: match[0], suggestion: britishForm(match[0]) });
  }
  for (const [pattern, suggestion] of WORD_PAIRS) {
    const match = String(text).match(pattern);
    if (match) found.push({ word: match[0], suggestion });
  }
  return forCode ? found.filter(item => !CODE_WORDS.test(item.word)) : found;
}

module.exports = { findUsSpellings, britishForm };
