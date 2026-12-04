import type { GenUiScenario } from './types.js';
import { actionSpec } from './app-step.js';

/**
 * Why this scenario: the other two use host widgets (app steps, choice cards). This one is a plain form
 * (dates, a select, switches, text), drawn by AGUL's own fields, to show that an ordinary form works in chat too.
 */
const body = {
  type: 'object',
  required: ['from', 'to', 'kind'],
  properties: {
    from: { type: 'string', format: 'date', title: 'First day off', default: '2026-12-21' },
    to: { type: 'string', format: 'date', title: 'Last day off', default: '2026-12-24' },
    kind: { type: 'string', title: 'Type', enum: ['Vacation', 'Personal', 'Sick'], default: 'Vacation' },
    cover: { type: 'string', title: 'Who covers for you', default: 'Sam' },
    note: {
      type: 'string',
      title: 'Note to your manager',
      default: 'Taking the week before Christmas off. Sam has the on-call handover.',
      'x-agul-widget': 'textarea',
    },
    calendar: { type: 'boolean', title: 'Block my calendar', default: true },
  },
};

const s = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value) : '');

export const timeOff: GenUiScenario = {
  id: 'time-off',
  prompt: 'Book me time off the week before Christmas.',
  textAnswer: `Sure. I can request Vacation from Mon Dec 21 to Thu Dec 24, with Sam covering, and block your calendar.

Should I send it to your manager with this note: "Taking the week before Christmas off. Sam has the on-call handover."?`,
  spec: actionSpec({
    title: 'Time off',
    path: '/requests/time-off',
    operationId: 'requestTimeOff',
    summary: 'Time off request',
    description: 'Check the dates and the note. Nothing goes to your manager until you send it.',
    submit: 'Send request',
    body,
  }),
  respond: (input) => [
    { step: 'request', result: `${s(input.kind)} request sent: ${s(input.from)} to ${s(input.to)}`, status: 'done' },
    { step: 'cover', result: input.cover ? `${s(input.cover)} named as cover` : 'No cover named', status: input.cover ? 'done' : 'skipped' },
    {
      step: 'calendar',
      result: input.calendar === false ? 'Calendar left as it is' : 'Calendar blocked for those days',
      status: input.calendar === false ? 'skipped' : 'done',
    },
  ],
};
