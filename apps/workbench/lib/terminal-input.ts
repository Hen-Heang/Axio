/** Characters per terminal input request, well under the server's byte limit even for wide scripts. */
export const INPUT_CHUNK = 4000;

/**
 * The first `size` UTF-16 units of `text`, one fewer when that would cut a character
 * made of a surrogate pair (most emoji) in two: each half would reach the shell as a
 * replacement character.
 */
export function inputChunk(text: string, size = INPUT_CHUNK): string {
  if (text.length <= size) return text;
  const last = text.charCodeAt(size - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? size - 1 : size);
}
