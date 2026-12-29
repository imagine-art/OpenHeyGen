# Flash warning (branch flash-warning)
**Problem:** a video with rapid flashing can trigger seizures, and nothing warns the author.
**Implementation:** optional off-screen pass at 30 fps and 32x32 that checks brightness and red flashes, with cancel and progress.
**Tests:** unit tests; run in Chromium and Firefox.
**Originality:** searched code, branches, commits and PR refs; no equivalent found. Issues not searched.
**Limits:** a screening, not a certified test. On WebKit a project with WAV recordings stalled, as normal Play also does on main (C-008).
**PR title:** Check a video for rapid flashing before sharing
**PR description:** Adds Check for flashing to the Generate window and lists the times to review.
