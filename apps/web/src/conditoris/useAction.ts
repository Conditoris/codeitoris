import { useState } from "react";

import { messageOf } from "./useBackendData";

/**
 * One change the person starts, such as a vote: which one is waiting on the backend, and why the
 * last one failed, to show beside its control.
 */
export function useAction<Name extends string>() {
  const [pending, setPending] = useState<Name | null>(null);
  const [error, setError] = useState<{ readonly name: Name; readonly message: string } | null>(
    null,
  );

  const run = <A>(name: Name, call: () => Promise<A>): Promise<A | null> => {
    setPending(name);
    setError(null);
    return call().then(
      (result) => {
        setPending(null);
        return result;
      },
      (cause: unknown) => {
        setPending(null);
        setError({ name, message: messageOf(cause) });
        return null;
      },
    );
  };

  const errorFor = (name: Name) => (error?.name === name ? error.message : null);

  return { pending, run, errorFor };
}
