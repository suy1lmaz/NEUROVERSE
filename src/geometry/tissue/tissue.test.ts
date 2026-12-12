import { expect, it } from 'vitest';
import { buildTissue } from './tissueBlock';

it('builds a cortical tissue block with neurons, glia and vessels', () => {
  const t0 = performance.now();
  const t = buildTissue(7);
  const ms = performance.now() - t0;
  let tris = 0;
  for (const p of t.parts) tris += (p.geometry.index ? p.geometry.index.count : p.geometry.getAttribute('position').count) / 3;
  console.log('tissue ms', ms.toFixed(0), 'triangles', tris, JSON.stringify(t.stats));
  for (const cls of ['pyr23', 'pyr5', 'pyr6', 'stellate', 'basket', 'astrocyte', 'oligodendrocyte', 'microglia', 'vessels', 'whiteMatter'])
    expect(t.parts.some((p) => p.cls === cls)).toBe(true);
}, 60000);
