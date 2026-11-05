export type NotificationPriority = 1 | 2 | 3 | 4 | 5;
export interface Notification {
  title: string;
  body: string;
  url?: string;
  priority?: NotificationPriority;
  tags?: string[];
}
export interface Notifier {
  notify(workspaceId: string, notification: Notification): Promise<void>;
}
export interface NtfyConfig {
  server: string;
  topic: string;
  accessToken?: string;
  timeoutMs?: number;
}
