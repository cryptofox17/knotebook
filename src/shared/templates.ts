import { addChild, addNode, addNodeAt, connect, emptyDoc, relayout, setLabel, type Starter } from './doc';
import type { BoardNode, ColorKey, Kind } from './model';
import { SECTION_HEAD } from './style';

const PAD = 24;
const NOTE = 176;
type Extra = Partial<BoardNode>;

/** Collects nodes into a new board. Text is "Title" or "Title|prompt": prompts vanish once something is written. */
function build(name: string) {
  let doc = emptyDoc(name);
  const add = (kind: Kind, x: number, y: number, extra: Extra) => {
    const r = addNode(doc, kind, x, y, extra);
    doc = r.doc;
    return r.id;
  };
  const card = (x: number, y: number, bw: number, bh: number, text: string, color?: ColorKey, extra: Extra = {}) => {
    const [title, tip] = text.split('|');
    return add('card', x, y, { text: tip ? `${title}\n` : title, tip, bw, bh, color, ...extra });
  };
  const note = (x: number, y: number, color: ColorKey, tip?: string, extra: Extra = {}) => add('note', x, y, { color, tip, ...extra });
  const area = (x: number, y: number, bw: number, bh: number, text: string, color: ColorKey = 'grey') =>
    // The given box includes the name above the section.
    add('section', x, y + SECTION_HEAD, { text, color, bx: x, by: y + SECTION_HEAD, bw, bh: bh - SECTION_HEAD });
  /** A section with a row of notes in it, the first ones carrying a prompt. */
  const lane = (x: number, y: number, bw: number, bh: number, text: string, color: ColorKey, tips: string[], noteColor = color) => {
    const group = area(x, y, bw, bh, text, color === 'grey' ? 'grey' : color);
    return tips.map((tip, i) => {
      const perRow = Math.max(1, Math.floor((bw - PAD) / (NOTE + 16)));
      return note(x + PAD + (i % perRow) * (NOTE + 16), y + PAD + SECTION_HEAD + Math.floor(i / perRow) * (NOTE + 16), noteColor, tip, { group });
    });
  };
  const link = (from: string, to: string, label?: string) => {
    const r = connect(doc, from, to);
    doc = label && r.id ? setLabel(r.doc, r.id, label) : r.doc;
  };
  const done = (focus?: string): Starter => ({ doc: relayout(doc), focus });
  return { add, card, note, area, lane, link, done };
}

// ---- thinking ------------------------------------------------------------

export function mindMap(): Starter {
  const root = addNodeAt(emptyDoc('Mind map'), 'topic', 0, 0, { text: 'Main idea' });
  return { doc: root.doc, focus: root.id };
}

function mindMapGrown(): Starter {
  let { doc, focus } = mindMap();
  for (let i = 0; i < 6; i++) {
    const main = addChild(doc, focus!, { text: 'Branch', side: i % 2 ? -1 : 1 });
    doc = main.doc;
    for (let k = 0; k < 2; k++) doc = addChild(doc, main.id, { text: 'Thought' }).doc;
  }
  return { doc, focus };
}

function affinityMap(): Starter {
  const b = build('Affinity map');
  const [first] = b.lane(0, 0, 424, 640, 'Everything we noticed', 'grey', ['One observation per note', 'Quotes work well', 'Drag each one into a theme', '', '', ''], 'yellow');
  (['blue', 'pink', 'violet'] as const).forEach((c, i) => {
    b.area(464 + i * 448, 0, 424, 480, `Theme ${i + 1}`, c);
    b.card(464 + i * 448, 504, 424, 136, 'What this tells us|One sentence that sums up the theme', c);
  });
  return b.done(first);
}

function howMightWe(): Starter {
  const b = build('How might we');
  const [first] = b.lane(0, 0, 424, 460, 'What we learned', 'yellow', ['A problem or surprise', 'What people struggle with', '', '']);
  b.lane(464, 0, 424, 460, 'How might we…', 'violet', ['How might we make it faster?', 'How might we remove it?', 'How might we do the opposite?', '']);
  b.lane(928, 0, 616, 460, 'Ideas', 'blue', ['Go for many, not perfect', '', '', '', '', '']);
  return b.done(first);
}

function impactEffort(): Starter {
  const b = build('Impact and effort');
  const [w, h] = [440, 280];
  const [first] = b.lane(60, 0, w, h, 'Quick wins: do these first', 'violet', ['High impact, little effort'], 'yellow');
  b.lane(60 + w + 20, 0, w, h, 'Big bets: plan these', 'blue', ['High impact, a lot of effort'], 'yellow');
  b.lane(60, h + 20, w, h, 'Fill-ins: when there is time', 'grey', ['Low impact, little effort'], 'yellow');
  b.lane(60 + w + 20, h + 20, w, h, 'Leave out', 'coral', ['Low impact, a lot of effort'], 'yellow');
  b.add('text', 60, h * 2 + 40, { text: 'Less effort' });
  b.add('text', 60 + w * 2 - 80, h * 2 + 40, { text: 'More effort' });
  b.add('text', -60, 0, { text: 'More\nimpact' });
  b.add('text', -60, h * 2 - 30, { text: 'Less\nimpact' });
  return b.done(first);
}

function retro(): Starter {
  const b = build('Retrospective');
  const [first] = b.lane(0, 0, 424, 460, 'Went well', 'pink', ['What should we keep doing?', '']);
  b.lane(448, 0, 424, 460, 'Did not go well', 'coral', ['What slowed us down?', '']);
  b.lane(896, 0, 424, 460, 'What we learned', 'blue', ['What surprised us?', '']);
  b.lane(1344, 0, 424, 460, 'Try next', 'violet', ['One small change', '']);
  return b.done(first);
}

// ---- people --------------------------------------------------------------

export function userPersona(): Starter {
  const b = build('User persona');
  const group = b.add('section', 0, 0, { text: 'Persona' });
  const g = { group };
  b.add('ellipse', 0, 0, { text: 'Photo', bw: 150, bh: 150, color: 'grey', ...g });
  const focus = b.card(174, 0, 300, 150, 'Name|Age, role, where they live', undefined, g);
  b.card(498, 0, 300, 150, 'In their words|“Something they would really say.”', 'yellow', g);
  b.card(0, 174, 258, 190, 'Goals|What are they trying to get done?', 'violet', g);
  b.card(270, 174, 258, 190, 'Frustrations|What gets in their way?', 'coral', g);
  b.card(540, 174, 258, 190, 'Habits|How do they do it today?', 'blue', g);
  b.card(0, 388, 393, 120, 'Tools they use|Apps, devices, people they rely on', 'violet', g);
  b.card(405, 388, 393, 120, 'What would win them over|The moment they would say yes', 'blue', g);
  return b.done(focus);
}

function empathyMap(): Starter {
  const b = build('Empathy map');
  const [w, h] = [424, 280];
  const focus = b.card(0, 0, w * 2 + 20, 84, 'Who is this about?|One real person, in one situation');
  b.lane(0, 108, w, h, 'Says', 'blue', ['Quotes from interviews', '']);
  b.lane(w + 20, 108, w, h, 'Thinks', 'yellow', ['What they may not say aloud', '']);
  b.lane(0, 128 + h, w, h, 'Does', 'violet', ['What you saw them do', '']);
  b.lane(w + 20, 128 + h, w, h, 'Feels', 'pink', ['Worries, hopes, moods', '']);
  b.card(0, 152 + h * 2, w, 120, 'Pains|What frustrates or scares them?', 'coral');
  b.card(w + 20, 152 + h * 2, w, 120, 'Gains|What would make this a success for them?', 'blue');
  return b.done(focus);
}

export function userJourney(): Starter {
  const b = build('User journey');
  const stages = ['Discover', 'Consider', 'Start', 'Use', 'Return'];
  const rows: [string, ColorKey, string][] = [['Doing', 'blue', 'What are they doing?'], ['Thinking', 'yellow', 'What are they asking themselves?'], ['Feeling', 'pink', 'What is the mood?'], ['Opportunities', 'violet', 'What could be better?']];
  const colW = NOTE + 32;
  const rowH = NOTE + PAD * 2 + SECTION_HEAD;
  const heads = stages.map((text, i) => b.add('rect', PAD + i * colW, 0, { text, bw: NOTE, bh: 60, color: 'blue' }));
  heads.slice(1).forEach((id, i) => b.link(heads[i], id));
  let focus = '';
  rows.forEach(([text, color, tip], i) => {
    const [id] = b.lane(0, 96 + i * (rowH + 18), stages.length * colW + 16, rowH, text, color, [tip]);
    focus ||= id;
  });
  return b.done(focus);
}

function storyboard(): Starter {
  const b = build('Storyboard');
  const scenes = ['Where are they? What is going on?', 'What goes wrong?', 'How do they find us?', 'What do they do first?', 'What changes?', 'How does it end?'];
  let focus = '';
  scenes.forEach((tip, i) => {
    const [x, y] = [(i % 3) * 384, Math.floor(i / 3) * 420];
    const group = b.add('section', x, y, { text: `Scene ${i + 1}` });
    b.add('card', x + PAD, y + PAD + SECTION_HEAD, { text: '', tip: 'Press P and sketch here', bw: 312, bh: 200, group });
    const id = b.card(x + PAD, y + PAD + SECTION_HEAD + 216, 312, 84, `What happens|${tip}`, 'yellow', { group });
    focus ||= id;
  });
  return b.done(focus);
}

// ---- planning ------------------------------------------------------------

function projectBrief(): Starter {
  const b = build('Project brief');
  const [w, g] = [380, 20];
  const focus = b.card(0, 0, w * 2 + g, 110, 'Goal|What will be different when this is done?', 'violet');
  b.card(0, 130, w, 150, 'Why now|What happens if we do nothing?');
  b.card(w + g, 130, w, 150, 'Who it is for|The people this has to work for');
  b.card(0, 300, w, 170, 'In scope|What we will do', 'blue');
  b.card(w + g, 300, w, 170, 'Out of scope|What we will not do, even if asked', 'coral');
  b.card(0, 490, w, 150, 'Success looks like|What we will measure, and the target', 'blue');
  b.card(w + g, 490, w, 150, 'Risks|What could stop us?', 'yellow');
  b.card(0, 660, w * 2 + g, 110, 'Timeline and people|Key dates, who decides, who helps', 'violet');
  return b.done(focus);
}

function userFlow(): Starter {
  const b = build('User flow');
  const mid = (h: number) => 130 - h / 2;
  const start = b.add('ellipse', 0, mid(80), { text: 'Start', bw: 130, bh: 80, color: 'violet' });
  const see = b.add('rect', 200, mid(80), { text: 'Opens the page', bw: 170, bh: 80 });
  const ask = b.add('diamond', 440, mid(150), { text: 'Has an account?', bw: 210, bh: 150 });
  const yes = b.add('rect', 760, mid(80), { text: 'Signs in', bw: 170, bh: 80 });
  const no = b.add('rect', 460, 320, { text: 'Creates an account', bw: 170, bh: 80 });
  const end = b.add('ellipse', 1010, mid(80), { text: 'Done', bw: 130, bh: 80, color: 'violet' });
  b.link(start, see);
  b.link(see, ask);
  b.link(ask, yes, 'Yes');
  b.link(ask, no, 'No');
  b.link(no, yes);
  b.link(yes, end);
  return b.done(see);
}

function table(name: string, corner: string, columns: [string, string][], rows: string[], color: ColorKey): Starter {
  const b = build(name);
  const [w, h, first, g] = [230, 120, 190, 12];
  b.card(0, 0, first, 52, corner, color);
  columns.forEach(([title], i) => b.card(first + g + i * (w + g), 0, w, 52, title, color));
  let focus = '';
  rows.forEach((row, r) => {
    const y = 52 + g + r * (h + g);
    const id = b.card(0, y, first, h, row);
    if (!r) focus = id;
    columns.forEach(([, tip], i) => b.add('card', first + g + i * (w + g), y, { text: '', tip: r ? undefined : tip, bw: w, bh: h }));
  });
  return b.done(focus);
}

const competitors = () => table('Competitor analysis', 'Who', [
  ['What they offer', 'The promise, in their words'], ['Strengths', 'What do people love?'], ['Gaps', 'What do people complain about?'],
  ['Price', 'Plans and limits'], ['What we can learn', 'Copy, avoid or beat'],
], ['Us', 'Competitor 1', 'Competitor 2', 'Competitor 3'], 'blue');

// ---- science -------------------------------------------------------------

const literature = () => table('Literature review', 'Paper', [
  ['Question', 'What did they ask?'], ['Method', 'Design, sample, measures'], ['Findings', 'Main result and effect size'],
  ['Limits', 'What weakens it?'], ['Use for us', 'How does it bear on our question?'],
], ['Author, year', 'Author, year', 'Author, year', 'Author, year'], 'violet');

function experiment(): Starter {
  const b = build('Experiment plan');
  const [w, g] = [300, 60];
  const focus = b.card(0, 0, w, 150, 'Question|What do we want to find out?', 'violet');
  const hyp = b.card(w + g, 0, w, 150, 'Hypothesis|If we change…, then… will happen, because…', 'violet');
  const pre = b.card((w + g) * 2, 0, w, 150, 'Prediction|What result would prove us wrong?', 'violet');
  const vars = b.area(0, 210, w * 3 + g * 2, 230, 'Variables', 'blue');
  b.card(PAD, 210 + PAD + SECTION_HEAD, 298, 126, 'We change|Independent variable', undefined, { group: vars });
  b.card(PAD + 322, 210 + PAD + SECTION_HEAD, 298, 126, 'We measure|Dependent variable and units', undefined, { group: vars });
  b.card(PAD + 644, 210 + PAD + SECTION_HEAD, 298, 126, 'We keep the same|Controls and confounders', undefined, { group: vars });
  const y = 500;
  const method = b.card(0, y, w, 200, 'Method|Sample, conditions, steps, how many times', 'violet');
  const results = b.card(w + g, y, w, 200, 'Results|What happened, before explaining it', 'yellow');
  const meaning = b.card((w + g) * 2, y, w, 200, 'Conclusion|Supported or not? How sure are we? What next?', 'blue');
  b.link(focus, hyp);
  b.link(hyp, pre);
  b.link(method, results);
  b.link(results, meaning);
  return b.done(focus);
}

function evidence(): Starter {
  const b = build('Claim and evidence');
  const focus = b.card(330, 0, 420, 120, 'Claim|One statement that could turn out to be false', 'violet');
  const pro = b.lane(0, 200, 424, 280, 'Supports it', 'violet', ['Finding and source', '']);
  const con = b.lane(656, 200, 424, 280, 'Speaks against it', 'coral', ['Finding and source', '']);
  b.card(0, 504, 340, 140, 'Other explanations|What else could cause this?', 'yellow');
  b.card(370, 504, 340, 140, 'Still unknown|What is missing?', 'blue');
  b.card(740, 504, 340, 140, 'How sure are we?|Low, medium or high, and why', 'blue');
  b.link(pro[1], focus, 'supports');
  b.link(con[1], focus, 'weakens');
  return b.done(focus);
}

function paperOutline(): Starter {
  const b = build('Paper outline');
  const parts: [string, ColorKey, string[]][] = [
    ['Introduction', 'violet', ['What is known|The background a reader needs', 'What is missing|The gap', 'Our question|What this paper answers']],
    ['Methods', 'blue', ['Participants or materials|Who or what, how many', 'Procedure|What was done, in order', 'Analysis|Tests, models, software']],
    ['Results', 'violet', ['Main finding|The one figure that tells the story', 'Other findings|What else held up', 'Null results|What did not show an effect']],
    ['Discussion', 'yellow', ['What it means|Answer to the question', 'Limits|What a critic would say', 'Next steps|The study that should follow']],
  ];
  let focus = '';
  parts.forEach(([title, color, cards], i) => {
    const x = i * 324;
    const group = b.add('section', x, 0, { text: title, color });
    cards.forEach((text, k) => {
      const id = b.card(x + PAD, PAD + SECTION_HEAD + k * 146, 252, 130, text, undefined, { group });
      focus ||= id;
    });
  });
  return b.done(focus);
}

/** Rows from best to worst, and under them what still has to find its place. All of it is sections that line things up. */
function tierList(filled = false): Starter {
  const b = build('Tier list');
  const [note, gap] = [128, 16];
  const [tall, step, wide] = [note + gap * 2, note + gap, 11 * (note + gap) + gap];
  const tiers: [string, string, number][] = [['S', '#DA3A26', 2], ['A', '#FF9F2E', 4], ['B', '#FFD02E', 5], ['C', '#38C1E8', 3], ['D', '#2B62DE', 3], ['E', '#7F4FE6', 1], ['F', '#F067C0', 2]];
  const line = (flow: 'row' | 'column', x: number, y: number, bw: number, bh: number, extra: Extra) => b.add('section', x, y, { flow, bx: x, by: y, bw, bh, ...extra });
  const fill = (group: string, x: number, y: number, count: number) => Array.from({ length: count }, (_, i) => b.note(x + gap + i * step, y + gap, 'yellow', 'Rank this', { group, bw: note, bh: note }));
  const [w, h] = [wide + gap * 2, tiers.length * (tall + gap) + gap];
  const all = line('column', 0, 0, w, h, { tint: '#1B1A24', tip: 'What are you ranking?' });
  tiers.forEach(([text, tint, count], i) => {
    const y = gap + i * (tall + gap);
    const row = line('row', gap, y, wide, tall, { tint: '#36353F', bare: true, group: all });
    b.add('rect', gap * 2, y + gap, { text, tint, line: false, bold: true, size: 36, bw: note, bh: note, group: row });
    if (filled) fill(row, gap + step, y, count);
  });
  const [first] = fill(line('row', 0, h + 92, w, tall, { text: 'Still to rank' }), 0, h + 92, filled ? 5 : 11);
  return b.done(first);
}

export interface Template { name: string; about: string; make: () => Starter; /** A fuller picture for templates that start almost empty. */ preview?: () => Starter }

export const TEMPLATE_GROUPS: { name: string; items: Template[] }[] = [
  { name: 'Think', items: [
    { name: 'Mind map', about: 'Grow one idea in every direction', make: mindMap, preview: mindMapGrown },
    { name: 'Affinity map', about: 'Sort loose notes into themes', make: affinityMap },
    { name: 'How might we', about: 'Turn problems into questions, then ideas', make: howMightWe },
    { name: 'Impact and effort', about: 'Decide what to do first', make: impactEffort },
    { name: 'Retrospective', about: 'What to keep, fix and try', make: retro },
  ] },
  { name: 'People', items: [
    { name: 'User persona', about: 'One person to design for', make: userPersona },
    { name: 'Empathy map', about: 'Says, thinks, does, feels', make: empathyMap },
    { name: 'User journey', about: 'Every step, and how it feels', make: userJourney },
    { name: 'Storyboard', about: 'Sketch a story in six scenes', make: storyboard },
  ] },
  { name: 'Plan', items: [
    { name: 'Project brief', about: 'Goal, scope, success, risks', make: projectBrief },
    { name: 'User flow', about: 'Screens, choices and paths', make: userFlow },
    { name: 'Competitor analysis', about: 'Compare what others do', make: competitors },
    { name: 'Tier list', about: 'Rank anything from S to F', make: tierList, preview: () => tierList(true) },
  ] },
  { name: 'Research', items: [
    { name: 'Experiment plan', about: 'From question to conclusion', make: experiment },
    { name: 'Literature review', about: 'Papers side by side', make: literature },
    { name: 'Claim and evidence', about: 'What supports it, what does not', make: evidence },
    { name: 'Paper outline', about: 'Introduction, methods, results, discussion', make: paperOutline },
  ] },
];
export const TEMPLATES = TEMPLATE_GROUPS.flatMap((g) => g.items);
