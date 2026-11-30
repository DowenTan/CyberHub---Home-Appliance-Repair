import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const useChatStore = create(
  persist(
    (set) => ({
      isOpen: true,
      messages: [
        {
          role: 'assistant',
          content:
            'Ask me to check the database, show pending orders, or open technician registration.',
          triggers: [],
          timestamp: new Date().toISOString(),
        },
      ],
      toggleChat: () => set((state) => ({ isOpen: !state.isOpen })),
      addMessage: (msg) =>
        set((state) => ({
          messages: [...state.messages, { ...msg, timestamp: new Date().toISOString() }],
        })),
      deleteMessageTurn: (userMsgIndex) =>
        set((state) => {
          const msgs = [...state.messages];
          if (userMsgIndex < 0 || userMsgIndex >= msgs.length) return state;
          let countToDelete = 1;
          while (
            userMsgIndex + countToDelete < msgs.length &&
            msgs[userMsgIndex + countToDelete].role === 'assistant'
          ) {
            countToDelete++;
          }
          msgs.splice(userMsgIndex, countToDelete);
          return { messages: msgs };
        }),
      clearHistory: () =>
        set({
          messages: [
            {
              role: 'assistant',
              content: 'Chat history cleared. Ready for admin commands.',
              triggers: [],
              timestamp: new Date().toISOString(),
            },
          ],
        }),
    }),
    {
      name: 'cyberhub-admin-ai-storage-v1',
    }
  )
);