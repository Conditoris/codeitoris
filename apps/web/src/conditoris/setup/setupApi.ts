import { AuthorisationStart, AuthorisationView } from "@conditoris/client/setup";
import { SignInConfig } from "@conditoris/client/schemas";
import { StartListView } from "@conditoris/client/tickets";
import * as Schema from "effect/Schema";

import { callBackend, decodeWith } from "../codeitorisApi";
import { openTrustedLink } from "../openTrustedLink";
import { accountLinksUrl } from "./setupModel";

const decodeAuthorisation = decodeWith(Schema.decodeUnknownSync(AuthorisationView));
const decodeAuthorisationStart = decodeWith(Schema.decodeUnknownSync(AuthorisationStart));
const decodeStartList = decodeWith(Schema.decodeUnknownSync(StartListView));
const decodeSignIn = decodeWith(Schema.decodeUnknownSync(SignInConfig));

export const setupApi = {
  gitHub: () => callBackend("GET", "/github/authorization", decodeAuthorisation),
  /** The Linear link shows only on the get-started list. */
  linear: () => callBackend("GET", "/tickets/mine", decodeStartList),
  /** The GitHub page that authorises the App, good once for 10 minutes. */
  startAppAuthorisation: () =>
    callBackend("POST", "/github/authorization", decodeAuthorisationStart).then(
      (start) => start.authorizeUrl,
    ),
  /** Opens the dashboard's account links page at `provider`, on the host the sign-in page uses. */
  openAccountLinks: (provider: "github" | "linear") =>
    callBackend("GET", "/auth/sign-in", decodeSignIn).then((config) =>
      openTrustedLink(
        accountLinksUrl(config.authorizeUrl, provider),
        new URL(config.authorizeUrl).host,
      ),
    ),
};
