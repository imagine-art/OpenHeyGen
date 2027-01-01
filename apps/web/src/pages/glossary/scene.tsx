import type { Scene } from '@openheygen/contracts';
import { speechLanguage } from '@openheygen/studio-core';
import { LANGUAGES } from '../common/languages.ts';
import { pronunciations } from './apply.ts';
import { locale } from './locale.ts';
import { languagesOf, termStore } from './terms.ts';

/** The Brand panel follows the same text, language and voice as Studio generation. */
export function SceneGlossary({scene,change}:{scene:Scene;change:(language?:string)=>void}) {
  const terms=termStore.use();
  const chosen=speechLanguage(scene);
  const languages=new Set([...(chosen ? [chosen] : []),...languagesOf(terms),...LANGUAGES,'en-US','en-GB','fr-CA','es-MX']);
  const provider=scene.voice?.providerId;
  const language=locale(chosen);
  const matches=new Map<string,string>();
  if (!scene.audioAssetId) pronunciations(terms,chosen,provider,(original,rule)=>{
    const reading=provider==='browser-voice' && rule.recording ? 'Your recording' :
      provider==='browser-voice' && rule.ipa ? rule.ipa : rule.text;
    matches.set(original,reading);
  })(scene.script);
  return <section className="ed-part">
    <h3>Brand Glossary</h3>
    {scene.audioAssetId ? <p className="small muted">This scene uses a recording. Pronunciations apply to generated speech.</p> : <>
      <label className="field">
        <span>Language for this scene</span>
        <select className="input" value={scene.language ?? ''} onChange={e=>change(e.target.value || undefined)}>
          <option value="">{scene.voice?.language ? `Voice language · ${scene.voice.language}` : provider==='browser-voice' ? 'Voice default · en-US' : 'Default rules'}</option>
          {[...languages].map(language=><option key={language}>{language}</option>)}
        </select>
      </label>
      {language && provider==='browser-voice' && !/^en(?:-|$)/.test(language) &&
        <p className="small muted">The local voice speaks English. <a href="#/settings?stage=voice">Choose another voice source</a> to narrate in {scene.language}.</p>}
      {matches.size ? <>
        <p className="small muted">The voice uses these pronunciations. Captions show your script.</p>
        {[...matches].map(([term,reading])=><p key={term} style={{overflowWrap:'anywhere'}}>
          <em style={{color:'var(--accent)'}}>{term}</em> → <span dir="auto">{reading}</span>
        </p>)}
      </> : <p className="small muted">No pronunciation rules match this scene.</p>}
    </>}
    <a className="btn btn-block" href="#/glossary/terms">Manage terms</a>
  </section>;
}
