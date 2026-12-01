import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { verifyAccessToken } from '../utils/jwt.js';
import User from '../modules/users/user.model.js';
import {
  joinConsultation,
  leaveConsultation,
  verifyRoomToken,
} from '../modules/consultations/consultation.service.js';
import { registerChatHandlers } from './chat.js';

/**
 * Initialize Socket.io server with JWT authentication and WebRTC consultation signalling.
 */
export const initSocketServer = (httpServer) => {
  const io = new Server(httpServer, {
    cors: {
      origin: env.clientUrl.split(',').map((origin) => origin.trim()),
      credentials: true,
    },
  });

  // Authenticate every socket connection via JWT
  io.use(async (socket, next) => {
    try {
      const authHeader = socket.handshake.headers?.authorization;
      const bearer =
        typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
          ? authHeader.slice(7).trim()
          : null;
      const token = socket.handshake.auth?.token || bearer;

      if (!token) {
        return next(new Error('AUTH_REQUIRED'));
      }

      const decoded = verifyAccessToken(token);
      const user = await User.findById(decoded.sub).select('name email role isActive');
      if (!user || !user.isActive) {
        return next(new Error('AUTH_INVALID'));
      }

      socket.user = {
        id: user._id.toString(),
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      };
      socket.joinedConsultations = new Map(); // roomId -> appointmentId
      return next();
    } catch {
      return next(new Error('AUTH_INVALID'));
    }
  });

  io.on('connection', (socket) => {
    registerChatHandlers(io, socket);

    socket.on('consult:join', async (payload = {}, ack) => {
      try {
        const { appointmentId, roomToken } = payload;
        if (!appointmentId) {
          throw new Error('appointmentId is required');
        }

        if (roomToken) {
          const decodedRoom = verifyRoomToken(roomToken);
          if (
            !decodedRoom ||
            decodedRoom.sub !== socket.user.id ||
            decodedRoom.appointmentId !== String(appointmentId)
          ) {
            throw new Error('INVALID_ROOM_TOKEN');
          }
        }

        const result = await joinConsultation(socket.user, appointmentId);
        const { roomId, consultation } = result;

        await socket.join(roomId);
        socket.joinedConsultations.set(roomId, String(appointmentId));

        io.to(roomId).emit('consult:joined', {
          roomId,
          consultationId: consultation.id,
          appointmentId: consultation.appointmentId,
          userId: socket.user.id,
          role: socket.user.role,
          status: consultation.status,
          waitingRoom: consultation.waitingRoom,
        });

        if (typeof ack === 'function') {
          ack({ ok: true, data: result });
        }
      } catch (err) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: err.message });
        } else {
          socket.emit('consult:error', { message: err.message });
        }
      }
    });

    socket.on('consult:leave', async (payload = {}, ack) => {
      try {
        const { appointmentId, roomId: providedRoomId } = payload;
        let targetRoomId = providedRoomId;
        if (!targetRoomId && appointmentId) {
          for (const [rId, apptId] of socket.joinedConsultations.entries()) {
            if (apptId === String(appointmentId)) {
              targetRoomId = rId;
              break;
            }
          }
        }

        if (appointmentId) {
          await leaveConsultation(socket.user, appointmentId);
        }

        if (targetRoomId && socket.joinedConsultations.has(targetRoomId)) {
          socket.leave(targetRoomId);
          socket.joinedConsultations.delete(targetRoomId);
          socket.to(targetRoomId).emit('consult:participant-left', {
            roomId: targetRoomId,
            userId: socket.user.id,
            role: socket.user.role,
          });
        }

        if (typeof ack === 'function') {
          ack({ ok: true });
        }
      } catch (err) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: err.message });
        }
      }
    });

    const relaySignalling = (eventName, payloadKey) => {
      socket.on(eventName, (payload = {}) => {
        const { roomId } = payload;
        if (!roomId || !socket.joinedConsultations.has(roomId)) {
          socket.emit('consult:error', { message: 'Not authorized for this consultation room' });
          return;
        }
        socket.to(roomId).emit(eventName, {
          roomId,
          fromUserId: socket.user.id,
          role: socket.user.role,
          [payloadKey]: payload[payloadKey],
        });
      });
    };

    relaySignalling('webrtc:offer', 'offer');
    relaySignalling('webrtc:answer', 'answer');
    relaySignalling('webrtc:ice-candidate', 'candidate');

    socket.on('disconnecting', async () => {
      for (const [roomId, appointmentId] of socket.joinedConsultations.entries()) {
        try {
          await leaveConsultation(socket.user, appointmentId);
        } catch {
          // Non-blocking cleanup
        }
        socket.to(roomId).emit('consult:participant-left', {
          roomId,
          userId: socket.user.id,
          role: socket.user.role,
        });
      }
      socket.joinedConsultations.clear();
    });
  });

  return io;
};
