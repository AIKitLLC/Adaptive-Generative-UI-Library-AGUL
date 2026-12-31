export type Lang = 'vi' | 'en';

export type TaskStatus = 'queued' | 'running' | 'awaiting_confirmation' | 'unknown' | 'completed' | 'failed' | 'cancelled';

export interface TaskItem {
  readonly taskId: string;
  readonly kind: string;
  readonly title: string;
  readonly status: TaskStatus;
  readonly doneSteps: number;
  readonly totalSteps: number;
  readonly currentStep?: string | null;
  readonly error?: string | null;
  readonly outputPath?: string | null;
  /** ISO date. */
  readonly updatedAt: string;
}

export type Severity = 'error' | 'warning' | 'unknown' | 'ok';

export interface ReviewOption {
  readonly id: string;
  readonly labelVi: string;
  readonly labelEn: string;
}

export interface ReviewIssue {
  readonly severity: Severity;
  readonly code: string;
  readonly subject: string;
  readonly messageVi: string;
  readonly messageEn: string;
  readonly options: readonly ReviewOption[];
}

/** What a run will do. A figure nobody knows is left out, and is then shown as not known. */
export interface Quote {
  readonly engineLabel: string;
  readonly calls: number;
  readonly paid: boolean;
  readonly seconds?: number | null;
  readonly measuredRuns: number;
  readonly pricePerCall?: number | null;
  readonly currency?: string | null;
  readonly priceDate?: string | null;
  readonly priceSource?: string | null;
  readonly cap: number;
  readonly issues: readonly ReviewIssue[];
  readonly fingerprint: string;
}

export type FieldValue = string | number | boolean;
export type Values = Record<string, FieldValue>;

export interface Field {
  readonly key: string;
  readonly label: string;
  readonly type: 'text' | 'multiline' | 'secret' | 'number' | 'select' | 'checkbox';
  readonly value?: FieldValue;
  readonly options?: readonly { readonly value: string; readonly label: string }[];
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly hint?: string;
  readonly required?: boolean;
}

export interface Voice {
  readonly id: string;
  readonly name: string;
  readonly language: string;
}

export interface CastRow {
  readonly speaker: string;
  readonly voiceId: string;
  /** 1 is the normal speed. */
  readonly rate: number;
  readonly language: string;
}
