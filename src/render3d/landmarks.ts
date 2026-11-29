import * as THREE from 'three';
import { RESOURCE_BY_ID } from '../data/resources';
import { tileCenter } from '../render/renderer';
import { visibleResource } from '../rules/tiles';
import type { GameState } from '../state/types';
import { Kit } from './models';
import type { Pack } from './pack';
import { rnd, TerrainField, WATER_LEVEL } from './terrain';

/**
 * Hexágonos com identidade própria na visão 3D: cada recurso (bônus, luxo e estratégico)
 * ganha uma cena em miniatura — trigal, arrozal, gado, vinhedo, cristais de gemas, salinas,
 * poça de petróleo… — e cada maravilha natural, um marco que ocupa o hexágono inteiro.
 * Só aparecem os recursos que quem joga conhece (`visibleResource` com as tecnologias dele).
 * Uma malha só, com cores por vértice; refeita quando a assinatura muda.
 */

type Put = (dx: number, dz: number, fn: () => void, ry?: number, s?: number) => void;

/** Quais recursos e maravilhas aparecem para estas tecnologias (assinatura da malha). */
export function landmarkSignature(state: GameState, techs?: readonly string[]): string {
  const cities = new Set(state.cities.map((c) => c.pos));
  const parts: string[] = [];
  state.map.tiles.forEach((t, i) => {
    const r = visibleResource(t, techs);
    if (!t.wonder && !r) return;
    parts.push(`${i}:${t.wonder ?? ''}:${r ?? ''}:${t.improvement ?? ''}:${t.district ?? ''}:${cities.has(i) ? 1 : 0}`);
  });
  return parts.join('|');
}

// ——— peças ———

/** Bicho de quatro patas: corpo, cabeça, patas (frente = +x). */
function beast(k: Kit, body: string, len: number, h: number, head: string, opts: { spots?: string; antlers?: boolean; tail?: string; mane?: string } = {}): void {
  const w = len * 0.48;
  const leg = h * 0.55;
  for (const [x, z] of [
    [len * 0.32, w * 0.3],
    [len * 0.32, -w * 0.3],
    [-len * 0.32, w * 0.3],
    [-len * 0.32, -w * 0.3],
  ])
    k.box(len * 0.12, leg, len * 0.12, '#3a2c22', x, 0, z);
  k.box(len, h * 0.5, w, body, 0, leg, 0);
  if (opts.spots) {
    k.box(len * 0.3, h * 0.52, w * 1.02, opts.spots, -len * 0.12, leg - 0.01, 0);
    k.box(len * 0.18, h * 0.3, w * 1.02, opts.spots, len * 0.25, leg + h * 0.15, 0);
  }
  if (opts.mane) k.box(len * 0.22, h * 0.25, w * 0.25, opts.mane, len * 0.42, leg + h * 0.45, 0, 0, 0, -0.5);
  k.box(len * 0.3, h * 0.36, w * 0.7, head, len * 0.6, leg + h * 0.32, 0, 0, 0, opts.mane ? -0.4 : 0);
  if (opts.tail) k.box(len * 0.1, h * 0.4, len * 0.08, opts.tail, -len * 0.52, leg + h * 0.05, 0, 0, 0, 0.3);
  if (opts.antlers)
    for (const z of [-0.5, 0.5]) {
      k.cyl(0.12, 0.16, h * 0.6, '#d8c7a4', len * 0.62, leg + h * 0.6, z * w * 0.5, 4, z * 0.7, 0);
      k.cyl(0.1, 0.12, h * 0.3, '#d8c7a4', len * 0.7, leg + h * 0.85, z * w * 0.7, 4, z * 1.2, -0.6);
    }
}

function rock(k: Kit, r: number, color: string, x = 0, y = 0, z = 0, squash = 0.7): void {
  k.push(x, y, z, 0, 1);
  k.add(new THREE.IcosahedronGeometry(r, 0).scale(1, squash, 1), color, 0, r * squash * 0.55, 0);
  k.pop();
}

function shrub(k: Kit, r: number, color: string, x = 0, z = 0): void {
  k.add(new THREE.IcosahedronGeometry(r, 0).scale(1, 0.75, 1), color, x, r * 0.6, z);
}

function tree(k: Kit, h: number, crown: string, x = 0, z = 0, trunk = '#6b4a2b'): void {
  k.cyl(h * 0.06, h * 0.09, h * 0.55, trunk, x, 0, z, 5);
  k.add(new THREE.IcosahedronGeometry(h * 0.3, 0).scale(1, 0.8, 1), crown, x, h * 0.7, z);
}

function crystal(k: Kit, r: number, h: number, color: string, x: number, z: number, tilt: number, ry: number): void {
  k.add(new THREE.OctahedronGeometry(1, 0).scale(r, h, r), color, x, h * 0.6, z, tilt, ry, tilt * 0.5);
}

// ——— recursos ———

function resource(k: Kit, id: string, i: number, put: Put, pack: Pack | null): void {
  const R = (n: number) => rnd(i, 700 + n);
  const ring = (n: number, r0: number, r1: number, fn: (m: number) => void, scale = 1) => {
    for (let m = 0; m < n; m++) {
      const a = (m / n) * Math.PI * 2 + R(m) * 0.9;
      const r = r0 + (r1 - r0) * R(m + 20);
      put(Math.cos(a) * r, Math.sin(a) * r, () => fn(m), R(m + 40) * Math.PI * 2, scale * (0.85 + 0.3 * R(m + 60)));
    }
  };
  switch (id) {
    case 'wheat':
      ring(3, 8, 15, () => {
        k.box(9, 0.4, 6, '#c9a24a', 0, 0, 0);
        for (let x = -3.5; x <= 3.5; x += 1.4) for (let z = -2.2; z <= 2.2; z += 1.4) k.cone(0.6, 3.4, '#f2d462', x, 0.3, z, 4);
      });
      break;
    case 'rice':
      ring(3, 8, 14, (m) => {
        k.box(10, 0.5, 7, '#6d5a3a', 0, 0, 0);
        k.box(9, 0.55, 6, '#a6dcd6', 0, 0.05, 0);
        for (let x = -3.5; x <= 3.5; x += 1.6) for (let z = -2.2; z <= 2.2; z += 1.5) k.cone(0.4, 1.6 + (m % 2) * 0.3, '#7cc24a', x, 0.4, z, 4);
      });
      break;
    case 'cattle':
      ring(3, 6, 14, (m) => beast(k, m % 2 ? '#f1ede4' : '#7a4f2e', 4.2, 3, m % 2 ? '#f1ede4' : '#5c3a20', { spots: m % 2 ? '#2b241e' : undefined, tail: '#2b241e' }));
      break;
    case 'sheep':
      ring(4, 6, 14, () => {
        for (const [x, z] of [
          [1.4, 0.6],
          [1.4, -0.6],
          [-1, 0.6],
          [-1, -0.6],
        ])
          k.box(0.35, 1, 0.35, '#2b241e', x, 0, z);
        k.add(new THREE.IcosahedronGeometry(1.6, 1).scale(1.25, 0.9, 1), '#f4f1e8', 0, 1.9, 0);
        k.box(1, 1.1, 0.9, '#2b241e', 2, 2, 0);
      });
      break;
    case 'deer':
      ring(2, 6, 12, () => beast(k, '#9a6a3c', 4, 3.4, '#8a5c32', { antlers: true, tail: '#f2ece0' }));
      break;
    case 'bananas':
      ring(4, 7, 15, () => {
        k.cyl(0.45, 0.6, 6, '#7a8a3a', 0, 0, 0, 5);
        for (let n = 0; n < 5; n++) {
          const a = (n / 5) * Math.PI * 2;
          k.add(new THREE.BoxGeometry(5, 0.2, 1.6), '#4f9a34', Math.cos(a) * 2.2, 6, Math.sin(a) * 2.2, 0, -a, 0.45);
        }
        k.ball(0.9, '#f2d43a', 0.6, 4.6, 0.6);
        k.ball(0.8, '#e6c42e', -0.5, 4.2, 0.5);
      });
      break;
    case 'stone':
      ring(4, 6, 14, (m) => {
        rock(k, 3 + (m % 2), '#bdb6a8');
        rock(k, 1.8, '#d6d0c4', 2.6, 0, 1.4);
      });
      break;
    case 'copper':
      ring(3, 6, 13, () => {
        rock(k, 3.4, '#b46a3a', 0, 0, 0, 0.8);
        rock(k, 2, '#5fa98a', 2.4, 0.3, 1.5);
        rock(k, 1.6, '#c97b42', -2.4, 0, -1);
      });
      break;
    case 'fish':
      ring(5, 5, 15, () => {
        k.add(new THREE.IcosahedronGeometry(1.2, 0).scale(1.8, 0.6, 0.7), '#b9d3e4', 0, 0.4, 0);
        k.cone(0.8, 1.2, '#9bbcd2', -2.4, 0.4, 0, 4, 0, Math.PI / 2);
        k.add(new THREE.TorusGeometry(2.6, 0.18, 4, 16), '#e8f4fb', 0, 0.05, 0, Math.PI / 2);
      });
      break;
    case 'crabs':
      put(5, -3, () => {
        k.add(new THREE.CylinderGeometry(9, 11, 1.4, 8), '#e6d29a', 0, 0.4, 0);
        for (let m = 0; m < 4; m++) {
          const x = -5 + m * 3.3;
          const z = R(m) * 4 - 2;
          k.add(new THREE.IcosahedronGeometry(1, 0).scale(1.2, 0.5, 1), '#d2452c', x, 1.6, z);
          k.ball(0.45, '#e0573a', x + 1.2, 1.6, z + 0.9);
          k.ball(0.45, '#e0573a', x + 1.2, 1.6, z - 0.9);
        }
      });
      break;
    // ——— luxo ———
    case 'spices':
      ring(5, 6, 15, () => {
        shrub(k, 2.2, '#2f6b2a');
        for (let n = 0; n < 5; n++) k.cone(0.35, 1.2, '#d8301e', Math.cos(n) * 1.6, 1.2 + (n % 2) * 0.6, Math.sin(n) * 1.6, 4, Math.PI);
      });
      break;
    case 'wine':
      ring(3, 8, 14, () => {
        for (let r = -1; r <= 1; r++) {
          k.box(9, 2, 1, '#4f7a2c', 0, 0.6, r * 2.6);
          for (let x = -4; x <= 4; x += 2) k.ball(0.55, '#6a2a78', x, 1.4, r * 2.6 + 0.7);
          for (const x of [-4.8, 4.8]) k.cyl(0.18, 0.18, 3, '#6b4a2b', x, 0, r * 2.6, 4);
        }
      });
      break;
    case 'incense':
      ring(3, 7, 14, (m) => {
        k.cyl(0.4, 0.7, 3, '#7a5a3a', 0, 0, 0, 5, 0, 0.25);
        k.add(new THREE.IcosahedronGeometry(2.4, 0).scale(1.3, 0.5, 1.1), '#8a9a52', 0.6, 3.6, 0);
        if (m === 0) {
          k.cyl(1, 0.7, 0.8, '#b8893a', 4, 0, 2, 7);
          for (let n = 0; n < 4; n++) k.ball(0.6 + n * 0.25, '#e8e4dc', 4 + n * 0.3, 1.4 + n * 1.3, 2);
        }
      });
      break;
    case 'silk':
      ring(3, 7, 14, () => {
        tree(k, 8, '#3f7a36');
        for (let n = 0; n < 6; n++) k.add(new THREE.IcosahedronGeometry(0.45, 0).scale(1, 1.5, 1), '#f7f3ea', Math.cos(n) * 2, 5 + (n % 3) * 0.8, Math.sin(n) * 2);
      });
      break;
    case 'cotton':
      ring(3, 8, 14, () => {
        for (let x = -4; x <= 4; x += 2) for (let z = -2.4; z <= 2.4; z += 2.4) {
          shrub(k, 0.9, '#4f7a36', x, z);
          k.ball(0.6, '#fbfaf5', x + 0.3, 1.5, z + 0.2);
          k.ball(0.5, '#fbfaf5', x - 0.4, 1.2, z - 0.3);
        }
      });
      break;
    case 'salt':
      put(4, -3, () => {
        for (let n = 0; n < 4; n++) k.add(new THREE.CylinderGeometry(4.5, 4.5, 0.4, 6), n % 2 ? '#f3f1ec' : '#e6eef2', -6 + n * 4.5, 0.1, (n % 2) * 3 - 1.5);
        for (let n = 0; n < 3; n++) k.cone(1.6, 2.4, '#fbfbf8', -4 + n * 4.5, 0.3, 4.5, 6);
      });
      break;
    case 'gems':
      ring(3, 6, 13, (m) => {
        rock(k, 3, '#7a7268', 0, 0, 0, 0.6);
        const cols = ['#d23fb0', '#3fc2d2', '#8a4ff0'];
        for (let n = 0; n < 5; n++) crystal(k, 0.7, 2.2 + n * 0.3, cols[(m + n) % 3], Math.cos(n * 1.3) * 1.6, Math.sin(n * 1.3) * 1.6, (n - 2) * 0.25, n);
      });
      break;
    case 'dyes':
      ring(6, 5, 15, (m) => {
        shrub(k, 1.6, '#3d7a34');
        const cols = ['#d6283a', '#2a5fd6', '#f0c020', '#8a2ad6'];
        for (let n = 0; n < 5; n++) k.ball(0.5, cols[(m + n) % 4], Math.cos(n * 1.25) * 1.2, 1.6 + (n % 2) * 0.4, Math.sin(n * 1.25) * 1.2);
      });
      break;
    case 'furs':
      ring(2, 6, 13, () => {
        beast(k, '#d8672a', 3.4, 2.2, '#d8672a', { tail: '#f4efe6' });
        k.cone(0.4, 0.9, '#d8672a', 2.1, 2.2, 0.35, 4);
        k.cone(0.4, 0.9, '#d8672a', 2.1, 2.2, -0.35, 4);
      });
      break;
    case 'pearls':
      ring(4, 6, 14, () => {
        k.add(new THREE.SphereGeometry(1.8, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.4, 1), '#8a8c94', 0, 0, 0);
        k.add(new THREE.SphereGeometry(1.8, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.4, 1), '#a6a8b0', -0.6, 0.6, 0, 0, 0, 1.1);
        k.ball(0.6, '#fbf7f0', 0.2, 0.9, 0, 1);
      });
      break;
    case 'amber':
      ring(3, 7, 14, () => {
        k.cyl(1.2, 1.5, 3, '#6b4a2b', 0, 0, 0, 7);
        for (let n = 0; n < 3; n++) k.add(new THREE.IcosahedronGeometry(0.7, 0).scale(1, 1.4, 1), '#ffb22e', Math.cos(n * 2) * 1.3, 1 + n * 0.7, Math.sin(n * 2) * 1.3);
        k.ball(0.9, '#ffc84a', 2.4, 0.5, 1);
      });
      break;
    // ——— estratégicos ———
    case 'horses': {
      const horse = pack?.get('horse');
      ring(3, 6, 14, (m) => {
        if (horse) {
          const s = 7 / Math.max(horse.max[0] - horse.min[0], horse.max[2] - horse.min[2]);
          k.model(horse, 0, -horse.min[1] * s, 0, 0, s);
        } else beast(k, m % 2 ? '#6b4128' : '#2e2420', 4.6, 4, m % 2 ? '#5a3520' : '#262020', { mane: '#1c1612', tail: '#1c1612' });
      });
      break;
    }
    case 'iron':
      ring(3, 6, 13, () => {
        rock(k, 3.2, '#5a4f4a', 0, 0, 0, 0.8);
        rock(k, 1.6, '#8a3a2a', 2.4, 0.4, 1);
        rock(k, 1.4, '#8a3a2a', -2.2, 0.2, -1.2);
      });
      break;
    case 'niter':
      ring(5, 5, 15, () => {
        k.add(new THREE.CylinderGeometry(2.4, 2.8, 0.4, 7), '#e9e6da', 0, 0.1, 0);
        k.add(new THREE.IcosahedronGeometry(0.9, 0).scale(1, 0.6, 1), '#fdfcf6', 0.5, 0.6, 0.2);
      });
      break;
    case 'coal':
      ring(3, 6, 13, () => {
        for (let n = 0; n < 5; n++) rock(k, 1.2 + (n % 2) * 0.5, '#1c1c1e', Math.cos(n * 1.3) * 1.6, 0, Math.sin(n * 1.3) * 1.6, 0.8);
        rock(k, 1.6, '#2a2a2c', 0, 0.8, 0, 0.8);
      });
      break;
    case 'oil':
      put(5, -3, () => {
        k.add(new THREE.CylinderGeometry(6, 6.5, 0.4, 10).scale(1.3, 1, 1), '#121214', 0, 0.15, 0);
        k.add(new THREE.CylinderGeometry(2.5, 2.5, 0.42, 8), '#2c2c40', 2, 0.16, -1);
        for (let n = 0; n < 3; n++) k.ball(0.45, '#2a2a2e', -2 + n * 2, 0.5, 1.5 - n);
      });
      break;
    case 'aluminum':
      ring(3, 6, 13, () => {
        for (let n = 0; n < 4; n++) k.add(new THREE.BoxGeometry(1.6, 2.6, 1.6), n % 2 ? '#c6ccd2' : '#a9b0b8', Math.cos(n * 1.6) * 1.6, 1, Math.sin(n * 1.6) * 1.6, 0.3 * n, n, 0.2);
      });
      break;
    case 'uranium':
      ring(3, 6, 13, () => {
        rock(k, 2.8, '#3e4038', 0, 0, 0, 0.7);
        for (let n = 0; n < 4; n++) crystal(k, 0.55, 2 + n * 0.3, '#7cff4a', Math.cos(n * 1.6) * 1.4, Math.sin(n * 1.6) * 1.4, (n - 1.5) * 0.3, n);
      });
      break;
  }
}

// ——— maravilhas naturais ———

function naturalWonder(k: Kit, id: string, i: number, put: Put): void {
  const R = (n: number) => rnd(i, 900 + n);
  switch (id) {
    case 'aurenthal': // cume dourado sobre a montanha
      put(0, 0, () => {
        k.cone(14, 20, '#b8923a', 0, -16, 0, 5);
        k.cone(9, 16, '#e0b44a', 1, -6, 0.5, 5);
        k.cone(4, 9, '#ffe69a', 1.2, 6, 0.6, 5);
        for (let n = 0; n < 4; n++) crystal(k, 1, 3, '#fff2b8', Math.cos(n * 1.7) * 6, Math.sin(n * 1.7) * 6, 0.3, n);
      });
      break;
    case 'myr-mirror': // lago espelhado
      put(0, 0, () => {
        k.add(new THREE.CylinderGeometry(22, 23, 0.6, 24), '#8a8270', 0, -0.2, 0);
        k.add(new THREE.CylinderGeometry(20, 20, 0.6, 24), '#5fa8cf', 0, 0.15, 0);
        k.add(new THREE.CylinderGeometry(11, 11, 0.62, 20), '#a9dcf2', 3, 0.16, -4);
        k.add(new THREE.CylinderGeometry(4, 4, 0.64, 14), '#e8f7fd', 6, 0.17, -6);
        for (let n = 0; n < 12; n++) {
          const a = (n / 12) * Math.PI * 2;
          if (n % 3 === 0) rock(k, 1.5, '#9a9488', Math.cos(a) * 21, 0, Math.sin(a) * 21);
          else for (let r = 0; r < 3; r++) k.cyl(0.12, 0.15, 2.5 + r * 0.4, '#6a8a3a', Math.cos(a) * 20.5 + r * 0.4, 0, Math.sin(a) * 20.5, 3);
        }
        k.add(new THREE.CylinderGeometry(3.4, 4, 1, 7), '#7aa04a', -5, 0.2, 5);
        tree(k, 7, '#3f7a36', -5, 5);
      });
      break;
    case 'thousand-voices': // cânion de pedra rubra
      put(0, 0, () => {
        const cols = ['#b5482a', '#c9643a', '#a33a24', '#d8804a'];
        for (const side of [-1, 1])
          for (let n = 0; n < 4; n++) {
            const z = -18 + n * 11 + R(n) * 3;
            const h = 9 + R(n + side * 10 + 20) * 7;
            const x = side * (9 + R(n + 30) * 4);
            for (let l = 0; l < 3; l++) k.add(new THREE.CylinderGeometry(4.6 - l * 0.7, 5 - l * 0.7, h / 3, 6), cols[(n + l) % 4], x, (h / 3) * (l + 0.5), z);
          }
        k.box(5, 0.4, 40, '#c9a46a', 0, 0, 0);
      });
      break;
    case 'ilwen-grove': // árvores ancestrais
      for (const [dx, dz, h] of [
        [-8, -5, 24],
        [9, -3, 21],
        [0, 9, 26],
      ] as const)
        put(dx, dz, () => {
          k.cyl(1.6, 3.2, h * 0.6, '#5a3c24', 0, 0, 0, 7);
          for (let r = 0; r < 4; r++) k.add(new THREE.BoxGeometry(5, 1, 1), '#5a3c24', Math.cos(r * 1.6) * 2.5, 0.4, Math.sin(r * 1.6) * 2.5, 0, -r * 1.6, -0.3);
          k.add(new THREE.IcosahedronGeometry(h * 0.32, 1).scale(1, 0.7, 1), '#2f6b3a', 0, h * 0.72, 0);
          k.add(new THREE.IcosahedronGeometry(h * 0.2, 0), '#3f8a46', h * 0.15, h * 0.9, -h * 0.1);
          for (let n = 0; n < 5; n++) k.ball(0.7, '#f6e27a', Math.cos(n * 1.3) * h * 0.28, h * 0.62, Math.sin(n * 1.3) * h * 0.28);
        });
      break;
    case 'corvalis-springs': // terraços de travertino e gêiser
      put(0, 0, () => {
        for (let l = 0; l < 4; l++) {
          k.add(new THREE.CylinderGeometry(18 - l * 4, 19 - l * 4, 1.4, 9), '#f1ece0', 2 - l, l * 1.4, -l);
          k.add(new THREE.CylinderGeometry(16 - l * 4, 16 - l * 4, 1.42, 9), '#5ec8d6', 2 - l, l * 1.4 + 0.02, -l);
        }
        for (let n = 0; n < 7; n++) k.ball(1.4 + n * 0.35, '#f4f8fa', -1 + R(n) * 0.8, 7 + n * 2.6, -3 + R(n + 9) * 0.8, 1);
      });
      break;
    case 'tessarim-reef': // corais coloridos à flor da água
      put(0, 0, () => {
        const cols = ['#ff6f91', '#ffa94d', '#a46fff', '#3fd2c7', '#ffd84d'];
        for (let n = 0; n < 22; n++) {
          const a = R(n) * Math.PI * 2;
          const r = 4 + R(n + 30) * 18;
          const x = Math.cos(a) * r;
          const z = Math.sin(a) * r;
          if (n % 3 === 0) for (let b = 0; b < 3; b++) k.cyl(0.5, 0.7, 3.6, cols[n % 5], x + b * 0.6 - 0.6, -1.4, z, 4, (b - 1) * 0.35, 0);
          else k.add(new THREE.IcosahedronGeometry(2.2 + R(n + 60) * 1.4, 0).scale(1, 0.55, 1), cols[n % 5], x, -0.3, z);
        }
      });
      break;
    case 'zhar-monolith': // pedra negra perfeita
      put(0, 0, () => {
        k.add(new THREE.CylinderGeometry(12, 13, 1.2, 8), '#a59a86', 0, 0.2, 0);
        k.box(5, 28, 2, '#121216', 0, 0.8, 0);
        for (let n = 0; n < 6; n++) {
          const a = (n / 6) * Math.PI * 2;
          k.box(1.6, 4 + (n % 2) * 2, 1.2, '#8f8676', Math.cos(a) * 16, 0, Math.sin(a) * 16, a);
        }
      });
      break;
    case 'kallis-pillars': // dois pilares no mar
      put(0, 0, () => {
        for (const [x, z, h] of [
          [-7, -2, 30],
          [7, 3, 26],
        ] as const) {
          k.add(new THREE.CylinderGeometry(3.2, 5.6, h, 7), '#8a8072', x, h / 2 - 3, z);
          k.add(new THREE.CylinderGeometry(3.4, 3.2, 2, 7), '#5f8a3a', x, h - 2, z);
          k.add(new THREE.TorusGeometry(6, 0.4, 4, 18), '#f2f8fb', x, 0.1, z, Math.PI / 2);
        }
        k.cyl(0.6, 0.8, 3, '#e8e0d0', -7, 27, -2, 6);
        k.ball(0.9, '#ffe27a', -7, 30.4, -2);
      });
      break;
    case 'frostveil': // véu glacial
      put(0, 0, () => {
        for (let n = 0; n < 9; n++) {
          const x = -18 + n * 4.5;
          const z = Math.sin(n * 0.9) * 5;
          const h = 14 + Math.sin(n * 1.7) * 6 + R(n) * 4;
          k.box(4.4, h, 1.2, n % 2 ? '#bfe6f4' : '#9fd6ee', x, 0, z, Math.cos(n * 0.9) * 0.5);
          k.cone(1.2, 3 + R(n + 9) * 3, '#e8f7fd', x + 1.5, 0, z + 3, 5);
        }
      });
      break;
  }
}

export function buildLandmarks(field: TerrainField, state: GameState, mat: THREE.Material, techs: readonly string[] | undefined, pack: Pack | null): THREE.Mesh | null {
  const k = new Kit();
  const cities = new Set(state.cities.map((c) => c.pos));
  state.map.tiles.forEach((t, i) => {
    const c = tileCenter(state, i);
    const water = t.terrain === 'ocean' || t.terrain === 'coast';
    const put = (ox: number, oz: number, base: number, scale: number): Put => (dx, dz, fn, ry = 0, s = 1) => {
      const x = c.x + ox + dx * scale;
      const z = c.y + oz + dz * scale;
      const y = water ? WATER_LEVEL : Math.max(WATER_LEVEL, field.height(x, z) - 0.25);
      k.push(x, y + base, z, ry, s * scale);
      fn();
      k.pop();
    };
    if (t.wonder) {
      naturalWonder(k, t.wonder, i, put(0, 0, 0, 1));
      return;
    }
    const r = visibleResource(t, techs);
    if (!r || !RESOURCE_BY_ID[r] || cities.has(i) || t.district || t.builtWonder) return;
    // com melhoria, a cena encolhe para o lado oposto ao da construção
    const improved = !!t.improvement && t.improvement !== 'farm';
    resource(k, r, i, improved ? put(9, -8, 0, 0.8) : put(0, 0, 0, 1.35), pack);
  });
  const m = k.build();
  if (!m.neutral) return null;
  m.neutral.computeBoundingSphere();
  const mesh = new THREE.Mesh(m.neutral, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** Número de vértices da cena de um recurso ou maravilha (testes: toda entrada dos dados tem cena). */
export function sceneVertexCount(kind: 'resource' | 'wonder', id: string): number {
  const k = new Kit();
  const put: Put = (dx, dz, fn, ry = 0, s = 1) => {
    k.push(dx, 0, dz, ry, s);
    fn();
    k.pop();
  };
  if (kind === 'resource') resource(k, id, 1, put, null);
  else naturalWonder(k, id, 1, put);
  return k.build().neutral?.attributes.position.count ?? 0;
}
