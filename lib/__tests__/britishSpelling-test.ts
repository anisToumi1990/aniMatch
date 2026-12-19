/* eslint-disable @typescript-eslint/no-require-imports */
import * as fs from 'fs';
import * as path from 'path';

const { findUsSpellings } = require('../../scripts/lib/britishSpelling');

const ROOT = path.join(__dirname, '..', '..');

function collectStrings(value: unknown, out: string[]) {
  if (typeof value === 'string') out.push(value);
  else if (Array.isArray(value)) value.forEach(item => collectStrings(item, out));
  else if (value && typeof value === 'object') Object.values(value).forEach(item => collectStrings(item, out));
}

function listFiles(dir: string, extensions: string[]): string[] {
  const result: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '__tests__', 'fixtures'].includes(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) result.push(...listFiles(full, extensions));
    else if (extensions.some(extension => entry.name.endsWith(extension))) result.push(full);
  }
  return result;
}

describe('findUsSpellings', () => {
  it('flags common US spellings', () => {
    const words = (text: string) => findUsSpellings(text).map((item: { word: string }) => item.word.toLowerCase());
    expect(words('Organize your favorite color')).toEqual(['organize', 'favorite', 'color']);
    expect(words('Apologizing and socializing, energized')).toEqual(['apologizing', 'socializing', 'energized']);
    expect(words('a cozy judgment, toward the center')).toEqual(expect.arrayContaining(['cozy', 'judgment', 'toward', 'center']));
    expect(words('analyze it')).toEqual(['analyze']);
  });

  it('accepts British spellings and words that are fine in both', () => {
    expect(findUsSpellings('Organise your favourite colour, apologise, practice makes perfect, check the size and prize')).toEqual([]);
    expect(findUsSpellings('Towards the centre, afterwards, a cosy judgement')).toEqual([]);
  });

  it('can skip words that are also code', () => {
    expect(findUsSpellings('Set the color', { forCode: true })).toEqual([]);
    expect(findUsSpellings('Organize the color', { forCode: true })).toHaveLength(1);
  });
});

describe('British English in the content', () => {
  // daily-pair-tips is the old per-animal table: kept in the database but no longer read by the app.
  const contentFiles = listFiles(path.join(ROOT, 'supabase', 'content'), ['.json']).filter(file => !file.includes('daily-pair-tips'));

  it.each(contentFiles.map(file => [path.relative(ROOT, file), file] as const))('%s', (_name, file) => {
    const strings: string[] = [];
    collectStrings(JSON.parse(fs.readFileSync(file, 'utf8')), strings);
    const problems = strings.flatMap(text => findUsSpellings(text).map((item: { word: string; suggestion: string }) => `${item.word} → ${item.suggestion}: ${text}`));
    expect(problems).toEqual([]);
  });
});

describe('British English in the app texts', () => {
  const sourceFiles = ['app', 'components', 'constants', 'hooks', 'context', 'lib']
    .flatMap(dir => listFiles(path.join(ROOT, dir), ['.ts', '.tsx']));

  it('has no US spellings in strings or JSX text', () => {
    const problems: string[] = [];
    for (const file of sourceFiles) {
      fs.readFileSync(file, 'utf8').split('\n').forEach((line, index) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
        const strings = [...line.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map(match => match[2]);
        strings.push(...[...line.matchAll(/>([^<>{}]+)</g)].map(match => match[1]));
        for (const text of strings) {
          // Sentences only: skip identifiers, CSS and column lists (e.g. a Supabase select).
          if (!/\s/.test(text) || /[#;]/.test(text) || /^[a-z_]+(, [a-z_]+)+$/.test(text)) continue;
          for (const item of findUsSpellings(text, { forCode: true })) {
            problems.push(`${path.relative(ROOT, file)}:${index + 1} ${item.word} → ${item.suggestion}`);
          }
        }
      });
    }
    expect(problems).toEqual([]);
  });
});
