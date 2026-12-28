# Feature coverage

Features that people expect from a commercial avatar studio, and where OpenHeyGen stands. The release numbers are explained in [ARCHITECTURE.md](../../ARCHITECTURE.md#11-releases).

| Feature | Status | Notes |
|---|---|---|
| Talking video from a photo and a script | works | Needs a voice and an animation source. Not tried with a real account |
| Video from a photo and a recording, with no AI | works | Free. The photo stays still |
| Scenes, canvas, text, shapes, pictures, layers | works | |
| Undo, autosave, two-tab protection | works | |
| Captions in the video and as an SRT file | works | Timing is exact with ElevenLabs and estimated otherwise |
| Background music | works | |
| Videos made from code | works | Through the local runner, from a project file with every scene generated |
| Templates and brand systems | works | Colours and a logo. Fonts and motion are not built |
| Folders and trash | works | |
| Glossary of names and product words | in progress | You can write, import and export terms. Voices and translations do not use them yet |
| Batch mode | in progress | Saves every script and avatar as projects. You still generate each one yourself |
| Landscape, portrait and square | works | |
| Script writing with AI | works | One result to accept or discard, with a target length. No chat |
| Video agent: brief to storyboard to studio | works | Writes with a script source, or divides your own text without one. It does not pick pictures |
| Translated copy of a project | works | New scripts, then you generate it again |
| Export as MP4 or WebM, 720p | works | In real time. The format depends on the browser |
| Phone layout, dark mode | works | |
| Local voices and models | in progress | The plugin system works. No face model has been tested |
| 1080p and faster export | plan | v1.2 |
| Several looks for one person | plan | v2a |
| Translate a finished video, keeping the voice | plan | v2b, needs voice cloning for the last part |
| Lip-sync on a finished video | plan | v2c |
| Accounts, teams, comments, share links | plan | v2d |
| Voice cloning | plan | Later, with spoken consent |
| Full-body and gesture avatars | plan | Later |
| Live avatar | plan | Later, runner only |
| Public API and webhooks | plan | Later |
| Video from a presentation or PDF | plan | The page shows the design. Not scheduled |
| Chat with the agent about the plan, and pictures chosen by it | plan | Marked in the agent page. Not scheduled |
| Background removal and upscaling | plan | Later, in the runner or through a source |
| Bundled synthetic starter avatars | plan | Later, with documented licences, to test without a photo of your own |
| Library of real actors or voices of unknown origin | not planned | Too much risk for the people in it |

Buttons and pages that show a feature before it works are listed in [what is left to build](../todo.md).

## When a release is finished

The short version is in [ARCHITECTURE.md](../../ARCHITECTURE.md#11-releases). These are the full tests.

- **Before v1:** one real, cheap job succeeds from a hosted page with ImagineArt and with fal, including upload, waiting, download and export.
- **v1:** someone uses their own key or the runner to make a video with several scenes and a confirmed avatar or recording. They reload in the middle and are asked before anything is sent twice. They change one word in scene 2 and pay only for scene 2. The export carries the AI label.
- **v2a:** a video with two scenes is made on one computer with a 16 GB NVIDIA card and no internet. Someone from outside adds a lip-sync model without changing other modules.
- **v2b:** a video with speakers is split into voice and music, written down, corrected by a person, spoken again with consent, mixed and exported with the label.
- **v2d:** two workspaces send jobs at the same time and get signed webhooks. Automated attempts to read each other's data fail in the program and in the database. Withdrawing a person's consent cancels waiting jobs and removes what was made from them.

Interface languages other than English are not available yet.
