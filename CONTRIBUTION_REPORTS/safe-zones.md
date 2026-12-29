# Platform safe zones (branch safe-zones)
**Problem:** phone apps draw their own controls over vertical video and can hide text and captions.
**Implementation:** 9:16-only overlay picker beside zoom; names the layers and captions that are covered. Not exported.
**Tests:** unit tests; checked in Chromium, Firefox and WebKit.
**Originality:** searched code, branches, commits and PR refs; no equivalent found. Issues not searched.
**Limits:** zone sizes are approximations; verify against each app before relying on them.
**PR title:** Show what phone apps cover on vertical videos
**PR description:** Adds a safe zone overlay for 9:16 projects that shades covered areas and names affected layers and captions.
