import { sickDay } from './sick-day.js';
import { dinner } from './dinner.js';
import { timeOff } from './time-off.js';
import type { GenUiScenario } from './types.js';

export type { GenUiScenario } from './types.js';
export const scenarios: GenUiScenario[] = [sickDay, dinner];
/** Every scenario the chat demo's mock agent can answer with, the plain time-off form included. */
export const chatScenarios: GenUiScenario[] = [sickDay, dinner, timeOff];
