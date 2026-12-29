import 'fake-indexeddb/auto';
import { createProject, openStore } from '@openheygen/studio-core';
import { expect, test } from 'vitest';
import { exportProject, importProject, parseProjectData } from '../projects/project-file.ts';

test('a backup keeps the voice level matching setting', async () => {
  const store = await openStore(`levels-${Math.random()}`);
  const file = await exportProject(store, { ...createProject(), matchLevels: true });
  expect((await importProject(store, await file.text())).project.matchLevels).toBe(true);
});

test('a setting that is not true or false marks the file as damaged', async () => {
  const store = await openStore(`levels-${Math.random()}`);
  const raw = JSON.parse(await (await exportProject(store, createProject())).text());
  raw.project.matchLevels = 'yes';
  expect(() => parseProjectData(raw)).toThrow(/damaged/);
});
