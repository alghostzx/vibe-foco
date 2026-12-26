import {
  LOOSE_IMAGES_COLLECTION_ID,
  LOOSE_IMAGES_COLLECTION_NAME,
  type ImageAsset,
  type ImageCollectionGroup,
} from './types.js';

/**
 * Groups flat ImageAsset items into sorted collection folders, keeping
 * named folder collections sorted naturally in pt-BR and placing the
 * artificial "Imagens Avulsas" collection at the end when present.
 */
export function groupImagesByCollection(images: ImageAsset[]): ImageCollectionGroup[] {
  const map = new Map<string, ImageCollectionGroup>();

  for (const img of images) {
    const id = img.collectionId || LOOSE_IMAGES_COLLECTION_ID;
    const name = img.collectionName || LOOSE_IMAGES_COLLECTION_NAME;
    const isLoose = id === LOOSE_IMAGES_COLLECTION_ID;

    let group = map.get(id);
    if (!group) {
      group = { id, name, isLoose, images: [] };
      map.set(id, group);
    }
    group.images.push(img);
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.isLoose !== b.isLoose) return a.isLoose ? 1 : -1;
    return a.name.localeCompare(b.name, 'pt-BR', { numeric: true });
  });
}
