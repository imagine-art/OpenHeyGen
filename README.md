<h1 align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/brand/hero.jpg">
    <source type="image/avif" srcset="docs/brand/hero.avif">
    <img src="docs/brand/hero.jpg" width="100%" alt="OpenHeyGen. A presenter in a red suit speaks from a turning theatre stage divided into a kitchen, a jungle, a moonscape, a library, a bakery and a rainy street.">
  </picture>
</h1>

<p align="center"><strong>Turn a script and a voice recording into a captioned avatar video in your browser.</strong></p>

<p align="center">
  <a href="https://github.com/imagine-art/OpenHeyGen/actions/workflows/pages.yml"><img src="https://github.com/imagine-art/OpenHeyGen/actions/workflows/pages.yml/badge.svg?branch=main" alt="Build and deploy"></a>
  <a href="https://github.com/imagine-art/OpenHeyGen/releases/latest"><img src="https://img.shields.io/github/v/release/imagine-art/OpenHeyGen?color=087F8C" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-Apache--2.0-7255D9" alt="Apache 2.0 licence"></a>
  <a href="https://discord.gg/ETFn9MzWvG"><img src="https://img.shields.io/badge/Discord-ImagineArt-5865F2" alt="ImagineArt Discord"></a>
</p>

<p align="center">
  <a href="https://imagine-art.github.io/OpenHeyGen/#/home"><strong>Open the studio</strong></a>
  &nbsp; · &nbsp; <a href="https://github.com/imagine-art/OpenHeyGen/releases/latest"><strong>Download</strong></a>
  &nbsp; · &nbsp; <a href="docs/README.md"><strong>Docs</strong></a>
</p>

[![Editing an espresso video in Studio with a three-scene script, highlighted captions and a timeline](docs/screens/creator/featured-studio-1440.jpg)](docs/tools/ai-studio.md)

## What you can make

| [Presenter videos](docs/tools/talking-avatar.md) | [Interactive lessons](docs/tools/interactive-video.md) |
| :--- | :--- |
| [![Presenter library with portraits of people in workshops, a greenhouse and a courtyard](docs/screens/preview/avatars-tab-public-1440.jpg)](https://imagine-art.github.io/OpenHeyGen/#/avatars?tab=public) | [![Question and answer buttons over a video of a potter](docs/screens/preview/interactive-1440.jpg)](https://imagine-art.github.io/OpenHeyGen/#/interactive) |
| Pick one of 15 photo presenters or 12 illustrated ones, or add your own portrait. | Let viewers choose which part to watch next. |
| **[Camera moves](https://imagine-art.github.io/OpenHeyGen/#/cinematic)** | **[Apps for every step](https://imagine-art.github.io/OpenHeyGen/#/apps)** |
| [![Six example shots with slow push, handheld and circular camera moves](docs/screens/preview/cinematic-1440.jpg)](https://imagine-art.github.io/OpenHeyGen/#/cinematic) | [![App library with covers for language versions, narrated slides, podcasts and captions](docs/screens/preview/apps-1440.jpg)](https://imagine-art.github.io/OpenHeyGen/#/apps) |
| Turn a still portrait into a short clip in your browser. | Translate, caption, clip, clean up or batch your videos. |

[Try an example project](examples/README.md) · [Browse all tools](docs/tools/README.md) · [See the screen gallery](docs/screens/README.md)

## Made with ImagineArt

![Picture wall with a jellyfish above a diver, a hedge maze, a podcast in a velvet room, a horse jumping over a dinner table, rows of coloured raincoats, a copper espresso machine and five presenter portraits](docs/brand/gallery.webp)

We made these pictures with [ImagineArt](https://www.imagine.art/) from our own prompts. The presenters do not exist. [Read every prompt](docs/showcase-images.json).

## Quick start

**In the browser** — Open [Talking Avatar](https://imagine-art.github.io/OpenHeyGen/#/tool/talking-avatar), pick an illustrated presenter and record a voiceover. Confirm permission to use the voice, preview the clip and export it. [Follow the first video guide](docs/getting-started.md).

**On your computer** — [Download the ZIP](https://github.com/imagine-art/OpenHeyGen/releases/latest) for your system, extract it and open **Start OpenHeyGen**. Keep the launcher window open while you edit.

**From source** — Use Node.js 22.24 and npm. Open the local URL printed by Vite.

```sh
git clone https://github.com/imagine-art/OpenHeyGen.git
cd OpenHeyGen && npm ci
npm run dev
```

**With Docker** — Run `docker compose up --build` from the repository root, then open `http://127.0.0.1:8080/`. See [self-hosting](docs/self-hosting.md) for runner setup.

## Models and rates

| Where it runs | What you can do | How to start |
| --- | --- | --- |
| Browser | Edit scenes, record narration, add captions and export WebM or MP4 where supported. | [Follow the Studio guide](docs/tools/ai-studio.md) without a key. |
| Local model | Read English scripts with Kokoro in the browser or create backgrounds with ComfyUI on your computer. | [Choose a model](docs/local-models.md) and check its download size. |
| Provider account | Generate images with ImagineArt, fal or Replicate, or synthesize speech with ElevenLabs or Gemini TTS. | [Connect your own key](docs/provider-keys.md) in the appropriate source or runner. |

[Compare every model and its price](https://imagine-art.github.io/OpenHeyGen/#/rates) in the app, with ImagineArt first and the other providers from the lowest price up.

<!-- openheygen-rates -->
Ten lowest ImagineArt rates for one 1K image on 2026-12-29, in US dollars. A dash means no matching public quote was found.

| Model | ImagineArt · Official | Other providers at 1K |
| --- | ---: | --- |
| GPT Image 2.5 Flare | $0.012 | — |
| GPT Image 2.5 Sunburst | $0.012 | — |
| Seedream 5.0 Flash | $0.018 | — |
| Seedream 5.5 | $0.018 | fal $0.03 |
| Grok Imagine 2.0 | $0.021 | — |
| Nano Banana 2.1 | $0.024 | fal $0.0396 |
| GPT Image 2.6 Flare | $0.042 | — |
| GPT Image 2.6 Sunburst | $0.042 | — |
| Nano Banana 3 | $0.045 | — |
| GPT Image 2 | $0.048 | — |
<!-- /openheygen-rates -->

### Use your own provider account

For images, [set up the launcher from source](docs/local-models.md#run-the-latest-launcher-from-source) and start it with `node runtime/launch.mjs --with-provider`. Choose a service and enter your key at the masked prompt. See the [provider setup guide](docs/provider-keys.md#use-your-own-provider-account) for details.

Local generation uses your hardware. Paid services receive the inputs for their step and may charge your account. Check [ImagineArt rates](https://platform.imagine.art/pricing) or your provider's current prices. For talking photos, use the [animation cost estimator](docs/tools/cost-estimator.md) to compare clip lengths and resolutions.

## How it is built

```mermaid
flowchart LR
  A[Script and media] --> B[Studio in your browser]
  B <--> C[(Local projects)]
  B <--> D[Optional local runner]
  B <--> E[Optional provider]
  D <--> E
  B --> F[Video or interactive HTML]
```

Projects stay in this browser profile. Use **Projects → Export** to move an editable copy to another device. [Architecture](ARCHITECTURE.md) explains storage, rendering and runner connections.

**Built on** React, Vite, DiceBear, Transformers.js and ONNX Runtime Web. Thanks to the [open-source projects behind the studio](THIRD_PARTY_NOTICES.md).

## Roadmap and community

- **Coming in the next version** — Follow the [roadmap](ROADMAP.md) for editable PowerPoint downloads and interactive course packages. See the [changelog](CHANGELOG.md) for released work.
- **Contributing** — [Set up a checkout or add a model](CONTRIBUTING.md). Please follow the [code of conduct](CODE_OF_CONDUCT.md).
- **Community** — Join [ImagineArt on Discord](https://discord.gg/ETFn9MzWvG), [get help](SUPPORT.md) or [report a security issue privately](SECURITY.md).

## Licence

OpenHeyGen is an open-source project by ImagineArt under the [Apache License 2.0](LICENSE). Models and third-party assets have their own terms.
