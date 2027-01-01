# Changelog

## Unreleased

[Changes since 1.0.0](https://github.com/imagine-art/OpenHeyGen/compare/v1.0.0...main)

### New presenters and pictures

- **Try an example video** now opens a photo presenter who speaks, in place of the drawn postcard. We made it with ImagineArt; [the record](docs/showcase-video.json) has the prompts.
- Choose from 15 photo presenters beside the 12 illustrated ones. The people do not exist. Filter the library by photos or illustrations.
- App covers, tool cards and the README have new pictures. We made them with ImagineArt from our own prompts, which are in [the record](docs/showcase-images.json). The pictures are AVIF files, checked to look the same as the originals, and the README header is a smooth animation at a fraction of its earlier size.

### Studio

- Turn numbers into an animated chart. Paste two columns from a spreadsheet or open a CSV file, and choose columns, bars, a line or a donut. [Charts](docs/tools/charts.md) explains what you can type.

## [1.0.0](https://github.com/imagine-art/OpenHeyGen/releases/tag/v1.0.0) · 29 December 2026

The first stable release. OpenHeyGen is free and open source under Apache 2.0.

### Create

- **Rates** compares provider prices, with ImagineArt first.
- Turn a PowerPoint file into scenes, turn a two person script into a video podcast, and talk a plan through with the video agent. ([#19](https://github.com/imagine-art/OpenHeyGen/pull/19), [#18](https://github.com/imagine-art/OpenHeyGen/pull/18), [#91](https://github.com/imagine-art/OpenHeyGen/pull/91))
- Read your script from a teleprompter while you record. ([#102](https://github.com/imagine-art/OpenHeyGen/pull/102))
- Line captions up with a recording on a waveform, and find and replace text across a project. ([#7](https://github.com/imagine-art/OpenHeyGen/pull/7), [#106](https://github.com/imagine-art/OpenHeyGen/pull/106))
- Make every video in a batch with one button, and choose a voice for each avatar. ([#17](https://github.com/imagine-art/OpenHeyGen/pull/17), [#86](https://github.com/imagine-art/OpenHeyGen/pull/86))
- Join videos into an interactive page, or gather finished videos on one page to send. ([#22](https://github.com/imagine-art/OpenHeyGen/pull/22), [#23](https://github.com/imagine-art/OpenHeyGen/pull/23))
- Pick a video frame and download it as a cover. ([#11](https://github.com/imagine-art/OpenHeyGen/pull/11))
- Browser speech with Kokoro, script writing with SmolLM2 and image cutouts with U²-Net. Each needs its own model files.
- Z-Image Turbo and Wan VACE setup for local ComfyUI, including edits inside a painted selection and short clips from a reference image.
- Offline English voices for the local runner. The voice files are a separate download. ([#82](https://github.com/imagine-art/OpenHeyGen/pull/82))

### Keep your work

- Back up and restore everything in one file. ([#104](https://github.com/imagine-art/OpenHeyGen/pull/104))
- Edits made in another tab are kept when you rename or copy a project. ([#6](https://github.com/imagine-art/OpenHeyGen/pull/6))
- Studio keeps recordings across reloads and warns about conflicting saves.

### Fixes

- Captions break correctly in Chinese, Japanese and Thai, and stay together after "Dr." and "U.S." ([#12](https://github.com/imagine-art/OpenHeyGen/pull/12), [#80](https://github.com/imagine-art/OpenHeyGen/pull/80))
- Download names keep Hindi, Bengali and Thai letters. ([#4](https://github.com/imagine-art/OpenHeyGen/pull/4))
- Long narration is split into parts the provider accepts, and the voice cost follows the chosen model. ([#94](https://github.com/imagine-art/OpenHeyGen/pull/94), [#69](https://github.com/imagine-art/OpenHeyGen/pull/69))
- The local runner stops cleanly, limits uploads and no longer returns results from a job that timed out. ([#1](https://github.com/imagine-art/OpenHeyGen/pull/1), [#60](https://github.com/imagine-art/OpenHeyGen/pull/60), [#92](https://github.com/imagine-art/OpenHeyGen/pull/92))
- Added local rendering from saved Studio files, and a batch can resume after an interruption.
- A finished video keeps the recordings it needs when you delete its project, so you can still download, share and translate it.
- Translations you are checking stay on screen when the project changes in another tab.
- Escape closes only the front window, and a menu no longer closes by itself just after scrolling.
- Translate shows its source video tools once instead of twice.
- The launcher asks for a provider key in a private prompt and keeps it only for that session.

[Everything since the last release](https://github.com/imagine-art/OpenHeyGen/compare/studio-2026.12.29...v1.0.0)

## [studio-2026.12.29](https://github.com/imagine-art/OpenHeyGen/releases/tag/studio-2026.12.29) · 29 December 2026

- Connected the script composer and editable examples to Studio, with scene timing, narration and browser export.
- Added illustrated presenters that animate from a recording, plus portrait permission controls in Identity Vault.
- Added slide review and Speech Cleanup. You can review silence cuts before saving a WAV or exporting a trimmed video.
- Included the offline screen guide and portable launchers for macOS, Windows and Linux.

[Browse the tagged source](https://github.com/imagine-art/OpenHeyGen/tree/studio-2026.12.29) · [See what is in development](ROADMAP.md)
