# AI Studio

[Open AI Studio](https://imagine-art.github.io/OpenHeyGen/#/platform/ai-studio) · [All tools](README.md)

Build a video scene by scene. Choose **Start blank** or edit the sample script and select **Open in Studio**. For an existing draft, open [Projects](projects.md).

## Make a two-scene introduction

1. Rename the video and choose its shape. In **Script**, enter a line such as “Welcome to the workshop.”
2. Open **Avatar** and choose a [presenter](avatars.md) with confirmed permission. Select a [voice](voices.md) or use **Upload audio** or **Record narration** for that scene. Check **Motion Engine** to see how the portrait will move. While you record, the scene's script scrolls on a teleprompter with its own speed, text size and countdown.
3. Choose **Add scene**. Give the second scene a new line, such as “First, open the exercise file.” Check its avatar and voice. **Use in All Scenes** can apply the current presenter, voice, layout or background across the project.
4. Add a title in [Elements](elements.md) or an image in [Media](media.md). Use [Layers](layers.md) to time the title and [Captions](captions.md) to style subtitles. Use **Undo** or **Redo** to compare changes.
5. Wait for **Saved** before closing. You can reopen the project in this browser. For a portable copy, choose **Project menu → Share project file → Download project file**.

## Generate and export

1. Choose **Generate**, fix missing inputs and review the selected sources, data sent, resolution and estimated costs. [Connect a source](../local-models.md) if one is missing.
2. Generate the requested scenes. After changing narration, a voice or an avatar, regenerate affected scenes so the video uses the latest takes.
3. Under **Ready to export**, choose an available format and **Export video**. Formats depend on the browser. Keep the tab visible during export; WebM can be encoded frame by frame where supported, while other formats record in real time.
4. Select **Download**. If there is space, the browser also saves a copy in **Projects → Exported Videos**.
5. To deliver the soundtrack separately, choose **Export soundtrack (WAV)**. It mixes narration, audio from video layers and background music on the same project timeline, including the project's voice levels and music ducking, without encoding the pictures.

## Save a cover image

1. Open **Project menu → Choose cover image**. Pick a scene and drag **Time in scene** to find the pose and title you want. The arrow keys move by 0.01 seconds, or by one second with Shift.
2. Clear **Show captions on cover** for a clean picture. This does not change the video.
3. Choose **Download PNG**. The picture has the full frame size of the project and keeps its “AI-generated” label if that is on. Nothing is generated or uploaded.

A scene without a generated video uses its still layout. If a scene changed after it was generated, generate it again first.

For a player with choices, follow [Interactivity](interactivity.md). A regular video file plays straight through.
