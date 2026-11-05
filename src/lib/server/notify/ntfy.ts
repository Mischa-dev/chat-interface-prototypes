import { Buffer } from 'node:buffer';
import type { Notification, Notifier, NtfyConfig } from './types.js';

export class NotificationError extends Error {
  constructor(public readonly code: 'config' | 'http' | 'transport', public readonly status?: number) {
    super(`ntfy ${code} failure${status ? ` (${status})` : ''}`); this.name = 'NotificationError';
  }
}
/** Short summaries only. Caller must never pass credentials, questions containing secrets, or transcripts. */
export class NtfyNotifier implements Notifier {
  private endpoint: URL;
  constructor(private config: NtfyConfig, private request: typeof fetch = fetch) {
    try {
      const url = new URL(config.server);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(config.topic) ||
        (config.timeoutMs !== undefined && (!Number.isFinite(config.timeoutMs) || config.timeoutMs <= 0))) throw new Error();
      url.pathname = `${url.pathname.replace(/\/$/, '')}/${config.topic}`;
      this.endpoint = url;
    } catch { throw new NotificationError('config'); }
  }
  async notify(_workspaceId: string, notification: Notification): Promise<void> {
    const short = (s: string, n: number) => s.replace(/[\r\n\u0000-\u001f\u007f]/g, ' ').slice(0, n);
    let click: string | undefined;
    if (notification.url) {
      try {
        const url = new URL(notification.url);
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash ||
          [...url.searchParams.keys()].some(k => /token|ticket|secret|password|key|authorization/i.test(k))) throw new Error();
        click = url.href;
      } catch { throw new NotificationError('config'); }
    }
    if (notification.priority !== undefined && ![1, 2, 3, 4, 5].includes(notification.priority)) throw new NotificationError('config');
    const payload = { title: short(notification.title, 120), message: short(notification.body, 500),
      priority: notification.priority ?? 3, ...(click ? { click } : {}),
      ...(notification.tags ? { tags: notification.tags.slice(0, 8).map(t => short(t, 32)) } : {}) };
    const encoded = JSON.stringify(payload);
    const header = (s: string) => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`;
    if (this.config.accessToken && encoded.includes(this.config.accessToken)) throw new NotificationError('config');
    try {
      const response = await this.request(this.endpoint, { method: 'POST', redirect: 'error',
        headers: { 'content-type': 'text/plain; charset=utf-8', Title: header(payload.title), Priority: String(payload.priority),
          ...(payload.tags ? { Tags: payload.tags.map(header).join(',') } : {}),
          ...(payload.click ? { Click: payload.click } : {}),
          ...(this.config.accessToken ? { Authorization: `Bearer ${this.config.accessToken}` } : {}) },
        body: payload.message, signal: AbortSignal.timeout(this.config.timeoutMs ?? 10000) });
      // Topic endpoint uses text + headers (JSON publishing requires the server root).
      await response.body?.cancel();
      if (!response.ok) throw new NotificationError('http', response.status);
    } catch (error) {
      if (error instanceof NotificationError) throw error;
      throw new NotificationError('transport'); // Never retain request URL, bearer token, or response body.
    }
  }
}
