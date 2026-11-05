import { NtfyNotifier } from './ntfy.js';
import type { Notification, NtfyConfig, Notifier } from './types.js';
export { NtfyNotifier, NotificationError } from './ntfy.js';
export type * from './types.js';
/** Engine facade: config lookup/storage is the engine's responsibility. */
export function notify(workspaceId: string, notification: Notification, config: NtfyConfig | Notifier): Promise<void> {
  const notifier = 'notify' in config ? config : new NtfyNotifier(config);
  return notifier.notify(workspaceId, notification);
}
