import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import { ChatThreadsProvider } from './features/chat/hooks/useChatThreads';
import './styles/global.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <ChatThreadsProvider>
          <App />
        </ChatThreadsProvider>
      </AuthProvider>
    </BrowserRouter>
  </React.StrictMode>
);
