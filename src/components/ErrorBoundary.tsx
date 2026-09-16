import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Result, Button } from 'antd';

interface Props {
  children: ReactNode;
  resetKey?: string;
}
interface State {
  hasError: boolean;
  message: string;
}

const CHUNK_LOAD_ERROR =
  /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk .* failed/i;

// Catches render-time errors so a single broken page cannot blank the
// whole app (the previous failure mode was a white screen with no clue).
export default class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(err: unknown): State {
    return { hasError: true, message: err instanceof Error ? err.message : String(err) };
  }

  componentDidCatch(err: unknown, info: ErrorInfo) {
    // eslint-disable-next-line no-console
    console.error('[QuantLab] render error:', err, info.componentStack);
  }

  componentDidUpdate(prevProps: Props) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, message: '' });
    }
  }

  private handleRetry = () => {
    if (CHUNK_LOAD_ERROR.test(this.state.message)) {
      window.location.reload();
      return;
    }
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      const chunkLoadError = CHUNK_LOAD_ERROR.test(this.state.message);
      return (
        <Result
          status="error"
          title={chunkLoadError ? '页面资源加载失败' : '页面渲染出错'}
          subTitle={chunkLoadError ? '页面版本可能已更新，请重新加载。' : this.state.message}
          extra={[
            <Button key="retry" type="primary" onClick={this.handleRetry}>
              {chunkLoadError ? '重新加载' : '重试'}
            </Button>,
            <Button key="home" onClick={() => { window.location.href = '/'; }}>
              返回首页
            </Button>,
          ]}
        />
      );
    }
    return this.props.children;
  }
}
