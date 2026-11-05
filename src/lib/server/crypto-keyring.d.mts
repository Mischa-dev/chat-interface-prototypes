export interface Keyring { current: number; keys: Map<number, Buffer> }
export function loadKeyring(env: Record<string, string | undefined>): Keyring;
export function seal(plain: string, aad: string, ring: Keyring): { data: Buffer; version: number };
export function open(data: Buffer, aad: string, version: number, ring: Keyring): string;
