// Photo textures — imported so they get inlined into the single-file build.
import glass from "../assets/tex/glass.webp";
import brick from "../assets/tex/brick.webp";
import modern from "../assets/tex/modern.webp";
import stone from "../assets/tex/stone.webp";
import shops from "../assets/tex/shops.webp";
import asphalt from "../assets/tex/asphalt.webp";
import grass from "../assets/tex/grass.webp";
import leaves from "../assets/tex/leaves.webp";

const URLS = { glass, brick, modern, stone, shops, asphalt, grass, leaves };
export type Images = Record<keyof typeof URLS, HTMLImageElement>;

export async function loadImages(onProgress: (p: number) => void): Promise<Images> {
  const keys = Object.keys(URLS) as (keyof typeof URLS)[];
  let done = 0;
  const out = {} as Images;
  await Promise.all(
    keys.map(
      (k) =>
        new Promise<void>((resolve, reject) => {
          const img = new Image();
          img.onload = () => {
            out[k] = img;
            onProgress(++done / keys.length);
            resolve();
          };
          img.onerror = () => reject(new Error(`Failed to load texture ${k}`));
          img.src = URLS[k];
        }),
    ),
  );
  return out;
}
