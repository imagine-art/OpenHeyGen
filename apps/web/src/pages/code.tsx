/** How other programs make videos with the local runner. */
import { Button, Notice, Segmented } from '@openheygen/ui-theme';
import { Check, Copy } from 'lucide-react';
import { useState } from 'react';
import { useApp } from '../services.tsx';
import { exampleFor } from './code/examples.ts';
import './code/code.css';
import { Page } from './common/ui.tsx';

/** The runner serves this page itself when it is opened from there. A hosted copy cannot know the port. */
const address = () => (['127.0.0.1', 'localhost'].includes(location.hostname) && location.port !== '5183' ? location.origin : 'http://127.0.0.1:7717');

export default function Code() {
  const { toast } = useApp(); const [language, setLanguage] = useState<'curl' | 'node'>('curl'); const [copied, setCopied] = useState(false);
  const code = exampleFor(language, address());
  const copy = () => navigator.clipboard.writeText(code).then(() => setCopied(true), () => toast('Your browser did not allow copying. Select the text and copy it yourself.'));
  return <Page title="Make videos from code" intro="Send a project file to the local runner from your own program, and collect the finished video.">
    <ol className="cd-steps">
      <li><b>Start the runner</b><span>Run <code>npm run local</code>. It needs Chrome or Edge on the same computer. This page uses the address <code>{address()}</code>. Yours is printed when the runner starts.</span></li>
      <li><b>Find the access token</b><span>The runner prints it, and keeps it in <code>~/.openheygen/runner-token</code>. Anyone who has it can use your runner, so keep it out of code you share.</span></li>
      <li><b>Save a project as a file</b><span>In <a href="#/projects">My projects</a>, choose Export in the menu of a project. Generate every scene first.</span></li>
      <li><b>Send it</b><span>You can change titles, colours, pictures and music in the file. A new script, voice or avatar has to be generated in the studio.</span></li>
    </ol>
    <Notice tone="warn">A project file does not say whether you may use the faces and voices in it, so each request has to. Use <code>consent=self</code> if they are all yours, <code>permission</code> if everyone agreed, and <code>synthetic</code> if none is a real person.</Notice>
    <section className="cd-example" aria-label="Example">
      <div className="cd-bar"><Segmented label="Language" value={language} onChange={(v) => { setLanguage(v); setCopied(false); }} options={[{ value: 'curl', label: 'curl' }, { value: 'node', label: 'Node.js' }]} />
        <Button onClick={() => void copy()}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copied' : 'Copy'}</Button></div>
      <pre tabIndex={0} aria-label="Example code"><code>{code}</code></pre>
    </section>
    <p className="small muted">A video takes about as long to make as it lasts, and they are made one at a time. The runner keeps a finished one for an hour.</p>
  </Page>;
}
