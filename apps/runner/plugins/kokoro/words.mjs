/** Writes a script out in full English words: numbers, money, dates, times, signs and short forms. */

/** Something in the script that these voices cannot say. Its message is shown to the person who wrote it. */
export class Unreadable extends Error {
  constructor(part) { super(`These voices read English, and cannot say "${part}". Write it the way it is spoken in English, or pick another voice.`); this.part = part; }
}

/** Marks capital letters that are said one by one. A private character, so no script contains it. */
export const SPELL = '\ue000';
const spell = (letters) => SPELL + letters.toUpperCase();

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const GROUPS = ['', ' thousand', ' million', ' billion', ' trillion'];
const FIRST = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };

const under100 = (n) => n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? ` ${ONES[n % 10]}` : '');
const under1000 = (n) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} hundred` : '', n % 100 || !n ? under100(n % 100) : ''].filter(Boolean).join(' ');
export const digits = (s) => [...s].map((d) => ONES[d]).join(' ');

/** "1204" or "1,204" as "one thousand two hundred four". Very long numbers are read digit by digit. */
export function cardinal(text) {
  const s = text.replaceAll(',', '');
  if (s.length > 15 || /^0\d/.test(s)) return digits(s);
  const out = [];
  for (let rest = Number(s), i = 0; i < GROUPS.length; i++, rest = Math.floor(rest / 1000)) if (rest % 1000) out.unshift(under1000(rest % 1000) + GROUPS[i]);
  return out.join(' ') || 'zero';
}
export function ordinal(text) {
  const words = cardinal(text).split(' '); const last = words.pop();
  return [...words, FIRST[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`)].join(' ');
}
/** Four digits the way years are said: "twenty twenty-six", "nineteen oh five", "two thousand nine". */
export function year(text) {
  const [high, low] = [Number(text.slice(0, 2)), Number(text.slice(2))];
  if (high % 10 === 0 && low < 10) return cardinal(text);
  return `${under100(high)} ${low === 0 ? 'hundred' : low < 10 ? `oh ${ONES[low]}` : under100(low)}`;
}
/** Any number without a sign. Four digits from 1100 to 2099 are read like a year, which also suits "1500 people". */
function number(text) {
  const [whole, part] = text.split('.');
  if (part !== undefined) return `${whole ? cardinal(whole) : 'zero'} point ${digits(part)}`;
  return /^(1[1-9]|20)\d\d$/.test(whole) ? year(whole) : cardinal(whole);
}
const plural = (words) => words.replace(/\w+$/, (w) => w.endsWith('y') ? `${w.slice(0, -1)}ies` : /(x|s|ch)$/.test(w) ? `${w}es` : `${w}s`);

const N = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`;
const re = (parts, ...values) => (flags = 'g') => new RegExp(String.raw(parts, ...values), flags);

const MONTHS = 'January February March April May June July August September October November December'.split(' ');
const MONTH = '(January|February|March|April|May|June|July|August|September|October|November|December)';
const MONEY = { $: ['dollar', 'cent'], '£': ['pound', 'penny'], '€': ['euro', 'cent'], '₹': ['rupee', 'paisa'], '¥': ['yen', ''] };
const SIZES = { k: 'thousand', m: 'million', mn: 'million', b: 'billion', bn: 'billion', tn: 'trillion' };
const UNITS = {
  mm: 'millimeter', cm: 'centimeter', km: 'kilometer', mg: 'milligram', kg: 'kilogram', ml: 'milliliter', mL: 'milliliter', ft: 'foot', lb: 'pound', lbs: 'pound', oz: 'ounce',
  KB: 'kilobyte', MB: 'megabyte', GB: 'gigabyte', TB: 'terabyte', Hz: 'hertz', kHz: 'kilohertz', MHz: 'megahertz', GHz: 'gigahertz', kW: 'kilowatt', kWh: 'kilowatt hour', ms: 'millisecond',
  'm/s': 'meter per second', mph: 'mile per hour', 'km/h': 'kilometer per hour', kph: 'kilometer per hour', fps: 'frame per second', hrs: 'hour', hr: 'hour', mins: 'minute', min: 'minute', secs: 'second', sec: 'second',
};
const units = (one) => one === 'hertz' || one.endsWith('hertz') ? one : one === 'foot' ? 'feet' : one.replace(/^\w+/, plural).replace(/^kilowatts hour/, 'kilowatt hours');
const SHORT = [
  [/\bDr\.? (?=[A-Z])/g, 'Doctor '], [/\bMr\b\.?/g, 'Mister'], [/\bMrs\b\.?/g, 'Missus'], [/\bMs\b\.(?= )/g, 'Miz'], [/\bProf\. (?=[A-Z])/g, 'Professor '], [/\bGen\. (?=[A-Z])/g, 'General '],
  [/\bSgt\. (?=[A-Z])/g, 'Sergeant '], [/\bCapt\. (?=[A-Z])/g, 'Captain '], [/\bMt\. (?=[A-Z])/g, 'Mount '], [/\bSt\. (?=[A-Z])/g, 'Saint '], [/(?<=[a-z\d] )St\b\.?(?=[,.]| |$)/g, 'Street'],
  [/(?<=[A-Z]\w+ )(Ave|Rd|Blvd)\b\.?/g, (_, s) => ({ Ave: 'Avenue', Rd: 'Road', Blvd: 'Boulevard' })[s]], [/\bJr\b\./g, 'Junior'], [/(?<=[A-Z]\w+,? )Sr\b\./g, 'Senior'],
  [/\be\.\s?g\.,?/gi, 'for example,'], [/\bi\.\s?e\.,?/gi, 'that is,'], [/\bvs\b\.?/gi, 'versus'], [/\bapprox\./gi, 'approximately'], [/\bw\/(?=\s)/g, 'with'],
  [/\bInc\./g, 'Incorporated'], [/\bLtd\./g, 'Limited'], [/\bCorp\./g, 'Corporation'], [/\bDept\./g, 'Department'], [/\bNo\. ?(?=\d)/g, 'number '], [/\bpp?\. ?(?=\d)/g, 'page '],
  // Their last point may also end the sentence.
  [/\betc\.(?=\s+[A-Z]|\s*$)/g, 'et cetera.'], [/\betc\b\.?/g, 'et cetera'],
];
const ROMAN = { II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11, XII: 12, XIII: 13, XIV: 14, XV: 15, XVI: 16, XVII: 17, XVIII: 18, XIX: 19, XX: 20 };
const FRACTIONS = { '½': '1/2', '¼': '1/4', '¾': '3/4', '⅓': '1/3', '⅔': '2/3', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8', '⅕': '1/5' };
const PARTS = { 2: 'half', 3: 'third', 4: 'quarter', 5: 'fifth', 8: 'eighth', 10: 'tenth' };
const SIGNS = {
  '%': 'percent', '&': 'and', '+': 'plus', '=': 'equals', '@': 'at', '§': 'section', '±': 'plus or minus', '×': 'times', '÷': 'divided by', '≤': 'less than or equal to', '≥': 'greater than or equal to',
  '<': 'less than', '>': 'greater than', '≈': 'about', '≠': 'is not equal to', '°': 'degrees', '√': 'square root of', '∞': 'infinity', '‰': 'per thousand', '→': 'to', '\\': 'backslash', '^': 'to the power of',
  $: 'dollar', '£': 'pound', '€': 'euro', '₹': 'rupee', '¥': 'yen', 'µ': 'micro', 'π': 'pi', 'Ω': 'ohm', '¢': 'cents', '~': 'tilde', '#': 'hash',
};

const fraction = (a, b) => a === '1' && b === '2' ? 'one half' : PARTS[b] && Number(a) < Number(b) ? `${cardinal(a)} ${a === '1' ? PARTS[b] : plural(PARTS[b])}` : `${cardinal(a)} over ${cardinal(b)}`;
function money(sign, amount, size) {
  const [one, cent] = MONEY[sign]; const [whole, part = ''] = amount.replaceAll(',', '').split('.');
  const many = one === 'yen' ? one : plural(one);
  if (size) return `${part ? number(`${whole}.${part}`) : cardinal(whole)} ${size} ${many}`;
  if (part.length !== 2 || !cent) return part ? `${number(`${whole}.${part}`)} ${many}` : `${cardinal(whole)} ${whole === '1' ? one : many}`;
  const small = `${cardinal(String(Number(part)))} ${part === '01' ? cent : { penny: 'pence', paisa: 'paise' }[cent] ?? plural(cent)}`;
  if (Number(part) === 0) return money(sign, whole);
  return Number(whole) ? `${money(sign, whole)} and ${small}` : small;
}
function clock(h, m, half) {
  const end = half ? ` ${spell(`${half[0]}m`)}` : '';
  if (m === '00' || m === undefined) return `${cardinal(String(Number(h)))}${half ? end : Number(h) > 0 && Number(h) < 13 ? " o'clock" : ' hundred'}`;
  return `${cardinal(String(Number(h)))} ${m[0] === '0' ? `oh ${ONES[m[1]]}` : under100(Number(m))}${end}`;
}
/** Web and mail addresses, and names such as "Node.js". */
const address = (s) => s.replace(/[.@/_\-~:?=&#+%]/g, (c) => ` ${{ '.': 'dot', '@': 'at', '/': 'slash', _: 'underscore', '-': 'dash', '~': 'tilde', ':': 'colon', '?': 'question mark' }[c] ?? SIGNS[c]} `);

/** One after the other. Each works on what the ones before it left. */
const RULES = [
  [/\bhttps?:\/\/(?:www\.)?([^\s"“”<>]*[^\s"“”<>.,;:!?)\]])/gi, (_, rest) => address(rest)],
  [/(?<![\w.])www\.(?=\w)/gi, ''],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, address],
  ...SHORT,
  // Sums before ranges, because "5 - 3 = 2" and "3-5 pm" use the same sign.
  [/(?<=\d) ?[-−–] ?(?=\d[\d\s.,+*/xX×÷−–-]*=)/g, ' minus '],
  [/(?<![\w)])[-−–](?=[$£€₹¥]\d)/g, 'minus '],
  [/\b(\d{1,3}(?: \d{3})* 000)\b/g, (s) => s.replaceAll(' ', '')],
  [/\b(\d{1,2}(?::\d\d)? ?(?:[ap]\.? ?m\b\.?)?) ?[-–—] ?(?=\d{1,2}(?::\d\d)? ?[ap]\.? ?m\b)/gi, '$1 to '],
  // The point after "p.m."  only ends the sentence when a new one follows.
  [/\b(0?[1-9]|1[0-2])(?::([0-5]\d))? ?([ap])\.? ?m\b(?:\.(?!\d)(?=(\s+\p{Lu}|["')\]]*\s*$)?))?/giu, (_, h, m, half, end) => clock(h, m, half) + (end === undefined || /^\s+\p{Ll}/u.test(end) ? '' : '.')],
  // Letters with points between them, such as U.S. or J. R. R. The last point may end the sentence.
  [/\b((?:[A-Z]\.){2,})(?=(\s+(?:The|It|We|He|She|They|I|This|That|In|But|And|You|Our|An?|If|When|So|There)\b|["')\]]*\s*$)?)/g, (_, s, end) => spell(s.replaceAll('.', '')) + (end === undefined ? '' : '.')],
  [/\b([A-Z])\. (?=[A-Z])/g, (_, c) => `${spell(c)} `],
  [/(?<=[A-Za-z]\w*)\.(?=[a-z]\w)(?!\.)/g, ' dot '],
  [/\b(World War|Chapter|Part|Act|Scene|Section|Volume|Book|Phase|Type|Level|Stage|Article|Class|Appendix|Figure|Table|Season|Episode|Version) ([IVX]+)\b/g, (all, word, n) => ROMAN[n] ? `${word} ${cardinal(String(ROMAN[n]))}` : n === 'I' ? `${word} one` : all],

  // Dates
  [re`\b(${MONTH}|Jan\.?|Feb\.?|Mar\.?|Apr\.?|Jun\.?|Jul\.?|Aug\.?|Sept?\.?|Oct\.?|Nov\.?|Dec\.?) (\d{1,2}) ?[-–—] ?(\d{1,2})\b(?![\d:])`(), (_, m, __, a, b) => `${m} ${a} to ${ordinal(b)}`],
  [/\b(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/g, (_, y, m, d) => `${MONTHS[m - 1]} ${ordinal(String(Number(d)))}, ${year(y)}`],
  [/\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\b\.?(?= \d)|(?<=\d(?:st|nd|rd|th)? )(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\b(?:\.(?= \d|,))?/g, (_, a, b) => MONTHS.find((m) => m.startsWith((a ?? b).slice(0, 3)))],
  [re`\b${MONTH} (\d{1,2})(?:st|nd|rd|th)?\b(?![\d:%]|[.,]\d)`(), (_, m, d) => `${m} ${ordinal(d)}`],
  [re`\b(\d{1,2})(?:st|nd|rd|th)? (?:of )?${MONTH}\b`(), (_, d, m) => `${ordinal(d)} of ${m}`],
  [/(?<![\w/])(\d{1,2})\/(\d{1,2})\/(\d{4}|\d\d)(?![\w/])/g, (_, a, b, y) => `${cardinal(a)} slash ${cardinal(b)} slash ${y.length === 4 ? year(y) : cardinal(y)}`],
  [/\bv(?=\d+\.\d)/gi, 'version '],
  // Telephone numbers, digit by digit with a short stop between the groups
  // Three and four digits alone can also be a range, so the words before them decide.
  [/\b((?:call|dial|phone|tel|telephone|text|ring)(?: (?:us|me|now|at|on|number))*\.?:? )(\d{3})[ -](\d{4})(?![\w-])/gi, (_, before, a, b) => `${before}${digits(a)}, ${digits(b)}`],
  [/(?<![\w-])(\+\d{1,3}[ -])?\(?(\d{3})\)?[ -](\d{3})[ -](\d{4})(?![\w-])/g, (_, code, ...groups) => `${code ? `plus ${digits(code.replace(/\D/g, ''))}, ` : ''}${groups.slice(0, 3).map(digits).join(', ')}`],
  [/(?<![\w-])\+(\d{1,3}(?:[ -]\d{2,}){1,4}|\d{8,15})(?![\w-])/g, (_, s) => `plus ${s.split(/[ -]/).map(digits).join(', ')}`],
  [/(?<![\w-])(0\d{2,4})[ -](\d{6,8})(?![\w-])/g, (_, a, b) => `${digits(a)}, ${digits(b)}`],
  // Ranges with a unit or a time on both sides, such as 5kg-10kg or 10:00-12:00
  [/(\d(?:\p{L}{1,3}|%|°[CF]?|:\d\d)) ?[-–—] ?(?=\d)/gu, '$1 to '],
  // Shapes of a picture, video sizes and times
  [/(?<![\d:]|\b(?:at|by|until|till|from|before|after|since|around) )(16:9|9:16|4:3|3:4|4:5|21:9)(?![\d:])/gi, (s) => s.split(':').map(cardinal).join(' by ')],
  [/\b(\d\d?)(\d\d)p\b/g, (_, a, b) => `${under100(Number(a))} ${b === '00' ? 'hundred' : under100(Number(b))} ${spell('p')}`],
  [/(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/g, (_, h, m) => clock(h, m)],
  [/(?<![\d:])(\d{1,2}):([0-5]\d):([0-5]\d)(?![\d:])/g, (_, h, ...rest) => [cardinal(String(Number(h))), ...rest.slice(0, 2).map((n) => n < 10 ? `oh ${ONES[Number(n)]}` : under100(Number(n)))].join(' ')],
  [/(?<![\d:])(\d+):(\d+)(?![\d:])/g, '$1 to $2'],

  // Money
  [/([$£€₹¥]) ?(?=\.\d)/g, '$10'],
  [/\b(?:Rs\.?|INR) ?(?=\d)/g, '₹'], [/\b(US|A|C|CA|S|HK|NZ)\$(?=\d)/g, (_, c) => `${spell(c)} $`],
  [re`([$£€₹¥]) ?(${N}) ?[-–—] ?[$£€₹¥]? ?(?=(?:${N}))`(), (_, sign, from) => `${number(from)} to ${sign}`],
  [re`([$£€₹¥]) ?(${N})(?: ?(k|mn?|bn?|tn)\b| (hundred|thousand|million|billion|trillion|lakh|crore)\b)?`('gi'), (_, sign, n, short, long) => money(sign, n, short ? SIZES[short.toLowerCase()] : long)],
  [re`(${N}) ?([£€₹]|\$(?!\d))`(), (_, n, sign) => money(sign, n)],

  // Shares, temperatures, ranges and signs beside numbers
  [/(?<![\w./,-])(\d{1,3}) (\d)\/(\d)(?![\w/]|\.\d)/g, (all, n, a, b) => PARTS[b] && Number(a) && Number(a) < Number(b) ? `${n} and ${fraction(a, b).replace(/^one half$/, 'a half')}` : all],
  [/(\d) ?([½¼¾⅓⅔⅛⅜⅝⅞⅕])/g, (_, n, f) => `${n} and ${fraction(...FRACTIONS[f].split('/')).replace(/^one half$/, 'a half')}`], [/[½¼¾⅓⅔⅛⅜⅝⅞⅕]/g, (f) => fraction(...FRACTIONS[f].split('/'))],
  [/(\d)' ?(\d{1,2})(?:"|'')/g, '$1 foot $2'], [/^([^"]*\d)"(?=[^"]*$)/g, '$1 inch'],
  [/([A-Za-z\d)])²/g, '$1 squared'], [/([A-Za-z\d)])³/g, '$1 cubed'],
  [/(\d) ?° ?([CF])\b/g, (_, n, c) => `${n} degrees ${c === 'C' ? 'Celsius' : 'Fahrenheit'}`],
  [/\b24\/7\b/g, 'twenty four seven'], [/\b50\/50\b/g, 'fifty fifty'],
  [/(?<=\d) ?(%?) ?[-–—] ?(?=[-−]?\d)/g, (_, p) => `${p && ' percent'} to `],
  [/(?<!\w)# ?(?=\d)/g, 'number '], [/(?<!\w)#(?=\p{L})/gu, 'hashtag '], [/\b([A-G])#(?!\w)/g, (_, c) => `${spell(c)} sharp`],
  [/(?<![\w)])[-−–](?=\.?\d)/g, 'minus '], [/~ ?(?=\d)/g, 'about '],
  [/(?<=\d) ?[*xX] ?(?=\d)/g, ' times '], [/(?<=\d)x\b/g, ' times'],
  [/(?<![\w./])(\d{1,3}) ?\/ ?(\d{1,3})(?![\w/]|\.\d)/g, (_, a, b) => Number(b) ? fraction(a, b) : `${cardinal(a)} over zero`],
  [re`(?<![\w.])(${N}) ?(${Object.keys(UNITS).sort((a, b) => b.length - a.length).join('|')})\b(?!/)`(), (_, n, u) => `${number(n)} ${n === '1' ? UNITS[u] : units(UNITS[u])}`],
  [/(?<=(?:second|minute|hour|day|week|month|year|person|user|(?:mile|meter|kilometer|word|frame)s?|dollars?|euros?|pounds?|rupees?|\d)) ?\/ ?(?=[a-z]{3})/g, ' per '],

  // Seconds. "The 80s" is a decade, so a whole ten only counts after minutes, or after a word that measures time.
  [/\b(\d+) ?m ?([1-5]?\d) ?s\b/g, (_, m, n) => `${number(m)} ${m === '1' ? 'minute' : 'minutes'} ${number(n)} ${n === '1' ? 'second' : 'seconds'}`],
  [/\b(?:(\d[1-9]|10)|(?<=\b(?:for|after|within|every|wait|lasts?) )(\d0))s\b/gi, (_, a, b) => `${number(a ?? b)} seconds`],

  // What is left of the numbers
  [/\b(\d\d(?:\d\d)?)'?s\b/g, (_, n) => plural(n.length === 4 ? year(n) : cardinal(n))],
  [/\b(\d[\d,]*)(?:st|nd|rd|th)\b/gi, (_, n) => ordinal(n)],
  [/(?<![\w.])\d+(?:\.\d+){2,}(?![\w.]*\d)/g, (s) => s.split('.').map(cardinal).join(' point ')],
  [re`(\p{L}?)(?<!\d)(${N}|\.\d+)(\p{L}?)`('gu'), (_, before, n, after) => `${before}${before && ' '}${number(n)}${after && ' '}${after}`],
  [/C\+\+/g, `${spell('C')} plus plus`],
];
const PICTURES = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1f3fb}-\u{1f3ff}\u20e3\ufe0f]/gu;

/** Splits a script into paragraphs of plain words. Throws Unreadable rather than leave something out. */
export function write(script) {
  let text = script.normalize('NFC').replace(/\r\n?|[\v\f\u0085\u2028\u2029]/g, '\n')
    .replace(/[©®™]/g, (c) => ({ '©': ' copyright ', '®': '', '™': '' })[c])
    .replace(/(?<![\d#*])[\d#*]\ufe0f?\u20e3/g, (s) => `${s[0]} `).replace(PICTURES, ' ')
    .replace(/\u200b/g, ' ').replace(/[\p{Cf}\p{Cc}\ue000]/gu, (c) => c === '\n' ? c : c === '\t' ? ' ' : '')
    .replace(/[\uff01-\uff5e]/g, (c) => c.normalize('NFKC')).replace(/[\ufb00-\ufb06]/g, (c) => c.normalize('NFKC'))
    .replace(/[‘’ʼ´`]/g, "'").replace(/[«»„‟]/g, '"').replace(/[‐‑]/g, '-').replace(/\.{3,}/g, '…').replace(/[^\S\n]+/g, ' ')
    .replace(/(?<![\w*])(\*{1,3}|__)(?=\S)(.+?)(?<=\S)\1(?![\w*])/g, '$2');
  for (const word of text.split(/\s+/)) for (const c of word) if ((/\p{L}/u.test(c) && !/[\p{Script=Latin}µπΩ]/u.test(c)) || (/\p{N}/u.test(c) && !/[\d²³½¼¾⅓⅔⅛⅜⅝⅞⅕]/.test(c))) throw new Unreadable(word);
  text = text.replace(/^ *(?:[-*•–] +|#{1,6} +|> +)/gm, '\n');
  const parts = [''];
  for (const line of text.split('\n')) {
    const s = line.trim(); const last = parts.at(-1);
    if (!s) parts.push('');
    // A sentence may simply run on in the next line.
    else if (last && /^\p{Ll}/u.test(s) && !/[.!?…:]$/.test(last)) parts[parts.length - 1] += ` ${s}`;
    else parts.push(s);
  }
  return parts.filter(Boolean).map(plain).filter((p) => /\p{L}/u.test(p));
}

function plain(paragraph) {
  let s = paragraph;
  for (const [find, put] of RULES) s = s.replace(find, put);
  s = s.replace(/(?<=\p{L})\/(?=\p{L})/gu, ' slash ').replace(/(?<=\p{L})_+(?=\p{L})/gu, ' ').replace(/ [-–—]+ |--+|[–—]/g, ' — ').replace(/(?<=\p{L})-(?=\p{L})/gu, ' ');
  s = s.replace(/[^\p{L}\p{M}\s.,;:!?…"“”()'—\ue000-]/gu, (c) => {
    if (SIGNS[c]) return ` ${SIGNS[c]} `;
    if (/[[\]{}|/*_·•†‡]/.test(c)) return ' ';
    throw new Unreadable(c);
  });
  return s.replace(/\s+/g, ' ').replace(/ (?=[.,;:!?…])/g, '').trim();
}
