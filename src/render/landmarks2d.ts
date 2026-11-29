/**
 * Arte 2D própria de cada recurso e maravilha natural, desenhada no hexágono (coordenadas de
 * mundo, HEX_SIZE = 32). Complementa os ícones redondos: o recurso "aparece" no terreno.
 * `rand(k)` dá variação estável por hexágono.
 */

type Ctx = CanvasRenderingContext2D;
type Rand = (k: number) => number;

function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, color: string, rot = 0): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  ctx.fill();
}

function poly(ctx: Ctx, pts: number[], color: string): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(pts[0], pts[1]);
  for (let k = 2; k < pts.length; k += 2) ctx.lineTo(pts[k], pts[k + 1]);
  ctx.closePath();
  ctx.fill();
}

/** Pontos de um "canteiro" à esquerda/abaixo do centro (o ícone fica em cima à direita). */
const SPOTS: [number, number][] = [
  [-12, 4],
  [-4, 12],
  [6, 10],
  [-14, -6],
  [12, 2],
];

function animal(ctx: Ctx, x: number, y: number, body: string, head: string, s = 1, flip = false): void {
  const d = flip ? -1 : 1;
  ctx.fillStyle = '#3a2c22';
  for (const lx of [-2.6, 2.2]) ctx.fillRect(x + lx * s, y + 1.4 * s, 0.9 * s, 2.4 * s);
  ellipse(ctx, x, y, 4 * s, 2.2 * s, body);
  ellipse(ctx, x + d * 4.2 * s, y - 1.4 * s, 1.6 * s, 1.3 * s, head);
}

export function drawResourceArt(ctx: Ctx, id: string, x: number, y: number, rand: Rand): void {
  const at = (k: number): [number, number] => [x + SPOTS[k][0], y + SPOTS[k][1]];
  switch (id) {
    case 'wheat':
    case 'rice':
      for (let r = 0; r < 3; r++) {
        const [sx, sy] = at(r);
        ctx.fillStyle = id === 'rice' ? 'rgba(120, 190, 200, 0.85)' : 'rgba(150, 110, 50, 0.6)';
        ctx.fillRect(sx - 6, sy - 3, 12, 6);
        ctx.strokeStyle = id === 'rice' ? '#6cbf3a' : '#e8c75a';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let n = -5; n <= 5; n += 2.5) {
          ctx.moveTo(sx + n, sy + 2.5);
          ctx.lineTo(sx + n + 0.5, sy - 3.5);
        }
        ctx.stroke();
      }
      break;
    case 'cattle':
      for (let r = 0; r < 3; r++) {
        const [sx, sy] = at(r);
        animal(ctx, sx, sy, r % 2 ? '#f1ede4' : '#7a4f2e', r % 2 ? '#2b241e' : '#5c3a20', 1, rand(r) < 0.5);
      }
      break;
    case 'sheep':
      for (let r = 0; r < 4; r++) {
        const [sx, sy] = at(r);
        animal(ctx, sx, sy, '#f6f3ea', '#2b241e', 0.85, rand(r) < 0.5);
      }
      break;
    case 'horses':
      for (let r = 0; r < 3; r++) {
        const [sx, sy] = at(r);
        animal(ctx, sx, sy, r % 2 ? '#6b4128' : '#2e2420', r % 2 ? '#5a3520' : '#262020', 1.05, rand(r) < 0.5);
      }
      break;
    case 'deer':
    case 'furs':
      for (let r = 0; r < 2; r++) {
        const [sx, sy] = at(r);
        animal(ctx, sx, sy, id === 'deer' ? '#9a6a3c' : '#d8672a', id === 'deer' ? '#8a5c32' : '#d8672a', 0.95, r === 1);
        if (id === 'deer') {
          ctx.strokeStyle = '#d8c7a4';
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          const hx = sx + (r === 1 ? -4 : 4);
          ctx.moveTo(hx, sy - 2.5);
          ctx.lineTo(hx - 1.5, sy - 6);
          ctx.moveTo(hx, sy - 2.5);
          ctx.lineTo(hx + 1.5, sy - 6);
          ctx.stroke();
        } else ellipse(ctx, sx - 4.5, sy - 0.5, 1.6, 1, '#f4efe6');
      }
      break;
    case 'bananas':
    case 'spices':
    case 'dyes':
    case 'cotton':
    case 'silk':
    case 'incense':
    case 'amber': {
      const fruit: Record<string, string[]> = {
        bananas: ['#f2d43a'],
        spices: ['#d8301e'],
        dyes: ['#d6283a', '#2a5fd6', '#f0c020', '#8a2ad6'],
        cotton: ['#fbfaf5'],
        silk: ['#f7f3ea'],
        incense: ['#e8e4dc'],
        amber: ['#ffb22e'],
      };
      const leaf = id === 'incense' ? '#8a9a52' : id === 'amber' ? '#6b4a2b' : id === 'bananas' ? '#4f9a34' : '#3d7a34';
      for (let r = 0; r < 4; r++) {
        const [sx, sy] = at(r);
        ellipse(ctx, sx, sy, id === 'amber' ? 2.6 : 4, id === 'amber' ? 2.6 : 3, leaf);
        const cols = fruit[id];
        for (let n = 0; n < 3; n++) ellipse(ctx, sx - 2 + n * 2, sy - 1 + (n % 2) * 1.6, 1.1, 1.1, cols[(r + n) % cols.length]);
      }
      break;
    }
    case 'wine':
      for (let r = 0; r < 3; r++) {
        const sy = y - 2 + r * 6;
        ctx.fillStyle = '#4f7a2c';
        ctx.fillRect(x - 16, sy - 1.5, 18, 3);
        for (let n = 0; n < 5; n++) ellipse(ctx, x - 14 + n * 3.6, sy + 1.6, 1, 1, '#6a2a78');
      }
      break;
    case 'stone':
    case 'copper':
    case 'iron':
    case 'coal':
    case 'aluminum':
    case 'gems':
    case 'uranium': {
      const base: Record<string, string> = { stone: '#bdb6a8', copper: '#b46a3a', iron: '#5a4f4a', coal: '#1c1c1e', aluminum: '#b8bec6', gems: '#7a7268', uranium: '#3e4038' };
      const accent: Record<string, string> = { copper: '#5fa98a', iron: '#8a3a2a', gems: '#d23fb0', uranium: '#7cff4a', aluminum: '#e6eaee' };
      for (let r = 0; r < 3; r++) {
        const [sx, sy] = at(r);
        poly(ctx, [sx - 5, sy + 3, sx - 3, sy - 3, sx + 2, sy - 4, sx + 5, sy + 3], base[id]);
        if (accent[id]) {
          if (id === 'gems' || id === 'uranium') {
            poly(ctx, [sx - 1, sy - 2, sx, sy - 7, sx + 1, sy - 2], accent[id]);
            poly(ctx, [sx + 1.5, sy - 2, sx + 3, sy - 5.5, sx + 3.5, sy - 1.5], id === 'gems' ? '#3fc2d2' : accent[id]);
          } else ellipse(ctx, sx + 1, sy, 1.6, 1.1, accent[id]);
        }
      }
      break;
    }
    case 'salt':
    case 'niter':
      for (let r = 0; r < 4; r++) {
        const [sx, sy] = at(r);
        ctx.fillStyle = 'rgba(250, 250, 244, 0.9)';
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          ctx.lineTo(sx + Math.cos(a) * 4.5, sy + Math.sin(a) * 3);
        }
        ctx.fill();
        if (id === 'salt') poly(ctx, [sx - 1.5, sy, sx, sy - 3, sx + 1.5, sy], '#ffffff');
      }
      break;
    case 'oil':
      ellipse(ctx, x - 6, y + 6, 10, 5, '#121214');
      ellipse(ctx, x - 3, y + 5, 3, 1.5, '#3a3a52');
      break;
    case 'fish':
      for (let r = 0; r < 4; r++) {
        const [sx, sy] = at(r);
        ellipse(ctx, sx, sy, 3, 1.3, 'rgba(200, 225, 240, 0.9)');
        poly(ctx, [sx - 3, sy, sx - 5, sy - 1.5, sx - 5, sy + 1.5], 'rgba(170, 205, 225, 0.9)');
      }
      break;
    case 'crabs':
      ellipse(ctx, x - 4, y + 6, 12, 6, '#e6d29a');
      for (let r = 0; r < 3; r++) {
        ellipse(ctx, x - 10 + r * 6, y + 6, 1.8, 1.2, '#d2452c');
        ellipse(ctx, x - 8.4 + r * 6, y + 4.8, 0.7, 0.7, '#e0573a');
      }
      break;
    case 'pearls':
      for (let r = 0; r < 3; r++) {
        const [sx, sy] = at(r);
        ellipse(ctx, sx, sy, 3.2, 2, '#9a9ca4');
        ellipse(ctx, sx, sy - 0.4, 1.1, 1.1, '#fbf7f0');
      }
      break;
  }
}

export function drawWonderArt(ctx: Ctx, id: string, x: number, y: number, rand: Rand): void {
  switch (id) {
    case 'aurenthal':
      poly(ctx, [x - 16, y + 14, x, y - 22, x + 16, y + 14], '#b8923a');
      poly(ctx, [x - 7, y + 14, x + 2, y - 14, x + 12, y + 14], '#e0b44a');
      poly(ctx, [x - 4, y - 10, x, y - 22, x + 4, y - 10], '#fff2b8');
      break;
    case 'myr-mirror':
      ellipse(ctx, x, y + 2, 21, 15, '#8a8270');
      ellipse(ctx, x, y + 2, 19, 13, '#cfe6f4');
      ellipse(ctx, x + 4, y - 1, 9, 5, '#f2fafd');
      ellipse(ctx, x - 7, y + 7, 3.5, 2.5, '#5f8a3a');
      break;
    case 'thousand-voices':
      for (const side of [-1, 1])
        for (let n = 0; n < 3; n++) {
          const bx = x + side * 11;
          const by = y - 12 + n * 11;
          poly(ctx, [bx - 6, by + 6, bx - 5, by - 4, bx + 5, by - 5, bx + 6, by + 6], n % 2 ? '#c9643a' : '#a33a24');
          ctx.fillStyle = '#d8804a';
          ctx.fillRect(bx - 5, by - 1, 10, 1.4);
        }
      ctx.fillStyle = '#c9a46a';
      ctx.fillRect(x - 2.5, y - 18, 5, 36);
      break;
    case 'ilwen-grove':
      for (const [dx, dy, r] of [
        [-8, -2, 10],
        [9, 0, 9],
        [0, 10, 11],
      ] as const) {
        ctx.fillStyle = '#5a3c24';
        ctx.fillRect(x + dx - 2, y + dy, 4, 9);
        ellipse(ctx, x + dx, y + dy - 2, r, r * 0.75, '#2f6b3a');
        for (let n = 0; n < 3; n++) ellipse(ctx, x + dx - 4 + n * 4, y + dy - 3 + (n % 2) * 3, 1, 1, '#f6e27a');
      }
      break;
    case 'corvalis-springs':
      for (let l = 0; l < 3; l++) {
        ellipse(ctx, x - l, y + 6 - l * 5, 17 - l * 4, 9 - l * 2, '#f1ece0');
        ellipse(ctx, x - l, y + 5 - l * 5, 14 - l * 4, 7 - l * 2, '#5ec8d6');
      }
      for (let n = 0; n < 4; n++) ellipse(ctx, x - 2, y - 12 - n * 4, 2.4 + n * 0.7, 2.2 + n * 0.6, 'rgba(244, 248, 250, 0.9)');
      break;
    case 'tessarim-reef': {
      const cols = ['#ff6f91', '#ffa94d', '#a46fff', '#3fd2c7', '#ffd84d'];
      for (let n = 0; n < 14; n++) {
        const a = rand(n) * Math.PI * 2;
        const r = 4 + rand(n + 30) * 16;
        ellipse(ctx, x + Math.cos(a) * r, y + Math.sin(a) * r * 0.8, 2.6, 1.8, cols[n % 5]);
      }
      break;
    }
    case 'zhar-monolith':
      ellipse(ctx, x, y + 10, 14, 6, '#a59a86');
      ctx.fillStyle = '#121216';
      ctx.fillRect(x - 3.5, y - 22, 7, 32);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(x - 3.5, y - 22, 1.5, 32);
      break;
    case 'kallis-pillars':
      for (const [dx, dy, h] of [
        [-7, 4, 30],
        [7, 8, 24],
      ] as const) {
        ellipse(ctx, x + dx, y + dy, 7, 3, 'rgba(242, 248, 251, 0.8)');
        poly(ctx, [x + dx - 5, y + dy, x + dx - 3, y + dy - h, x + dx + 3, y + dy - h, x + dx + 5, y + dy], '#8a8072');
        ellipse(ctx, x + dx, y + dy - h, 3.2, 1.4, '#5f8a3a');
      }
      break;
    case 'frostveil':
      for (let n = 0; n < 6; n++) {
        const bx = x - 16 + n * 6.4;
        const h = 18 + Math.sin(n * 1.7) * 6;
        ctx.fillStyle = n % 2 ? '#bfe6f4' : '#9fd6ee';
        ctx.fillRect(bx, y + 10 - h, 5.6, h);
      }
      break;
  }
}

/** Cor e padrão do chão de cada recurso (hexágono tingido, como um campo/lavra visto de cima). */
const GROUND: Record<string, { color: string; pattern: 'rows' | 'speckle' | 'ripples' | 'flat' }> = {
  wheat: { color: '#e2c255', pattern: 'rows' },
  rice: { color: '#8cc9a8', pattern: 'rows' },
  cattle: { color: '#9cc25a', pattern: 'flat' },
  sheep: { color: '#b4c86a', pattern: 'flat' },
  horses: { color: '#a8c060', pattern: 'flat' },
  deer: { color: '#6f8a3a', pattern: 'flat' },
  bananas: { color: '#5aa040', pattern: 'speckle' },
  stone: { color: '#c9c2b2', pattern: 'speckle' },
  copper: { color: '#c98a5a', pattern: 'speckle' },
  spices: { color: '#a8502e', pattern: 'speckle' },
  wine: { color: '#7a4a7a', pattern: 'rows' },
  incense: { color: '#c9b07a', pattern: 'speckle' },
  silk: { color: '#9ab07a', pattern: 'speckle' },
  cotton: { color: '#e6e2d4', pattern: 'rows' },
  salt: { color: '#f2f0ea', pattern: 'flat' },
  gems: { color: '#a070b8', pattern: 'speckle' },
  dyes: { color: '#c05a8a', pattern: 'speckle' },
  furs: { color: '#c8a070', pattern: 'flat' },
  amber: { color: '#e0a03a', pattern: 'speckle' },
  iron: { color: '#8a5a4a', pattern: 'speckle' },
  niter: { color: '#ece8da', pattern: 'speckle' },
  coal: { color: '#3a3a3c', pattern: 'speckle' },
  oil: { color: '#2a2a30', pattern: 'flat' },
  aluminum: { color: '#c0c6cc', pattern: 'speckle' },
  uranium: { color: '#7ac050', pattern: 'speckle' },
  fish: { color: '#9fd8ee', pattern: 'ripples' },
  crabs: { color: '#e8d6a0', pattern: 'ripples' },
  pearls: { color: '#c8e6f2', pattern: 'ripples' },
};

function hexClip(ctx: Ctx, x: number, y: number, r: number): void {
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 180) * (60 * k - 30);
    ctx.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
  }
  ctx.closePath();
}

/** Chão do recurso: hexágono tingido com padrão (fileiras, pedriscos, ondinhas). */
export function drawResourceGround(ctx: Ctx, id: string, x: number, y: number, rand: Rand): void {
  const g = GROUND[id];
  if (!g) return;
  ctx.save();
  hexClip(ctx, x, y, 29);
  ctx.clip();
  ctx.globalAlpha = 0.42;
  ctx.fillStyle = g.color;
  ctx.fillRect(x - 32, y - 32, 64, 64);
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle = g.color;
  ctx.fillStyle = g.color;
  if (g.pattern === 'rows') {
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (let n = -30; n <= 30; n += 6) {
      ctx.moveTo(x - 32, y + n - 8);
      ctx.lineTo(x + 32, y + n + 8);
    }
    ctx.stroke();
  } else if (g.pattern === 'speckle') {
    for (let n = 0; n < 26; n++) {
      ctx.beginPath();
      ctx.arc(x + (rand(n) - 0.5) * 54, y + (rand(n + 40) - 0.5) * 50, 1.2 + rand(n + 80) * 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (g.pattern === 'ripples') {
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1.2;
    for (let n = 0; n < 5; n++) {
      ctx.beginPath();
      ctx.arc(x + (rand(n) - 0.5) * 36, y + (rand(n + 9) - 0.5) * 32, 3 + rand(n + 20) * 4, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Maravilha natural: hexágono com moldura dourada e brilho suave. */
export function drawWonderGround(ctx: Ctx, x: number, y: number): void {
  ctx.save();
  hexClip(ctx, x, y, 30);
  const gr = ctx.createRadialGradient(x, y, 4, x, y, 32);
  gr.addColorStop(0, 'rgba(255, 226, 140, 0.0)');
  gr.addColorStop(1, 'rgba(255, 210, 100, 0.45)');
  ctx.fillStyle = gr;
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = 'rgba(240, 196, 80, 0.95)';
  ctx.setLineDash([6, 3]);
  ctx.stroke();
  ctx.restore();
}
