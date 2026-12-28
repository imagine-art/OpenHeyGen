# What is left to build

Every control below is in its final place in the app, but the part that does the work is missing. Pressing it says so.
Pick one, open an issue so nobody does it twice, and read [CONTRIBUTING.md](../CONTRIBUTING.md#finish-a-stub).

This file is written by `npm run stubs`. Change the lists in `apps/web/src/stubs` instead.

## Frame, home and workspace

### Ask Vee

Vee will be a helper you can ask about the app, or tell to do something in it, such as "make a tall version of my last video".

- Needs: A chat panel that opens from this button, a text model behind the provider contract, and a short list of actions the helper may take in the app.
- Has to run on your own computer
- Start in [apps/web/src/shell/top-actions.tsx](../apps/web/src/shell/top-actions.tsx), id `ask-assistant`

### Make videos from code

Other programs will be able to start a video and collect the finished file.

- Needs: Requests on the local runner that take a project file and return a job, plus a page here with the address, a token and examples.
- Has to run on your own computer
- Start in [apps/runner/src/server.mjs](../apps/runner/src/server.mjs), id `code-access`

### Invite people

You will be able to invite others, so you can work on the same projects.

- Needs: Accounts, shared storage for projects and rights per person. Projects are kept only in this browser today, so this needs a server first.
- Needs a service with accounts
- Start in [apps/web/src/shell/sidebar.tsx](../apps/web/src/shell/sidebar.tsx), id `invite-people`

### Add pictures and documents

Files you add will be used in the video: pictures as scenes, documents as the source of the script.

- Needs: A file list on the composer that saves pictures as assets and places them on scenes, and a reader for documents.
- Can run in the browser
- Start in [apps/web/src/pages/home/composer.tsx](../apps/web/src/pages/home/composer.tsx), id `home-attach`

## Studio

### Screen recorder

Records your screen, a window or a tab, and puts the recording in the scene.

- Needs: Screen capture with getDisplayMedia, a video element type in the contracts package, and drawing and export of that type in studio-core.
- Can run in the browser
- Start in [apps/web/src/editor/panels/recorder.tsx](../apps/web/src/editor/panels/recorder.tsx), id `studio-recorder`

### Interactivity

Adds buttons, questions and jumps between scenes that viewers can press while they watch.

- Needs: A data shape for actions on a scene, an export as a web page that plays them, and a player for that page. A plain video file cannot hold them.
- Can run in the browser
- Start in [apps/web/src/editor/panels/interactivity.tsx](../apps/web/src/editor/panels/interactivity.tsx), id `studio-interactivity`

### Comments

Lets other people leave comments on a scene and answer each other.

- Needs: A service with accounts that stores comments. Notes for yourself already work and stay in the project.
- Needs a service with accounts
- Start in [apps/web/src/editor/topbar.tsx](../apps/web/src/editor/topbar.tsx), id `studio-comments`

### Voice director

You say how a line should sound, such as calmer or more excited, and the voice follows.

- Needs: A delivery field on the voice stage in the contracts package, and a voice module that can follow it.
- Has to run on your own computer
- Start in [apps/web/src/editor/voice.tsx](../apps/web/src/editor/voice.tsx), id `studio-voice-director`

### Remove the background

Cuts the person or object out of its picture, so the background of the scene shows behind it.

- Needs: A new stage in the contracts package and a cut-out model for photos and moving pictures.
- Has to run on your own computer
- Start in [apps/web/src/editor/toolbar.tsx](../apps/web/src/editor/toolbar.tsx), id `studio-remove-background`

### Edit a picture with AI

You describe a change, and a new version of the picture takes its place.

- Needs: An edit method on the image stage in the contracts package and an image model that takes a picture and words. Show the cost before it runs.
- Has to run on your own computer
- Start in [apps/web/src/editor/toolbar.tsx](../apps/web/src/editor/toolbar.tsx), id `studio-ai-edit`

### Animate the avatar

Makes the avatar fade, slide or grow at the start and end of a scene, as other layers can.

- Needs: Motion settings on the avatar layout in the contracts package, and drawFrame using layerPose for the avatar as it does for layers.
- Can run in the browser
- Start in [apps/web/src/editor/toolbar.tsx](../apps/web/src/editor/toolbar.tsx), id `studio-avatar-motion`

### Preview speed

Plays the preview slower or faster. The exported video keeps its normal speed.

- Needs: A rate on createPreview that moves the clock, the sound and the scene videos together.
- Can run in the browser
- Start in [packages/studio-core/src/render.ts](../packages/studio-core/src/render.ts), id `studio-preview-speed`

## Projects and sharing

### Share a project

Gives other people a link to a project, with a choice between watching and editing.

- Needs: A server with accounts and storage, and a rule for who may open what. Projects live only in this browser today.
- Needs a service with accounts
- Start in [apps/web/src/pages/projects.tsx](../apps/web/src/pages/projects.tsx), id `share-project`

### Collections

Puts finished videos on one page that you can show to somebody.

- Needs: A collection type in the contracts package, a place to store it, and a page that plays the list.
- Can run in the browser
- Start in [packages/contracts/src/project.ts](../packages/contracts/src/project.ts), id `collections`

### Share a video link

Gives the finished video an address that anyone with the link can open.

- Needs: A place on the web to put the file, with a way to take it down again. Until then, download the file and send it yourself.
- Needs a service with accounts
- Start in [apps/web/src/pages/watch.tsx](../apps/web/src/pages/watch.tsx), id `share-video`

### Comments on a video

Lets people leave a comment at a moment in the video.

- Needs: Shared videos first, then accounts and a place to keep comments.
- Needs a service with accounts
- Start in [apps/web/src/pages/watch.tsx](../apps/web/src/pages/watch.tsx), id `video-comments`

### Reactions

Lets people react to a video with one press.

- Needs: Shared videos first, then a place to keep and count reactions.
- Needs a service with accounts
- Start in [apps/web/src/pages/watch.tsx](../apps/web/src/pages/watch.tsx), id `video-reactions`

### Insights

Shows how often a shared video was watched, and where people stopped.

- Needs: Shared videos first, then counting that does not follow people around.
- Needs a service with accounts
- Start in [apps/web/src/pages/watch.tsx](../apps/web/src/pages/watch.tsx), id `video-insights`

## Brand, templates and translation

### Brand fonts

Sets a font for titles, text and labels, and uses it in every video made with this system.

- Needs: A fonts field in the BrandKit type, font files stored as assets, and the frame painter in studio-core loading them before it draws.
- Can run in the browser
- Start in [packages/studio-core/src/compose.ts](../packages/studio-core/src/compose.ts), id `brand-fonts`

### Brand assets

Keeps pictures and clips with a brand system, so they are at hand in the studio.

- Needs: A list of asset ids in the BrandKit type, and the same list in the clean-up of unused files.
- Can run in the browser
- Start in [packages/contracts/src/project.ts](../packages/contracts/src/project.ts), id `brand-assets`

### More than one logo

Keeps a light, a dark and a small version of the logo, and lets you pick the main one.

- Needs: A list of logos in the BrandKit type instead of the one logo it has today.
- Can run in the browser
- Start in [packages/contracts/src/project.ts](../packages/contracts/src/project.ts), id `brand-logos`

### Brand motion

Saves openings, endings and moving titles that belong to a brand.

- Needs: Moving elements in the project format, and a painter for them in studio-core.
- Can run in the browser
- Start in [packages/studio-core/src/compose.ts](../packages/studio-core/src/compose.ts), id `brand-motion`

### Read a brand from a website

Looks at a web page and suggests its colours, fonts and logo.

- Needs: The local runner has to open the address, because a web page may not read another one. Then a step that picks the main colours.
- Has to run on your own computer
- Start in [apps/runner/README.md](../apps/runner/README.md), id `brand-website`

### Save your own template

Turns a project into a template that you can start from again.

- Needs: A place to store templates in studio-core, and a button in the studio that saves the open project as one.
- Can run in the browser
- Start in [apps/web/src/pages/templates-data.ts](../apps/web/src/pages/templates-data.ts), id `create-template`

### Use the glossary in videos

Says and translates your terms the way they are written here, in every video.

- Needs: The terms have to go along with the text to the voice and translation sources, and they have to count in the scene hash so that a change is noticed.
- Can run in the browser
- Start in [packages/studio-core/src/generate.ts](../packages/studio-core/src/generate.ts), id `glossary-use`

### Hear a pronunciation

Plays the term in a sentence with a voice you choose.

- Needs: One call to the chosen voice source, with its cost shown first.
- Can run in the browser
- Start in [apps/web/src/pages/glossary/detail.tsx](../apps/web/src/pages/glossary/detail.tsx), id `glossary-hear`

### Glossary tour

Shows a new person around the glossary in a few short steps.

- Needs: A small component that points at one control after another.
- Can run in the browser
- Start in [apps/web/src/pages/glossary.tsx](../apps/web/src/pages/glossary.tsx), id `glossary-tour`

### Translate a video file

Listens to a video you upload, translates what is said and speaks it in another language.

- Needs: Speech to text, translation, a voice and a new sound track. It is too heavy for a page, so it belongs in the local runner.
- Has to run on your own computer
- Start in [apps/web/src/pages/translate.tsx](../apps/web/src/pages/translate.tsx), id `translate-file`

### Translate a video from a link

Fetches a video from an address you have the rights to, then translates it.

- Needs: Translating a video file first, then a safe download step in the local runner.
- Has to run on your own computer
- Start in [apps/web/src/pages/translate.tsx](../apps/web/src/pages/translate.tsx), id `translate-link`

### Choose the original language

Tells the translation source which language the video is in, for when guessing goes wrong.

- Needs: A sourceLanguage field in the translate stage of the provider contract, passed on by every adapter.
- Can run in the browser
- Start in [packages/contracts/src/provider.ts](../packages/contracts/src/provider.ts), id `translate-source`

### Match the lips

Changes the mouth in the picture so that it fits the new language.

- Needs: A lip sync model behind a new stage in the provider contract. Today only the script is translated, and the avatar is animated again in the studio.
- Has to run on your own computer
- Start in [packages/contracts/src/provider.ts](../packages/contracts/src/provider.ts), id `translate-engine`

### Advanced translation settings

Lets you change the pace, keep background sound, add captions or bring your own transcript.

- Needs: Options in the translate stage of the provider contract, and a source that can follow them.
- Can run in the browser
- Start in [packages/contracts/src/provider.ts](../packages/contracts/src/provider.ts), id `translate-advanced`

## Avatars and voices

### Shots with movement

Films the avatar walking, turning or using their hands in a place you describe, not only speaking to the camera.

- Needs: A stage for making video from a photo and a written description in the provider contract, a local model or service behind it, and a kind of scene that keeps the clip.
- Has to run on your own computer
- Start in [packages/contracts/src/provider.ts](../packages/contracts/src/provider.ts), id `avatar-shot`

### Another look for an avatar

Keeps the same face and changes the clothes, the place or the pose, then saves it as a second picture of the avatar.

- Needs: Several pictures per avatar in the project data, and an image model that keeps a face the same. The new picture has to carry the consent of the first one.
- Has to run on your own computer
- Start in [packages/contracts/src/project.ts](../packages/contracts/src/project.ts), id `avatar-look`

### An avatar from a video

Learns from a short recording how a person moves and speaks, so the avatar has their own gestures.

- Needs: A recorder or file picker with the same consent questions, and a model on your computer that turns a clip into an avatar.
- Has to run on your own computer
- Start in [apps/web/src/pages/avatars/create-avatar.tsx](../apps/web/src/pages/avatars/create-avatar.tsx), id `avatar-from-video`

### A fixed voice for each avatar

Remembers which voice belongs to an avatar and chooses it in every new scene.

- Needs: A voice field on the avatar, and one place in the studio that fills it in when an avatar is chosen.
- Can run in the browser
- Start in [packages/contracts/src/project.ts](../packages/contracts/src/project.ts), id `avatar-voice`

### Clone a voice

Makes a voice from a short recording of yourself, or of someone who agreed.

- Needs: A cloning call in the voice stage of the provider contract, a local model or service that offers it, and the consent questions for voices before anything is sent.
- Has to run on your own computer
- Start in [packages/contracts/src/provider.ts](../packages/contracts/src/provider.ts), id `voice-clone`

### Design a voice

Makes a new voice from a written description, such as calm, low and a little rough.

- Needs: A design call in the voice stage of the provider contract, and a model or service that can make a voice from words.
- Has to run on your own computer
- Start in [packages/contracts/src/provider.ts](../packages/contracts/src/provider.ts), id `voice-design`

### Voices that fit an avatar

Looks at the avatar you picked and puts the voices that suit it at the top of the list.

- Needs: A short description of each avatar, and a way to compare it with the details of a voice. Nothing about the face may be guessed without the user asking for it.
- Can run in the browser
- Start in [apps/web/src/pages/voices/browser.tsx](../apps/web/src/pages/voices/browser.tsx), id `voice-match`

### Filter by age, style and use

Narrows the list to voices that sound young or old, or that suit news, stories or adverts.

- Needs: These details in the voice type of the provider contract, filled in by the sources that know them.
- Can run in the browser
- Start in [packages/contracts/src/provider.ts](../packages/contracts/src/provider.ts), id `voice-tags`

### Speak it yourself in another voice

Takes your recording with its timing and feeling, and says the same words in the voice you chose.

- Needs: A speech to speech call in the voice stage of the provider contract, and a model or service that offers it.
- Has to run on your own computer
- Start in [packages/contracts/src/provider.ts](../packages/contracts/src/provider.ts), id `speech-to-speech`

## Apps

### Talk the plan through with the agent

Asks what is unclear before it writes, picks a picture for each scene, and changes the storyboard when you ask for it in words.

- Needs: A chat view over the script stage that keeps the earlier messages, a picture step with the image stage, and a cost check before each paid step.
- Can run in the browser
- Start in [apps/web/src/pages/agent.tsx](../apps/web/src/pages/agent.tsx), id `agent-chat`

### Give the agent a file

Lets the agent read a document, a picture or a link before it plans the video.

- Needs: Readers for each file type that turn it into plain text in the browser, and a list of what has been added.
- Can run in the browser
- Start in [apps/web/src/pages/agent.tsx](../apps/web/src/pages/agent.tsx), id `agent-files`

### Make a clip, picture, voice or tune from words

Sends your description to the model you chose and keeps the result in this browser.

- Needs: New stages in the provider contract for video and music, at least one source for each, and a cost check before sending.
- Can run in the browser
- Start in [packages/contracts/src/provider.ts](../packages/contracts/src/provider.ts), id `creative-make`

### Choose a creative model

Lists the models your own sources offer for the open tab.

- Needs: A way for a source to list its models, with what each can do and what it costs.
- Can run in the browser
- Start in [packages/contracts/src/provider.ts](../packages/contracts/src/provider.ts), id `creative-model`

### Length, size, shape and sound

Changes how the result comes out, with only the choices the model really has.

- Needs: The limits of each model in the provider contract, then a small menu for each choice.
- Can run in the browser
- Start in [apps/web/src/pages/creative.tsx](../apps/web/src/pages/creative.tsx), id `creative-options`

### Add a picture, clip or avatar to follow

Lets the model copy the look, movement or face of something you add. A face needs the same permission as an avatar.

- Needs: A picker for saved files and avatars that keeps the permission check, and reference inputs in the provider contract.
- Can run in the browser
- Start in [apps/web/src/pages/creative.tsx](../apps/web/src/pages/creative.tsx), id `creative-reference`

### Turn a slide file into scenes

Makes one scene for each slide, with the slide as the picture and the speaker notes as the script.

- Needs: A reader for PDF and PowerPoint files that runs in the browser and gives one picture and one text per page.
- Can run in the browser
- Start in [apps/web/src/pages/slides.tsx](../apps/web/src/pages/slides.tsx), id `slides-file`

### Write new slides from an idea

Drafts a short set of slides from a description or a document, then turns them into scenes.

- Needs: A slide plan made with the script stage, and slide layouts built from the text and shape elements.
- Can run in the browser
- Start in [apps/web/src/pages/slides.tsx](../apps/web/src/pages/slides.tsx), id `slides-write`

### Generate many videos in one go

Works through every script and avatar in the batch, one after the other, and keeps the finished videos.

- Needs: A queue around the scene generator that shows one total cost first, survives a reload and can be stopped.
- Can run in the browser
- Start in [apps/web/src/pages/batch.tsx](../apps/web/src/pages/batch.tsx), id `batch-run`

### Hear and choose a voice for each avatar

Gives every avatar in the batch its own voice, with a short sample.

- Needs: The voice list from the Voices page as a small picker, and a voice next to each avatar in the batch.
- Can run in the browser
- Start in [apps/web/src/pages/batch.tsx](../apps/web/src/pages/batch.tsx), id `batch-voice`

### Video podcast

Turns a topic or a script into a talk between two avatars, cut between them as they speak.

- Needs: A module that splits a script by speaker, gives each one an avatar and a voice, and adds the cuts as scenes.
- Can run in the browser
- Start in [apps/web/src/modules/registry.ts](../apps/web/src/modules/registry.ts), id `app-podcast`

### Cinematic shots

Places your avatar in a described setting, with camera movement and light.

- Needs: A video stage in the provider contract that accepts a reference picture, and a module that sends the shot.
- Can run in the browser
- Start in [apps/web/src/modules/registry.ts](../apps/web/src/modules/registry.ts), id `app-cinematic`

### AI business card

Makes a card with your avatar that greets visitors and answers questions from notes you wrote.

- Needs: A live talking source, a public page to host the card, and limits on what it may say.
- Needs a service with accounts
- Start in [apps/web/src/modules/registry.ts](../apps/web/src/modules/registry.ts), id `app-card`

### Video remix

Gives a clip a new look or puts another avatar in it. Everyone who can be seen has to agree.

- Needs: A video-to-video model on your own computer or from a source, and the permission check for each face.
- Has to run on your own computer
- Start in [apps/web/src/modules/registry.ts](../apps/web/src/modules/registry.ts), id `app-remix`

### Upscale images and videos

Makes a picture or a video larger and sharper.

- Needs: An upscaling model in the local runner, and a module that shows before and after.
- Has to run on your own computer
- Start in [apps/web/src/modules/registry.ts](../apps/web/src/modules/registry.ts), id `app-upscale`

### Interactive video

Lets viewers press a button in the video and choose what they see next.

- Needs: Buttons as a scene element, links between scenes, and a player page that follows them.
- Can run in the browser
- Start in [apps/web/src/modules/registry.ts](../apps/web/src/modules/registry.ts), id `app-interactive`

### AI clipping

Finds the strong moments in a long video and cuts them into short clips with captions.

- Needs: Speech to text with word times, a step that picks the moments, and cutting in the browser or the local runner.
- Has to run on your own computer
- Start in [apps/web/src/modules/registry.ts](../apps/web/src/modules/registry.ts), id `app-clipping`

### Integrations

Connects other tools, so a new row or document can start a video and a finished video can be sent on.

- Needs: A small web interface in the local runner first, then one module for each tool.
- Has to run on your own computer
- Start in [apps/web/src/modules/registry.ts](../apps/web/src/modules/registry.ts), id `app-integrations`
