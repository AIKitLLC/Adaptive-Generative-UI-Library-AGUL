/**
 * The one `agul_form` call every card in the gallery draws.
 *
 * Why one shared call: the gallery shows that the same tool input gives the same form in every
 * framework. If each card had its own sample, a reader could not tell the adapter from the data.
 */
import type { AgulFormToolInput } from '@aikitstudio/agul-core';

export const sampleFormCall: AgulFormToolInput = {
  title: 'Book a table',
  description: 'The model asks for what it needs before it books.',
  submitLabel: 'Book it',
  schema: {
    type: 'object',
    properties: {
      name: { type: 'string', title: 'Name on the booking' },
      people: { type: 'integer', title: 'People', minimum: 1, maximum: 12, default: 2 },
      time: { type: 'string', title: 'Time', enum: ['18:00', '19:00', '20:00'] },
      notes: { type: 'string', title: 'Allergies or notes' },
    },
    required: ['name', 'people', 'time'],
  },
};

/** A fixed id per card, so a screenshot is the same on every run. */
export const callId = (framework: string): string => `call-${framework}`;

/** What a user typed into the sample form, for the `?answered` view. */
export const sampleAnswer = { name: 'Ann Lee', people: 2, time: '19:00', notes: 'One child seat' };

/**
 * `integrations.html?answered` starts every card after the user answered.
 * Why: a PR that changes the answered view needs a screenshot of it, and clicking through four forms
 * by hand on every PR is slow and easy to get wrong.
 */
export const startAnswered = (): boolean => new URLSearchParams(window.location.search).has('answered');
