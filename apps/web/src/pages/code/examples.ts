/** The examples on the page. They are kept as plain text because they are programs for elsewhere, not part of this app. */
import curl from './curl.txt?raw';
import node from './node.txt?raw';

const written = 'http://127.0.0.1:7717';
export const EXAMPLES = { curl, node };
export const exampleFor = (language: keyof typeof EXAMPLES, address: string): string => EXAMPLES[language].trimEnd().replaceAll(written, address);
