import { createRoot } from 'react-dom/client';
import App from './App';
import { OfflineGate, CrashBoundary } from './screens/System';
import './theme.css';

createRoot(document.getElementById('root')!).render(
  <CrashBoundary>
    <OfflineGate>
      <App />
    </OfflineGate>
  </CrashBoundary>,
);
