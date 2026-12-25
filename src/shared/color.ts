/** Colours: reading them from text, shades, contrast and palettes. Everything goes through OKLab, where distances match what the eye sees. */
type Triple = [number, number, number];

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const hexOf = (rgb: Triple) => '#' + rgb.map((v) => Math.round(clamp(v) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
const rgbOf = (hex: string): Triple => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Triple;
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

function toLab([r, g, b]: Triple): Triple {
  const [x, y, z] = [linear(r), linear(g), linear(b)];
  const l = Math.cbrt(0.4122214708 * x + 0.5363325363 * y + 0.0514459929 * z);
  const m = Math.cbrt(0.2119034982 * x + 0.6806995451 * y + 0.1073969566 * z);
  const s = Math.cbrt(0.0883024619 * x + 0.2817188376 * y + 0.6299787005 * z);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function toLinear([L, a, b]: Triple): Triple {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

/** Lightness, colourfulness and hue to hex. Colours no screen can show lose colourfulness, not their hue. */
function fromLch(L: number, C: number, h: number): string {
  for (let c = C; ; c -= 0.004) {
    const rgb = toLinear([L, Math.max(0, c) * Math.cos(h), Math.max(0, c) * Math.sin(h)]);
    if (c <= 0 || rgb.every((v) => v >= -0.0005 && v <= 1.0005)) return hexOf(rgb.map((v) => gamma(clamp(v))) as Triple);
  }
}

// ---- reading -------------------------------------------------------------

const TOKEN = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![0-9a-z_-])|(?:rgb|hsl)a?\([^)]*\)|oklch\([^)]*\)/gi;

function one(token: string): string | null {
  const t = token.toLowerCase();
  if (t[0] === '#') {
    const d = t.slice(1);
    return '#' + (d.length < 6 ? [...d.slice(0, 3)].map((c) => c + c).join('') : d.slice(0, 6)).toUpperCase();
  }
  const raw = t.slice(t.indexOf('(') + 1, -1).split(/[\s,/]+/).filter(Boolean);
  const n = raw.map(parseFloat);
  if (n.length < 3 || n.slice(0, 3).some(Number.isNaN)) return null;
  const share = (i: number, full: number) => (raw[i].endsWith('%') ? n[i] / 100 : n[i] / full);
  if (t.startsWith('rgb')) return hexOf([share(0, 255), share(1, 255), share(2, 255)]);
  if (t.startsWith('oklch')) return fromLch(share(0, 1), n[1], (n[2] * Math.PI) / 180);
  const [h, s, l] = [((n[0] % 360) + 360) % 360, clamp(n[1] / 100), clamp(n[2] / 100)];
  const f = (k: number) => {
    const q = (k + h / 30) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(q - 3, 9 - q, 1));
  };
  return hexOf([f(0), f(8), f(4)]);
}

export interface NamedColor { name?: string; hex: string }

/** The colours in a text that is nothing but colours, with their names if it has any. Null for ordinary text. */
export function parseColors(text: string): NamedColor[] | null {
  const shared = /coolors\.co\/(?:palette\/|generate\/)?((?:[0-9a-f]{6}-?){2,})/i.exec(text.trim());
  if (shared) return shared[1].split('-').filter(Boolean).map((d) => ({ hex: `#${d.toUpperCase()}` }));
  const out: NamedColor[] = [];
  for (const line of text.split(/\r?\n/)) {
    const tokens = line.match(TOKEN) ?? [];
    const rest = line.replace(TOKEN, ' ').replace(/[\s,;|{}[\]"'()]+/g, ' ').trim();
    if (!tokens.length) {
      if (rest) return null;
      continue;
    }
    const name = tokens.length === 1 ? /^[-$@]*([\p{L}\d][\p{L}\d .\-_/]{0,38}?) ?[:=]?$/u.exec(rest)?.[1] : undefined;
    // A name has to come first and be set apart, or it is a sentence that mentions a colour.
    const labelled = name && /^[\s"'\-$@]*[\p{L}\d][^#]*?["']?\s*[:=]\s*["']?(?:#|rgb|hsl|oklch)/iu.test(line);
    if (rest && !labelled) return null;
    for (const t of tokens) {
      const hex = one(t);
      if (!hex) return null;
      out.push(labelled ? { name: name.trim(), hex } : { hex });
    }
  }
  return out.length ? out : null;
}

/** The colour written on a swatch, if there is exactly one. Half-typed ones do not count. */
export function writtenColor(text: string): string | null {
  const tokens = (text.match(TOKEN) ?? []).filter((t) => t[0] !== '#' || t.length === 4 || t.length === 7);
  return tokens.length === 1 ? one(tokens[0]) : null;
}
export const rewriteColor = (text: string, hex: string) => (text.match(TOKEN) ? text.replace(TOKEN, hex) : text);

// ---- judging -------------------------------------------------------------

const luminance = (hex: string) => {
  const [r, g, b] = rgbOf(hex).map(linear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** How well two colours can be told apart, from 1 to 21. Text needs 4.5. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export const inkOn = (hex: string) => (contrast(hex, '#FFFFFF') > contrast(hex, '#1F2328') ? '#FFFFFF' : '#1F2328');
/** How different two colours look. Colourfulness counts for more than lightness. */
export function apart(a: string, b: string): number {
  const [x, y] = [toLab(rgbOf(a)), toLab(rgbOf(b))];
  return Math.hypot(x[0] - y[0], 1.6 * (x[1] - y[1]), 1.6 * (x[2] - y[2]));
}
export const isPale = (hex: string) => toLab(rgbOf(hex))[0] > 0.94;

// ---- making --------------------------------------------------------------

const STEPS: [string, number][] = [['50', 0.975], ['100', 0.94], ['200', 0.88], ['300', 0.8], ['400', 0.71], ['500', 0.62], ['600', 0.53], ['700', 0.44], ['800', 0.35], ['900', 0.26]];

/** A colour made lighter or darker, without losing its hue. `by` runs from -1 to 1. */
export function toned(hex: string, by: number): string {
  const [L, a, b] = toLab(rgbOf(hex));
  const to = by > 0 ? L + (0.975 - L) * by : L * (1 + by);
  return fromLch(to, Math.hypot(a, b) * (by > 0 ? 1 - by * 0.72 : 1), Math.atan2(b, a));
}

/** Ten steps from almost white to almost black. The colour itself is one of them, unchanged. */
export function shades(hex: string): { step: string; hex: string }[] {
  const [L, a, b] = toLab(rgbOf(hex));
  const [C, h] = [Math.hypot(a, b), Math.atan2(b, a)];
  const own = STEPS.reduce((best, [, l], i) => (Math.abs(l - L) < Math.abs(STEPS[best][1] - L) ? i : best), 0);
  // Very light and very dark steps look right with less colour in them.
  const strength = (l: number) => 1 - 0.75 * Math.min(1, Math.abs(l - 0.6) / 0.4) ** 2;
  return STEPS.map(([step, l], i) => ({ step, hex: i === own ? hex : fromLch(l, (C * strength(l)) / Math.max(strength(L), 0.3), h) }));
}

/** The colours that make up a picture, given its pixels as RGBA. Small but striking ones are kept too. */
export function palette(rgba: ArrayLike<number>, count = 6): string[] {
  const labs: Triple[] = [];
  for (let i = 0; i + 3 < rgba.length; i += 4) if (rgba[i + 3] > 127) labs.push(toLab([rgba[i] / 255, rgba[i + 1] / 255, rgba[i + 2] / 255]));
  if (!labs.length) return [];
  const far = (p: Triple, q: Triple) => ((p[0] - q[0]) * 0.8) ** 2 + (p[1] - q[1]) ** 2 * 3 + (p[2] - q[2]) ** 2 * 3;
  // Start from the average, then always the pixel least like the ones chosen so far: the same picture gives the same result.
  const mean = [0, 1, 2].map((k) => labs.reduce((s, p) => s + p[k], 0) / labs.length) as Triple;
  let centres: Triple[] = [labs.reduce((best, p) => (far(p, mean) < far(best, mean) ? p : best))];
  while (centres.length < count) {
    const next = labs.reduce<{ p: Triple; d: number }>((best, p) => {
      const d = Math.min(...centres.map((c) => far(p, c)));
      return d > best.d ? { p, d } : best;
    }, { p: labs[0], d: 0 });
    if (next.d < 0.004) break;
    centres.push(next.p);
  }
  let sizes: number[] = [];
  for (let round = 0; round < 12; round++) {
    const sums = centres.map(() => [0, 0, 0, 0]);
    for (const p of labs) {
      let k = 0;
      for (let i = 1; i < centres.length; i++) if (far(p, centres[i]) < far(p, centres[k])) k = i;
      sums[k][0] += p[0]; sums[k][1] += p[1]; sums[k][2] += p[2]; sums[k][3]++;
    }
    sizes = sums.map((s) => s[3]);
    centres = centres.map((c, i) => (sizes[i] ? [sums[i][0] / sizes[i], sums[i][1] / sizes[i], sums[i][2] / sizes[i]] : c));
  }
  return centres
    .filter((_, i) => sizes[i] / labs.length > 0.002)
    .sort((p, q) => q[0] - p[0])
    .map((c) => hexOf(toLinear(c).map((v) => gamma(clamp(v))) as Triple))
    .filter((hex, i, all) => all.indexOf(hex) === i);
}

// ---- experimenting -------------------------------------------------------

/** Steps around the colour wheel that tend to look good together: neighbours, opposites, thirds. */
const FITS = [28, -28, 180, 152, -152, 120, -120, 60];

/**
 * A random colour that goes with the given ones, the last of them most of all, without being almost the same.
 * `light` asks for a certain lightness, to spread a whole palette out.
 */
export function fitting(others: string[], random: () => number = Math.random, light?: number): string {
  const labs = others.map((h) => toLab(rgbOf(h)));
  const lead = labs.findLast(([, a, b]) => Math.hypot(a, b) > 0.04);
  const base = lead ? Math.atan2(lead[2], lead[1]) : random() * Math.PI * 2;
  let best = { hex: '#808080', gap: -1 };
  for (let i = 0; i < 24; i++) {
    const turn = lead ? FITS[Math.floor(random() * FITS.length)] + (random() - 0.5) * 24 : 0;
    const hex = fromLch(light ?? 0.5 + random() * 0.36, 0.07 + random() * 0.13, base + (turn * Math.PI) / 180);
    const p = toLab(rgbOf(hex));
    const gap = labs.length ? Math.min(...labs.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]))) : 1;
    if (gap > best.gap) best = { hex, gap };
    if (gap > 0.13) break;
  }
  return best.hex;
}

/** A whole new palette that goes together and with `others`, from light to dark. */
export function fittingSet(count: number, others: string[], random: () => number = Math.random): string[] {
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const light = count > 2 ? 0.88 - (0.5 * i) / (count - 1) + (random() - 0.5) * 0.06 : undefined;
    out.push(fitting([...others, ...out], random, light));
  }
  return out;
}

const HUES: [number, string][] = [[20, 'pink'], [40, 'red'], [70, 'orange'], [112, 'yellow'], [165, 'green'], [210, 'teal'], [275, 'blue'], [318, 'violet'], [361, 'pink']];
/** An everyday word for a colour, for places that need a name. */
export function nameOf(hex: string): string {
  const [L, a, b] = toLab(rgbOf(hex));
  if (L < 0.2) return 'black';
  if (L > 0.97) return 'white';
  if (Math.hypot(a, b) < 0.03) return 'grey';
  const h = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  if (h > 40 && h < 95 && L < 0.55) return 'brown';
  return HUES.find(([to]) => h < to)![1];
}

/**
 * Names for design tokens. Penpot allows no spaces in them, uses dots for groups, and cannot have both `coral`
 * and `coral.500`. Colours that were sent before keep their name, so sending again updates them.
 */
export function tokenNames(colors: { name: string; hex: string }[], existing: { name: string; value: string }[]): { name: string; hex: string }[] {
  const taken = new Map(existing.map((t) => [t.name, t.value.toLowerCase()]));
  const given = new Set<string>();
  return colors.map(({ name, hex }) => {
    const unnamed = !!parseColors(name);
    const words = (unnamed ? nameOf(hex) : name).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
    // "Coral 500" is step 500 of coral.
    const [, stem, step] = /^(.*?)(?:[\s.]+(\d{2,3}))?$/.exec(words.trim())!;
    const slug = stem.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || nameOf(hex);
    const all = () => [...taken.keys(), ...given];
    let wish = step ? `${slug}.${step}` : slug;
    if (step && all().includes(slug)) wish = `${slug}-${step}`;
    if (!step && all().some((t) => t.startsWith(`${slug}.`))) wish = `${slug}.base`;
    let result = wish;
    // The same name again is an update. Without a name of its own, only the same colour is the same thing.
    for (let i = 2; given.has(result) || (unnamed && taken.has(result) && taken.get(result) !== hex.toLowerCase()); i++) result = `${wish}-${i}`;
    given.add(result);
    return { name: result, hex };
  });
}
