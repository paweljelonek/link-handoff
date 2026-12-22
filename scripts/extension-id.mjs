// Prints the extension id derived from the "key" field of the extension manifest.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const EXTENSION_ID_LENGTH = 32;
const HEX_RADIX = 16;
const LETTER_A = 'a'.charCodeAt(0);

/** Derives an extension id from a base64 SubjectPublicKeyInfo key. */
export function extensionIdFromKey(base64Key) {
  return [
    ...createHash('sha256')
      .update(Buffer.from(base64Key, 'base64'))
      .digest('hex')
      .slice(0, EXTENSION_ID_LENGTH),
  ]
    .map((digit) => String.fromCharCode(LETTER_A + Number.parseInt(digit, HEX_RADIX)))
    .join('');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const manifestUrl = new URL('../packages/extension/manifest.json', import.meta.url);
  const manifest = JSON.parse(await readFile(manifestUrl, 'utf8'));
  process.stdout.write(`${extensionIdFromKey(manifest.key)}\n`);
}
