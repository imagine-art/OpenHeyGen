# Chapters

[AI Studio](ai-studio.md) · [All tools](README.md)

Chapters let a viewer jump to a part of a published video. Studio makes the list from your scenes, so you do not have to note the times by hand.

1. In Studio, open **Project menu → Chapters**. Each row shows where a chapter starts and its name.
2. Check the names. A chapter takes the largest title on screen in its scene. Without a title it takes the first sentence of the script. Type over a name to change it.
3. Choose **Copy list** and paste the lines into the description of your video. They look like this:

   ```text
   0:00 Welcome to the orchard tour
   0:18 How the harvest works
   0:36 Picking the apples
   ```

4. For a web player that reads chapter tracks, choose **Download WebVTT chapters** and add the file to the player as a `chapters` track.

## How scenes become chapters

- Each chapter starts where a scene starts. The first one always starts at `0:00`.
- A scene shorter than 10 seconds stays in the chapter before it. Short scenes at the start are joined until the first chapter is long enough. YouTube and other video pages ignore a list that has a shorter chapter.
- Those pages also need at least three chapters. Studio tells you when a video has fewer.
- Times are whole seconds, with hours added for a video that runs past one hour.

## Before you publish

- Generate the video first. A scene without a finished voice uses an estimated length, and Studio says so in the dialog.
- Open the dialog again after you add, remove or reorder scenes, or change a script. The times follow the project as it is now.
- Names you type in the dialog go into the copied list and the file. They are not saved with the project, so finish them before you close the dialog.
- A description cannot hold `<` or `>`, so the copied list leaves them out. The WebVTT file keeps them.
