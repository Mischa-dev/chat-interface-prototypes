import webpush from 'web-push';
import type { Notification } from './types';
/** Subscription endpoints cause server egress: restrict to known browser push services. */
export function validPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return endpoint.length <= 2048 && u.protocol === 'https:' && !u.username && !u.password && !u.hash && !u.port &&
      (['fcm.googleapis.com', 'web.push.apple.com', 'updates.push.services.mozilla.com'].includes(u.hostname) ||
       u.hostname.endsWith('.push.services.mozilla.com') || u.hostname.endsWith('.notify.windows.com'));
  } catch { return false; }
}
export function pushPayload(notification: Notification): string {
  // Lock-screen notifications deliberately reveal no transcript/question/URL or credentials.
  // The app fetches authenticated details only after it is opened.
  return JSON.stringify({ title: 'nook', body: 'An assistant has an update. Open nook to view it.', tag: 'nook-update', url: '/' });
}
export async function deliverPush(subscription: webpush.PushSubscription, keys: { publicKey: string; privateKey: string }, subject: string, notification: Notification) {
  return webpush.sendNotification(subscription, pushPayload(notification), {
    vapidDetails: { subject, ...keys }, TTL: 3600, urgency: 'normal', timeout: 10_000
  });
}
