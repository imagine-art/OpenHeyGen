import { unzipSync, strFromU8 } from 'fflate';
import { cleanPicture } from '../common/photo.ts';

export interface Slide {
  text: string;
  script: string;
  /** A recording follows its slide through reordering and review snapshots. */
  audioAssetId?: string;
  picture?: Blob;
  page?: boolean;
  seconds?: number;
  pictureLeft?: boolean;
  layout?: 'left' | 'center' | 'right';
  omissions?: string[];
  /** PowerPoint leaves this slide out of a show. */
  hidden?: boolean;
  theme?: { colors: string[]; fonts: string[] };
}
export const maximum = 80;
const count = (n: number) => {
  if (!n || n > maximum) throw Error('Choose a presentation with 1 to 80 pages.');
};
const xml = (buf: Uint8Array) => {
  const doc = new DOMParser().parseFromString(strFromU8(buf), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw Error('Cannot read the slide markup. Export the deck as PDF and try again.');
  return doc;
};
const tags = (e: Document | Element, name: string) => Array.from(e.getElementsByTagNameNS('*', name));
const within = (e: Element, name: string) => {
  for (let up = e.parentElement; up; up = up.parentElement) if (up.localName === name) return up;
  return null;
};
/** The lines of one paragraph as they are read. A line break starts a new line and a tab keeps two words apart. */
function lines(paragraph: Element): string[] {
  let text = '';
  const walk = (node: Element) => {
    for (const child of Array.from(node.children)) {
      const name = child.localName;
      // A text box holds paragraphs of its own, and Word saves it a second time for older versions. The settings list tab stops, not typed tabs.
      if (name === 'p' || name === 'Fallback' || name === 'pPr') continue;
      if (name === 't') text += child.textContent;
      else if (name === 'br' || name === 'cr') text += '\n';
      else if (name === 'tab') text += ' ';
      else walk(child);
    }
  };
  walk(paragraph);
  return text.split('\n').map((line) => line.trim());
}
const paragraphs = (doc: Document) =>
  tags(doc, 'p')
    .filter((p) => {
      if (within(p, 'Fallback')) return false;
      const ph = within(p, 'sp')?.getElementsByTagNameNS('*', 'ph')[0];
      return !['sldNum', 'dt', 'hdr', 'ftr'].includes(ph?.getAttribute('type') ?? '');
    })
    .flatMap(lines)
    .filter(Boolean)
    .join('\n');
const relId = (e: Element, key: string) => e.getAttribute('r:' + key) ?? '';

/** Resolve references only within the archive. Never fetch external targets. */
export async function readPptx(data: Uint8Array, signal: AbortSignal, progress?: (label: string) => void): Promise<Slide[]> {
  let size = 0;
  const entries = unzipSync(data, {
    filter: (f) => {
      if (
        !/^ppt\/(presentation\.xml|_rels\/presentation\.xml\.rels|slides\/|notesSlides\/|theme\/theme1\.xml|media\/.*\.(jpg|png|jpeg|webp)$)/i.test(
          f.name,
        )
      )
        return false;
      size += f.originalSize;
      if (size > 128 * 1024 ** 2) throw Error('This deck is too large. Split it into smaller presentations.');
      return true;
    },
  });
  const relations = (part: string) => {
    const buf = entries[part.replace(/([^/]+)$/, '_rels/$1.rels')];
    const map = new Map<string, string>();
    if (buf)
      for (const link of tags(xml(buf), 'Relationship')) {
        if (link.getAttribute('TargetMode') === 'External') continue;
        const url = new URL(link.getAttribute('Target') ?? '', 'https://archive.invalid/' + part);
        if (url.origin === 'https://archive.invalid') map.set(link.getAttribute('Id') ?? '', url.pathname.slice(1));
      }
    return map;
  };
  const deck = 'ppt/presentation.xml',
    rels = relations(deck);
  if (!entries[deck]) throw Error('Missing presentation. Choose a PPTX file.');
  const order = tags(xml(entries[deck]), 'sldId').map((e) => rels.get(relId(e, 'id')));
  count(order.length);
  const slides: Slide[] = [];
  const colors = new Set<string>(), fonts = new Set<string>();
  const infer = (doc: Document | Element) => {
    for (const tag of tags(doc,'srgbClr').concat(tags(doc,'sysClr'))) {
      const color = tag.getAttribute('lastClr') ?? tag.getAttribute('val') ?? '';
      if (/^[a-f0-9]{6}$/i.test(color) && colors.size < 8) colors.add('#'+color.toLowerCase());
    }
    for (const tag of tags(doc,'latin')) {
      const face = tag.getAttribute('typeface')?.trim();
      if (face && !face.startsWith('+') && face.length <= 80 && fonts.size < 10) fonts.add(face);
    }
  };
  if (entries['ppt/theme/theme1.xml']) {
    const theme = xml(entries['ppt/theme/theme1.xml']);
    for (const role of ['lt1','dk1','accent1','lt2','dk2','accent2','accent3','accent4','fontScheme']) {
      const node = tags(theme,role)[0];
      if (node) infer(node);
    }
  }
  const pictures = new Map<string,Blob>();
  for (const [index, path] of order.entries()) {
    signal.throwIfAborted();
    progress?.(`Reading slide ${index + 1} of ${order.length}`);
    if (index % 4 === 0) await new Promise(resolve => setTimeout(resolve, 0));
    signal.throwIfAborted();
    if (!path || !entries[path]) throw Error(`Cannot read slide ${index + 1}. Export the presentation to PDF and try again.`);
    const doc = xml(entries[path]),
      links = relations(path);
    infer(doc);
    const text = paragraphs(doc);
    const notes = [...links.values()].find((p) => p.startsWith('ppt/notesSlides/'));
    const script = notes && entries[notes] ? paragraphs(xml(entries[notes])) || text : text;
    const blips = tags(doc, 'blip');
    // A slide has room for one picture. The largest is more often the photo than the logo.
    const media = blips
      .map((e) => links.get(relId(e, 'embed')) ?? '')
      .filter((p) => entries[p] && /\.(png|webp|jpe?g)$/i.test(p))
      .sort((a, b) => entries[b]!.length - entries[a]!.length)[0];
    const omissions: string[] = [];
    for (const [tag,label] of Object.entries({chart:'charts',tbl:'table layout',relIds:'diagrams',grpSp:'grouping',timing:'animations',transition:'transitions',videoFile:'videos',audioFile:'audio',oleObj:'embedded files',prstGeom:'shape styling'})) {
      if (tags(doc,tag).length) omissions.push(label);
    }
    let picture = media ? pictures.get(media) : undefined;
    if (media && !picture) try {
      picture = await cleanPicture(
          new Blob([new Uint8Array(entries[media]!)], {
            type: /png$/i.test(media) ? 'image/png' : /webp$/i.test(media) ? 'image/webp' : 'image/jpeg',
          }),
        );
      pictures.set(media,picture);
    } catch { /* Missing or unreadable artwork is shown during review. */ }
    const skipped = blips.length - Number(Boolean(picture));
    if (skipped) omissions.push(skipped+' extra or unsupported picture'+(skipped===1?'':'s'));
    if (!text && !picture) omissions.push('all artwork');
    const hidden = ['0', 'false'].includes(doc.documentElement.getAttribute('show') ?? '');
    slides.push({ text, script, picture, ...(omissions.length ? {omissions} : {}), ...(hidden && {hidden}) });
  }
  if (colors.size || fonts.size) slides[0]!.theme = {colors:[...colors], fonts:[...fonts]};
  return slides;
}

export async function readDeck(file: File, signal: AbortSignal, progress: (label: string) => void, textOnly=false) {
  if (file.size > 50 * 1024 ** 2) throw Error('Use a file under 50 MB.');
  const data = new Uint8Array(await file.arrayBuffer());
  if (/\.pptx$/i.test(file.name)) return readPptx(data, signal, progress);
  if (!/\.pdf$/i.test(file.name)) throw Error('Choose a PDF or PPTX file.');
  const [pdf, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
  pdf.GlobalWorkerOptions.workerSrc = worker.default;
  const job = pdf.getDocument({ data, useWasm: false, maxImageSize: 24_000_000 });
  const slides: Slide[] = [];
  try {
    const doc = await job.promise;
    count(doc.numPages);
    for (let i = 1; i <= doc.numPages; i++) {
      signal.throwIfAborted();
      progress(`Reading page ${i} of ${doc.numPages}`);
      const page = await doc.getPage(i);
      const script = (await page.getTextContent()).items.flatMap(t=>'str' in t ? [t.str] : []).join(' ').trim();
      if (textOnly) {
        slides.push({script,text:''});
        page.cleanup();
        continue;
      }
      const unit = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: 1600 / Math.max(unit.width, unit.height) });
      const canvas = document.createElement('canvas');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const render = page.render({ canvas, viewport });
      const cancel = () => render.cancel();
      signal.addEventListener('abort',cancel,{once:true});
      try { signal.throwIfAborted(); await render.promise; }
      finally { signal.removeEventListener('abort',cancel); }
      const picture = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(Error('Cannot paint this PDF page.'))), 'image/jpeg', 0.93),
      );
      canvas.width = canvas.height = 0;
      slides.push({ picture, script, text: '', page: true });
      page.cleanup();
    }
    return slides;
  } finally {
    await job.destroy();
  }
}

/** Read only the main text part of a Word document. Links and embedded files stay in the archive. */
export async function documentNotes(file: File, signal: AbortSignal, progress:(label:string)=>void) {
  if (file.size > 50 * 1024 ** 2) throw Error('Choose a document under 50 MB.');
  let notes = '';
  if (/\.docx$/i.test(file.name)) {
    let size = 0;
    const parts = unzipSync(new Uint8Array(await file.arrayBuffer()), {filter:entry=>{
      if (entry.name!=='word/document.xml') return false;
      if ((size+=entry.originalSize)>8*1024**2) throw Error('Split this document into smaller files.');
      return true;
    }});
    const main = parts['word/document.xml'];
    if (main) notes = paragraphs(xml(main));
  } else {
    const pages = await readDeck(file,signal,progress,true);
    notes = pages.map(page=>page.script).filter(Boolean).join('\n\n');
  }
  if (!notes.trim()) throw Error('No readable text found. Paste your notes into the text box instead.');
  return notes;
}
