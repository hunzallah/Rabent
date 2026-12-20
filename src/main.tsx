import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { inject } from '@vercel/analytics';
import App from './App.tsx';
import '@fontsource-variable/archivo/wdth.css';
import './index.css';
import './storefront.css';

class Boundary extends Component<{ children: ReactNode }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  render() {
    return this.state.err
      ? <pre style={{ padding: 24, whiteSpace: 'pre-wrap', fontFamily: 'monospace' }}>Rabbent hit an error:{'\n\n'}{this.state.err.message}</pre>
      : this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(<StrictMode><Boundary><App /></Boundary></StrictMode>);

// Visitor counts and where they came from. Switch it on in Vercel, Analytics tab. Harmless until then.
inject();
