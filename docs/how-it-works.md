# How Knotebook works

The details: every feature, how it is built, and how to work on the code. For the short version, see the [README](../README.md).

## Running it

To run it yourself you need [Node](https://nodejs.org). Then:

```sh
npm install
npm start
```

and install `http://localhost:4400/manifest.json` in Penpot. Keep `npm start` running while you use it. `npm test` runs the tests.

To host your own copy, run `npm run build` and put `dist/` on any static host that sends
`Access-Control-Allow-Origin: *` (`public/_headers` does this on Netlify and Cloudflare Pages).

`http://localhost:4400` also works by itself in a browser tab, saving to that browser only.

## Using the board

Press `?` on the board for every shortcut. The essentials work without the mouse:

- Hold `N` (or another add key) to stamp: a ghost shows the exact place, `Space` drops one, `Tab` changes the
  colour, the arrows move it, `Esc` ends it.
- `1` to `8` drop something in a colour, `Tab` right after changes its type, `Enter` writes in it.
- `Cmd/Ctrl + arrow` adds another on that side, the arrows walk, `L` connects.
- `N C M R O D T S` add a note, card, mind map, box, oval, decision, text or section and start typing.
- `P` is the pencil, `W` turns rough shapes into real ones, `F` hides every button, `/` opens a searchable menu.

`Cmd/Ctrl + F` finds text, links, picture names and colours ("blue"), also in folded branches.

Paste or drop anything and the board works out what it is: a link (YouTube videos play in place), a picture, a colour code (`#`, `rgb`, `hsl`, `oklch`),
a list of named colours, a coolors.co link, an outline or plain text. A picture gives a palette of its main
colours, a swatch gives ten shades and shows whether text can be read on it, and swatches can be sent to the
file's colour library or to its design tokens. `K` adds a random colour that goes with the others, `Tab` rolls again. Pictures are stored by Penpot, in the file.

New things land exactly under the mouse if it was just moved, and next to the selected one otherwise.

Penpot limits plugin windows to 90% of the screen. The arrows button at the top right opens the board in
its own browser window instead. Keep the small plugin window open, because it connects the two.

## How it fits together

- `src/board` is the window you think in. It owns the document.
- `src/plugin` runs inside Penpot. `mirror.ts` draws the document as shapes and reports edits made on the page.
- `src/shared/style.ts` has the colours, note looks and fonts. Templates are in `src/shared/templates.ts`.
- `src/shared` holds the document model, the layout and the messages between the two.

The document is stored on the Penpot board as shared plugin data under `thoughtboard` (`doc`), next to the last known position and
text of every note (`sync`). Comparing that with the page is how edits made on the page are found, even
those made while the plugin was closed. Unsaved typing is also kept in the browser's local storage.

Penpot files private plugin data under an id that is new at every installation, so other people and fresh
installs cannot read it. Early boards used it; `src/plugin/data.ts` still reads it and moves it over. "Saved" is
shown once Penpot's server confirms (`waitForSave`); until then the browser keeps a draft.

## On the Penpot page

Every note is a native board with a flex layout, so its text wraps when you resize it. Sections are boards
that hold their notes, and sketches are boards that hold their lines. Connections are locked paths.

Bold, italic, underline and alignment are drawn as real text formatting. Penpot aligns whole texts, not
lines, so lines with different alignment become separate texts stacked in the note.

Moving, resizing, retyping and deleting carry back to the board. Restyling, formatting done in Penpot and
new shapes do not.

`X` puts a sticker on the corner of what is selected. With the mouse it is a stamp: you see it first, a click sticks it,
and `1` to `8` or `Tab` change it. A sticker holds on to
whatever is under its middle and moves with it.

A section can line up what is in it, in a row or in a column: three buttons appear when you select one. Things change places
when you drag them past each other, and sections can go inside sections, which is how the tier list is made. A section's name can be hidden
from its menu.

A branch of a mind map stays where it is dropped, and nothing else moves. `Tidy up` in the menu brings back neat rows.

`A` adds a timer and `G` a dice. Space starts or rolls. The dice picks from the section it is in, else from the whole
board, or from a list of its own. Both live on the board only and are not drawn on the Penpot page.

Every note and shape takes one of the presets or a colour of your own, with an outline or without.

The toolbar sticks to any edge or corner: drag it by the dots, or choose a side in Settings. Every board lies on a
mat; its colour (a light set, a dark set and your own) and its pattern are behind the round button at the top. Light and
dark mode each remember what new boards start with. Everything you add has a sound of its own, made in
`src/board/sound.ts` and switched off in Settings.

`H` goes to the first page with every board in the file, and back. Tick some with Space and delete them with Backspace. They can be put back
until the window is closed. Shapes you drew on a board yourself in Penpot are moved out onto the page first.

Boards of thousands of things: up close only what is in sight is on the page, and with more than 200 things in sight
`src/board/far.ts` paints them as one picture. `test/big.test.ts` guards how much work the Penpot side does.

Your own templates are on the last page of the notebook and travel as `.template.json` files (`src/shared/share.ts`).

## Licences

`npm run build` puts the licences of everything that is shipped in `dist/licenses.txt`, and stops when a package has one
that has not been looked at. Icons, stickers, sounds and templates were made for this plugin.

## Develop

`npm run dev` rebuilds on change. `npm test` runs the logic against `test/fakePenpot.ts`, a stand-in for
Penpot. `npx vite` and `/test/harness.html` runs the whole plugin against it in a browser.
