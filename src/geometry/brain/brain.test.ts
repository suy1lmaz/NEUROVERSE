import { expect, it } from 'vitest';
import { buildBrain } from './brainBuild';
import { LOBE_IDS } from './cortexShape';

it('builds hemispheres with all lobes and a cerebellum', () => {
  const { result } = buildBrain(0.07, () => {});
  for (const h of result.hemispheres) {
    const counts = h.lobeIndices.map((i) => i.length / 3);
    console.log(h.side, 'verts', h.positions.length / 3, Object.fromEntries(LOBE_IDS.map((l, k) => [l, counts[k]])));
    for (const c of counts) expect(c).toBeGreaterThan(500);
  }
  console.log('cerebellum tris', result.cerebellum.indices.length / 3, 'build ms', result.ms.toFixed(0));
  expect(result.cerebellum.indices.length).toBeGreaterThan(1000);
}, 60000);
