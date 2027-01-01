# Local runner

The local avatar runner serves the web editor and connects speech and talking-photo plugins on your computer. For image generation or a private provider session see the separate [desktop launcher](../../docs/local-models.md#run-the-latest-launcher-from-source).

Use Node.js 22.18 or later. The avatar runner has no npm dependencies of its own. A new checkout needs the web build tools. Run these commands in the repository root.

```bash
npm ci
npm run local
```

This builds the web app and starts the runner. Open the address it prints, open **AI Sources → Advanced → Voice → Local runner** and paste the displayed access token into **Token**. To start it again without building, use `npm start -w @openheygen/runner`. Add `-- --help` to see the options.

## What you get

| | Out of the box | After you add a plugin |
|---|---|---|
| Voice | 28 English voices after `npm run voices`. On a Mac, also the voices built into macOS | Any speech program or local speech server |
| Talking photo | Nothing | Any model you can run from a command line or a local web address |

Models are not included. They are large, need suitable hardware and have their own licences.

### Offline English voices

```
npm run voices
```

Run this once in the project folder, then start the runner again. It downloads about 310 MB into `plugins/kokoro/files`, checks every file, makes a short test recording, and needs about 700 MB of free space while it works (250 MB after). Nothing is downloaded when a voice speaks.

If a voice stops working, stop the runner and run the command again: it checks every file and downloads again only the parts that are missing or damaged. To remove the voices, stop the runner, then delete that folder.

- **Computers:** Windows and Linux, and Macs with Apple silicon. We tested it on Windows 11 and Linux with Intel or AMD processors, and not yet on a Mac or on ARM. No graphics card is needed. Windows needs the [Microsoft Visual C++ runtime](https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist), which many programs install. Setup tells you if it is missing. On four processor cores, a minute of speech took about 15 seconds to make. It uses up to 1.2 GB of memory while it works.
- **Voices:** 20 American and 8 British, from [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M).
- **English only.** Other languages of this model need `espeak-ng`, which is GPL, so they are left out. Text in another alphabet is refused with a message. Words of other languages in Latin letters are read as if they were English.
- **Names:** a word that is in no dictionary is guessed, so listen to unusual names. If one sounds wrong, spell it the way it sounds.
- **Dates such as 7/8/2026** are read as "seven slash eight slash", because the order of day and month is not clear. Write the month as a word.
- **Privacy:** speaking uses no network. On Windows, Microsoft's ONNX Runtime also gives [technical events](https://github.com/microsoft/onnxruntime/blob/v1.27.0/docs/Privacy.md) to Windows, which may send them on if your diagnostics settings allow it.
- **Licences:** the model, its voices, the dictionaries of [misaki](https://github.com/hexgrad/misaki) and the word guesser of [g2p_en](https://github.com/Kyubyong/g2p) are Apache-2.0. [ONNX Runtime](https://github.com/microsoft/onnxruntime) and [compromise](https://github.com/spencermountain/compromise) are MIT.

Apple allows its system voices only for personal, non-commercial projects, and not for public sharing. This is section 2F of the [macOS 26 licence](https://www.apple.com/legal/sla/docs/macOSTahoe.pdf). Check the licence of your own macOS version, and use another voice for anything you publish.

## Add a plugin

A plugin is a folder with a `plugin.json`. Your own go in `apps/runner/plugins.local`, which git ignores.

1. Copy a folder from `examples` into `plugins.local`.
   - `openai-compatible-speech` sends text to a speech server on this computer that accepts OpenAI-style requests.
   - `talking-photo-command` starts a talking-photo program.
2. Replace every `FILL_IN` value. The runner skips the plugin until you do.
3. Start the runner. It lists what it loaded, and says why it skipped anything.

These examples are templates. They have not been tested with any particular model.

### plugin.json

| Field | Meaning |
|---|---|
| `id`, `name`, `version` | `id` uses lower-case letters, numbers and dashes |
| `contract` | Always `1` |
| `stage` | `voice` or `talking-photo` |
| `run` | `{"type":"command","command","args"}` or `{"type":"http","url","body"}` |
| `limits` | Voice: `maxChars`. Talking photo: `minSeconds`, `maxSeconds`. Both: `timeoutSec`, optional |
| `voices` | Voice only. A list of `{id, name, language, gender, age, style, use}`, or a command that prints that list as JSON. Only `id` and `name` are required. The page filters by the others, such as `"age": "young"`, `"style": "calm"` and `"use": "news"` |
| `license` | `code`, `weights`, `commercialUse` (`true`, `false` or `"unknown"`) and `verifiedFrom`, all required. Optional `notice` |
| `gpu` | Default `true`: runs alone. `false` lets two run at once |
| `platforms` | Optional, for example `["darwin"]` |
| `probe` | Optional, for a Node program in the plugin folder. The runner starts it with the single word `check` and loads the plugin only when it prints `ready`. See the [offline voices](plugins/kokoro/plugin.json) |

The length limits tell the page what to send. The runner enforces the text limit, but does not measure how long a recording is.

### Commands

- Arguments can use `{photo}`, `{audio}`, `{text}`, `{textFile}`, `{voice}`, `{speed}`, `{output}`, `{resolution}`, `{prompt}` and `{pluginDir}`.
- Prefer `{textFile}` to `{text}`. Other users of the computer can see the arguments of a running program.
- The program must write its result to `{output}`: a sound file for voice, an MP4 or WebM for a talking photo. The name ends in `.wav` or `.mp4`.
- It starts in an empty temporary folder, so use full paths. If a model cannot write to an exact file name, put a small script in the plugin folder that moves the result.
- There is no shell. Each argument reaches the program exactly as one piece, whatever the text contains.
- When it fails, the person sees its exit code, never what it printed, because that can hold private text. Give a sentence for an exit code in `run.failureMessages`, for example `{"4":"This voice reads English only."}`.
- Only basic environment variables are passed on. List others your program needs in `run.passEnv`, for example `["HF_HOME"]`.

A plugin is a program with full access to your account. Only add ones you trust.

### HTTP

The address must be on this computer. For voice, `body` is the JSON to send, and may use `{text}`, `{voice}` and `{speed}`. For a talking photo, the runner sends a form with `photo`, `audio`, `resolution` and `prompt`. In both cases the reply must be the finished file. To use a model on another machine, open an SSH tunnel to it.

## Use it with a hosted copy of the page

```
npm start -w @openheygen/runner -- --allow-origin https://yourname.github.io
```

To keep the setting, put `{"allowOrigins": ["https://yourname.github.io"]}` in `~/.openheygen/runner.json`. Every page on that address is allowed, but each one still needs your token.

An `https` page may need permission to call `http://127.0.0.1`. Review your browser’s local network settings if the connection fails.

| Browser | Behaviour | Source |
|---|---|---|
| Chrome 142 and later | Asks once per site. Choose Allow. If you blocked it, change it in the site settings beside the address | [Chrome blog](https://developer.chrome.com/blog/local-network-access), [Chrome guide](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access) |
| Firefox 153 and later | Asks too. Some people had this from 151. You can change it under Device apps and services in Privacy & Security | [Release notes](https://www.firefox.com/en-US/firefox/153.0/releasenotes/), [Mozilla help](https://support.mozilla.org/en-US/kb/control-personal-device-local-network-permissions-firefox) |
| Safari | Do not rely on it. The request to allow these calls is still open | [WebKit bug 171934](https://bugs.webkit.org/show_bug.cgi?id=171934) |

If your browser blocks the connection, open the address printed by the runner. The page and the runner then share an address.

The runner replies to the older `Access-Control-Request-Private-Network` header for old Chromium versions. The [current specification](https://wicg.github.io/local-network-access/) uses the permission prompt and has no special header.

## Safety

- It listens on `127.0.0.1` only, so other machines cannot reach it.
- Every `/v1` call needs the token. The token is made on first run and kept in `~/.openheygen/runner-token`, readable only by you. Use `--new-token` to replace it.
- It checks the `Host` and `Origin` of requests, which stops other sites from reaching it through your browser.
- Uploads are recognised by their content and limited to 120 MB in total and 20 MB for the photo.
- Each job has a private temporary folder. It is deleted when you cancel, when the job fails, an hour after it finishes, or when the runner stops.
- It never writes your text, token or media to a log. The token is shown once when it starts, so you can copy it.

## Protocol

Send `Authorization: Bearer <token>` with every call. Errors look like `{"error":{"code","message"}}`.

| Call | Reply |
|---|---|
| `GET /v1/health` | `{ok, version}` |
| `GET /v1/capabilities` | `{voice:{available,maxChars,notice?}, talkingPhoto:{available,minSeconds,maxSeconds,notice?}}` |
| `GET /v1/voices` | `{voices:[{id,name,language?,gender?,age?,style?,use?}]}` |
| `POST /v1/voice` with JSON `{text,voiceId,speed}` | Sound file |
| `POST /v1/talking-photo` with a form: `photo`, `audio`, `resolution`, `prompt` | `202 {id}` |
| `GET /v1/jobs/ID` | `{status,error?}`. Status is `queued`, `running`, `done` or `failed` |
| `GET /v1/jobs/ID/result` | Video file |
| `DELETE /v1/jobs/ID` | `204`. Cancels the job, or removes a finished one |

`notice` is a licence warning for the page to show.

Run the tests with `npm test -w @openheygen/runner`.

## Render a saved Studio job

This is a second command in the source checkout. It uses the repository's pinned Playwright package and a local Chrome installation. It does not need a voice service, access token, running server or model download. Use Node.js 22.18 or later and run the commands from the OpenHeyGen repository.

1. In Studio, finish generating every scene, select WebM or MP4 and expand **Advanced · Render in the local runner**. Choose **Save render file**. If the button is missing, resolve any unfinished scenes first.
2. Keep the downloaded file private. It contains the script, source media, generated takes, selected fonts, pronunciation text and the permission type and date for each referenced recording and avatar. It does not include permission notes, service settings or access tokens. A render file cannot replace a regular project backup.
3. On the same computer, install dependencies and build Studio if this is a fresh checkout. Use the same revision of Studio for the file and the runner.

```sh
npm ci
npm run build
```

Check the timing, audio settings and typeface measurements without recording anything. Substitute the path of your saved file.

```sh
npm run --silent render -- video.render.json --plan
```

To export, use a new output name ending in the format selected in Studio. For a WebM job, run

```sh
npm run render -- video.render.json result.webm
```

Keep the terminal open and the computer awake. The command starts an isolated, headless Chrome session with the production Studio compositor. Playback and recording take roughly the length of the video. You can leave the original Studio tab. Press Control-C to cancel. No port is opened. The runner intercepts its own requests for the local build and blocks external requests. A completed export goes to the destination you selected and an existing file is never replaced.

If you see a plan mismatch, use the same Studio build, restore missing fonts on the computer and prepare a new job. A damaged job or missing permission record must be corrected in Studio. The file size limit is 350 MB. Both WebM and native MP4 exports stream to the browser's private storage as they are produced, so a long project needs free disk space rather than memory; a browser that offers no private storage keeps the whole file in memory, so split those projects into shorter parts if Chrome runs out of memory. MP4 and WebM availability depends on the local browser.

For multiple projects, save a separate render file for each one and follow the batch instructions below.

## Unattended batches

Use this from an installed source checkout with Chrome and a production build, as described above. In Studio, prepare each multi-scene project and save its private render file. Use one input folder and keep the `.render.json` extension on each filename. Choose a new, separate local output folder on a filesystem that supports hard links, such as APFS or NTFS.

For example, to process the files under `jobs` into `exports`, use

```sh
npm run render:batch -- ./jobs ./exports
```

Chrome runs headlessly, one file at a time, without an account, a remote service or a listening port. Keep the terminal open and the computer awake. You may close the original Studio tabs. The runner uses each job's chosen MP4 or WebM format. It never replaces an existing video. It cannot create missing takes or confirm media permissions on your behalf.

Read `exports/results.json` or check the current batch from a second terminal with

```sh
npm run --silent render:batch -- --status ./exports
```

The report lists the input and output names, state, progress, scene count, duration, dimensions, byte count and SHA-256 checksums. A failed entry includes a reason. Keep the report private since names and errors may describe your projects. Progress is recorded at scene export start, roughly every ten percentage points and at completion. The status command also reports whether the folder is currently locked.

Press Control-C to stop. To resume, repeat the first command with the same two folders. Repair failed files under their original names. The job list is fixed on the first run and finished videos are checked against their saved checksums. For a different input list or a replacement of an already completed job, choose a new output folder. A lock from a crashed process may remain for 30 seconds.

A final exit code of 0 means all jobs finished. Code 2 means at least one file failed and other jobs were allowed to finish. Code 1 indicates a problem starting or maintaining the queue. Code 130 indicates a stop request. See [Batch videos](../../docs/batch.md) to prepare scripts and presenters in the browser.

The command uses [proper-lockfile](https://github.com/moxystudio/node-proper-lockfile) 4.1.2 (MIT), with graceful-fs 4.2.11 (ISC), retry 0.12.0 (MIT) and signal-exit 3.0.7 (ISC). Their licence files accompany the installed Node packages. None of these packages ships with the browser app or is needed for the voice service.
