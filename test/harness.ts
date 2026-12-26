/** Runs the real plugin code and the real board against the stand-in for Penpot, in one browser page. */
import { fakePenpot, type FakeShape } from './fakePenpot';

const host = fakePenpot();
const modal = document.createElement('iframe');
modal.id = 'modal';
// The same limits Penpot puts on the window of a plugin.
modal.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-storage-access-by-user-activation allow-same-origin allow-downloads');
modal.allow = '';
host.api.ui.open = () => { modal.src = '/index.html#/?theme=dark'; document.body.append(modal); };
host.ui.deliver = (m) => modal.contentWindow!.postMessage(m, '*');
host.ui.resized = (w, h) => {
  modal.style.width = `${Math.min(w, innerWidth * 0.9)}px`;
  modal.style.height = `${Math.min(h, innerHeight * 0.9)}px`;
};
window.addEventListener('message', (e) => { if (e.source === modal.contentWindow) host.receive(e.data); });
Object.assign(window, { penpot: host.api, host });

function rich(s: FakeShape) {
  let at = 0;
  let out = '';
  for (const r of [...s.ranges].sort((a, b) => a.from - b.from)) {
    out += s.characters.slice(at, r.from);
    out += `<span style="font-weight:${r.fontWeight ?? 'inherit'};font-style:${r.fontStyle ?? 'inherit'};text-decoration:${r.textDecoration ?? 'none'}">${s.characters.slice(r.from, r.to)}</span>`;
    at = r.to;
  }
  return out + s.characters.slice(at);
}

function textBox(s: FakeShape, x: number, y: number, w: number, h: number, align: string) {
  const color = (s.fills[0] as { fillColor?: string })?.fillColor;
  return `<foreignObject x="${x}" y="${y}" width="${w}" height="${h}"><div xmlns="http://www.w3.org/1999/xhtml" style="height:100%;display:flex;align-items:${align};text-align:${s.align};font:${s.fontWeight} ${s.fontSize}px/1.3 '${s.fontFamily}';color:${color};white-space:pre-wrap"><span style="width:100%">${rich(s)}</span></div></foreignObject>`;
}

/** Draws the fake page, so a screenshot shows what would be in Penpot. */
function draw(s: FakeShape): string {
  const pad = s.type === 'text' ? (s.parent?.flex as Record<string, number> | null | undefined) : null;
  if (pad) {
    // The stand-in does not lay flex boards out, so place their text the way Penpot will.
    const b = s.parent!;
    const justify = (pad as Record<string, unknown>).justifyContent;
    const order = (t: FakeShape) => t.getSharedPluginData('thoughtboard', 'part');
    const above = b.children.filter((t) => t.type === 'text' && order(t) < order(s)).reduce((sum, t) => sum + t.characters.split('\n').length * Number(t.fontSize) * 1.3, 0);
    return textBox(s, b.x + pad.leftPadding, b.y + (pad.topPadding || 0) + above, b.width - pad.leftPadding * 2, b.height - (pad.topPadding || 0) * 2, justify === 'center' ? 'center' : justify === 'end' ? 'flex-end' : 'flex-start');
  }
  if (s.hidden) return '';
  const fill = (s.fills[0] as { fillColor?: string })?.fillColor ?? (s.fills[0] as { fillColorGradient?: { stops: { color: string }[] } })?.fillColorGradient?.stops[2].color ?? 'none';
  const k = s.strokes[0] as { strokeColor?: string; strokeWidth?: number } | undefined;
  const paint = `fill="${s.type === 'path' && !s.fills.length ? 'none' : fill}" fill-opacity="${(s.fills[0] as { fillOpacity?: number })?.fillOpacity ?? 1}" stroke="${k?.strokeColor ?? 'none'}" stroke-width="${k?.strokeWidth ?? 0}"`;
  const shade = s.type === 'board' && s.shadows.length ? 'style="filter:drop-shadow(0 6px 4px #0004)"' : '';
  const image = (s.fills[0] as { fillImage?: { id: string; mtype: string } })?.fillImage;
  if (image) {
    const url = URL.createObjectURL(new Blob([host.file.media.get(image.id)! as BlobPart], { type: image.mtype }));
    return `<image href="${url}" x="${s.x}" y="${s.y}" width="${s.width}" height="${s.height}" preserveAspectRatio="xMidYMid slice"/>`;
  }
  const own =
    s.type === 'ellipse' ? `<ellipse cx="${s.x + s.width / 2}" cy="${s.y + s.height / 2}" rx="${s.width / 2}" ry="${s.height / 2}" ${paint}/>`
    : s.type === 'path' ? (s.d.includes('C') && !s.fills.length ? `<path d="${s.d}" ${paint}/>` : `<path d="M${s.x + s.width / 2},${s.y} L${s.x + s.width},${s.y + s.height / 2} L${s.x + s.width / 2},${s.y + s.height} L${s.x},${s.y + s.height / 2}Z" ${paint}/>`)
    : s.type === 'text' ? textBox(s, s.x, s.y, s.width, s.height, 'flex-start')
    : s.type === 'group' ? '' : `<rect x="${s.x}" y="${s.y}" width="${s.width}" height="${s.height}" rx="${s.borderRadius}" ${paint} ${shade}/>`;
  return own + s.children.map(draw).join('');
}
Object.assign(window, {
  showPage() {
    const shapes = host.file.current.root.children;
    const b = shapes[0];
    const page = document.getElementById('page')!;
    page.setAttribute('viewBox', `${b.x - 20} ${b.y - 20} ${b.width + 40} ${b.height + 40}`);
    page.innerHTML = shapes.map(draw).join('');
    modal.style.display = 'none';
  },
});
await import('../src/board/fonts');
await import('../src/plugin/main');
