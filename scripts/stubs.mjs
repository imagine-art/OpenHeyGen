/** Writes docs/todo.md from the stub lists. With --check it only fails when something is out of date or not used. */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseSync, Visitor } from 'rolldown/utils';
import { RUNS, stubAreas } from '../apps/web/src/stubs/index.ts';

const OUT = 'docs/todo.md'; const HERE = 'apps/web/src';
const TITLES = { frame: 'Frame, home and workspace', studio: 'Studio', library: 'Projects and sharing', brand: 'Brand, templates and translation', avatar: 'Avatars and voices', apps: 'Apps' };
const paths = readdirSync(HERE, { recursive: true }).map((f) => f.replaceAll('\\', '/')).filter((f) =>
  /\.tsx?$/.test(f) && !/(^|\/)(stubs|test|vendor)\/|\.(test|spec)\./.test(f));
const files = paths.map((f) => readFileSync(join(HERE, f), 'utf8')).join('\n');
const problems = []; const seen = new Set();
for (const [area, list] of Object.entries(stubAreas)) for (const [id, s] of Object.entries(list)) {
  if (seen.has(id)) problems.push(`${id} is listed twice.`); seen.add(id);
  if (!files.includes(`'${id}'`) && !files.includes(`"${id}"`)) problems.push(`${area}: ${id} is not used on any page. Remove it from the list.`);
  if (!existsSync(s.start)) problems.push(`${area}: ${id} starts in ${s.start}, which does not exist.`);
}
// Enforce the same policy on production screens that never registered a stub.
if (process.argv.includes('--check')) {
  if (seen.size) problems.push('Remove or connect every unfinished control before release.');
  for (const path of paths.filter(f => f.endsWith('.tsx'))) {
    const file = join(HERE, path);
    const src = readFileSync(file, 'utf8');
    const { program, errors } = parseSync(file, src);
    problems.push(...errors.map(e => file + ': ' + e.message));
    const report = (node, reason) => problems.push(file + ':' + src.slice(0, node.start).split('\n').length + ' ' + reason);
    const code = node => src.slice(node.start, node.end);
    let forms = 0;
    new Visitor({
      JSXElement(node) { if (node.openingElement.name.name === 'form') forms++; },
      'JSXElement:exit'(node) { if (node.openingElement.name.name === 'form') forms--; },
      JSXOpeningElement(node) {
        const tag = node.name.name;
        const props = new Map(node.attributes.filter(a => a.type === 'JSXAttribute').map(a => [a.name.name, a.value?.expression ?? a.value]));
        const href = props.get('href')?.value;
        if (typeof href === 'string' && /^(?:#?|javascript:.*)$/i.test(href.trim())) report(node, 'Empty link');
        if (tag === 'progress' && props.get('value')?.type === 'Literal') report(node, 'Fixed progress value');
        for (const [key, value] of props) {
          if (/^on(Click|Select|Submit|Change|Input|PointerDown)$/.test(key) &&
              (!value || value.type === 'Literal' || value.name === 'undefined' ||
              /^(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>\s*(?:\{\s*\}|undefined|null|void 0)$/.test(code(value))))
            report(node, 'Empty ' + key + ' action');
        }
        if (node.attributes.some(a => a.type === 'JSXSpreadAttribute')) return;
        if (!['a','button','Button','IconButton','MenuItem','Item'].includes(tag)) return;
        if (forms && (!props.has('type') || ['reset','submit'].includes(props.get('type')?.value)) && /button/i.test(tag)) return;
        if (!['href','onClick','onKeyDown','onPointerDown','onMouseDown','popoverTarget','form','formAction','commandFor',
          'data-restart' /* bound in interactive/control.js, which exported players share */].some(key => props.has(key)))
          report(node, 'Missing action on ' + tag);
      },
      CallExpression(node) {
        const name = node.callee.name ?? node.callee.property?.name;
        const arg = node.arguments[0];
        if (!arg) return;
        if (/^(setTimeout|setInterval)$/.test(name) && /\bset(?:Progress|Percent|Done|Result|Output|Success)\s*\(/.test(code(arg)))
          report(node, 'Timer sets progress or output');
        if (/^set(?:Progress|Percent|Result|Output)$/.test(name) && /Math\.random\b|^(?:mock|fake|sample|demo)(?:Result|Output|Image|Audio|Video)?\b/i.test(code(arg)))
          report(node, 'Simulated progress or result');
      },
      JSXText(node) {
        if (/\b(?:coming soon|not implemented|under construction|lorem ipsum)\b/i.test(node.value)) report(node, 'Unfinished screen copy');
      },
    }).visit(program);
  }
}
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
const text = `# What is left to build

${seen.size ? 'Each listed control opens a help dialog describing the implementation still needed. See [CONTRIBUTING.md](../CONTRIBUTING.md#finish-a-stub).' : 'The registry currently has no placeholder controls. See the [roadmap](../ROADMAP.md) for planned work, the [tool guides](tools/README.md) for supported features and [troubleshooting](troubleshooting.md#what-still-needs-verification) for known limits.'}

This file is written by \`npm run stubs\`. Change the lists in \`apps/web/src/stubs\` instead.

${Object.entries(stubAreas).filter(([, l]) => Object.keys(l).length).map(([area, list]) => `## ${TITLES[area]}

${Object.entries(list).map(([id, s]) => `### ${s.title}\n\n${s.will}\n\n- Needs: ${s.needs}\n- ${RUNS[s.runs]}\n- Start in [${s.start}](../${s.start}), id \`${id}\``).join('\n\n')}`).join('\n\n')}
`.trimEnd() + '\n';
if (process.argv.includes('--check')) {
  if (!existsSync(OUT) || readFileSync(OUT, 'utf8').replaceAll('\r\n', '\n') !== text) { console.error('The list of unfinished parts is out of date. Run: npm run stubs'); process.exit(1); }
  console.log(`Unfinished parts listed: ${seen.size}`);
} else { writeFileSync(OUT, text); console.log(`Wrote ${OUT} with ${seen.size} parts`); }
