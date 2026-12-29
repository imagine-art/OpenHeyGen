# Warn about pacing before export (branch pacing-check)
**Problem:** speech that is too fast or slow, or captions too quick to read, are only noticed after export.
**Implementation:** advice in the Generate window, from real word timing only, using the caption lines the video really shows.
**Tests:** unit tests; checked in Chromium, Firefox and WebKit.
**Originality:** searched code, branches, commits and PR refs; no equivalent found. Issues not searched.
**Limits:** thresholds (21 characters a second, 100-190 words a minute) are a chosen rule of thumb.
**PR title:** Warn about rushed speech and captions before export
**PR description:** Lists scenes with very fast or slow speech, or captions that change too quickly, with a button to jump to each. Advice only. Skips estimated timing and languages written without spaces.
