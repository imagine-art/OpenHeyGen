# GitHub Pages and the local runners

OpenHeyGen serves the editor as a static site. [Open the hosted studio](https://imagine-art.github.io/OpenHeyGen/) or [serve a copy yourself](../self-hosting.md). You can work on a project without starting a local service.

## What works where

| Task | Where it runs | What to set up |
| --- | --- | --- |
| Edit scenes, record a voiceover, animate an illustrated presenter, save projects and export | Browser | [Make your first video](../getting-started.md) |
| Generate pixel art, English speech or a draft script | Browser worker | [Download the selected model](../local-models.md#try-a-browser-model) on first use |
| Make a detailed image or prepare a short local clip | ComfyUI on your computer | [Desktop launcher](../local-models.md#pick-an-image-model) and the required weights |
| Use a provider for a script, translation, image, speech or photo animation | Provider selected for that stage | [Connect a key](../provider-keys.md). Some tools go through the image runner. |
| Use a local voice or talking-photo plugin | Avatar runner | [Start the runner and configure a plugin](../../apps/runner/README.md) |
| Render finished scenes outside the active editor tab | A separate local Chrome process | [Save a render file and use the command-line renderer](../../apps/runner/README.md#render-a-saved-studio-job) |

See [Stages and providers](stages-and-providers.md) for model limits and recovery after a connection drops.

## GitHub Pages

GitHub Pages serves the built editor, scripts and bundled assets. Code in the page can run browser models and contact a service you choose. The site has no backend to hold private keys. Keep keys out of static files and frontend build settings.

The browser separates storage by origin, including scheme, host and port. Different paths on one origin, including project sites under a single `owner.github.io`, share that storage. For sensitive work, use a dedicated origin you control. [Export a copy](data-and-deletion.md) before moving between the hosted studio and a local installation.

## Local connections

The two local services have separate credentials.

- The [image runner](../../runtime/README.md) connects to ComfyUI and to supported media providers. The desktop launcher pairs the editor automatically. For [manual pairing](../local-models.md#pair-the-web-studio-manually), the standalone helper listens on `127.0.0.1:8789` by default and prints a temporary token.
- The [avatar runner](../../apps/runner/README.md) serves the editor and handles speech and talking-photo plugins. It listens on `127.0.0.1:7717` by default and uses its own access token. Install only trusted plugins. They run with your account’s permissions.

A hosted page may need permission to contact a service on this computer. If the browser blocks the connection, open the address printed by the relevant local launcher or runner. See [Troubleshooting](../troubleshooting.md).

## Exports and automation

The available codecs determine the file format. The [Studio renderer](../../packages/studio-core/src/render.ts) checks browser capabilities before exporting 720p video.

| Browser capability | Export |
| --- | --- |
| Native MP4 recording | MP4 in real time |
| VP8 frames and Opus audio | WebM with a seek index. The studio draws frames on a 30 fps timeline, so a slow draw cannot skip a cue |
| WebM recording only | WebM in real time. The studio adds the duration if the recorder leaves it out |

Keep the tab visible while exporting. Preview and export use the same audio mix, captions and layer timing. If the browser can encode VP8 only as lossy WebP, the studio holds unchanged stills until the next visual change or one second, whichever comes first. A WebM export writes each cluster to the origin's private storage while the next frame is drawn, and a native MP4 recording appends each recorder chunk to a file the same way, so their length is limited by the disk rather than by memory; only a browser that offers no private storage keeps the whole file in memory. For several projects, use [unattended batches](../../apps/runner/README.md#unattended-batches).

The [API guide](../api.md) describes the in-tab JavaScript interface, outgoing webhooks and local endpoints. Closing the tab ends browser automation. Check your provider’s history before resubmitting a paid request.
