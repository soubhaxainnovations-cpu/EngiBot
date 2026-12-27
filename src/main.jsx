import { StrictMode, Component, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import {
  buildMobileTargetUrl,
  isMobileRoutePath,
  parseViewOverrideFromSearch,
  saveViewPreference,
  shouldAutoRedirectRootToMobile,
} from './shared/deviceRouting.js';

const DesktopApp = lazy(() => import('./App.jsx'));
const MobileApp = lazy(() => import('./mobile/MobileApp.jsx'));

let renderMobileMode =
  typeof window !== 'undefined' && isMobileRoutePath(window.location.pathname);

if (typeof window !== 'undefined') {
  const urlOverride = parseViewOverrideFromSearch(window.location.search);
  if (urlOverride) {
    saveViewPreference(urlOverride);
  }

  if (!renderMobileMode && shouldAutoRedirectRootToMobile()) {
    renderMobileMode = true;
    try {
      window.history.replaceState(null, '', buildMobileTargetUrl(window.location.search));
    } catch {
      // ignore history errors
    }
  }
}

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

const RootView = renderMobileMode ? MobileApp : DesktopApp;

if (!renderMobileMode) {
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
