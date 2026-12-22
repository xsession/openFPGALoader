import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { installSelects } from './selectList';
import './styles.css';

installSelects();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
