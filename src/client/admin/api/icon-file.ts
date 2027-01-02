// 選んだ画像のファイルを、端末の上で小さな PNG に描き直す（docs/to-be/design.md §2.17）。SVG も PNG にして送る。
import { fitInSquare, smallestPng } from '../domain/icon-size';

/** Safari のキャンバスで SVG を描けるかは、実機確認（U-4、#73）で確認する。描けないと null になる。 */
export async function shrinkToPng(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('画像を読めません'));
      image.src = url;
    });
    return smallestPng((size) => {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const box = fitInSquare(image.naturalWidth, image.naturalHeight, size);
      canvas.getContext('2d')!.drawImage(image, box.x, box.y, box.width, box.height);
      return canvas.toDataURL('image/png');
    });
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
