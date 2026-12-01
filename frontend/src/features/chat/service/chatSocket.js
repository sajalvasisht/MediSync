import { io } from 'socket.io-client';
import { getStoredTokens, SOCKET_URL } from '../../../services/api';

let socketInstance = null;
let socketToken = null;

export const getChatSocket = () => {
  const { accessToken } = getStoredTokens();
  if (!accessToken) {
    return null;
  }

  if (socketInstance && socketToken === accessToken) {
    return socketInstance;
  }

  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }

  socketToken = accessToken;
  socketInstance = io(SOCKET_URL, {
    auth: { token: accessToken },
    withCredentials: true,
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 8000,
  });

  return socketInstance;
};

export const disconnectChatSocket = () => {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
    socketToken = null;
  }
};
