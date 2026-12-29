# Next tasks and how to resume

1. Read AUTONOMOUS_PROGRESS.md and CONTRIBUTION_REGISTRY.md.
2. `git fetch origin` and check new commits and PRs (`git fetch origin '+refs/pull/*/head:refs/remotes/pr/*'`). Highest PR seen: 134.
3. Take the next item: C-007 (read the render script's error output first), then C-006, then C-008.
4. Search all commits, branches and PR refs before building (`git log --all -G<term>`).
5. One branch per contribution from fresh origin/main, with tests and docs. Run `npm run check`.
6. Commit as zakaryaahm3d, push to the fork only. No pull requests, no force push, nothing upstream.
