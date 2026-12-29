# Captions

[AI Studio](ai-studio.md) · [All tools](README.md)

Studio uses the scene scripts for captions. To transcribe an existing video or import subtitles, use [AI Captions](ai-captions.md).

1. Check the script against the narration. Open **Captions** and turn on **Show captions** to display words across all scenes.
2. Choose a style such as **Marker** or **Plain**. Adjust **Height on screen**, **Caption size** and **Safe margin**. Check a long line to make sure it clears the frame edges and any name card.
3. Play the scene and compare the highlighted words with the voice. If Studio reports estimated word times, check the timing again after generating the scene.
4. Leave **Burn into video** on for captions that are always visible in the exported picture. Turn it off if you want a clean video with a separate subtitle file.

## Time captions to a recording

1. Add a recording to a scene and type what it says in the script. Open **Captions → Recording timing**.
2. Pick a caption and choose **Listen** to hear just that part. Drag either edge on the waveform, use the sliders with the arrow keys, or enter seconds. **Snap start** and **Snap end** move an edge to a nearby pause.
3. Word highlights are estimated inside each caption you timed. Layers tied to words follow the same times.

These times are saved with the project and its backup. They change the preview, the export and the subtitle files without generating the scene again. If an edit changes the number of captions, estimates are used until you adjust one again. A new recording clears them. **Reset timing** goes back to estimates.

## Download subtitles

For a separate file, open **Project menu** and choose **Export captions (SRT)** or **Export WebVTT (.vtt)**. Both work even when **Show captions** is off.

## Review readability

Open **Captions → Review caption readability** before delivering separate SRT or WebVTT files. The review uses the same cue text and scene clock as those downloads, even if captions are hidden. It flags missing text on scenes with narration, invalid timing, cues shorter than one second, cues over 74 visible characters and reading speeds above 20 characters per second. These are general editorial conventions across languages, not a compliance verdict. Filter findings and select a result to seek to that point in the preview. Estimated times can change after generation. Nothing is edited or sent to a provider.
