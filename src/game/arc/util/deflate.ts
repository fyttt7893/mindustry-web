/**
 * zlib deflate/inflate via the Web Compression Streams API.
 * Port of the java.util.zip semantics used by SaveIO (zlib-wrapped streams).
 *
 * - `deflate` → `CompressionStream('deflate')` (zlib format: 0x78 header + deflate + adler32)
 * - `inflate` → `DecompressionStream('deflate')` with up-front zlib header validation
 */

/** Wraps bytes in a Blob for stream piping (typed for Uint8Array<ArrayBufferLike>). */
function bytesBlob(data: Uint8Array): Blob {
  return new Blob([data as BlobPart]);
}

/** Compresses data into the zlib format (RFC 1950), single pass. */
export async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = bytesBlob(data).stream().pipeThrough(new CompressionStream('deflate'));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

/** Checks the 2-byte zlib header (CMF/FLG): CM must be 8, CINFO <= 7, and the pair must be a multiple of 31. */
function isValidZlibHeader(data: Uint8Array): boolean {
  if (data.length < 2) return false;
  const cmf = data[0], flg = data[1];
  if (cmf !== 0x78) return false; // only the standard 32K-window deflate CMF used by Java/browsers
  if (((cmf << 8) | flg) % 31 !== 0) return false; // header check bits
  if (flg & 0x20) return false; // FDICT (preset dictionary) — never used by Mindustry saves
  return true;
}

/** Decompresses zlib-format data. Empty input yields empty output; bad headers throw. */
export async function inflate(data: Uint8Array): Promise<Uint8Array> {
  if (data.length === 0) return new Uint8Array(0);
  if (!isValidZlibHeader(data)) throw new Error('Invalid zlib stream');
  const stream = bytesBlob(data).stream().pipeThrough(new DecompressionStream('deflate'));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}
