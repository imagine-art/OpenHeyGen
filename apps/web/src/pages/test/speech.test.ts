// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { toCues } from '../common/transcribe.ts';
import { readTimed, subtitles } from '../translate/timed.ts';
import { readBrand } from '../brand/website.tsx';
import { layers } from '../brand/presets.ts';
import { newKit } from '../brand/kits.ts';

test('word timing joins sentences, clips open-ended words and round-trips through captions', () => {
  const rows = toCues(
    [
      { text: ' Good', timestamp: [0, 0.35] },
      { text: ' morning!', timestamp: [0.35, 1.1] },
      { text: ' More', timestamp: [1.8, null] },
    ],
    2,
  );
  expect(rows).toEqual([
    { start: 0, end: 1.1, text: 'Good morning!' },
    { start: 1.8, end: 2, text: 'More' },
  ]);
  for (const vtt of [false, true]) expect(readTimed(subtitles(rows, vtt), vtt ? 'clip.vtt' : 'clip.srt', 2)).toEqual(rows);
  expect(toCues([], 2)).toEqual([]);
  expect(() => readTimed('1\n00:00:15,000 --> 00:00:16,000\nOops', 'clip.srt', 2)).toThrow();
});
test.each([
  ['English', ['It', ' works.', ' Try', ' it'], ['It works.', 'Try it']],
  ['decimals', ['Version', ' 3.5', ' works'], ['Version 3.5 works']],
  ['Japanese number', ['価格', 'は', '３', '．', '５', '円'], ['価格は３．５円']],
  ['Chinese', ['好', '。', '对', '！'], ['好。', '对！']],
  ['Urdu', ['یہ', ' ہے۔', ' اب', ' چلو'], ['یہ ہے۔', 'اب چلو']],
  ['Arabic', ['كيف', ' حالك؟', ' أنا', ' بخير'], ['كيف حالك؟', 'أنا بخير']],
  ['Hindi', ['यह', ' है', '।', ' अब', ' चलो॥', ' फिर'], ['यह है।', 'अब चलो॥', 'फिर']],
])('a caption stops where the sentence does: %s', (_name, words, lines) => {
  const rows = toCues(words.map((text, i) => ({ text, timestamp: [i * .3, (i + 1) * .3] })), 3);
  expect(rows.map((row) => row.text)).toEqual(lines);
});
test('saved HTML provides local color and font suggestions, without injecting scripts', () => {
  const sample = readBrand(
    '<title>Brand</title><style>body{font-family:Georgia;color:#abc}</style><img alt="logo" src="/logo.png"><script>document.title="No"</script>',
    'https://sample.invalid/',
  );
  expect(sample.colors[0]).toBe('#aabbcc');
  expect(sample.name).toBe('Brand');
  expect(sample.picture).toBe('https://sample.invalid/logo.png');
  expect(sample.fonts).toEqual(['Georgia']);
  expect(document.title).not.toBe('No');
});
test('brand ending produces timed layers with distinct ids', () => {
  const items = layers(newKit('Pine', ['#222222']), {
    id: 'a',
    title: 'Pine',
    subtitle: 'See you',
    kind: 'Ending',
    enter: 'rise',
    exit: 'fade',
    ms: 400,
  });
  expect(items).toHaveLength(4);
  expect(new Set(items.map((i) => i.id)).size).toBe(4);
  expect(items.every((i) => i.enter === 'rise' && i.from > 0.5 && i.exit === 'fade')).toBe(true);
});
test('WebVTT preserves literal angle brackets, arrows and entities across a round trip', () => {
  const line='Use <this> & &lt; --> safely';
  const vtt=subtitles([{start:1.123456,end:2.49,text:line+'\n\nnow'}],true);
  expect(vtt).toContain('00:00:01.123 --> 00:00:02.490');
  expect(vtt).toContain('Use &lt;this&gt; &amp; &amp;lt; --&gt; safely now');
  expect(readTimed(vtt,'voice.vtt',3)).toEqual([{start:1.123,end:2.49,text:line+' now'}]);
});
test('millisecond rounding keeps very short cues positive and ordered', () => {
  const srt=subtitles([{start:0,end:.0002,text:'one'},{start:.0002,end:.0011,text:'two'}]);
  expect(readTimed(srt,'voice.srt',1)).toEqual([{start:0,end:.001,text:'one'},{start:.001,end:.002,text:'two'}]);
});
