/* Who is calling. Production: Cloudflare Access sits in front and signs a JWT for every request;
 * we verify it ourselves (signature, issuer, audience, expiry) and map its email to a nook user.
 * The identity adapter is the only part a future SaaS login (OIDC / passkeys) has to replace. */
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { config } from './config';
import { sql } from './db';
import { newId } from './crypto';

export interface Principal { userId: string; email: string; workspaceId: string; role: 'owner' | 'member'; /** ms epoch the identity proof expires (Access JWT exp) */ expiresAt?: number }

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
const team = () => `https://${config.accessTeam.replace(/^https?:\/\//, '').replace(/\/$/, '')}`;

async function accessIdentity(req: Request): Promise<{ email: string; exp: number } | null> {
  const token = req.headers.get('cf-access-jwt-assertion') ?? cookie(req, 'CF_Authorization');
  if (!token) return null;
  jwks ??= createRemoteJWKSet(new URL(`${team()}/cdn-cgi/access/certs`));
  try {
    // Access signs with RS256; exp/iat/sub/email must all be present
    const { payload } = await jwtVerify(token, jwks, { issuer: team(), audience: config.accessAud, algorithms: ['RS256'], requiredClaims: ['exp', 'iat', 'sub', 'email'] });
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    if (!email || !payload.exp) return null;
    return { email, exp: payload.exp * 1000 };
  } catch {
    return null;
  }
}

function cookie(req: Request, name: string): string | null {
  const c = req.headers.get('cookie');
  if (!c) return null;
  for (const part of c.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k !== name) continue;
    try { return decodeURIComponent(v.join('=')); } catch { return null; } // malformed cookie = not signed in, never a 500
  }
  return null;
}

const cache = new Map<string, { p: Principal; at: number }>();

async function principalFor(email: string): Promise<Principal | null> {
  const hit = cache.get(email);
  if (hit && Date.now() - hit.at < 60_000) return hit.p;
  const rows = await sql<{ user_id: string; workspace_id: string; role: 'owner' | 'member' }[]>`
    select u.id as user_id, m.workspace_id, m.role
    from users u join memberships m on m.user_id = u.id
    where u.email = ${email}
    order by m.created_at limit 1`;
  if (!rows.length) return null;
  const p: Principal = { userId: rows[0].user_id, email, workspaceId: rows[0].workspace_id, role: rows[0].role };
  cache.set(email, { p, at: Date.now() });
  return p;
}

export async function authenticate(req: Request): Promise<Principal | null> {
  if (config.authMode === 'dev') return principalFor(config.ownerEmail);
  const id = await accessIdentity(req);
  if (!id) return null;
  const p = await principalFor(id.email);
  return p ? { ...p, expiresAt: id.exp } : null;
}

/** first boot: the owner account and its workspace (idempotent) */
export async function bootstrapOwner() {
  const email = config.ownerEmail;
  await sql.begin(async (tx) => {
    const u = await tx<{ id: string }[]>`select id from users where email = ${email}`;
    if (u.length) return;
    const userId = newId('u'), wsId = newId('ws');
    await tx`insert into users (id, email) values (${userId}, ${email})`;
    await tx`insert into workspaces (id, name) values (${wsId}, 'Personal')`;
    await tx`insert into memberships (workspace_id, user_id, role) values (${wsId}, ${userId}, 'owner')`;
    await tx`insert into settings (workspace_id) values (${wsId})`;
    console.log(`nook: created owner ${email}`);
  });
}

/** JSON mutations must come from our own page: blocks cross-site requests riding the Access cookie */
export function sameOrigin(req: Request, url: URL): boolean {
  if (req.method === 'GET' || req.method === 'HEAD') return true;
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const origin = req.headers.get('origin');
  if (!origin) return site === 'same-origin';
  // a configured public origin is the only one accepted; otherwise the request's own origin
  return origin === (config.publicOrigin || url.origin);
}
