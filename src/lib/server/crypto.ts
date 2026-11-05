/* Secrets at rest: AES-256-GCM with a versioned master key. The authenticated data binds a
 * ciphertext to its workspace + connection, so a row copied elsewhere won't decrypt. */
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { config } from './config';
import { env } from '$env/dynamic/private';
import { loadKeyring, seal, open, type Keyring } from './crypto-keyring.mjs';

let ring: Keyring | null = null;
function keyring(): Keyring {
  if (ring) return ring;
  let b64 = config.masterKeyB64;
  if (!b64 && config.masterKeyFile) b64 = readFileSync(config.masterKeyFile, 'utf8').trim();
  if (!b64 && config.authMode === 'dev') {
    const f = '.data/master.key';
    if (!existsSync(f)) { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, randomBytes(32).toString('base64'), { mode: 0o600, flag: 'wx' }); }
    b64 = readFileSync(f, 'utf8').trim();
  }
  return (ring = loadKeyring({ ...env, NOOK_MASTER_KEY: b64 }));
}
export function encryptSecret(plain: string, aad: string): { data: Buffer; version: number } {
  return seal(plain, aad, keyring());
}
/** Fail at boot if the keyring is missing, malformed or ambiguous. */
export function checkMasterKey() { keyring(); }
export function decryptSecret(data: Buffer, aad: string, version = 1): string {
  return open(data, aad, version, keyring());
}

/** "sk-…a1f3": enough to recognise a key, never enough to use it */
export const secretHint = (s: string) => (s.length > 10 ? `${s.slice(0, 3)}…${s.slice(-4)}` : '…');

export const newId = (prefix: string) => `${prefix}_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
