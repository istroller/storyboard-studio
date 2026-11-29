/**
 * Zip writing lives apart from package.ts so the renderer can import the
 * course builders (pure string work) without pulling JSZip into its bundle.
 */
import JSZip from 'jszip';
import type { OutFile } from './package.ts';

export async function zipFiles(files: OutFile[]): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const file of files) {
    if (file.base64 !== undefined) zip.file(file.path, file.base64, { base64: true });
    else zip.file(file.path, file.text ?? '');
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
