import { StrictMode, Component, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { isMobileRoutePath } from './shared/deviceRouting.js';

const DesktopApp = lazy(() => import('./App.jsx'));
const MobileApp = lazy(() => import('./mobile/MobileApp.jsx'));

const isExplicitMobileRoute =
  typeof window !== 'undefined' && isMobileRoutePath(window.location.pathname);

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught an error', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ color: 'red', padding: '20px', background: 'white', zIndex: 9999, position: 'relative' }}>
          <h1>Something went wrong.</h1>
          <pre>{this.state.error && typeof this.state.error.toString === 'function' ? this.state.error.toString() : 'Unknown Error'}</pre>
          <pre>{this.state.error && this.state.error.stack ? this.state.error.stack : ''}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

const RootView = isExplicitMobileRoute ? MobileApp : DesktopApp;

if (!isExplicitMobileRoute) {
  import('./index.css');
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <Suspense fallback={null}>
        <RootView />
      </Suspense>
    </ErrorBoundary>
  </StrictMode>,
);
