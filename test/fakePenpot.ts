/**
 * A stand-in for Penpot's plugin API with the behaviour the plugin relies on: groups take their
 * bounds from their children, moving a container moves its contents, only the open page can be edited.
 */
type Listener = (value: unknown) => void;
let count = 0;

export class FakeShape {
  id = `shape-${++count}`;
  name = '';
  parent: FakeShape | null = null;
  children: FakeShape[] = [];
  data = new Map<string, string>();
  hidden = false;
  blocked = false;
  private paints: unknown[] = [];
  get fills(): unknown[] {
    return this.paints.map((f) => {
      const image = (f as { fillImage?: { id: string } }).fillImage;
      return image ? { ...(f as object), fillImage: { ...image, data: async () => this.page.file.media.get(image.id)! } } : f;
    });
  }
  set fills(v: unknown[]) { this.paints = JSON.parse(JSON.stringify(v)); }
  strokes: Record<string, unknown>[] = [];
  shadows: unknown[] = [];
  fontFamily = 'sourcesanspro';
textDecoration = 'none';
  ranges: { from: number; to: number; fontWeight?: string; fontStyle?: string; textDecoration?: string }[] = [];
  fontStyle = 'normal';
  getRange(from: number, to: number) {
    if (!(from >= 0 && to > from && to <= this.chars.length)) throw new Error(`bad range ${from}-${to} of ${this.chars.length}`);
    const range = { from, to };
    this.ranges.push(range);
    return range as (typeof this.ranges)[number];
  }
  borderRadius = 0;
  clipContent = true;
  constraintsHorizontal = 'left';
  constraintsVertical = 'top';
  borderRadiusTopLeft = 0;
  borderRadiusTopRight = 0;
  interactions: { trigger: string; action: { type: string; url: string } }[] = [];
  addInteraction(trigger: string, action: { type: string; url: string }) { this.guard(); this.interactions = [...this.interactions, { trigger, action }]; }
  removeInteraction(i: unknown) { this.guard(); this.interactions = this.interactions.filter((q) => q !== i); }
  flex: Record<string, unknown> | null = null;
  private item = { absolute: false, horizontalSizing: 'fix', verticalSizing: 'fix' };
  addFlexLayout() { this.guard(); return (this.flex = {}); }
  get layoutChild() { return this.parent?.flex ? this.item : undefined; }
  sendToBack() { this.guard(); const p = this.parent!; p.children = [this, ...p.children.filter((c) => c !== this)]; }
  fontSize = '14'; fontWeight = '400'; lineHeight = '1.2'; align = 'left'; verticalAlign = 'top'; growType = 'auto-width';
  private box = { x: 0, y: 0, w: 100, h: 100 };
  private path = 'M0,0 L100,100';
  private chars = '';

  constructor(readonly type: string, readonly page: FakePage) { page.known.set(this.id, this); }
  /** Still somewhere on its page. */
  get attached(): boolean { let s: FakeShape | null = this; while (s && s !== this.page.root) s = s.parent; return !!s; }

  private guard() {
    if (this.page.file.current !== this.page) throw new Error('Cannot modify a page that is not currently active');
    if (this.page.file.readOnly) throw new Error('The workspace is read-only');
    if (!this.attached) throw new Error('Shape not found');
    this.page.file.writes++;
  }
  private get bounds(): { x: number; y: number; w: number; h: number } {
    if (this.type !== 'group' || !this.children.length) return this.box;
    const x = Math.min(...this.children.map((c) => c.x));
    const y = Math.min(...this.children.map((c) => c.y));
    return { x, y, w: Math.max(...this.children.map((c) => c.x + c.width)) - x, h: Math.max(...this.children.map((c) => c.y + c.height)) - y };
  }
  private shift(dx: number, dy: number) {
    this.box = { ...this.box, x: this.box.x + dx, y: this.box.y + dy };
    if (this.type === 'path') this.path = this.path.replace(/(-?[\d.]+),(-?[\d.]+)/g, (_, a, b) => `${+a + dx},${+b + dy}`);
    this.children.forEach((c) => c.shift(dx, dy));
  }
  get x() { return this.bounds.x; }
  set x(v: number) { this.guard(); this.shift(v - this.x, 0); }
  get y() { return this.bounds.y; }
  set y(v: number) { this.guard(); this.shift(0, v - this.y); }
  get width(): number { return this.bounds.w; }
  get height(): number { return this.bounds.h; }
  resize(w: number, h: number) { this.guard(); if (!(w > 0 && h > 0)) throw new Error('bad size'); this.box = { ...this.box, w, h }; }
  get characters() { return this.chars; }
  set characters(v: string) { this.guard(); if (!v) throw new Error('empty text'); this.chars = v; this.ranges = []; }
  setChars(v: string) { this.chars = v; }
  get d() { return this.path; }
  set d(v: string) {
    this.guard();
    if (this.page.file.ignoresPathData) return;
    this.setPath(v);
  }
  setPath(v: string) {
    this.path = v;
    const n = [...v.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [+m[1], +m[2]]);
    const pts = v.includes('C')
      ? Array.from({ length: 65 }, (_, i) => { const t = i / 64, u = 1 - t; return [0, 1].map((k) => u ** 3 * n[0][k] + 3 * u * u * t * n[1][k] + 3 * u * t * t * n[2][k] + t ** 3 * n[3][k]); })
      : n;
    const x = Math.min(...pts.map((p) => p[0])), y = Math.min(...pts.map((p) => p[1]));
    this.box = { x, y, w: Math.max(...pts.map((p) => p[0])) - x, h: Math.max(...pts.map((p) => p[1])) - y };
  }
  /** Penpot gives every installation of a plugin its own id, and files private data under it. */
  getPluginData(k: string) { return this.data.get(`${this.page.file.installation}|${k}`) ?? ''; }
  setPluginData(k: string, v: string) { this.guard(); this.data.set(`${this.page.file.installation}|${k}`, v); }
  getSharedPluginData(space: string, k: string) { return (this.data.get(`shared:${space}|${k}`) ?? null) as string; }
  setSharedPluginData(space: string, k: string, v: string) { this.guard(); if (/[^A-Za-z0-9._-]/.test(space + k)) throw new Error('bad name'); this.page.file.stored += v.length; this.data.set(`shared:${space}|${k}`, v); }
  appendChild(c: FakeShape) { this.insertChild(this.children.length, c); }
  insertChild(i: number, c: FakeShape) {
    this.guard();
    c.parent!.children = c.parent!.children.filter((o) => o !== c);
    // Like Penpot, a flex board counts its children from the other end.
    this.children.splice(this.flex ? this.children.length - i : i, 0, c);
    c.parent = this;
  }
  remove() {
    this.guard();
    const p = this.parent!;
    p.children = p.children.filter((c) => c !== this);
    this.parent = null;
    if (p.type === 'group' && !p.children.length) p.remove();
  }
  copyTo(parent: FakeShape): FakeShape {
    const c = new FakeShape(this.type, this.page);
    const { id, children: _c, parent: _p, data, ...rest } = this as FakeShape & Record<string, unknown>;
    Object.assign(c, { ...rest, id: c.id, data: new Map(data), parent, children: [] }, { box: { ...this.box }, item: { ...this.item }, path: this.path, chars: this.chars });
    void id;
    parent.children.push(c);
    this.children.forEach((k) => k.copyTo(c));
    return c;
  }
  clone() { this.guard(); return this.copyTo(this.parent!); }
}

export class FakePage {
  known = new Map<string, FakeShape>();
  root: FakeShape;
  constructor(readonly id: string, readonly name: string, readonly file: FakeFile) { this.root = new FakeShape('board', this); }
  all(from = this.root): FakeShape[] { return [from, ...from.children.flatMap((c) => this.all(c))]; }
  getShapeById(id: string) { this.file.lookups++; const s = this.known.get(id); return s?.attached ? s : null; }
  findShapes(q: { type?: string } = {}) { return this.all().filter((s) => !q.type || s.type === q.type); }
}

interface FakeToken { type: string; name: string; value: string }
/** Checks names the way Penpot does: allowed characters, and no token that is also a group. */
export class FakeSet {
  tokens: FakeToken[] = [];
  constructor(readonly name: string, readonly active: boolean) {}
  addToken({ type, name, value }: FakeToken) {
    if (!/^[a-zA-Z0-9_-][a-zA-Z0-9$_-]*(\.[a-zA-Z0-9$_-]+)*$/.test(name)) throw new Error(`bad token name ${name}`);
    if (this.tokens.some((t) => t.name === name || t.name.startsWith(`${name}.`) || name.startsWith(`${t.name}.`))) throw new Error(`name taken ${name}`);
    const token = { type, name, value };
    this.tokens.push(token);
    return token;
  }
}

export class FakeFile {
  pages = [new FakePage('page-1', 'Page 1', this), new FakePage('page-2', 'Page 2', this)];
  current = this.pages[0];
  media = new Map<string, Uint8Array>();
  colors: { name: string; path: string; color: string; opacity: number }[] = [];
  sets: FakeSet[] = [];
  foreignTokens = false;
  installation = 'install-1';
  /** What Penpot's server says to the next save: nothing is fine, a word is an error code. */
  server: { delay: number; fail: string | null } = { delay: 0, fail: null };
  readOnly = false;
  ignoresPathData = false;
  writes = 0;
  lookups = 0;
  /** Characters written as plugin data. Penpot sends all of them to its server. */
  stored = 0;
}

export function fakePenpot(file = new FakeFile()) {
  const listeners: Record<string, Listener[]> = {};
  const onMessage: Listener[] = [];
  const emit = (type: string, value?: unknown) => listeners[type]?.forEach((l) => l(value));
  const add = (type: string) => {
    if (file.readOnly) throw new Error('The workspace is read-only');
    const s = new FakeShape(type, file.current);
    s.parent = file.current.root;
    file.current.root.children.push(s);
    return s;
  };
  let selection: FakeShape[] = [];
  const ui = { width: 0, height: 0, sent: [] as unknown[], deliver: (_m: unknown) => {}, resized: (_w: number, _h: number) => {} };
  const api = {
    flags: { naturalChildOrdering: false, throwValidationErrors: false },
    theme: 'dark',
    get root() { return file.current.root; },
    get currentPage() { return file.current; },
    get currentFile() { return { pages: file.pages }; },
    get selection() { return selection; },
    set selection(s: FakeShape[]) { selection = s; emit('selectionchange', s.map((q) => q.id)); },
    fonts: {
      findByName: (name: string) => ({
        name,
        variants: ['400', '600', '700'].flatMap((fontWeight) => (name === 'Kalam' ? ['normal'] : ['normal', 'italic']).map((fontStyle) => ({ fontWeight, fontStyle }))),
        applyToText: (t: FakeShape, v?: { fontWeight: string }) => { t.fontFamily = name; t.fontWeight = v?.fontWeight ?? '400'; t.ranges = []; },
        applyToRange: (range: { fontWeight?: string; fontStyle?: string }, v?: { fontWeight: string; fontStyle: string }) => { Object.assign(range, { fontWeight: v?.fontWeight, fontStyle: v?.fontStyle }); },
      }),
    },
    library: { local: {
      get colors() { return file.colors; },
      get tokens() {
        return {
          isEditableTokens: !file.foreignTokens,
          get sets() { return file.sets; },
          addSet: ({ name, active = false }: { name: string; active?: boolean }) => { if (file.sets.some((q) => q.name === name)) throw new Error('set exists'); const q = new FakeSet(name, active); file.sets.push(q); return q; },
        };
      },
      createColor: () => { const c = { name: '', path: '', color: '', opacity: 1 }; file.colors.push(c); return c; },
    } },
    uploadMediaData: async (name: string, bytes: Uint8Array, mtype: string) => {
      if (file.server.fail) throw new Error(file.server.fail);
      const id = `media-${file.media.size + 1}`;
      file.media.set(id, bytes);
      return { id, name, mtype, width: 10, height: 10, data: async () => bytes };
    },
    uploadMediaUrl: async (name: string, _url: string): Promise<never> => { throw new Error(`no network for ${name}`); },
    viewport: { zoomIntoView() {} },
    history: { undoBlockBegin: () => Symbol(), undoBlockFinish: () => {} },
    createBoard: () => add('board'),
    createRectangle: () => add('rectangle'),
    createEllipse: () => add('ellipse'),
    createPath: () => add('path'),
    createText: (t: string) => { if (!t) return null; const s = add('text'); s.setChars(t); return s; },
    createShapeFromSvg: (svg: string) => {
      const g = add('group');
      const p = add('path');
      g.appendChild(p);
      p.setPath(/ d="([^"]+)"/.exec(svg)![1]);
      return g;
    },
    group: (shapes: FakeShape[]) => {
      const g = add('group');
      const parent = shapes[0].parent!;
      parent.appendChild(g);
      shapes.forEach((s) => g.appendChild(s));
      return g;
    },
    waitForSave: () => new Promise<void>((resolve, reject) => setTimeout(() => {
      const code = file.server.fail;
      if (code) reject(Object.assign(new Error(code), { code }));
      else resolve();
    }, file.server.delay)),
    openPage: async (p: string) => { file.current = file.pages.find((q) => q.id === p)!; emit('pagechange', file.current); },
    ui: {
      open: () => {},
      resize: (w: number, h: number) => { ui.width = w; ui.height = h; ui.resized(w, h); },
      sendMessage: (m: unknown) => { ui.sent.push(m); ui.deliver(m); },
      onMessage: (cb: Listener) => { onMessage.push(cb); },
    },
    on: (type: string, cb: Listener) => { (listeners[type] ??= []).push(cb); return Symbol(); },
  };
  return { api, file, ui, emit, receive: (m: unknown) => onMessage.forEach((cb) => cb(m)) };
}
