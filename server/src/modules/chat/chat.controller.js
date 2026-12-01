import { asyncHandler } from '../../utils/asyncHandler.js';
import { sendSuccess } from '../../utils/apiResponse.js';
import { isUserOnline } from '../../sockets/chat.js';
import * as chatService from './chat.service.js';

export const createOrGetThread = asyncHandler(async (req, res) => {
  const result = await chatService.createOrGetThread(req.user, req.body, { ip: req.ip });
  return sendSuccess(res, {
    statusCode: result.created ? 201 : 200,
    message: result.created ? 'Chat thread created' : 'Chat thread retrieved',
    data: { thread: result.thread },
  });
});

export const listMyThreads = asyncHandler(async (req, res) => {
  const result = await chatService.listMyThreads(req.user, req.query);
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Chat threads retrieved successfully',
    data: result,
  });
});

export const getThreadMessages = asyncHandler(async (req, res) => {
  const result = await chatService.getThreadMessages(req.user, req.params.threadId, req.query, {
    ip: req.ip,
  });
  return sendSuccess(res, {
    statusCode: 200,
    message: 'Chat messages retrieved successfully',
    data: result,
  });
});

export const sendMessage = asyncHandler(async (req, res) => {
  const result = await chatService.sendMessage(req.user, req.params.threadId, req.body, {
    ip: req.ip,
  });

  const io = req.app.get('io');
  if (io && !result.duplicate) {
    io.to(`chat:${result.threadId}`).emit('chat:message', result.message);
    io.to(`user:${result.recipientUserId}`).emit('chat:unread', {
      threadId: result.threadId,
      unreadCount: result.recipientUnreadCount,
    });
  }

  if (!result.duplicate && !isUserOnline(result.recipientUserId)) {
    chatService.notifyNewChatMessageIfOffline({
      threadId: result.threadId,
      recipientUserId: result.recipientUserId,
    });
  }

  return sendSuccess(res, {
    statusCode: result.duplicate ? 200 : 201,
    message: 'Message sent',
    data: { message: result.message },
  });
});

export const markThreadRead = asyncHandler(async (req, res) => {
  const result = await chatService.markThreadRead(req.user, req.params.threadId);

  const io = req.app.get('io');
  if (io) {
    io.to(`chat:${result.threadId}`).emit('chat:read', {
      threadId: result.threadId,
      readAt: result.readAt,
      readerUserId: req.user._id.toString(),
    });
    io.to(`user:${req.user._id.toString()}`).emit('chat:unread', {
      threadId: result.threadId,
      unreadCount: 0,
    });
  }

  return sendSuccess(res, {
    statusCode: 200,
    message: 'Messages marked as read',
    data: {
      threadId: result.threadId,
      readAt: result.readAt,
    },
  });
});
