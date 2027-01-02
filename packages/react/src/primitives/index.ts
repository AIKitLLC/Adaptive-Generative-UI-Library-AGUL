/**
 * `@aikitstudio/agul-react/primitives`: Antd-free UI components (Issues #164, #174) styled via
 * `--agul-*` CSS custom properties and host `className` / `classNames` / `style` props.
 */
export { AGUL_TOKEN_DEFAULTS, type AgulTokenName } from './tokens.js';
export {
  AGUL_DARK_TOKENS,
  AGUL_HIGH_CONTRAST_TOKENS,
  createAgulThemeVars,
  type AgulThemePreset,
} from './themes.js';
export { InfoCard, type InfoCardProps, type InfoCardClassNames } from './InfoCard.js';
export { ChoiceCards, type ChoiceCardsProps, type ChoiceCardsClassNames, type ChoiceValue } from './ChoiceCards.js';
export { ScoreMeter, type ScoreMeterProps, type ScoreMeterClassNames } from './ScoreMeter.js';
export { ProgressXp, type ProgressXpProps, type ProgressXpClassNames } from './ProgressXp.js';
export { PromptChips, type PromptChipsProps, type PromptChipsClassNames, type PromptSuggestion } from './PromptChips.js';
export {
  ThoughtChain,
  type ThoughtChainProps,
  type ThoughtChainClassNames,
  type ThoughtStep,
  type ThoughtStepStatus,
} from './ThoughtChain.js';
export {
  MessageActions,
  type MessageActionsProps,
  type MessageActionsClassNames,
  type MessageFeedback,
} from './MessageActions.js';
export { Callout, type CalloutProps, type CalloutClassNames, type CalloutTone } from './Callout.js';
export {
  ComposerAttachments,
  type ComposerAttachmentsClassNames,
  type ComposerAttachmentsProps,
} from './ComposerAttachments.js';
export {
  DEFAULT_ALLOWED_MIME_TYPES,
  isAllowedMimeType,
  sanitizeAttachmentName,
  validateAttachmentFiles,
  type AttachmentRejectReason,
  type AttachmentValidationOptions,
  type ComposerAttachmentItem,
  type ComposerAttachmentRejection,
} from './attachment-utils.js';
export {
  SlashCommandMenu,
  type SlashCommandMenuClassNames,
  type SlashCommandMenuProps,
} from './SlashCommandMenu.js';
export {
  filterSlashCommands,
  nextEnabledSlashIndex,
  type SlashCommandItem,
} from './slash-utils.js';
export {
  MarkdownContent,
  type MarkdownContentProps,
  type CustomTagRenderer,
} from '../components/chat/MarkdownContent.js';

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
