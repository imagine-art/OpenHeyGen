# GitHub Pages and the runner

## What works where

| | GitHub Pages alone | With the runner |
|---|---|---|
| All pages, projects, brand kits, templates | Yes, in this browser | Yes |
| Voice and talking photo through an online source | Yes, with your key | Yes, with your key |
| Export | 720p, in real time | The same today. Faster and larger is a plan |
| Voices and models on your computer | No | Yes, through plugins |
| Videos from your own program | No | Yes, from a project file with every scene generated. Needs Chrome or Edge |
| Work goes on after you close the tab | A job at an online source goes on. The next steps wait for you | The same today |
| Accounts, share links, webhooks, public API | No | Plan, server version only |
| Enforced safety checks | No | Plan, server version only |

## GitHub Pages

- It serves files only. It cannot run models, hide a key or set security headers. The security policy is written into the page instead, and allows only our own scripts.
- The limits are 1 GB for the site and a soft limit of 100 GB of traffic a month.
- GitHub says Pages is not meant for running an online business or for sensitive transactions. A paid hosted version must live elsewhere.
- All project sites of one account share one address, such as `yourname.github.io`, so they can read each other's browser storage. Use your own domain, or a separate organisation with only this site.
- The page may connect to any `https` address, so that people can add their own server. If a bad script got into our build, it could send keys anywhere. A build that allows only a fixed list of services is a plan.

## Which file the export makes

The browser records the video, so the browser decides. `packages/studio-core/src/render.ts` asks for MP4 first.

| Browser | Usual result |
|---|---|
| Chrome and Edge on macOS and Windows | MP4 |
| Safari | MP4 |
| Firefox, and Chromium on Linux | WebM. The app adds the missing length, so players can seek |

Keep the tab visible while it records. MP4 for everyone comes with export in the runner (v1.2).

## The runner

It is one Node program with nothing to install. The [runner guide](../../apps/runner/README.md) covers use and plugins.

- It listens on `127.0.0.1` only, needs a private token for every call, and accepts only named websites.
- Open it at the address it prints. It serves the same app, so that always works. Using it from a hosted page is an extra: Chrome (from version 142) and Firefox (from version 153) ask first, and Safari may refuse.
- **A plugin is a program with full access to your account.** Install only ones you trust. Running plugins in a locked box is a plan for v2, and the format is not called stable before that.

### Two profiles

| | Personal (works) | Server (plan) |
|---|---|---|
| For | One person on one computer | A team, or a hosted service |
| Reachable from | This computer | A network, behind https |
| Sign-in | One token | Accounts and workspaces |
| Data | The browser | Postgres and file storage |
| Consent and safety | Declared by the user | Checked by the server |

### What local models will need (plan)

These figures were added up from the model pages on 25 December 2026. Nothing was measured.

- Linux, or Windows with WSL2, and an NVIDIA card. The face models we looked at have no version for a Mac.
- About 85 GB of disk for one model of each kind, before containers: about 28 GB for EchoMimicV3 with its base, 5 GB for VoxCPM2, 30 GB for X-Dub, 15 GB for Hy-MT3-7B and 7 GB for speech to text. LongCat adds about 161 GB.
- A model has to give its memory back when it is done, so that a voice model and a face model can take turns on one 16 GB card.
- Nothing is downloaded until you pick a model, and free space is checked first.
- Inside a container the runner has to listen on `0.0.0.0`. The container must then be published on `127.0.0.1` only.

The personal profile must never be opened to a network by changing one setting. The server profile is a separate program start with its own checks.

We support only these two shapes. Both must pass the same end-to-end test. Kubernetes is never required.
