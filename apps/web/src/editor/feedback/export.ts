import type { Thread } from './model.ts';

const safeCell = (value: string | number) => {
  let text = String(value);
  if (typeof value === 'string' && /^[\s\uFEFF]*[=+@-]/u.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
};

/** Export only the explicitly selected, visible threads. Text remains plain CSV. */
export function feedbackCsv(threads: Thread[]): string {
  const header = ['Scene','Kind','Status','Thread','Author','Message','Created (UTC)'];
  const rows: (string | number)[][] = [header];
  threads.forEach((thread,index) => {
    for (const note of [thread.root,...thread.replies]) {
      const stamp = new Date(note.createdAt);
      rows.push([thread.sceneNumber, note === thread.root ? thread.kind : 'reply',
        thread.root.done ? 'Resolved' : 'Open', index+1, note.author ?? '', note.text,
        Number.isFinite(stamp.getTime()) ? stamp.toISOString() : '']);
    }
  });
  return rows.map(row=>row.map(safeCell).join(',')).join('\r\n')+'\r\n';
}
