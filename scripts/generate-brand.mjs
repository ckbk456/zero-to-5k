// Draws every brand asset from one geometry, so the mark never drifts between
// the app icon, launch screen, in-app logo and Android notification.
// Run: node scripts/generate-brand.mjs
// SVG masters go to assets/brand/. PNGs are rendered with a pinned resvg CLI
// fetched by npx (network needed the first time). See docs/brand.md.
import { Buffer } from 'node:buffer';
import { execFile } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { crc32, deflateSync, inflateSync } from 'node:zlib';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RESVG = '@resvg/resvg-js-cli@2.6.2-beta.1';

const COLOR = {
  track: '#163C9E',
  paper: '#F2F5FA',
  white: '#FFFFFF',
  ink: '#0B1D3A',
  start: '#FFC83D', // on track blue and dark backgrounds
  startOnPaper: '#F2AE14', // darker, so it holds up on light backgrounds
};

// The mark, centred on (0, 0): a running track seen from above, which is also
// a zero. Two lanes, leaning forward ten degrees, each with a start block. The
// outer lane starts ahead of the inner one, as on a real track.
const LEAN = Math.tan((10 * Math.PI) / 180);
const LANE = 90;
const GAP = 24;
const KEYLINE = 18;
const BLOCK = 84;
const STRAIGHT = 123; // half the length of the straights
const LANES = [
  { radius: 222, block: -74 },
  { radius: 222 - LANE - GAP, block: 26 },
];
const MARK_HEIGHT = 2 * (STRAIGHT + LANES[0].radius + LANE / 2);

const round = (value) => String(Number(value.toFixed(2)));

function pathPen(scale, dx, dy) {
  const at = (x, y) =>
    `${round((x - y * LEAN) * scale + dx)} ${round(y * scale + dy)}`;
  let d = '';
  return {
    move: (x, y) => (d += `M${at(x, y)}`),
    line: (x, y) => (d += `L${at(x, y)}`),
    curve: (...p) =>
      (d += `C${at(p[0], p[1])} ${at(p[2], p[3])} ${at(p[4], p[5])}`),
    close: () => (d += 'Z'),
    get d() {
      return d;
    },
  };
}

// Returns filled outlines, not strokes: a leaning stroke would change width.
function markPaths({ scale = 1, x = 0, y = 0 } = {}) {
  const k = 0.5522847;
  const lanes = pathPen(scale, x, y);
  const blocks = pathPen(scale, x, y);
  for (const { radius, block } of LANES) {
    const o = radius + LANE / 2;
    const i = radius - LANE / 2;
    const top = block - KEYLINE;
    const bottom = block + BLOCK + KEYLINE;
    const s = STRAIGHT;
    lanes.move(o, top);
    lanes.line(o, -s);
    lanes.curve(o, -s - o * k, o * k, -s - o, 0, -s - o);
    lanes.curve(-o * k, -s - o, -o, -s - o * k, -o, -s);
    lanes.line(-o, s);
    lanes.curve(-o, s + o * k, -o * k, s + o, 0, s + o);
    lanes.curve(o * k, s + o, o, s + o * k, o, s);
    lanes.line(o, bottom);
    lanes.line(i, bottom);
    lanes.line(i, s);
    lanes.curve(i, s + i * k, i * k, s + i, 0, s + i);
    lanes.curve(-i * k, s + i, -i, s + i * k, -i, s);
    lanes.line(-i, -s);
    lanes.curve(-i, -s - i * k, -i * k, -s - i, 0, -s - i);
    lanes.curve(i * k, -s - i, i, -s - i * k, i, -s);
    lanes.line(i, top);
    lanes.close();
    blocks.move(i, block);
    blocks.line(o, block);
    blocks.line(o, block + BLOCK);
    blocks.line(i, block + BLOCK);
    blocks.close();
  }
  return { lanes: lanes.d, blocks: blocks.d };
}

// How far the leaning curves reach sideways from the centre.
const MARK_HALF_WIDTH = (() => {
  const r = LANES[0].radius + LANE / 2;
  return STRAIGHT * LEAN + r * Math.hypot(1, LEAN);
})();

function mark({ height, x, y, lanes, blocks }) {
  const paths = markPaths({ scale: height / MARK_HEIGHT, x, y });
  return `<path fill="${lanes}" d="${paths.lanes}"/><path fill="${blocks}" d="${paths.blocks}"/>`;
}

// "Zero to 5K" in Saira SemiCondensed ExtraBold (SIL OFL 1.1), leaning ten
// degrees like the mark, outlined at a cap height of 100 on a baseline of 0.
const WORDMARK =
  'M72.82 0L5.09 0L8.57 -19.77L55.25 -79.22L20.51 -79.22L24.17 -100L90.45 -100L87.04 -80.67L40 -20.78L76.48 -20.78L72.82 0ZM150.55 -36.92L149.55 -31.25L111.76 -31.25Q110.5 -24.13 110.92 -21.51Q111.33 -18.9 114.1 -18.17Q116.88 -17.44 124.88 -17.44L124.88 -17.44Q130.55 -17.44 144.94 -18.31L144.94 -18.31L141.95 -1.31Q137.7 -0.29 130.3 0.44Q122.91 1.16 115.78 1.16L115.78 1.16Q99.94 1.16 93.41 -2.62Q86.88 -6.4 86.31 -13.88Q85.74 -21.37 88.49 -36.92L88.49 -36.92Q91.2 -52.33 94.44 -59.96Q97.67 -67.59 105.04 -71.44Q112.4 -75.29 127.08 -75.29L127.08 -75.29Q141.76 -75.29 147.46 -71.73Q153.15 -68.17 153.33 -60.9Q153.5 -53.63 150.55 -36.92L150.55 -36.92ZM124.01 -57.85Q120.52 -57.85 118.84 -56.98Q117.16 -56.1 116.15 -53.27Q115.14 -50.44 113.96 -43.75L113.96 -43.75L128.94 -43.75Q130.14 -50.58 130.13 -53.42Q130.12 -56.25 128.81 -57.05Q127.5 -57.85 124.01 -57.85L124.01 -57.85ZM155.23 0L168.3 -74.13L191.85 -74.13L190.25 -61.77L191.56 -61.77Q195.51 -69.33 200.69 -72.31Q205.86 -75.29 213.86 -75.29L213.86 -75.29L209.81 -52.33Q201.81 -52.33 197.12 -50.44Q192.43 -48.55 189.52 -43.6Q186.61 -38.66 184.97 -29.36L184.97 -29.36L179.8 0L155.23 0ZM238.31 1.16Q223.2 1.16 217.09 -2.11Q210.98 -5.38 210.48 -12.86Q209.98 -20.35 212.93 -37.06L212.93 -37.06Q215.88 -53.78 219.01 -61.26Q222.15 -68.75 229.41 -72.02Q236.68 -75.29 251.79 -75.29L251.79 -75.29Q267.05 -75.29 273.09 -72.02Q279.13 -68.75 279.7 -61.26Q280.27 -53.78 277.32 -37.06L277.32 -37.06Q274.37 -20.35 271.16 -12.86Q267.95 -5.38 260.76 -2.11Q253.57 1.16 238.31 1.16L238.31 1.16ZM241.59 -17.44Q245.66 -17.44 247.31 -18.53Q248.95 -19.62 249.96 -23.26Q250.96 -26.89 252.76 -37.06L252.76 -37.06Q254.55 -47.24 254.83 -50.87Q255.11 -54.51 253.84 -55.6Q252.58 -56.69 248.51 -56.69L248.51 -56.69Q244.59 -56.69 242.94 -55.6Q241.3 -54.51 240.29 -50.87Q239.29 -47.24 237.49 -37.06L237.49 -37.06Q235.7 -26.89 235.42 -23.26Q235.15 -19.62 236.41 -18.53Q237.67 -17.44 241.59 -17.44L241.59 -17.44ZM342.59 0L317.73 0L327.52 -55.52L316.62 -55.52L319.9 -74.13L330.8 -74.13L334.6 -95.64L359.45 -95.64L355.66 -74.13L369.32 -74.13L366.04 -55.52L352.38 -55.52L342.59 0ZM393.69 1.16Q378.57 1.16 372.46 -2.11Q366.36 -5.38 365.86 -12.86Q365.36 -20.35 368.31 -37.06L368.31 -37.06Q371.26 -53.78 374.39 -61.26Q377.53 -68.75 384.79 -72.02Q392.05 -75.29 407.17 -75.29L407.17 -75.29Q422.43 -75.29 428.47 -72.02Q434.51 -68.75 435.08 -61.26Q435.65 -53.78 432.7 -37.06L432.7 -37.06Q429.75 -20.35 426.54 -12.86Q423.33 -5.38 416.14 -2.11Q408.95 1.16 393.69 1.16L393.69 1.16ZM396.97 -17.44Q401.04 -17.44 402.69 -18.53Q404.33 -19.62 405.34 -23.26Q406.34 -26.89 408.13 -37.06L408.13 -37.06Q409.93 -47.24 410.21 -50.87Q410.48 -54.51 409.22 -55.6Q407.96 -56.69 403.89 -56.69L403.89 -56.69Q399.97 -56.69 398.32 -55.6Q396.67 -54.51 395.67 -50.87Q394.67 -47.24 392.87 -37.06L392.87 -37.06Q391.08 -26.89 390.8 -23.26Q390.52 -19.62 391.79 -18.53Q393.05 -17.44 396.97 -17.44L396.97 -17.44ZM471.71 -20.93Q484.97 -19.48 496.31 -19.48L496.31 -19.48Q502.85 -19.48 505.83 -20.28Q508.8 -21.08 510.24 -23.47Q511.68 -25.87 512.66 -31.4L512.66 -31.4Q513.63 -36.92 512.96 -39.32Q512.3 -41.72 509.6 -42.51Q506.91 -43.31 500.37 -43.31L500.37 -43.31Q489.32 -43.31 476.3 -42.01L476.3 -42.01L486.53 -100L545.39 -100L541.7 -79.07L506.09 -79.07L503.22 -62.79Q509.94 -63.81 517.65 -63.81L517.65 -63.81Q533.2 -63.81 537.75 -56.25Q542.31 -48.69 539.59 -33.28L539.59 -33.28Q537.36 -20.64 533.09 -13.3Q528.81 -5.96 520.34 -2.4Q511.86 1.16 497.32 1.16L497.32 1.16Q490.64 1.16 482.57 0.36Q474.5 -0.44 468.33 -1.74L468.33 -1.74L471.71 -20.93ZM625.29 0L596.37 0L583.87 -40.41L580.09 -40.41L572.97 0L546.37 0L564 -100L590.6 -100L583.75 -61.19L587.53 -61.19L614.44 -100L642.63 -100L607.53 -52.62L625.29 0Z';
const WORD = { left: 5.09, right: 642.63, top: -100, bottom: 1.16 };

function wordmark({ capHeight, x, baseline, fill }) {
  const scale = capHeight / 100;
  return `<path fill="${fill}" transform="translate(${round(x - WORD.left * scale)} ${round(baseline)}) scale(${round(scale * 1000) / 1000})" d="${WORDMARK}"/>`;
}

function svg(width, height, body, background) {
  const fill = background
    ? `<rect width="${round(width)}" height="${round(height)}" fill="${background}"/>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${round(width)} ${round(height)}">${fill}${body}</svg>\n`;
}

const onTrack = { lanes: COLOR.white, blocks: COLOR.start };
const onPaper = { lanes: COLOR.track, blocks: COLOR.startOnPaper };

// Square canvas for icons; `share` is the mark's height as a part of it.
function square(share, look, background) {
  return svg(
    1024,
    1024,
    mark({ height: 1024 * share, x: 512, y: 512, ...look }),
    background,
  );
}

function bareMark(look) {
  const height = 400;
  const width = (2 * MARK_HALF_WIDTH * height) / MARK_HEIGHT;
  return svg(
    width,
    height,
    mark({ height, x: width / 2, y: height / 2, ...look }),
  );
}

function logo(look, ink) {
  const height = 160;
  const markWidth = (2 * MARK_HALF_WIDTH * height) / MARK_HEIGHT;
  const capHeight = 84;
  const x = markWidth + 30;
  const width = x + ((WORD.right - WORD.left) * capHeight) / 100;
  return svg(
    width,
    height,
    mark({ height, x: markWidth / 2, y: height / 2, ...look }) +
      wordmark({ capHeight, x, baseline: (height + capHeight) / 2, fill: ink }),
  );
}

function bareWordmark(fill) {
  return svg(
    WORD.right - WORD.left,
    WORD.bottom - WORD.top,
    wordmark({ capHeight: 100, x: 0, baseline: 100, fill }),
  );
}

// Google Play feature graphic: the name on track blue, facing the mark, whose
// lanes run off the top and bottom.
function featureGraphic() {
  const lanes = mark({
    height: 620,
    x: 780,
    y: 236,
    lanes: '#2B54BC',
    blocks: COLOR.start,
  });
  return svg(
    1024,
    500,
    lanes +
      wordmark({ capHeight: 70, x: 64, baseline: 285, fill: COLOR.white }),
    COLOR.track,
  );
}

// Status-bar icons are one colour; the cut-outs carry the start blocks.
function notificationIcon() {
  const { lanes, blocks } = markPaths({
    scale: 21 / MARK_HEIGHT,
    x: 12,
    y: 12,
  });
  return `<!-- Generated by scripts/generate-brand.mjs. Do not edit by hand. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
  android:width="24dp"
  android:height="24dp"
  android:viewportWidth="24"
  android:viewportHeight="24">
  <path
    android:fillColor="#FFFFFFFF"
    android:pathData="${lanes}" />
  <path
    android:fillColor="#FFFFFFFF"
    android:pathData="${blocks}" />
</vector>
`;
}

const masters = {
  'mark.svg': bareMark(onPaper),
  'mark-reversed.svg': bareMark(onTrack),
  'logo.svg': logo(onPaper, COLOR.ink),
  'logo-reversed.svg': logo(onTrack, COLOR.white),
  'app-icon.svg': square(0.68, onTrack, COLOR.track),
  'feature-graphic.svg': featureGraphic(),
};

// [output, source, pixel width, opaque]
const renders = [
  ['assets/images/icon.png', masters['app-icon.svg'], 1024, true],
  // iOS supplies the dark background behind a transparent icon.
  ['assets/images/icon-dark.png', square(0.68, onTrack), 1024],
  // iOS recolours the tinted icon from its brightness.
  [
    'assets/images/icon-tinted.png',
    square(0.68, { lanes: COLOR.white, blocks: '#8C8C8C' }, '#000000'),
    1024,
    true,
  ],
  // Android masks adaptive icons to the middle two thirds.
  ['assets/images/adaptive-foreground.png', square(0.46, onTrack), 1024],
  [
    'assets/images/adaptive-monochrome.png',
    square(0.46, { lanes: COLOR.white, blocks: COLOR.white }),
    1024,
  ],
  // Expo fits launch images to a square of `imageWidth` points in app.json.
  ['assets/images/splash.png', square(0.95, onPaper), 1024],
  ['assets/images/splash-dark.png', square(0.95, onTrack), 1024],
  ['assets/images/mark.png', masters['mark.svg'], 480],
  ['assets/images/mark-reversed.png', masters['mark-reversed.svg'], 480],
  // White so the app can tint it to the text colour.
  ['assets/images/wordmark.png', bareWordmark(COLOR.white), 900],
  ['assets/brand/play-icon.png', masters['app-icon.svg'], 512, true],
  [
    'assets/brand/feature-graphic.png',
    masters['feature-graphic.svg'],
    1024,
    true,
  ],
];

// Stores reject artwork with an alpha channel, and resvg always writes one.
// Rewrites an opaque 8-bit RGBA PNG as RGB.
function dropAlpha(path) {
  const png = readFileSync(path);
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (png[24] !== 8 || png[25] !== 6 || png[28] !== 0)
    throw new Error(`${path} is not a plain 8-bit RGBA PNG.`);
  const parts = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT')
      parts.push(png.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const stride = width * 4;
  let above = Buffer.alloc(stride);
  const rgb = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x < 4 ? 0 : row[x - 4];
      const b = above[x];
      const c = x < 4 ? 0 : above[x - 4];
      const [pa, pb, pc] = [b - c, a - c, a + b - 2 * c].map(Math.abs);
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      row[x] += [0, a, b, (a + b) >> 1, paeth][filter];
    }
    for (let x = 0; x < width; x++) {
      if (row[x * 4 + 3] !== 255) throw new Error(`${path} is not opaque.`);
      row.copy(rgb, y * (width * 3 + 1) + 1 + x * 3, x * 4, x * 4 + 3);
    }
    above = row;
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.from(png.subarray(16, 29));
  header[9] = 2; // RGB
  writeFileSync(
    path,
    Buffer.concat([
      png.subarray(0, 8),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(rgb, { level: 9 })),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  );
}

function write(path, contents) {
  const target = join(ROOT, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, contents);
  console.log(`Wrote ${path}`);
}

for (const [name, contents] of Object.entries(masters))
  write(`assets/brand/${name}`, contents);
write(
  'modules/session-runtime/android/src/main/res/drawable/ic_session.xml',
  notificationIcon(),
);

const run = promisify(execFile);
const scratch = mkdtempSync(join(tmpdir(), 'zero-to-5k-brand-'));

async function render([output, contents, width, opaque], index) {
  const input = join(scratch, `${index}.svg`);
  const target = join(ROOT, output);
  writeFileSync(input, contents);
  const fit = ['--no-system-font', '--fit-width', String(width)];
  await run('npx', ['--yes', RESVG, ...fit, input, target]);
  if (opaque) dropAlpha(target);
  console.log(`Rendered ${output}`);
}

try {
  // The first render also fetches resvg; the rest then share npx's copy.
  await render(renders[0], 0);
  await Promise.all(
    renders.slice(1).map((entry, index) => render(entry, index + 1)),
  );
} finally {
  rmSync(scratch, { recursive: true });
}
