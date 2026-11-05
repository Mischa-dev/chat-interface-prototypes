/* Small built-in tools every assistant gets. */
import { registerTool } from './registry';

registerTool({
  name: 'current_time',
  label: 'Checking the time',
  description: 'Get the current date and time (ISO 8601, UTC, plus the server time zone offset). Use when the answer depends on today\'s date or the time.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  async run() {
    const now = new Date();
    return { content: JSON.stringify({ utc: now.toISOString(), unix: Math.floor(now.getTime() / 1000), offsetMinutes: -now.getTimezoneOffset() }), summary: now.toISOString().slice(0, 16).replace('T', ' ') + ' UTC' };
  }
});
