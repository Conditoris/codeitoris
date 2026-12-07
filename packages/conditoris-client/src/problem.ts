import * as Schema from "effect/Schema";

/** RFC 9457 problem document, the one error shape the backend answers with. */
export const ProblemDocument = Schema.Struct({
  type: Schema.optionalKey(Schema.String),
  title: Schema.String,
  status: Schema.Number,
  code: Schema.String,
  detail: Schema.optionalKey(Schema.NullOr(Schema.String)),
  instance: Schema.optionalKey(Schema.NullOr(Schema.String)),
  request_id: Schema.optionalKey(Schema.NullOr(Schema.String)),
  errors: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        field: Schema.String,
        message: Schema.String,
        code: Schema.optionalKey(Schema.NullOr(Schema.String)),
      }),
    ),
  ),
  retry_after: Schema.optionalKey(Schema.NullOr(Schema.Number)),
});
export type ProblemDocument = typeof ProblemDocument.Type;

export const FieldProblem = Schema.Struct({ field: Schema.String, message: Schema.String });
export type FieldProblem = typeof FieldProblem.Type;

/** The backend answered with a problem response. Branch on `code`, show `detail`. */
export class BackendProblem extends Schema.TaggedError<BackendProblem>()("BackendProblem", {
  status: Schema.Number,
  code: Schema.String,
  title: Schema.String,
  detail: Schema.optional(Schema.String),
  requestId: Schema.optional(Schema.String),
  retryAfterSeconds: Schema.optional(Schema.Number),
  fieldErrors: Schema.Array(FieldProblem),
}) {
  override get message(): string {
    const fields = this.fieldErrors.map((error) => error.message).join(" ");
    return [this.detail ?? this.title, fields].filter((part) => part !== "").join(" ");
  }
}

/** No answer from the backend: refused, timed out, or a gateway in front of it gave up. */
export class BackendUnreachable extends Schema.TaggedError<BackendUnreachable>()(
  "BackendUnreachable",
  {
    url: Schema.String,
    reason: Schema.Literals(["network", "timeout", "gateway"]),
    status: Schema.optional(Schema.Number),
  },
) {
  override get message(): string {
    switch (this.reason) {
      case "network":
        return `Can't reach the Conditoris backend at ${this.url}.`;
      case "timeout":
        return `The Conditoris backend at ${this.url} took too long to answer.`;
      case "gateway":
        return `The Conditoris backend at ${this.url} is down (HTTP ${this.status ?? "error"} from the gateway in front of it).`;
    }
  }
}

/** The backend answered with something this client can't read: an old backend, or not one at all. */
export class BackendResponseInvalid extends Schema.TaggedError<BackendResponseInvalid>()(
  "BackendResponseInvalid",
  {
    url: Schema.String,
    status: Schema.Number,
    detail: Schema.String,
  },
) {
  override get message(): string {
    return `The answer from ${this.url} (HTTP ${this.status}) is not what a Conditoris backend sends: ${this.detail}`;
  }
}

export type BackendError = BackendProblem | BackendUnreachable | BackendResponseInvalid;

export const isBackendProblem = Schema.is(BackendProblem);
export const isBackendUnreachable = Schema.is(BackendUnreachable);

// The backend's code for a sign-in code the platform refused: expired, reused or for another redirect.
export const CODE_REJECTED = "auth.code-rejected";

/**
 * Whether a 401 means this machine's backend session is over (signed out elsewhere, grant revoked,
 * token unknown), as opposed to a refused sign-in code.
 */
export function isSessionEnded(error: BackendError): boolean {
  return isBackendProblem(error) && error.status === 401 && error.code !== CODE_REJECTED;
}

const decodeProblemDocument = Schema.decodeUnknownOption(ProblemDocument);

export function problemFromBody(body: unknown): BackendProblem | undefined {
  const decoded = decodeProblemDocument(body);
  if (decoded._tag === "None") return undefined;
  const problem = decoded.value;
  return new BackendProblem({
    status: problem.status,
    code: problem.code,
    title: problem.title,
    ...(problem.detail == null ? {} : { detail: problem.detail }),
    ...(problem.request_id == null ? {} : { requestId: problem.request_id }),
    ...(problem.retry_after == null ? {} : { retryAfterSeconds: problem.retry_after }),
    fieldErrors: (problem.errors ?? []).map(({ field, message }) => ({ field, message })),
  });
}
