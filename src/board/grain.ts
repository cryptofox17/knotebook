/**
 * The grain of paper is worked out by a filter, and browsers do that again for every note at every zoom. It looks the
 * same as a picture, so one is made of it at the start.
 */
const SIZE = 160;
const SHARP = 3;

export async function bakeGrain() {
  const root = document.documentElement;
  const from = /url\("(data:[^"]+)"\)/.exec(getComputedStyle(root).getPropertyValue('--grain'))?.[1];
  if (!from || !CSS.supports('background-image', `image-set(url("a") ${SHARP}x)`)) return;
  try {
    const img = new Image(SIZE * SHARP, SIZE * SHARP);
    img.src = from.replace(/\\(.)/g, '$1');
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = SIZE * SHARP;
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done));
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    // Ready before it is used, or every note would blink.
    const made = new Image();
    made.src = url;
    await made.decode();
    root.style.setProperty('--grain', `image-set(url("${url}") ${SHARP}x)`);
  } catch { /* the filter still works, only slower */ }
}
