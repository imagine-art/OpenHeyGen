import { Button } from '@openheygen/ui-theme';
import { voiceSpeedRange } from '@openheygen/studio-core';
import { useState } from 'react';
import { useApp } from '../../services.tsx';
import { useEditor } from '../context.tsx';
import { VoiceSample, VoiceSliders } from '../voice.tsx';
import { motionDirection, voiceDirection } from '../directions.ts';

function Direction({
  examples,
  words,
  setWords,
}: {
  examples: string[];
  words: string;
  setWords: (s: string) => void;
}) {
  return (
    <>
      <label className="field">
        Direction
        <textarea
          className="input"
          value={words}
          maxLength={250}
          placeholder={examples[0]}
          onChange={(e) => setWords(e.target.value)}
        />
      </label>
      <div className="ed-row">
        {examples.map((s) => (
          <Button key={s} onClick={() => setWords(s)}>
            {s}
          </Button>
        ))}
      </div>
    </>
  );
}
export function VoiceDirector() {
  const { state, scene, voiceFor, openTool, tool } = useEditor();
  const [words, setWords] = useState('');
  const { toast } = useApp();
  const voice = scene.voice,
    source = voiceFor(scene);
  const range = voiceSpeedRange(source);
  const fixed = range.min === range.max;
  const patch = voiceDirection(words, range);
  if (!voice || scene.audioAssetId)
    return (
      <div className="ed-stack">
        <p className="small">Choose a generated voice to adjust how this scene sounds.</p>
        <Button onClick={() => openTool('avatar')}>Voice settings</Button>
      </div>
    );
  return (
    <div className="ed-stack">
      <h3>
        {voice.name}{' '}
        {/* AI Tools stays mounted when left. Removing the sample stops its request and its sound. */}
        {tool === 'ai' ? <VoiceSample scene={scene} voice={voice} source={source} /> : null}
      </h3>
      <p className="small muted">
        {fixed ? 'Use a keyword to set volume. This model speaks at one speed.' : 'Use a keyword to set speed and volume, or adjust the controls below.'}
      </p>
      <Direction
        examples={fixed ? ['Quiet', 'Loud', 'Neutral'] : ['Calmer', 'Excited', 'Fast and quiet', 'Gentle', 'Neutral']}
        words={words}
        setWords={setWords}
      />
      {patch ? (
        <p className="small">
          {patch.speed}× speed · {Math.round(patch.volume * 100)}% volume
        </p>
      ) : (
        words && <p className="small">{fixed ? 'Try quiet or loud.' : 'Try calm, brisk, soft or loud.'}</p>
      )}
      <Button
        variant="primary"
        disabled={!patch}
        onClick={() => {
          state.updateScene(scene.id, { voice: { ...voice, ...patch } });
          toast('Voice direction applied');
        }}
      >
        Apply to voice
      </Button>
      <VoiceSliders scene={scene} voice={voice} />
    </div>
  );
}
export function MotionDesigner() {
  const { state, scene, element, openTool } = useEditor();
  const { toast } = useApp();
  const [words, setWords] = useState('');
  const motion = motionDirection(words);
  return (
    <div className="ed-stack">
      <label className="field">
        Layer
        <select
          className="input"
          value={element?.id ?? ''}
          onChange={(e) => state.select(scene.id, e.target.value || null)}
        >
          {scene.avatarId ? <option value="">Avatar</option> : <option value="" disabled>Choose a layer</option>}
          {scene.elements.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
      </label>
      {!element && !scene.avatarId && <div className="ed-row">
        <Button onClick={()=>openTool('elements')}>Add text or a shape</Button>
        <Button onClick={()=>openTool('media')}>Add a picture or clip</Button>
        <Button onClick={()=>openTool('avatar','replace')}>Choose a presenter</Button>
      </div>}
      <p className="small muted">
        Combine local motion keywords and a duration in seconds. Play the scene to review it.
      </p>
      <Direction
        examples={['Move right 20% and back', 'Slow rise, fade out', 'Slide in 0.4s', 'Pop in, zoom', 'Fade in, fade out', 'Reset']}
        words={words}
        setWords={setWords}
      />
      {motion ? (
        <p className="small">
          Enter {motion.enter} · Exit {motion.exit}
          {motion.zoom ? ' · Zoom' : ''}
          {motion.keyframes?.length ? ' · '+motion.keyframes.length+' keyframes' : ''}
          {motion.transitionMs ? ' · ' + motion.transitionMs + ' ms' : ''}
        </p>
      ) : (
        words && <p className="small">Try “move up 15%”, fade, slide, rise, grow or zoom.</p>
      )}
      <Button
        variant="primary"
        disabled={!motion || (!element && !scene.avatarId)}
        onClick={() => {
          if (!motion) return;
          if (element) state.updateElement(scene.id, element.id, motion);
          else state.updateScene(scene.id, { layout: { ...scene.layout, ...motion } });
          toast('Motion applied');
        }}
      >
        Apply motion
      </Button>
      <Button onClick={()=>openTool('ai','keyframes')}>Edit keyframes</Button>
    </div>
  );
}
