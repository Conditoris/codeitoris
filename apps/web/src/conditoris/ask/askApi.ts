import { AskAnswerView, type AskRequest } from "@conditoris/client/ask";
import * as Schema from "effect/Schema";

import { callBackend, decodeWith } from "../codeitorisApi";

const decodeAnswer = decodeWith(Schema.decodeUnknownSync(AskAnswerView));

export const askApi = {
  ask: (request: AskRequest) => callBackend("POST", "/ask", decodeAnswer, { body: request }),
};
