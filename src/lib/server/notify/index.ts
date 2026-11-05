import { NtfyNotifier } from './ntfy.js';
import type { Notification, NtfyConfig, Notifier } from './types.js';
export { NtfyNotifier, NotificationError } from './ntfy.js';
export type * from './types.js';
export interface NotificationChannels { ntfy?: NtfyConfig; webPush?: boolean }
/** Fan out independently: failure of one channel must not prevent another's delivery.
 * Legacy NtfyConfig/Notifier calls remain supported. New engine callers should pass
 * {ntfy, webPush:true} (push still checks workspace settings), or omit config for push only. */
export async function notify(workspaceId: string, notification: Notification, config?: NtfyConfig | Notifier | NotificationChannels): Promise<void> {
  if (config && 'notify' in config) return config.notify(workspaceId, notification);
  const channels: NotificationChannels = config && 'server' in config ? { ntfy: config } : config ?? { webPush: true };
  const sends: Promise<void>[] = [];
  if (channels.ntfy) sends.push(Promise.resolve().then(() => new NtfyNotifier(channels.ntfy!).notify(workspaceId, notification)));
  if (channels.webPush) sends.push(import('./webpush').then(m => m.notifyWebPush(workspaceId, notification)));
  const results = await Promise.allSettled(sends);
  if (results.some(r => r.status === 'rejected')) throw new Error('Notification delivery failed');
}
