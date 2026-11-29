import { describe, expect, it } from 'vitest';
import { RESOURCES } from '../src/data/resources';
import { NATURAL_WONDERS } from '../src/data/wonders';
import { landmarkSignature, sceneVertexCount } from '../src/render3d/landmarks';
import { flatGame } from './helpers';

describe('hexágonos com identidade (recursos e maravilhas naturais)', () => {
  it('todo recurso e toda maravilha natural têm cena 3D própria', () => {
    const seen = new Map<number, string>();
    for (const r of RESOURCES) {
      const n = sceneVertexCount('resource', r.id);
      expect(n, r.id).toBeGreaterThan(30);
      seen.set(n, r.id);
    }
    for (const w of NATURAL_WONDERS) expect(sceneVertexCount('wonder', w.id), w.id).toBeGreaterThan(60);
    // cenas diferentes (contagens distintas na grande maioria)
    expect(seen.size).toBeGreaterThan(RESOURCES.length * 0.7);
  });

  it('recursos não revelados não entram na cena de quem joga', () => {
    const s = flatGame();
    s.map.tiles[5].resource = 'iron';
    s.map.tiles[6].resource = 'wheat';
    const none = landmarkSignature(s, []);
    expect(none).toContain(':wheat:');
    expect(none).not.toContain(':iron:');
    expect(landmarkSignature(s, ['bronze-working'])).toContain(':iron:');
    expect(landmarkSignature(s, undefined)).toContain(':iron:');
  });
});
