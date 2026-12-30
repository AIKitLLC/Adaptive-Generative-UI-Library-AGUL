import React from 'react';
import { createRoot } from 'react-dom/client';
import { StressApp } from './StressApp.js';

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <StressApp />
  </React.StrictMode>,
);
