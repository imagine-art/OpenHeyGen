# Match voice levels between scenes (branch match-levels)
**Problem:** scenes recorded or generated at different loudness jump in volume.
**Implementation:** measure speech loudness per recording (silence gated), move each scene toward the median, gain limited to 0.5x-2x with a peak guard. Off by default. Stored as `Project.matchLevels` and kept in backups and local renders.
**Tests:** unit tests for the measurement and the backup round trip. Real exports from two tones: -23.0 / -11.0 dB with it off, -17.0 / -17.0 dB with it on, in Chromium and Firefox.
**Originality:** searched code, branches, commits and PR refs; no equivalent found. Issues not searched.
**Limits:** tested with tones, not judged by ear. WebKit export not tested.
**PR title:** Match voice levels between scenes
**PR description:** Adds an optional Match voice levels switch in the Music panel. Loud and quiet voices are evened out in the preview and export, without changing the recordings. Includes the new optional `matchLevels` project field (contracts change, so open an issue first per CONTRIBUTING).
