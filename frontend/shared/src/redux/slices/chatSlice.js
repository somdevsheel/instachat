import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import api from '../../services/api';

/* =========================
   ASYNC THUNKS
========================= */

/**
 * Fetch recent chats (inbox)
 */
export const fetchChats = createAsyncThunk(
  'chat/fetchChats',
  async (_, { rejectWithValue }) => {
    try {
      const response = await api.get('/chats');
      return response.data.data;
    } catch (error) {
      return rejectWithValue(
        error.response?.data?.message || 'Failed to fetch chats'
      );
    }
  }
);

/**
 * Get or create 1-1 chat
 */
export const getOrCreateChat = createAsyncThunk(
  'chat/getOrCreateChat',
  async (userId, { rejectWithValue }) => {
    try {
      const response = await api.get(`/chats/with/${userId}`);
      return response.data.data;
    } catch (error) {
      return rejectWithValue(
        error.response?.data?.message || 'Failed to create chat'
      );
    }
  }
);

/**
 * Create a group chat ({ name?, userIds }); it goes to the top of the inbox.
 */
export const createGroup = createAsyncThunk(
  'chat/createGroup',
  async ({ name, userIds }, { rejectWithValue }) => {
    try {
      const response = await api.post('/chats/groups', { name, userIds });
      return response.data.data;
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to create group');
    }
  }
);

/**
 * Re-load one chat (members, name, admins) after `group_updated`, or
 * when a chat is opened that isn't in the inbox yet.
 */
export const refreshChat = createAsyncThunk(
  'chat/refreshChat',
  async (chatId, { rejectWithValue }) => {
    try {
      const response = await api.get(`/chats/${chatId}/details`);
      return response.data.data;
    } catch (error) {
      return rejectWithValue({
        chatId,
        status: error.response?.status,
        message: error.response?.data?.message || 'Failed to load chat',
      });
    }
  }
);

/**
 * Fetch messages of a chat
 */
export const fetchMessages = createAsyncThunk(
  'chat/fetchMessages',
  async (chatId, { rejectWithValue }) => {
    try {
      // Newest page only; older pages come from fetchOlderMessages.
      const response = await api.get(`/chats/${chatId}`);
      return {
        chatId,
        messages: response.data.data,
        nextCursor: response.data.nextCursor ?? null,
        hasMore: !!response.data.hasMore,
      };
    } catch (error) {
      return rejectWithValue(
        error.response?.data?.message || 'Failed to fetch messages'
      );
    }
  }
);

/**
 * Fetch the page of messages before the oldest one loaded.
 * No-ops while loading or when the start of the chat is reached.
 */
export const fetchOlderMessages = createAsyncThunk(
  'chat/fetchOlderMessages',
  async (chatId, { getState, rejectWithValue }) => {
    const { messagesCursor } = getState().chat;
    try {
      const response = await api.get(`/chats/${chatId}`, {
        params: { before: messagesCursor },
      });
      return {
        chatId,
        messages: response.data.data,
        nextCursor: response.data.nextCursor ?? null,
        hasMore: !!response.data.hasMore,
      };
    } catch (error) {
      return rejectWithValue(
        error.response?.data?.message || 'Failed to fetch messages'
      );
    }
  },
  {
    condition: (chatId, { getState }) => {
      const c = getState().chat;
      return (
        c.messagesChatId === chatId &&
        c.hasMoreMessages &&
        !!c.messagesCursor &&
        !c.loading &&
        !c.loadingOlder
      );
    },
  }
);

/**
 * Send message
 */
export const sendMessage = createAsyncThunk(
  'chat/sendMessage',
  async (
    { chatId, receiverId, text, sharedPostId, sharedReelId, attachment, replyTo },
    { rejectWithValue }
  ) => {
    try {
      const response = await api.post('/chats/message', {
        chatId,
        receiverId,
        text,
        sharedPostId,
        sharedReelId,
        attachment,
        ...(replyTo ? { replyTo } : {}),
      });
      return response.data.data;
    } catch (error) {
      return rejectWithValue(
        error.response?.data?.message || 'Failed to send message'
      );
    }
  }
);

/**
 * Delete message
 */
export const deleteMessage = createAsyncThunk(
  'chat/deleteMessage',
  async ({ messageId, mode }, { rejectWithValue }) => {
    try {
      await api.post(`/chats/message/${messageId}/delete`, { mode });
      return { messageId, mode };
    } catch (error) {
      return rejectWithValue(
        error.response?.data?.message || 'Failed to delete message'
      );
    }
  }
);

/** Reactions the API accepts (one per person per message). */
export const MESSAGE_REACTIONS = ['❤️', '😂', '😮', '😢', '😡', '👍'];

/**
 * React to a message. Pass emoji: null to remove your reaction.
 */
export const reactToMessage = createAsyncThunk(
  'chat/reactToMessage',
  async ({ messageId, emoji }, { rejectWithValue }) => {
    try {
      const response = await api.put(`/chats/message/${messageId}/reaction`, { emoji });
      return response.data.data; // { messageId, reactions }
    } catch (error) {
      return rejectWithValue(error.response?.data?.message || 'Failed to react');
    }
  }
);

/** How long "Unsend" can be undone before it is sent to the server. */
export const UNSEND_UNDO_MS = 5000;

/**
 * Unsend a message with an undo window: the message is hidden at once
 * (`pendingUnsend`), and only unsent for everyone after UNSEND_UNDO_MS.
 * Returns undo(), which restores it if called in time. The timer keeps
 * running if the user leaves the chat, so the unsend still happens.
 */
export const scheduleUnsend = (dispatch, messageId, delayMs = UNSEND_UNDO_MS) => {
  dispatch(chatSlice.actions.unsendPending(messageId));
  let done = false;
  const timer = setTimeout(() => {
    done = true;
    dispatch(deleteMessage({ messageId, mode: 'everyone' }));
  }, delayMs);
  return () => {
    if (done) return false;
    clearTimeout(timer);
    done = true;
    dispatch(chatSlice.actions.unsendCancelled(messageId));
    return true;
  };
};

/**
 * ✅ Fetch unread message count
 */
export const fetchUnreadCount = createAsyncThunk(
  'chat/fetchUnreadCount',
  async (_, { rejectWithValue }) => {
    try {
      const response = await api.get('/chats/unread-count');
      return response.data.data.count;
    } catch (error) {
      return rejectWithValue(
        error.response?.data?.message || 'Failed to fetch unread count'
      );
    }
  }
);

/* =========================
   SLICE
========================= */

/** Replace a chat in the inbox (keeping its preview/unread count) or add it. */
const upsertChat = (state, chat) => {
  if (!chat?._id) return;
  const i = state.chats.findIndex(c => c._id === chat._id);
  if (i === -1) {
    state.chats.unshift(chat);
  } else {
    const prev = state.chats[i];
    state.chats[i] = {
      ...prev,
      ...chat,
      lastMessage: chat.lastMessage?._id ? chat.lastMessage : prev.lastMessage,
      unreadCount: prev.unreadCount,
    };
  }
  if (state.activeChat?._id === chat._id) state.activeChat = state.chats.find(c => c._id === chat._id);
};

const chatSlice = createSlice({
  name: 'chat',
  initialState: {
    chats: [],
    messages: [],
    messagesChatId: null,
    messagesCursor: null,
    hasMoreMessages: false,
    loadingOlder: false,
    activeChat: null,
    loading: false,
    chatsLoading: false,
    error: null,
    unreadCount: 0, // ✅ NEW
  },

  reducers: {
    setActiveChat: (state, action) => {
      state.activeChat = action.payload;
    },

    addMessage: (state, action) => {
      const exists = state.messages.some(
        msg => msg._id === action.payload._id
      );
      if (!exists) {
        state.messages.push(action.payload);
      }

      const chatIndex = state.chats.findIndex(
        chat => chat._id === action.payload.chat
      );
      if (chatIndex !== -1) {
        state.chats[chatIndex].lastMessage = action.payload;
        state.chats[chatIndex].updatedAt = action.payload.createdAt;

        const [updatedChat] = state.chats.splice(chatIndex, 1);
        state.chats.unshift(updatedChat);
      }
    },

    messageDeleted: (state, action) => {
      const { messageId, mode } = action.payload;

      if (mode === 'everyone') {
        const msg = state.messages.find(m => m._id === messageId);
        if (msg) {
          msg.deletedForEveryone = true;
          msg.deletedAt = new Date().toISOString();
          msg.reactions = [];
        }
        // A reply quoting it now says "unavailable".
        for (const m of state.messages) {
          if (m.replyTo && typeof m.replyTo === 'object' && m.replyTo._id === messageId) {
            m.replyTo.deletedForEveryone = true;
          }
        }
      } else if (mode === 'me') {
        state.messages = state.messages.filter(
          m => m._id !== messageId
        );
      }
    },

    // Someone (else) reacted: socket `message_reaction`.
    messageReactionUpdated: (state, action) => {
      const { messageId, reactions } = action.payload;
      const msg = state.messages.find(m => m._id === messageId);
      if (msg) msg.reactions = reactions;
    },

    unsendPending: (state, action) => {
      const msg = state.messages.find(m => m._id === action.payload);
      if (msg) msg.pendingUnsend = true;
    },

    unsendCancelled: (state, action) => {
      const msg = state.messages.find(m => m._id === action.payload);
      if (msg) delete msg.pendingUnsend;
    },

    markChatRead: (state, action) => {
      const { readerId, myUserId } = action.payload;

      state.messages.forEach(msg => {
        if (
          msg.sender?._id === myUserId &&
          !msg.readBy?.some(r => r.user === readerId)
        ) {
          if (!msg.readBy) msg.readBy = [];
          msg.readBy.push({
            user: readerId,
            readAt: new Date().toISOString(),
          });
        }
      });
    },

    // `userId`'s device got this chat's messages (socket `messages_delivered`).
    messagesDelivered: (state, action) => {
      const { chatId, userId, at } = action.payload;
      state.messages.forEach((msg) => {
        if (msg.chat && String(msg.chat?._id || msg.chat) !== String(chatId)) return;
        if (String(msg.sender?._id || msg.sender) === String(userId)) return;
        if (!msg.deliveredTo) msg.deliveredTo = [];
        if (!msg.deliveredTo.some((d) => String(d.user?._id || d.user) === String(userId))) {
          msg.deliveredTo.push({ user: userId, at: at || new Date().toISOString() });
        }
      });
    },

    // ✅ NEW: Update unread count
    setUnreadCount: (state, action) => {
      state.unreadCount = action.payload;
    },

    // ✅ NEW: Increment unread count
    incrementUnreadCount: (state) => {
      state.unreadCount += 1;
    },

    // ✅ NEW: Decrement unread count
    decrementUnreadCount: (state, action) => {
      const count = action.payload || 1;
      state.unreadCount = Math.max(0, state.unreadCount - count);
    },

    clearMessages: state => {
      state.messages = [];
      state.messagesChatId = null;
      state.messagesCursor = null;
      state.hasMoreMessages = false;
      state.activeChat = null;
    },

    // A group's details changed (from the API's response).
    chatUpserted: (state, action) => {
      upsertChat(state, action.payload);
    },

    // I left or was removed from a group.
    chatRemoved: (state, action) => {
      const chatId = action.payload;
      state.chats = state.chats.filter(c => c._id !== chatId);
      if (state.activeChat?._id === chatId) state.activeChat = null;
    },

    clearChats: state => {
      state.chats = [];
      state.messages = [];
      state.activeChat = null;
      state.unreadCount = 0;
    },
  },

  extraReducers: builder => {
    builder
      .addCase(createGroup.fulfilled, (state, action) => {
        upsertChat(state, action.payload);
      })
      .addCase(refreshChat.fulfilled, (state, action) => {
        upsertChat(state, action.payload);
      })
      .addCase(refreshChat.rejected, (state, action) => {
        // No longer a member: drop it from the inbox.
        if (action.payload?.status === 404) {
          state.chats = state.chats.filter(c => c._id !== action.payload.chatId);
        }
      })

      // Fetch Chats
      .addCase(fetchChats.pending, state => {
        state.chatsLoading = true;
        state.error = null;
      })
      .addCase(fetchChats.fulfilled, (state, action) => {
        state.chatsLoading = false;
        state.chats = action.payload;
      })
      .addCase(fetchChats.rejected, (state, action) => {
        state.chatsLoading = false;
        state.error = action.payload;
      })

      // Get or Create Chat
      .addCase(getOrCreateChat.pending, state => {
        state.loading = true;
        state.error = null;
      })
      .addCase(getOrCreateChat.fulfilled, (state, action) => {
        state.loading = false;

        const exists = state.chats.some(
          chat => chat._id === action.payload._id
        );
        if (!exists) {
          state.chats.unshift(action.payload);
        }
      })
      .addCase(getOrCreateChat.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })

      // Fetch Messages
      .addCase(fetchMessages.pending, (state, action) => {
        state.loading = true;
        state.error = null;
        // Opening a different chat: don't flash the previous one's messages.
        if (state.messagesChatId !== action.meta.arg) {
          state.messages = [];
          state.messagesCursor = null;
          state.hasMoreMessages = false;
        }
        state.messagesChatId = action.meta.arg;
      })
      .addCase(fetchMessages.fulfilled, (state, action) => {
        if (action.payload.chatId !== state.messagesChatId) return;
        state.loading = false;
        state.messages = action.payload.messages;
        state.messagesCursor = action.payload.nextCursor;
        state.hasMoreMessages = action.payload.hasMore;
      })

      // Older messages (scrolling up)
      .addCase(fetchOlderMessages.pending, state => {
        state.loadingOlder = true;
      })
      .addCase(fetchOlderMessages.fulfilled, (state, action) => {
        state.loadingOlder = false;
        if (action.payload.chatId !== state.messagesChatId) return;
        const have = new Set(state.messages.map(m => m._id));
        const older = action.payload.messages.filter(m => !have.has(m._id));
        state.messages = [...older, ...state.messages];
        state.messagesCursor = action.payload.nextCursor;
        state.hasMoreMessages = action.payload.hasMore;
      })
      .addCase(fetchOlderMessages.rejected, state => {
        state.loadingOlder = false;
      })
      .addCase(fetchMessages.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })

      // Send Message
      .addCase(sendMessage.fulfilled, (state, action) => {
        const message = action.payload;

        const exists = state.messages.some(
          msg => msg._id === message._id
        );
        if (!exists) {
          state.messages.push(message);
        }

        const chatIndex = state.chats.findIndex(
          chat => chat._id === message.chat
        );
        if (chatIndex !== -1) {
          state.chats[chatIndex].lastMessage = message;
          state.chats[chatIndex].updatedAt = message.createdAt;

          const [updatedChat] = state.chats.splice(chatIndex, 1);
          state.chats.unshift(updatedChat);
        }
      })
      .addCase(sendMessage.rejected, (state, action) => {
        state.error = action.payload;
      })

      // Delete Message — the backend only emits `message_deleted` to the
      // OTHER participant, so without this the person who deletes never
      // sees their own chat update until they reopen it.
      .addCase(deleteMessage.fulfilled, (state, action) => {
        const { messageId, mode } = action.payload;

        if (mode === 'everyone') {
          const msg = state.messages.find(m => m._id === messageId);
          if (msg) {
            msg.deletedForEveryone = true;
            msg.deletedAt = new Date().toISOString();
            msg.reactions = [];
            // Shown as "deleted" from now on, as it will be after a reload.
            delete msg.pendingUnsend;
          }
        } else if (mode === 'me') {
          state.messages = state.messages.filter(m => m._id !== messageId);
        }
      })
      .addCase(deleteMessage.rejected, (state, action) => {
        state.error = action.payload;
        // A failed unsend: show the message again.
        const msg = state.messages.find(m => m._id === action.meta.arg.messageId);
        if (msg) delete msg.pendingUnsend;
      })

      .addCase(reactToMessage.fulfilled, (state, action) => {
        const msg = state.messages.find(m => m._id === action.payload.messageId);
        if (msg) msg.reactions = action.payload.reactions;
      })
      .addCase(reactToMessage.rejected, (state, action) => {
        state.error = action.payload;
      })

      // ✅ Fetch Unread Count
      .addCase(fetchUnreadCount.fulfilled, (state, action) => {
        state.unreadCount = action.payload;
      })
      .addCase(fetchUnreadCount.rejected, (state) => {
        state.unreadCount = 0;
      });
  },
});

export const {
  setActiveChat,
  addMessage,
  messageDeleted,
  messageReactionUpdated,
  chatUpserted,
  chatRemoved,
  markChatRead,
  messagesDelivered,
  setUnreadCount,
  incrementUnreadCount,
  decrementUnreadCount,
  clearMessages,
  clearChats,
} = chatSlice.actions;

export default chatSlice.reducer;