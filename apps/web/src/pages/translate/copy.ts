import { layerForScript, layerTexts, withLayerTexts } from '@openheygen/studio-core';
import type { Project, VoiceChoice } from '@openheygen/contracts';

/** texts is keyed by scene id. Takes and recordings are dropped because they speak the original language. */
export function translatedCopy(
  project: Project,
  language: string,
  texts: Record<string, string>,
  voice: VoiceChoice | null,
  speed?: number,
): Project {
  const now = Date.now();
  const copy: Project = {
    ...structuredClone(project),
    id: crypto.randomUUID(),
    title: `${project.title} (${language})`,
    createdAt: now,
    updatedAt: now,
    scenes: project.scenes.map((s) => ({
      ...structuredClone(s),
      elements: s.elements.map((e) => layerForScript(structuredClone(e), s.script, texts[s.id] ?? s.script)),
      language,
      script: texts[s.id] ?? s.script,
      voice:
        voice || s.voice
          ? {
              ...(voice ?? s.voice!),
              volume: s.voice?.volume ?? voice!.volume,
              speed: speed ?? s.voice?.speed ?? voice!.speed,
            }
          : null,
      audioAssetId: null,
      captionTiming: null,
      take: null,
    })),
  };
  // A copy owns its scene, layer and note IDs. Rewire branches and discussion threads together.
  const scenes = new Map(copy.scenes.map(s => [s.id, crypto.randomUUID()]));
  const notes = new Map(copy.notes?.map(n => [n.id, crypto.randomUUID()]));
  for (const scene of copy.scenes) {
    scene.id = scenes.get(scene.id)!;
    for (const layer of scene.elements) layer.id = crypto.randomUUID();
    for (const action of scene.interactions ?? []) action.target = scenes.get(action.target) ?? action.target;
  }
  for (const note of copy.notes ?? []) {
    note.id = notes.get(note.id)!;
    note.sceneId = scenes.get(note.sceneId) ?? note.sceneId;
    if (note.replyTo) note.replyTo = notes.get(note.replyTo) ?? note.replyTo;
  }
  return copy;
}

export interface TranslationLine {
  scene: number;
  layer?: number;
  /** Which text of the layer, in the order of layerTexts. A chart has several. */
  part?: number;
  name: string;
  text: string;
}

/** Scene and layer order are fixed for the review. Provider input and reviewed output use this same order. */
export function translationLines(project: Project, includeLayers: boolean, excluded: string[] = []): TranslationLine[] {
  const lines: TranslationLine[] = [];
  project.scenes.forEach((scene, index) => {
    if (scene.script.trim()) lines.push({ scene: index, name: 'Script', text: scene.script });
    if (includeLayers)
      scene.elements.forEach((el, layer) => {
        if (excluded.includes(el.id)) return;
        layerTexts(el).forEach((text, part) => {
          // Names such as 2024 or Q1 on a chart need no translation when they have no word in them.
          if (!text.trim() || (el.type === 'chart' && !/\p{L}{2}|[^\p{ASCII}\P{L}]/u.test(text))) return;
          lines.push({ scene: index, layer, part, name: el.name || 'Text', text });
        });
      });
  });
  return lines;
}

export function reviewedCopy(
  project: Project,
  language: string,
  lines: TranslationLine[],
  values: string[],
  voice: VoiceChoice | null,
  speed?: number,
): Project {
  if (lines.length !== values.length || !lines.length || values.some((s) => !s.trim()))
    throw new Error('Finish every translation before creating a copy.');
  const scripts = Object.fromEntries(
    lines.flatMap(({ scene, layer }, i) =>
      layer === undefined ? [[project.scenes[scene]!.id, values[i]!.trim()]] : [],
    ),
  );
  const copy = translatedCopy(project, language, scripts, voice, speed);
  lines.forEach(({ scene, layer, part = 0 }, i) => {
    const elements = copy.scenes[scene]?.elements;
    const el = layer === undefined ? undefined : elements?.[layer];
    if (elements && el) elements[layer!] = withLayerTexts(el, layerTexts(el).with(part, values[i]!.trim()));
  });
  return copy;
}
