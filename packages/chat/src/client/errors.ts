import { extractChunkError } from '../transports/chunk-text.js';

/** A chat endpoint answered with a non-2xx status. */
export class ChatHttpError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(status: number, message: string, body: string) {
    super(message);
    this.name = 'ChatHttpError';
    this.status = status;
    this.body = body;
  }
}

/** Builds the error for a failed response: the server's own message when its body has one. */
export async function httpError(response: Response): Promise<ChatHttpError> {
  const body = await response.text().catch(() => '');
  let message: string | undefined;
  try {
    const parsed: unknown = JSON.parse(body);
    message = extractChunkError(parsed) ?? (typeof (parsed as { message?: unknown })?.message === 'string' ? (parsed as { message: string }).message : undefined);
  } catch {
    if (body && body.length <= 200 && !body.trimStart().startsWith('<')) message = body.trim();
  }
  return new ChatHttpError(response.status, message || `The chat server answered ${response.status}`, body);
}
