import webpush from 'web-push';
import { sql } from '../db';
import { decryptSecret, encryptSecret } from '../crypto';
import { config } from '../config';
import { deliverPush } from './webpush-delivery';
import type { Notification } from './types';

export async function vapidKeys(workspaceId: string) {
  return sql.begin(async tx => {
    // Serialize first-time generation; never replace a key behind existing subscriptions.
    await tx`select id from workspaces where id=${workspaceId} for update`;
    let [row] = await tx`select * from webpush_vapid where workspace_id=${workspaceId}`;
    if (!row) {
      const keys = webpush.generateVAPIDKeys();
      const secret = encryptSecret(keys.privateKey, `${workspaceId}:webpush-vapid`);
      [row] = await tx`insert into webpush_vapid (workspace_id, public_key, private_enc, key_version)
        values (${workspaceId}, ${keys.publicKey}, ${secret.data}, ${secret.version}) returning *`;
    }
    return { publicKey: row.public_key as string, privateKey: decryptSecret(row.private_enc, `${workspaceId}:webpush-vapid`, row.key_version) };
  });
}
export async function pushEnabled(workspaceId: string): Promise<boolean> {
  const [row] = await sql`select data from settings where workspace_id=${workspaceId}`;
  return row?.data?.webPushEnabled === true;
}
export async function notifyWebPush(workspaceId: string, notification: Notification) {
  if (!await pushEnabled(workspaceId)) return;
  const subscriptions = await sql`select endpoint,p256dh,auth from push_subscriptions where workspace_id=${workspaceId}`;
  if (!subscriptions.length) return;
  const keys = await vapidKeys(workspaceId);
  // A valid mailto contact, with no secrets; no Access token is sent to the push provider.
  const subject = `mailto:${config.ownerEmail}`;
  let failures = 0;
  // Bounded fan-out avoids unbounded simultaneous outbound sockets.
  for (let i = 0; i < subscriptions.length; i += 8) await Promise.all(subscriptions.slice(i, i + 8).map(async row => {
    try { await deliverPush({ endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } }, keys, subject, notification); }
    catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await sql`delete from push_subscriptions where workspace_id=${workspaceId} and endpoint=${row.endpoint}`;
      else failures++;
    }
  }));
  if (failures) throw new Error(`Web Push delivery failed for ${failures} subscriptions`); // Never log endpoint/body/keys.
}
