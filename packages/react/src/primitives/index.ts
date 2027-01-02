/**
 * `@aikitstudio/agul-react/primitives`: Antd-free UI components (Issue #164) styled via
 * `--agul-*` CSS custom properties and host `className` / `classNames` / `style` props.
 */
export { AGUL_TOKEN_DEFAULTS, type AgulTokenName } from './tokens.js';
export { InfoCard, type InfoCardProps, type InfoCardClassNames } from './InfoCard.js';
export { ChoiceCards, type ChoiceCardsProps, type ChoiceCardsClassNames, type ChoiceValue } from './ChoiceCards.js';
export { ScoreMeter, type ScoreMeterProps, type ScoreMeterClassNames } from './ScoreMeter.js';
export { ProgressXp, type ProgressXpProps, type ProgressXpClassNames } from './ProgressXp.js';

export {
  isMultiChoice,
  readChoices,
  readInfoCard,
  readScore,
  readXp,
  type AgulChoice,
  type AgulInfoCard,
  type AgulInfoItem,
  type AgulLevel,
  type AgulScore,
  type AgulScoreBand,
  type AgulXp,
} from '@aikitstudio/agul-core';
