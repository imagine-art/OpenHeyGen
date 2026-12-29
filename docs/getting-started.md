# Make your first presenter video

Open [Talking Avatar](https://imagine-art.github.io/OpenHeyGen/#/tool/talking-avatar) in your browser, or choose **Tools → Talking Avatar** in the studio. For this first clip, all you need is your voice or a recording you have permission to use.

![Talking Avatar with the presenter picker and voice recording controls](screens/preview/tool-talking-avatar-1440.jpg)

## Record and export a clip

1. Pick an illustrated presenter. Drag **Preview expressions** to see the mouth positions.
2. Choose **Record voiceover → Start recording** and allow microphone access. Try “Welcome to the garden. Today we're planting tomatoes.” Select **Stop → Use recording**. You can also choose **Upload audio** for a recording up to 50 MB and ten minutes.
3. Under **Whose voice is this?**, choose the answer that applies and tick the confirmation. Only use someone else's voice if they have agreed to this use.
4. Add an **On-screen title**, choose a **Format** and play the recording. Compare **Gentle** and **Lively** under **Voice animation**. The mouth follows the volume of the recording.
5. Choose **Export WebM** or **Export MP4**. When the result appears, play it back and select **Download**. If your browser cannot encode MP4, try WebM.

## Keep editing in Studio

Choose **Edit in Studio** on the Talking Avatar page to save the presenter and recording in an editable project. Camera moves and the waveform apply only to direct exports.

1. Keep **Still photo** as the motion engine. Under **Avatar → Voice animation**, choose **Gentle** or **Lively** to animate the illustration. Moving the face in a real photo requires a [local plugin](local-models.md#connect-a-voice-or-talking-photo-model) or a [provider](provider-keys.md).
2. Select **Generate**. Review the scene, source and estimated cost, then choose **Generate 1 scene** if needed. Select **Fix** beside any missing input.
3. Preview the scene and adjust titles or captions. If you change the narration, generate the updated scene before exporting.
4. Open **Generate**, choose an available format and select **Export video**. Studio includes an **AI-generated** label by default. Keep the tab visible while Studio exports the video. WebM can be encoded frame by frame where the browser supports it; other formats record in real time. Select **Download** when it finishes.

**Generate** may show a **Pacing check** with scenes where speech is very fast or slow, or captions change too quickly to read. It needs real word timing, so it says nothing about estimated timing or languages written without spaces between words. It is advice and never stops an export.

## Save an editable copy

Studio saves changes in this browser. Before switching computers, moving from the website to the desktop launcher or clearing site data, download a backup.

- In **Projects**, open the project's menu and choose **Export**. In Studio, use **Project menu → Share project file → Download project file**.
- Keep the JSON file private. It can contain scripts, notes, photos and recordings. Store the finished MP4 or WebM separately.
- At the destination, choose **Projects → Import** and open the JSON file. You get an independent copy. Confirm permission for imported photos and voice recordings again.

## Try a different starting point

- **Start with words.** In [Text to Video](https://imagine-art.github.io/OpenHeyGen/#/tool/text-to-video), paste a script with a blank line between scenes. Pick a caption style and open the scenes in [AI Studio](tools/ai-studio.md).
- **Start without a microphone.** Open [Workflows](https://imagine-art.github.io/OpenHeyGen/#/workflows), choose **Narrated postcard** and select **Run workflow**. The first English voice download is about 97 MB. The browser combines the speech, card and illustrated presenter into a video.
- **Start with a ready project.** Pick an [example](../examples/README.md) and follow its import steps.

[All tool guides](tools/README.md) · [Troubleshooting](troubleshooting.md) · [Manual](README.md)
