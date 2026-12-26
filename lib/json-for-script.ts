/**
 * JSON that is safe inside a <script> tag. Listing titles and descriptions are
 * typed by users, and a plain JSON.stringify leaves "</script>" intact, which
 * would close the tag and run whatever follows.
 */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}
