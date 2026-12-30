export const LANGUAGES = ['Arabic', 'Bengali', 'Chinese (Simplified)', 'Chinese (Traditional)', 'Dutch', 'English', 'French', 'German', 'Hindi', 'Indonesian', 'Italian', 'Japanese', 'Korean', 'Persian', 'Polish', 'Portuguese (Brazil)', 'Russian', 'Spanish', 'Swahili', 'Thai', 'Turkish', 'Ukrainian', 'Urdu', 'Vietnamese'];

const english = new Intl.DisplayNames(['en'], { type: 'language' });
/** What to call this language when asking a speech model that knows these codes. Undefined for one it does not know, since people can type any language. */
export const speechLanguage = (name: string, codes: string[]): string | undefined =>
  LANGUAGES.includes(name) ? name.split(' (')[0]!.toLowerCase() : codes.find((code) => english.of(code)?.toLowerCase() === name.toLowerCase());
