// Generates a new RSA key pair for a fixed development extension id.
// Prints the public key (manifest "key" field) and the derived extension id.
// The private key is never written anywhere: it is not needed, because the
// browser derives the id from the public key alone and the store signs
// published packages with its own key.
import { generateKeyPairSync } from 'node:crypto';
import { extensionIdFromKey } from './extension-id.mjs';

const RSA_MODULUS_BITS = 2048;

const { publicKey } = generateKeyPairSync('rsa', { modulusLength: RSA_MODULUS_BITS });
const key = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');

process.stdout.write(`${JSON.stringify({ key, id: extensionIdFromKey(key) }, null, 2)}\n`);
