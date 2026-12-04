import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App as AntdApp } from 'antd';
import { ChatDemo } from './ChatDemo.js';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AntdApp component={false}>
      <ChatDemo />
    </AntdApp>
  </StrictMode>,
);
