import 'server-only';
import { checkBotId } from 'botid/server';

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(data, { status, headers: { 'cache-control': 'no-store', ...headers } });

/** Rejects requests that Vercel BotID classifies as automated. */
export async function rejectBots(): Promise<Response | null> {
  const v = await checkBotId();
  return v.isBot ? json({ error: 'bot' }, 403) : null;
}

export async function readJson(req: Request, maxBytes = 16_000): Promise<unknown> {
  const text = await req.text();
  if (text.length > maxBytes) throw new Error('too large');
  return text ? JSON.parse(text) : {};
}
