import { create } from 'zustand';

export type ToastTone = 'default' | 'success' | 'danger' | 'info';

interface ToastState {
  message: string | null;
  tone: ToastTone;
  key: number;
  show: (message: string, tone?: ToastTone) => void;
  hide: () => void;
}

export const useToastStore = create<ToastState>((set) => ({
  message: null,
  tone: 'default',
  key: 0,
  show: (message, tone = 'default') => set((s) => ({ message, tone, key: s.key + 1 })),
  hide: () => set({ message: null }),
}));

/** Show a short confirmation message from anywhere (screens, stores, handlers). */
export const toast = (message: string, tone?: ToastTone) => useToastStore.getState().show(message, tone);
