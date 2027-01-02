import React from 'react';
import {
  DEFAULT_ALLOWED_MIME_TYPES,
  DEFAULT_MAX_BYTES_PER_FILE,
  DEFAULT_MAX_FILES,
  DEFAULT_MAX_TOTAL_BYTES,
  formatByteSize,
  isAllowedMimeType,
  sanitizeAttachmentName,
  validateAttachmentFiles,
  type ComposerAttachmentItem,
  type ComposerAttachmentRejection,
} from './attachment-utils.js';
import { ensurePrimitiveStyles } from './styles.js';

export interface ComposerAttachmentsClassNames {
  root?: string;
  list?: string;
  chip?: string;
  removeButton?: string;
  attachButton?: string;
  error?: string;
}

export interface ComposerAttachmentsProps {
  attachments: readonly ComposerAttachmentItem[];
  onAdd: (accepted: readonly ComposerAttachmentItem[]) => void;
  onRemove: (id: string) => void;
  onReject?: (rejected: readonly ComposerAttachmentRejection[]) => void;
  allowedMimeTypes?: readonly string[];
  maxFiles?: number;
  maxBytesPerFile?: number;
  maxTotalBytes?: number;
  disabled?: boolean;
  attachLabel?: string;
  ariaLabel?: string;
  className?: string;
  classNames?: ComposerAttachmentsClassNames;
  style?: React.CSSProperties;
  /** Optional composer input wrapped inside the drag-drop and clipboard-paste zone. */
  children?: React.ReactNode;
}

const cx = (a: string, b?: string) => (b ? `${a} ${b}` : a);

const REMOVE_BTN_STYLE: React.CSSProperties = {
  border: '1px solid var(--agul-border, #cbd5e1)',
  background: 'var(--agul-bg, #ffffff)',
  color: 'var(--agul-text, #0f172a)',
  borderRadius: 4,
  padding: '0 5px',
  fontSize: 12,
  lineHeight: '18px',
  cursor: 'pointer',
};

const ATTACH_BTN_STYLE: React.CSSProperties = {
  border: '1px solid var(--agul-border, #cbd5e1)',
  background: 'var(--agul-surface, #f8fafc)',
  color: 'var(--agul-text, #0f172a)',
  borderRadius: 6,
  padding: '4px 10px',
  fontSize: 12,
  cursor: 'pointer',
};

const ERROR_STYLE: React.CSSProperties = {
  color: 'var(--agul-danger, #b91c1c)',
  background: 'var(--agul-danger-bg, #fef2f2)',
  border: '1px solid var(--agul-danger, #b91c1c)',
  borderRadius: 6,
  padding: '4px 8px',
  fontSize: 12,
  marginBottom: 6,
};

/**
 * Zero-`antd` accessible composer attachment manager (`S02`): drag/drop, clipboard paste,
 * and file-picker intake with strict MIME allowlist (no SVG/HTML/JS), bounded file count & byte caps,
 * sanitized filenames, and WCAG AA keyboard remove buttons.
 */
export const ComposerAttachments = React.memo(function ComposerAttachments({
  attachments,
  onAdd,
  onRemove,
  onReject,
  allowedMimeTypes = DEFAULT_ALLOWED_MIME_TYPES,
  maxFiles = DEFAULT_MAX_FILES,
  maxBytesPerFile = DEFAULT_MAX_BYTES_PER_FILE,
  maxTotalBytes = DEFAULT_MAX_TOTAL_BYTES,
  disabled = false,
  attachLabel = 'Attach files',
  ariaLabel = 'Message attachments',
  className,
  classNames,
  style,
  children,
}: ComposerAttachmentsProps) {
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const seqRef = React.useRef(0);
  const [dragging, setDragging] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  React.useEffect(ensurePrimitiveStyles, []);

  const handleFiles = React.useCallback(
    (files: FileList | readonly File[]) => {
      if (disabled) return;
      const existingBytes = attachments.reduce((sum, item) => sum + item.size, 0);
      const { accepted, rejected } = validateAttachmentFiles(files, attachments.length, {
        allowedMimeTypes,
        maxFiles,
        maxBytesPerFile,
        maxTotalBytes,
        existingBytes,
        idFactory: () => `agul-att-${(seqRef.current += 1)}`,
      });
      if (rejected.length > 0) {
        setErrorMessage(rejected[0]!.message);
        onReject?.(rejected);
      } else {
        setErrorMessage(null);
      }
      if (accepted.length > 0) onAdd(accepted);
    },
    [disabled, attachments, allowedMimeTypes, maxFiles, maxBytesPerFile, maxTotalBytes, onAdd, onReject],
  );

  const acceptAttr = React.useMemo(
    () =>
      allowedMimeTypes
        .filter((m) => isAllowedMimeType(m.endsWith('/*') ? `${m.slice(0, -1)}x` : m, allowedMimeTypes))
        .join(','),
    [allowedMimeTypes],
  );

  return (
    <div
      data-testid="agul-composer-attachments"
      data-dragging={dragging ? 'true' : undefined}
      role="region"
      aria-label={ariaLabel}
      className={className ? `${className} ${classNames?.root ?? ''}`.trim() : classNames?.root}
      style={style}
      onDragOver={(e) => {
        if (disabled) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        setDragging(false);
        if (disabled) return;
        e.preventDefault();
        if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files);
      }}
      onPaste={(e) => {
        if (disabled) return;
        const files = e.clipboardData?.files;
        if (files && files.length > 0) handleFiles(files);
      }}
    >
      {errorMessage && (
        <div role="alert" data-testid="agul-attachment-error" className={classNames?.error} style={ERROR_STYLE}>
          {errorMessage}
        </div>
      )}

      {attachments.length > 0 && (
        <div className={cx('agul-att', classNames?.list)} data-testid="agul-attachment-list">
          {attachments.map((att) => {
            const safeName = sanitizeAttachmentName(att.name);
            return (
              <span key={att.id} className={cx('agul-att-c', classNames?.chip)} data-testid="agul-attachment-chip">
                <span>
                  {safeName} ({formatByteSize(att.size)})
                </span>
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={`Remove ${safeName}`}
                  data-testid={`agul-attachment-remove-${att.id}`}
                  className={classNames?.removeButton}
                  style={REMOVE_BTN_STYLE}
                  onClick={() => onRemove(att.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Delete' || e.key === 'Backspace') {
                      e.preventDefault();
                      onRemove(att.id);
                    }
                  }}
                >
                  ×
                </button>
              </span>
            );
          })}
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        disabled={disabled}
        accept={acceptAttr || undefined}
        data-testid="agul-attachment-input"
        onChange={(e) => {
          if (e.target.files?.length) handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      <button
        type="button"
        disabled={disabled || attachments.length >= maxFiles}
        aria-label={attachLabel}
        data-testid="agul-attachment-trigger"
        className={classNames?.attachButton}
        style={ATTACH_BTN_STYLE}
        onClick={() => inputRef.current?.click()}
      >
        {attachLabel}
      </button>

      {children}
    </div>
  );
});
