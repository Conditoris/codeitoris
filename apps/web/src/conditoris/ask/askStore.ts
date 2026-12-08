import { create } from "zustand";

interface AskState {
  readonly open: boolean;
  readonly setOpen: (open: boolean) => void;
  readonly toggle: () => void;
}

/** Whether the ask dialog is open. Header buttons and the shortcut open the one dialog. */
export const useAskStore = create<AskState>()((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((state) => ({ open: !state.open })),
}));
