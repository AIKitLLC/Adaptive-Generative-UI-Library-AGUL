import { describe, it, expect } from 'vite-plus/test';
import type { ChatMessage } from '@aikitstudio/agul-chat';
import { runAnnouncement } from './run-announcement.js';

const reply = (over: Partial<ChatMessage> = {}): ChatMessage => ({ id: 'a1', role: 'assistant', parts: [{ type: 'text', id: 't', text: 'All done', done: true }], ...over });

describe('runAnnouncement', () => {
  it('says nothing while the reply streams, then the whole reply once it ends', () => {
    expect(runAnnouncement('submitted', 'streaming', [reply()])).toBeUndefined();
    expect(runAnnouncement('streaming', 'ready', [reply()])).toBe('All done');
    expect(runAnnouncement('ready', 'ready', [reply()])).toBeUndefined();
  });

  it('names a stop, a failure, an approval and an empty reply', () => {
    expect(runAnnouncement('streaming', 'ready', [reply({ stopped: true })])).toMatch(/^Stopped/);
    expect(runAnnouncement('streaming', 'error', [], { message: 'Quota used up' })).toBe('The reply failed: Quota used up');
    const asking = reply({ parts: [{ type: 'tool', toolCallId: 'c', toolName: 'delete_record', state: 'approval-requested', inputText: '', approval: { id: 'x' } }] });
    expect(runAnnouncement('streaming', 'ready', [asking])).toBe('The agent needs your approval to run Delete record.');
    expect(runAnnouncement('streaming', 'ready', [reply({ parts: [] })])).toBe('The agent finished without a text reply.');
  });

  it('caps oversized multi-megabyte replies so live-region layout never stalls the browser', () => {
    const huge = 'a'.repeat(5 * 1024 * 1024);
    const announced = runAnnouncement('streaming', 'ready', [reply({ parts: [{ type: 'text', id: 't', text: huge, done: true }] })]);
    expect(announced).toBeDefined();
    expect(announced!.length).toBeLessThanOrEqual(513);
    expect(announced!.endsWith('…')).toBe(true);
  });
});
