/**
 * Keeps one bad tool call from taking the whole chat down.
 *
 * Why: the part stays in the message history, so a render error would come back on every reload.
 * `readFormToolInput` already drops bad keywords; this catches what is left, such as a host field
 * plugin that throws on an odd `x-agul-*` value.
 */
import React from 'react';
import { Alert } from 'antd';

interface State {
  failed: boolean;
}

interface Props {
  children: React.ReactNode;
  /** Called once when a render error is caught, to tell the model its form failed. */
  onError?: (error: unknown) => void;
  /** `data-testid` of the fallback alert. Default `agul-tool-part`. */
  testId?: string;
}

export class ToolPartBoundary extends React.Component<Props, State> {
  override state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    this.props.onError?.(error);
  }

  override render(): React.ReactNode {
    if (this.state.failed) {
      return <Alert data-testid={this.props.testId ?? 'agul-tool-part'} data-state="error" type="error" showIcon title="This form could not be drawn." />;
    }
    return this.props.children;
  }
}
