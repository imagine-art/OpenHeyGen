import { ChevronDown, Search } from 'lucide-react';
import { useState } from 'react';
import { LANGUAGES } from '../common/languages.ts';
import { line } from '../common/local.ts';
import { Pop } from '../common/pop.tsx';

const AUTO = 'Auto-detect';
/** Several languages at once. One that is not in the list can be typed. */
export function LanguagePicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const text = value.length ? value.join(', ') : 'Choose languages';
  return <Pop label={`Translate to: ${text}`} className="tr-field" width={404} trigger={<><span className={value.length ? undefined : 'tr-empty'}>{text}</span><ChevronDown size={16} aria-hidden="true" /></>}>{() => <List value={value} onToggle={(l) => onChange(value.includes(l) ? value.filter((x) => x !== l) : [...value, l])} />}</Pop>;
}
/** One language, or an empty text to detect it. One that is not in the list can be typed. */
export function SourcePicker({ value, disabled, onChange }: { value: string; disabled?: boolean; onChange: (v: string) => void }) {
  const text = value || AUTO;
  return <Pop label={`Source video language: ${text}`} className="tr-field" width={320} disabled={disabled} trigger={<><span>{text}</span><ChevronDown size={16} aria-hidden="true" /></>}>{(close) => <List single value={value ? [value] : []} onToggle={onChange} onTyped={close} />}</Pop>;
}
function List({ value, onToggle, onTyped, single }: { value: string[]; onToggle: (l: string) => void; onTyped?: () => void; single?: boolean }) {
  const [query, setQuery] = useState(''); const typed = line(query, 60); const words = typed.toLowerCase();
  const own = value.filter((v) => !LANGUAGES.includes(v)); const shown = [...own, ...LANGUAGES].filter((l) => l.toLowerCase().includes(words));
  const isNew = typed && ![...own, ...LANGUAGES].some((l) => l.toLowerCase() === words);
  const option = (l: string, checked: boolean, label = l) => <label key={label} className="pg-check"><input type={single ? 'radio' : 'checkbox'} name={single ? 'source-language' : undefined} checked={checked} onChange={() => onToggle(l)} />{label}</label>;
  return <div className="tr-langs"><label className="pg-search"><span className="sr-only">Search languages</span><Search size={16} aria-hidden="true" /><input className="input" type="search" placeholder="Search languages" maxLength={60} value={query} onChange={(e) => setQuery(e.target.value)} /></label>
    <div role={single ? 'radiogroup' : 'group'} aria-label="Languages">{single && AUTO.toLowerCase().includes(words) ? option('', !value.length, AUTO) : null}{shown.map((l) => option(l, value.includes(l)))}{isNew ? <button type="button" className="btn btn-quiet btn-block" onClick={() => { onToggle(typed); setQuery(''); onTyped?.(); }}>Use "{typed}"</button> : null}</div></div>;
}
