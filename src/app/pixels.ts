export interface PixelCounts {
  matching: number;
  different: number;
}

async function readPixels(png: string) {
  const header = atob(png.slice(0, 32));
  if (header.length < 24 || header.slice(12, 16) !== 'IHDR') return;
  const dimensions = new DataView(Uint8Array.from(header, byte => byte.charCodeAt(0)).buffer);
  const width = dimensions.getUint32(16);
  const height = dimensions.getUint32(20);
  if (!width || !height || width * height > 16_000_000) return;

  const bytes = Uint8Array.from(atob(png), byte => byte.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  try {
    const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
    if (!context) return;
    context.drawImage(image, 0, 0);
    const pixels = new Uint32Array(context.getImageData(0, 0, width, height).data.buffer);
    return { width, height, pixels };
  } finally {
    image.close();
  }
}

/** Compare decoded pixels at the same position. An unpaired pixel counts as different. */
export async function comparePixels(before?: string, after?: string): Promise<PixelCounts | undefined> {
  if (!before || !after || typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') return;
  try {
    const left = await readPixels(before);
    if (!left) return;
    if (before === after) return { matching: left.width * left.height, different: 0 };
    const right = await readPixels(after);
    if (!right) return;
    const width = Math.min(left.width, right.width);
    const height = Math.min(left.height, right.height);
    let matching = 0;
    for (let y = 0; y < height; y++) {
      const a = y * left.width;
      const b = y * right.width;
      for (let x = 0; x < width; x++) if (left.pixels[a + x] === right.pixels[b + x]) matching++;
    }
    const union = left.width * left.height + right.width * right.height - width * height;
    return { matching, different: union - matching };
  } catch {
    return;
  }
}
