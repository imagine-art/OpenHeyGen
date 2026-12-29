# Studio, avatars and voice tools

See the [creator workflow guide](creator-workflows.md) for illustrated presenters, appearance editing, branching quizzes, dubbing and the Colab file handoff.

## Working in Studio

- **Layer timing** lets you set percentages manually or attach the start and end of a layer to specific script words. Timestamps from a compatible take are used when available. Estimates and deleted words are flagged. Review the [word timing example](creator-workflows.md#time-a-layer-to-a-spoken-word).
- **Screen Recorder** records the chosen display, window or tab in a compatible secure browser. It can also import a playable video. The canvas uses a poster while editing. Playback and export use a muted video layer over the scene narration. Adjust its position, size, start and end like a picture. Scene duration comes from the narration, so longer clips are trimmed and short ones hold their final frame. Export requires generated scenes.
- **Motion Designer** supports fade, rise, slide, grow, pop, float and zoom. Include “out” for exits and a duration such as “0.4s”. **Voice controls** maps calm, excited, quiet and related keywords to speed and volume within the selected adapter’s limits. Both tools use local keyword rules. Voice delivery still depends on the selected model.
- **Comments** provides per-scene threads, replies and resolution. Exchange project files to pass comments between reviewers. Display names are unverified and there is no live account synchronization. A rendered video omits the threads.
- **Interactivity** stores scene choices by destination ID and supports HTTPS links, quizzes and immediate feedback. Check the branches with **Test interactions**. Generate each scene, then download the interactive HTML and open it in a browser. The standalone player embeds the rendered video and pauses at scene choices. The regular video export contains no buttons. The HTML contains an encoded copy of the entire video, which can require substantial memory.
- **AI Edit** and generated portrait variations require a local ComfyUI checkpoint selected in AI Sources. Changing the denoising strength affects how closely the result follows the reference. Review all generated faces before saving. The image adapter has no identity lock.
- **Match voice levels** in the Music panel evens out loud and quiet voices between scenes, in the preview and the exported video. It measures the speech in each recording, leaves silence out, and changes a scene’s volume by no more than half or double. Your recordings are not changed.

## Avatars and voices

**Use a video frame** decodes a local video, extracts a still and displays the existing face consent form. The source video stays local. This workflow does not train a model on the person’s movements or learn their voice. **Add a look** saves a version under the same presenter after you verify the face and permission. **Edit appearance** adjusts the original color and crop locally. Both actions preserve previous scene assignments. Upload another picture of the same subject or generate a variation locally.

The optional `VoiceStage.lab` capability is version 1 in `packages/contracts/src/provider.ts`. The ElevenLabs adapter uses [voice design](https://elevenlabs.io/docs/api-reference/text-to-voice/design), [saving a selected preview](https://elevenlabs.io/docs/api-reference/text-to-voice/create), [instant voice creation](https://elevenlabs.io/docs/api-reference/voices/ivc/create) and [voice conversion](https://elevenlabs.io/docs/api-reference/speech-to-speech/convert). Select the source in AI Sources with the required permissions. Only upload recordings of your own voice, up to 25 MB. The provider may require additional verification. Cloned and saved designed voices live in that provider account. Conversion produces a downloadable MP3. The client requires explicit consent and a separate provider confirmation before submission.

## Paid media operations

Pair the local runner and configure its provider key. The browser asks before sending selected media to a hosted service. Cancellation can still incur charges. Keep the result before closing the page.

- **Motion shot**, **Video Generator** and **Remove background** submit an image animation, text-to-video or still-image cutout. Motion shots are silent visual layers with separate narration. They do not automatically match mouth movements to speech.
- **Video Remix → Recast** uses [Kling O1 video editing](https://fal.ai/models/fal-ai/kling-video/o1/video-to-video/edit/api). Describe each target and supply one to three authorized reference portraits. Confirm permission separately for each reference and for all faces and voices in the clip. Use a 3–10 second MP4 or MOV, 720–2160 pixels per side at 24–60 fps. Reference prompts guide the replacement and results may vary.
- **Translate → Lip sync** uses [Sync Lipsync v2](https://fal.ai/models/fal-ai/sync-lipsync/v2/api). Select the original clip and a translated recording or dubbed video. The browser extracts WAV audio from a dubbed clip. This is a separate postprocessing action after translation. Use one visible speaker. Both face-edit tools have an 11 MiB combined file limit for the paired runner's JSON request.

The shared media runner uses the [fal JavaScript client](https://github.com/fal-ai/fal-js) behind the versioned media adapter. Model names and provider keys stay in the runner.
