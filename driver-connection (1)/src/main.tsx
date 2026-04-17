import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { AuthProvider } from './AuthProvider';
import { Toaster } from 'react-hot-toast';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <Toaster position="bottom-right" toastOptions={{
        style: {
          background: '#171717',
          color: '#fff',
          border: '1px solid #262626',
          borderRadius: '1rem',
        }
      }} />
      <App />
    </AuthProvider>
  </StrictMode>,
);
