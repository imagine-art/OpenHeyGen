/** Podcastfy saves each turn between Person1 / Person2 tags, sometimes without newlines. */
export function podcastfyDialogue(text: string) {
  if (!/<Person[12]>/i.test(text)) return text;
  return text.replace(/<Person([12])>/gi, (_, speaker) => speaker === '1' ? '\nHost: ' : '\nGuest: ')
    .replace(/<\/Person[12]>/gi, '').trim();
}

/** A name is short and has no sentence punctuation, so "Here is the thing: it works" stays speech. So do web addresses and times. */
const NAMED = /^\s*(?:\*\*)?([\p{L}\p{N}][\p{L}\p{M}\p{N} ._'’-]{0,29}?)(?:\*\*)?\s*(?:(?<!\p{N})[:：]|[:：](?!\p{N}))(?:\*\*)?\s*(.*)$/u;
function speaker(line: string) {
  const found = NAMED.exec(line);
  if (!found || found[1]!.trim().split(/\s+/).length > 3 || found[2]!.startsWith('//')) return null;
  const name = found[1]!.trim();
  return { name, key: name.toLowerCase(), words: found[2]! };
}

/** Scripts often use the speakers' own names. Two names become the host and the guest.
 * A script that already labels both, has one voice or has no labels is returned as it is. */
export function namedDialogue(input: string): { text: string; names: string[] } {
  const text = podcastfyDialogue(input), lines = text.split(/\r?\n/);
  const names = new Map<string, string>();
  let repeated = false;
  for (const line of lines) {
    const who = speaker(line);
    if (who && names.has(who.key)) repeated = true;
    else if (who) names.set(who.key, who.name);
  }
  const opening = lines.find(line => line.trim());
  const labelled = names.has('host') || names.has('guest');
  if (!opening || !speaker(opening) || names.size < 2 || (names.has('host') && names.has('guest')) || (labelled && names.size > 2))
    return { text, names: [] };
  // Three or more labels that never come back are a list, such as the days of a week, and one person reads it.
  if (names.size > 2 && !repeated) return { text, names: [] };
  if (names.size > 2)
    throw Error('There are more than two speakers: ' + [...names.values()].join(', ') + '. A podcast here has two. Label their lines “Host:” and “Guest:”.');
  const [first, second] = [...names.keys()];
  const guest = second === 'host' || first === 'guest' ? first! : second!;
  const host = guest === first ? second! : first!;
  return {
    text: lines.map(line => {
      const who = speaker(line);
      return who ? (who.key === guest ? 'Guest: ' : 'Host: ') + who.words : line;
    }).join('\n'),
    names: [names.get(host)!, names.get(guest)!],
  };
}

export function turns(text: string) {
  const out: { speaker: 0 | 1; text: string }[] = [];
  let speaker: 0 | 1 = 0;
  let newTurn = false;
  for (const line of namedDialogue(text).text.split(/\r?\n/)) {
    const label = /^\s*(?:\*\*)?(host|guest)(?:\*\*)?\s*[:：](?:\*\*)?\s*/i.exec(line);
    if (label) {
      speaker = label[1]!.toLowerCase() === 'guest' ? 1 : 0;
      newTurn = true;
    }
    const value = line.slice(label?.[0].length ?? 0).trim();
    if (!value) continue;
    const previous = out.at(-1);
    if (previous && !newTurn) previous.text += ' ' + value;
    else out.push({ speaker, text: value });
    newTurn = false;
  }
  if (!out.length) throw Error('Write dialogue after the speaker names.');
  if (out.length > 200) throw Error('Use up to 200 speaker turns per episode.');
  return out;
}

/** A small writer may omit labels. Keep its words, make turn assignment
 * explicit for review and never silently assign all lines to the host. */
export function reviewDialogue(scenes:string[]) {
  let next:0|1=0;
  const lines=scenes.flatMap(s=>s.split(/\n+/)).map(s=>s.trim()).filter(Boolean).map(line=>{
    const label=/^\s*(?:\*\*)?(host|guest)(?:\*\*)?\s*[:：](?:\*\*)?\s*/i.exec(line);
    const who=label ? (label[1]!.toLowerCase()==='guest'?1:0) : next;
    next=who===0?1:0;
    return (who?'Guest: ':'Host: ')+line.slice(label?.[0].length ?? 0);
  });
  return lines.join('\n');
}
