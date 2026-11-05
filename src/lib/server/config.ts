/* Server configuration, read once from the environment. See deploy/nook.env.example. */
import { env } from '$env/dynamic/private';

export type AuthMode = 'access' | 'dev';

function req(name: string): string {
  const v = env[name];
  if (!v) throw new Error(`nook: missing required env ${name}`);
  return v;
}

export const config = {
  databaseUrl: env.DATABASE_URL || 'postgres://nook@localhost:5433/nook',
  authMode: (env.AUTH_MODE === 'dev' ? 'dev' : 'access') as AuthMode,
  /** the first account; created on boot (multi-user tables exist, signup does not) */
  ownerEmail: (env.OWNER_EMAIL || '').toLowerCase(),
  /** Cloudflare Access: team domain (e.g. mischa.cloudflareaccess.com) and the app's AUD tag */
  accessTeam: env.CF_ACCESS_TEAM_DOMAIN || '',
  accessAud: env.CF_ACCESS_AUD || '',
  /** base64 32-byte key for encrypting provider keys (NOOK_MASTER_KEY or NOOK_MASTER_KEY_FILE) */
  masterKeyB64: env.NOOK_MASTER_KEY || '',
  masterKeyFile: env.NOOK_MASTER_KEY_FILE || '',
  /** origin the browser uses (for mutation Origin checks); empty = same host as request */
  publicOrigin: (env.NOOK_PUBLIC_ORIGIN || '').replace(/\/$/, ''),
  /** offer the built-in mock model (handy for dev and tests; no API spend) */
  mockModels: env.NOOK_MOCK_MODELS === '1',
  /** dev auth must be opted into explicitly; it trusts every request as the owner */
  allowDevAuth: env.NOOK_ALLOW_DEV_AUTH === '1'
};

export function assertConfig() {
  if (!config.ownerEmail) req('OWNER_EMAIL');
  if (config.authMode === 'access') { req('CF_ACCESS_TEAM_DOMAIN'); req('CF_ACCESS_AUD'); }
  if (config.authMode === 'dev' && !config.allowDevAuth) throw new Error('nook: AUTH_MODE=dev requires NOOK_ALLOW_DEV_AUTH=1 (never on a public host)');
}
