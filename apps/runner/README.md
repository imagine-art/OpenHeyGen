# Local runner

Serves the app on your own computer and runs AI models you have installed. Plain Node.js 22.18 or later, no packages to install.

```
npm run local
```

This builds the web app and starts the runner. Open the address it prints, go to AI sources, choose Local runner and paste the access token into Token. To start it again without building, use `npm start -w @openheygen/runner`. Add `-- --help` to see the options.

## What you get

| | Out of the box | After you add a plugin |
|---|---|---|
| Voice | The voices built into macOS, on a Mac. Nothing on Windows or Linux | Any speech program or local speech server |
| Talking photo | Nothing | Any model you can run from a command line or a local web address |

Making videos from code needs no plugin, only Chrome, Edge or Chromium. See [Make videos from code](#make-videos-from-code).

Models are not included. They are large, need suitable hardware and have their own licences.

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
| `voices` | Voice only. A list of `{id, name, language, gender}`, or a command that prints that list as JSON |
| `license` | `code`, `weights`, `commercialUse` (`true`, `false` or `"unknown"`) and `verifiedFrom`, all required. Optional `notice` |
| `gpu` | Default `true`: runs alone. `false` lets two run at once |
| `platforms` | Optional, for example `["darwin"]` |

The length limits tell the page what to send. The runner enforces the text limit, but does not measure how long a recording is.

### Commands

- Arguments can use `{photo}`, `{audio}`, `{text}`, `{textFile}`, `{voice}`, `{speed}`, `{output}`, `{resolution}`, `{prompt}` and `{pluginDir}`.
- Prefer `{textFile}` to `{text}`. Other users of the computer can see the arguments of a running program.
- The program must write its result to `{output}`: a sound file for voice, an MP4 or WebM for a talking photo. The name ends in `.wav` or `.mp4`.
- It starts in an empty temporary folder, so use full paths. If a model cannot write to an exact file name, put a small script in the plugin folder that moves the result.
- There is no shell. Each argument reaches the program exactly as one piece, whatever the text contains.
- Only basic environment variables are passed on. List others your program needs in `run.passEnv`, for example `["HF_HOME"]`.

A plugin is a program with full access to your account. Only add ones you trust.

### HTTP

The address must be on this computer. For voice, `body` is the JSON to send, and may use `{text}`, `{voice}` and `{speed}`. For a talking photo, the runner sends a form with `photo`, `audio`, `resolution` and `prompt`. In both cases the reply must be the finished file. To use a model on another machine, open an SSH tunnel to it.

## Use it with a hosted copy of the page

```
npm start -w @openheygen/runner -- --allow-origin https://yourname.github.io
```

To keep the setting, put `{"allowOrigins": ["https://yourname.github.io"]}` in `~/.openheygen/runner.json`. Every page on that address is allowed, but each one still needs your token.

What browsers do when an `https` page calls `http://127.0.0.1`, checked on 25 December 2026:

| Browser | Behaviour | Source |
|---|---|---|
| Chrome 142 and later | Asks once per site. Choose Allow. If you blocked it, change it in the site settings beside the address | [Chrome blog](https://developer.chrome.com/blog/local-network-access), [Chrome guide](https://developer.chrome.com/docs/modern-web-guidance/guides/security/local-network-access) |
| Firefox 153 and later | Asks too. Some people had this from 151. You can change it under Device apps and services in Privacy & Security | [Release notes](https://www.firefox.com/en-US/firefox/153.0/releasenotes/), [Mozilla help](https://support.mozilla.org/en-US/kb/control-personal-device-local-network-permissions-firefox) |
| Safari | Do not rely on it. The request to allow these calls is still open | [WebKit bug 171934](https://bugs.webkit.org/show_bug.cgi?id=171934) |

These come from the published documents. We have not yet tested a hosted copy in each browser. Opening the runner's own address avoids all of this and works in the same way everywhere, because the page and the runner share an address.

The runner replies to the older `Access-Control-Request-Private-Network` header for old Chromium versions. The [current specification](https://wicg.github.io/local-network-access/) uses the permission prompt and has no special header.

## Make videos from code

Your own program can send a project file and collect the finished video. The page behind the `</>` button in the app has examples to copy.

1. Generate every scene in the studio, then choose Export in the menu of the project. This never starts paid work, so a scene that is not generated is refused.
2. Send the file to `POST /v1/renders?consent=...`. A project file leaves out consent on purpose, so each request says why you may use the faces and voices in it: `self`, `permission` or `synthetic`. It covers that one video.
3. Ask for `/v1/jobs/ID` until it is `done`, then collect the result.

The runner opens the app in an installed browser without a window, in an empty profile that is deleted afterwards. The same code draws the video as in a normal export, so it takes about as long as the video lasts. The browser decides between MP4 and WebM. Use `--browser` to choose another one.

One video is made at a time and five can wait. After that the reply is `429` with `Retry-After`. Send an `Idempotency-Key` to make retries safe: the same key and file return the first job, and the same key with another file or consent is refused with `409`. A key is forgotten when its job fails, is removed or expires, and when the runner stops.

## Safety

- It listens on `127.0.0.1` only, so other machines cannot reach it.
- Every `/v1` call needs the token. The token is made on first run and kept in `~/.openheygen/runner-token`, readable only by you. Use `--new-token` to replace it.
- It checks the `Host` and `Origin` of requests, which stops other sites from reaching it through your browser.
- Uploads are recognised by their content and limited to 120 MB in total and 20 MB for the photo. A project file can be 350 MB, as in the app.
- Each job has a private temporary folder. It is deleted when you cancel, when the job fails, an hour after it finishes, or when the runner stops.
- The browser that draws a video gets a one-time ticket, not your token. The ticket opens only that project and ends with the video.
- It never writes your text, token or media to a log. The token is shown once when it starts, so you can copy it.

## Protocol

Send `Authorization: Bearer <token>` with every call. Errors look like `{"error":{"code","message"}}`.

| Call | Reply |
|---|---|
| `GET /v1/health` | `{ok, version}` |
| `GET /v1/capabilities` | `{voice:{available,maxChars,notice?}, talkingPhoto:{available,minSeconds,maxSeconds,notice?}}` |
| `GET /v1/voices` | `{voices:[{id,name,language?,gender?}]}` |
| `POST /v1/voice` with JSON `{text,voiceId,speed}` | Sound file |
| `POST /v1/talking-photo` with a form: `photo`, `audio`, `resolution`, `prompt` | `202 {id}` |
| `POST /v1/renders?consent=self` (or `permission`, `synthetic`) with a project file as JSON, and optionally `Idempotency-Key` | `202 {id}` |
| `GET /v1/jobs/ID` | `{status,error?,progress?}`. `progress` goes from 0 to 1, for renders only. Status is `queued`, `running`, `done` or `failed` |
| `GET /v1/jobs/ID/result` | Video file |
| `DELETE /v1/jobs/ID` | `204`. Cancels the job, or removes a finished one |

`notice` is a licence warning for the page to show.

Run the tests with `npm test -w @openheygen/runner`.
