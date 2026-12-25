import type { Shape } from '@penpot/plugin-types';

/**
 * What the plugin remembers about a shape. Penpot files private plugin data under an id that is made up at
 * every installation, so it is lost to other people and after installing again. Shared data under our own
 * name is not. Boards from before this used private data, which is still read and moved over.
 */
// The plugin's first name. It has to stay: every existing board is stored under it.
const SPACE = 'thoughtboard';
export type Key = 'doc' | 'sync' | 'id' | 'part' | 'drawing';

export const recall = (shape: Shape, key: Key): string => shape.getSharedPluginData(SPACE, key) || shape.getPluginData(key) || '';

export function store(shape: Shape, key: Key, value: string) {
  shape.setSharedPluginData(SPACE, key, value);
  // An old private copy would come back to life as soon as the shared one is emptied.
  if (shape.getPluginData(key)) shape.setPluginData(key, '');
}

const isOld = (shape: Shape, key: Key) => !shape.getSharedPluginData(SPACE, key) && !!shape.getPluginData(key);

/** What still has to be moved for this shape. Reading works before, during and after the move. */
export const oldKeys = (shape: Shape): Key[] => (['doc', 'sync', 'id', 'part'] as const).filter((key) => isOld(shape, key));

export function moveOver(shape: Shape, key: Key) {
  // It may have been written the new way in the meantime. Moving it again would put nothing over something.
  if (!isOld(shape, key)) return;
  const value = shape.getPluginData(key);
  shape.setSharedPluginData(SPACE, key, value);
  // Only let go of the old copy once the new one is certainly there.
  if (shape.getSharedPluginData(SPACE, key) === value) shape.setPluginData(key, '');
}
