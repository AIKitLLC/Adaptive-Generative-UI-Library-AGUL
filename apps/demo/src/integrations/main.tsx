import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App as AntdApp } from 'antd';
import { Gallery } from './Gallery.js';
import './gallery.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AntdApp component={false}>
      <Gallery />
    </AntdApp>
  </StrictMode>,
);
