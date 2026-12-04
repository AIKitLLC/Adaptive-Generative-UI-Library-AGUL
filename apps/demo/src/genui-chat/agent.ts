/**
 * A stand-in agent: no LLM, just keyword rules.
 * Why: the demo is about what the host does with the agent's answer (text or a form), so the answer
 * must be predictable. A real agent would send the same two kinds of message.
 */
import { chatScenarios, type GenUiScenario } from '../genui/scenarios/index.js';
import { chatReducer, createChat, type ChatState, type Message } from './threads.js';

type AgentMessage = Exclude<Message, { role: 'user' }> extends infer M ? (M extends unknown ? Omit<M, 'id'> : never) : never;

const RULES: Array<{ test: RegExp; scenario: string; intro: string }> = [
  { test: /\b(sick|ill|unwell|fever|flu)\b/i, scenario: 'sick-day', intro: 'Sorry you’re unwell. Here is your morning in one view.' },
  { test: /\b(dinner|priya|restaurant)\b/i, scenario: 'dinner', intro: 'Friday works. Pick a time, a table and a ride.' },
  { test: /\b(time off|day off|days off|vacation|holiday|leave|christmas)\b/i, scenario: 'time-off', intro: 'Here is the request. Check the dates first.' },
];

export const SUGGESTIONS = chatScenarios.map((scenario) => scenario.prompt);

export const HELP = 'I can sort out a sick day, move a dinner or book time off. Try one of the suggestions below.';

export function scenarioById(id: string): GenUiScenario | undefined {
  return chatScenarios.find((scenario) => scenario.id === id);
}

/** The short name a folded form shows: the spec's own title. */
export function formTitle(scenario: GenUiScenario): string {
  const title = (scenario.spec.info as { title?: unknown } | undefined)?.title;
  return typeof title === 'string' ? title : scenario.id;
}

/** What the agent sends back for one user message: a form when it knows the task, text otherwise. */
export function answer(text: string): AgentMessage {
  const rule = RULES.find((item) => item.test.test(text));
  if (rule) return { role: 'agent', kind: 'ui', scenarioId: rule.scenario, intro: rule.intro, done: false };
  if (/^\s*(hi|hello|hey)\b/i.test(text)) return { role: 'agent', kind: 'text', text: `Hi! ${HELP}` };
  return { role: 'agent', kind: 'text', text: `I can’t do that one in this demo. ${HELP}` };
}

/** Three conversations already going, so switching threads can be tried straight away. */
export function seededChat(): ChatState {
  let state = createChat();
  const prompts = [...SUGGESTIONS].reverse(); // the first suggestion ends up on top
  prompts.forEach((prompt, index) => {
    if (index > 0) state = chatReducer(state, { type: 'new' });
    const threadId = state.activeId;
    state = chatReducer(state, { type: 'user', threadId, text: prompt });
    state = chatReducer(state, { type: 'agent', threadId, message: answer(prompt) });
  });
  return state;
}
