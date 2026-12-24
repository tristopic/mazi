/**
 * The server's half of a blind signature: RFC 9474 §4.3, BlindSign.
 *
 * It is one private-key RSA operation on the blinded value. The library that
 * serves the browser does it with big numbers in JavaScript, which took about
 * half a second of the server's only thread for each voter: two voters a
 * second, and every other request waiting behind them. OpenSSL does the same
 * operation in about a millisecond, and in constant time. The result is the
 * same bytes (tests/integration/blind-sig.test.ts).
 */
import { constants, createPrivateKey, privateEncrypt, publicDecrypt } from 'node:crypto';
import { base64ToBytes, bytesToBase64, type PrivateKey } from '@shared/blind-sig';

export function signBlinded(blindedB64: string, privateKey: PrivateKey): string {
  const key = createPrivateKey({ key: JSON.parse(Buffer.from(privateKey.d, 'base64').toString('utf8')), format: 'jwk' });
  const size = (key.asymmetricKeyDetails?.modulusLength ?? 0) / 8;
  const blinded = base64ToBytes(blindedB64);
  const n = Buffer.from(privateKey.n, 'base64');
  const modulus = Buffer.concat([Buffer.alloc(Math.max(0, size - n.length)), n]).subarray(-size);
  if (blinded.length !== size || Buffer.compare(blinded, modulus) >= 0) throw new Error('blinded value is out of range for this key');
  const raw = { key, padding: constants.RSA_NO_PADDING };
  const signature = privateEncrypt(raw, blinded);
  // RFC 9474 step 4: a signature with a fault in it would give the key away.
  if (!publicDecrypt(raw, signature).equals(blinded)) throw new Error('signing failure');
  return bytesToBase64(signature);
}
