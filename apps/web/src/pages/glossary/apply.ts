import { localeKey, ruleFor } from './locale.ts';
import { spokenRule } from './pronunciation.ts';
import type { Entry, Term } from './terms.ts';

// One pass keeps replacements from being reinterpreted as other terms.
type Replacement = (original:string)=>string;
// Lowercasing İ gives i and a combining dot, which no longer matches İ. Put it back.
const key = (text:string) => text.normalize('NFC').toLowerCase().replaceAll('i\u0307','İ');
function replacer(table:Map<string,Replacement>) {
  if (!table.size) return (text: string) => text;
  const forms = new Set([...table.keys()].flatMap(s=>[s,s.normalize('NFD')]));
  const list = [...forms].sort((a, b) => b.length - a.length).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  // Han and kana often touch neighbouring words without whitespace, including Latin names.
  const word = '(?![\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}])[\\p{L}\\p{M}\\p{N}_]';
  const rx = new RegExp(`(?<!${word})(?:${list.join('|')})(?!${word})`, 'giu');
  return (text: string) => text.replace(rx, s => table.get(key(s))?.(s) ?? s);
}

export function speechLocale(language?:string,provider?:string) {
  return provider === 'browser-voice' && (!language || localeKey(language)==='en') ? 'en-US' : language;
}

export function pronunciations(terms: Term[], language?: string, provider?:string, match?:(original:string,rule:Entry)=>void) {
  const requested = speechLocale(language,provider);
  const table = new Map<string,Replacement>();
  const translated = new Map<string,Replacement|null>();
  for (const term of terms) {
    const rule = ruleFor(term.say, requested);
    if (!rule) continue;
    const value = spokenRule(rule,provider);
    const replace = (original:string) => { match?.(original,rule); return value; };
    table.set(key(term.text),replace);
    // A translated script already contains the forced spelling. A rule under that spelling takes priority.
    const target = !term.keep && ruleFor(term.translate,language);
    if (target && !target.keep) {
      const name = key(target.text);
      translated.set(name,translated.has(name) ? null : replace);
    }
  }
  for (const [name,replace] of translated) if (replace && !table.has(name)) table.set(name,replace);
  return replacer(table);
}

export function protectTranslation(terms: Term[], language: string, texts: string[]) {
  const tokens = new Map<string, string>();
  const prefix = 'OVG' + crypto.randomUUID().slice(0, 8) + 'T';
  const table = new Map<string,Replacement>();
  for (const term of terms) {
    const rule = ruleFor(term.translate, language);
    if (!term.keep && !rule) continue;
    table.set(key(term.text),original=>{
      const code = prefix + tokens.size + 'X';
      tokens.set(code, term.keep || rule?.keep ? original : rule!.text);
      return code;
    });
  }
  const pattern = new RegExp(prefix + '[0-9]+X', 'g');
  const inputs = texts.map(replacer(table));
  function restore(text: string, index: number) {
    const expected = (inputs[index]?.match(pattern) ?? []).sort();
    const received = (text.match(pattern) ?? []).sort();
    if (expected.join() !== received.join())
      throw Error('The translator changed a protected glossary term. Retry or check your translation source.');
    return text.replace(pattern, (s) => tokens.get(s)!);
  }
  return { inputs, restore };
}
