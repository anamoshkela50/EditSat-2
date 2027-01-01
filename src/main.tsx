import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AppUpdateBanner } from './components/AppUpdateBanner.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { installNativeApiBridge } from './lib/apiBridge.ts';
import './index.css';

installNativeApiBridge();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <AppUpdateBanner />
    <App />
  </ErrorBoundary>
);
