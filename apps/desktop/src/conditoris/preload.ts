import {
  AWAIT_SIGN_IN_RETURN_CHANNEL,
  CODEITORIS_DESKTOP_GLOBAL,
  type CodeitorisDesktopBridge,
  FINISH_SIGN_IN_RETURN_CHANNEL,
  OPEN_SIGN_IN_RETURN_CHANNEL,
} from "@conditoris/client/desktopBridge";
import { contextBridge, ipcRenderer } from "electron";

export function exposeCodeitorisDesktopBridge(): void {
  const bridge: CodeitorisDesktopBridge = {
    openSignInReturn: (redirectUri) => ipcRenderer.invoke(OPEN_SIGN_IN_RETURN_CHANNEL, redirectUri),
    awaitSignInReturn: (state) => ipcRenderer.invoke(AWAIT_SIGN_IN_RETURN_CHANNEL, state),
    finishSignInReturn: (state, outcome) =>
      ipcRenderer.invoke(FINISH_SIGN_IN_RETURN_CHANNEL, { state, outcome }),
  };
  contextBridge.exposeInMainWorld(CODEITORIS_DESKTOP_GLOBAL, bridge);
}
