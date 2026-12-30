const prefix = 'ov.workflow.';

/** Asset IDs referenced by saved workflow plans in localStorage. */
export function workflowAssets(): string[] {
  if (typeof localStorage === 'undefined') return [];
  const assets: string[] = [];
  for (const name of Object.keys(localStorage)) {
    if (!name.startsWith(prefix)) continue;
    try {
      const raw = localStorage.getItem(name);
      if (!raw) continue;
      const plan = JSON.parse(raw) as { results?: Record<string, { assetId?: unknown }> };
      if (!plan?.results || typeof plan.results !== 'object') continue;
      for (const result of Object.values(plan.results)) {
        if (typeof result?.assetId === 'string' && result.assetId) assets.push(result.assetId);
      }
    } catch { /* Preserve unreadable records for recovery. */ }
  }
  return assets;
}
