import type { CallbackOutcome, CallbackResult } from "./localApi.ts";

export const OPEN_SIGN_IN_RETURN_CHANNEL = "conditoris:codeitoris-sign-in-return-open";
export const AWAIT_SIGN_IN_RETURN_CHANNEL = "conditoris:codeitoris-sign-in-return-await";
export const FINISH_SIGN_IN_RETURN_CHANNEL = "conditoris:codeitoris-sign-in-return-finish";

/** The name the desktop preload gives the bridge on `window`. */
export const CODEITORIS_DESKTOP_GLOBAL = "codeitorisDesktop";

export interface SignInReturnListener {
  /** Where the browser will return: the backend's address with the port the listener got. */
  readonly redirectUri: string;
  readonly state: string;
}

/**
 * Lets the desktop app wait for the browser on the person's own machine, so a sign-in works when
 * the environment server runs somewhere else.
 */
export interface CodeitorisDesktopBridge {
  /** Listens at `redirectUri` for one sign-in, closing any listener still open. */
  readonly openSignInReturn: (redirectUri: string) => Promise<SignInReturnListener>;
  /** What the browser brought back, or null if it did not come back in time. */
  readonly awaitSignInReturn: (state: string) => Promise<CallbackResult | null>;
  /** Shows `outcome` in the browser tab and closes the listener. Null closes it without a page. */
  readonly finishSignInReturn: (state: string, outcome: CallbackOutcome | null) => Promise<void>;
}
