// Reads a PNG, gives it a thin border and round corners, and writes it again with 256 colours at most.
import { deflateSync, inflateSync, crc32 } from 'node:zlib';

/** The pixels of a PNG of 8 bits, as red, green, blue, opacity. */
export function decode(file) {
  let at = 8, width = 0, height = 0, channels = 4; const data = [];
  while (at < file.length) {
    const length = file.readUInt32BE(at), type = file.toString('latin1', at + 4, at + 8), body = file.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); channels = { 2: 3, 6: 4 }[body[9]]; if (body[8] !== 8 || !channels || body[12]) throw new Error('not a PNG this tool reads'); }
    if (type === 'IDAT') data.push(body);
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(data)), stride = width * channels, out = Buffer.alloc(width * height * 4, 255);
  let before = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], row = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i < channels ? 0 : row[i - channels], b = before[i], c = i < channels ? 0 : before[i - channels];
      if (filter === 1) row[i] += a; else if (filter === 2) row[i] += b; else if (filter === 3) row[i] += (a + b) >> 1;
      else if (filter === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); row[i] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
    }
    for (let x = 0; x < width; x++) for (let k = 0; k < channels; k++) out[(y * width + x) * 4 + k] = row[x * channels + k];
    before = row;
  }
  return { width, height, data: out };
}

/** A border of one point (two pixels) and round corners, clear outside. */
export function frame({ width, height, data }, { radius = 16, line = 2, colour = [208, 212, 218] } = {}) {
  const out = Buffer.from(data);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const nearX = Math.min(x, width - 1 - x), nearY = Math.min(y, height - 1 - y);
    if (nearX >= radius && nearY >= line && nearX >= line) continue;
    if (nearX >= line && nearY >= line && (nearX >= radius || nearY >= radius)) continue;
    // how much of the pixel is inside the outer shape, and inside the border, on a grid of 4 by 4
    let inside = 0, within = 0;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const px = nearX + (i + 0.5) / 4, py = nearY + (j + 0.5) / 4;
      const far = px < radius && py < radius ? radius - Math.hypot(radius - px, radius - py) : Math.min(px, py);
      if (far >= 0) inside++; if (far >= line) within++;
    }
    const at = (y * width + x) * 4, share = inside ? within / inside : 0;
    for (let k = 0; k < 3; k++) out[at + k] = Math.round(data[at + k] * share + colour[k] * (1 - share));
    out[at + 3] = Math.round((inside / 16) * 255);
    if (!inside) out.fill(0, at, at + 4);
  }
  return { width, height, data: out };
}

/** At most 256 colours: the most used ones as they are, the others gathered by likeness. */
function palette(data) {
  const count = new Map();
  for (let i = 0; i < data.length; i += 4) { const c = data.readUInt32BE(i); count.set(c, (count.get(c) ?? 0) + 1); }
  const all = [...count].sort((a, b) => b[1] - a[1]);
  const parts = (c) => [c >>> 24, (c >>> 16) & 255, (c >>> 8) & 255, c & 255];
  if (all.length <= 256) return { colours: all.map(([c]) => parts(c)), of: new Map(all.map(([c], i) => [c, i])) };
  const kept = all.slice(0, 96).map(([c]) => parts(c));
  const rest = all.slice(96).map(([c, n]) => ({ p: parts(c), n: Math.sqrt(n) }));
  let boxes = [rest];
  const spread = (box) => { let best = [0, 0]; for (let k = 0; k < 4; k++) { let lo = 255, hi = 0; for (const { p } of box) { if (p[k] < lo) lo = p[k]; if (p[k] > hi) hi = p[k]; } if (hi - lo > best[0]) best = [hi - lo, k]; } return best; };
  while (boxes.length < 160) {
    let pick = -1, top = 0, axis = 0;
    boxes.forEach((box, i) => { if (box.length < 2) return; const [size, k] = spread(box); const score = size * Math.sqrt(box.reduce((s, e) => s + e.n, 0)); if (score > top) { top = score; pick = i; axis = k; } });
    if (pick < 0) break;
    const box = boxes[pick].sort((a, b) => a.p[axis] - b.p[axis]); const half = box.reduce((s, e) => s + e.n, 0) / 2; let sum = 0, cut = 0;
    while (cut < box.length - 1 && sum + box[cut].n <= half) sum += box[cut++].n;
    boxes.splice(pick, 1, box.slice(0, Math.max(1, cut)), box.slice(Math.max(1, cut)));
  }
  const mean = (box) => { const n = box.reduce((s, e) => s + e.n, 0); return [0, 1, 2, 3].map((k) => Math.round(box.reduce((s, e) => s + e.p[k] * e.n, 0) / n)); };
  let colours = [...kept, ...boxes.map(mean)];
  const nearest = (p) => { let best = 0, least = Infinity; for (let i = 0; i < colours.length; i++) { const q = colours[i], d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2 + (p[3] - q[3]) ** 2; if (d < least) { least = d; best = i; } } return best; };
  for (let turn = 0; turn < 3; turn++) {
    const groups = colours.map(() => []); for (const e of rest) groups[nearest(e.p)].push(e);
    colours = colours.map((c, i) => (i < kept.length || !groups[i].length ? c : mean(groups[i])));
  }
  return { colours, of: new Map(all.map(([c]) => [c, nearest(parts(c))])) };
}

export function encode({ width, height, data }) {
  const { colours, of } = palette(data);
  const rows = Buffer.alloc((width + 1) * height);
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i += 4) rows[y * (width + 1) + 1 + x] = of.get(data.readUInt32BE(i));
  const chunk = (type, body) => { const b = Buffer.alloc(body.length + 12); b.writeUInt32BE(body.length, 0); b.write(type, 4, 'latin1'); body.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, 8 + body.length)) >>> 0, 8 + body.length); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 3;
  const packed = [1, 2, 3].map((strategy) => deflateSync(rows, { level: 9, memLevel: 9, strategy })).concat(deflateSync(rows, { level: 9, memLevel: 9 })).sort((a, b) => a.length - b.length)[0];
  const file = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('sRGB', Buffer.from([0])),
    chunk('PLTE', Buffer.from(colours.flatMap((c) => c.slice(0, 3)))), chunk('tRNS', Buffer.from(colours.map((c) => c[3]))), chunk('IDAT', packed), chunk('IEND', Buffer.alloc(0))]);
  return { file, width, height };
}
