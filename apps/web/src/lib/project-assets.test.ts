import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BrandKit } from '@openheygen/contracts';
import { brandFiles } from './project-assets.ts';
import { workflowAssets } from './workflow-assets.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('brandFiles', () => {
  it('collects logo, assetIds, and logoAssetIds across current, previous, and following editions', () => {
    const kit: BrandKit = {
      id: 'kit-1',
      name: 'Brand',
      colors: ['#000000'],
      logoAssetId: 'logo-now',
      assetIds: ['a-1', 'a-2'],
      logoAssetIds: ['l-1'],
      createdAt: 1,
      previous: [{ id: 'kit-1', name: 'Brand', colors: ['#000000'], logoAssetId: 'logo-prev', assetIds: ['a-1', 'a-prev'], createdAt: 1 }],
      following: [{ id: 'kit-1', name: 'Brand', colors: ['#000000'], logoAssetId: null, logoAssetIds: ['l-next'], createdAt: 1 }],
    };
    expect(brandFiles(kit).sort()).toEqual(['a-1', 'a-2', 'a-prev', 'l-1', 'l-next', 'logo-now', 'logo-prev']);
  });
});

describe('workflowAssets', () => {
  it('returns empty array when localStorage is unavailable', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(workflowAssets()).toEqual([]);
  });

  it('extracts assetIds from valid workflow plans and ignores malformed or unrelated entries', () => {
    const storage: Record<string, string> = {
      'ov.workflow.valid': JSON.stringify({ results: { s1: { assetId: 'wf-1' }, s2: { state: 'done' }, s3: { assetId: 'wf-2' } } }),
      'ov.workflow.bad': '{not-json',
      'ov.workflow.empty': JSON.stringify({}),
      'other.key': JSON.stringify({ results: { s1: { assetId: 'ignored' } } }),
    };
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage[k] ?? null,
      ...storage,
    });
    expect(workflowAssets().sort()).toEqual(['wf-1', 'wf-2']);
  });
});
