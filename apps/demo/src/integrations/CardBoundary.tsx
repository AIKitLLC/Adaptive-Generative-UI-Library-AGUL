import { Component, type ReactNode } from 'react';
import { Alert } from 'antd';

/**
 * Keeps one broken adapter from blanking the whole gallery.
 *
 * Why: this page is what adapter PRs screenshot. If one adapter throws while rendering, the other three
 * cards must still show, and the broken one must say so plainly in the picture.
 */
export class CardBoundary extends Component<{ name: string; children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {};

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return <Alert type="error" showIcon title={`${this.props.name} failed to render`} description={String(this.state.error?.message ?? this.state.error)} />;
  }
}
