import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/app/app';
import '@/app/styles.css';

document.documentElement.classList.remove('dark');

const root = document.getElementById('root');
if (!root) throw new Error('Không tìm thấy phần tử khởi tạo ứng dụng.');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
