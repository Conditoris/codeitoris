import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useEffect,
  useRef,
  useState,
} from "react";

export type BackendData<T> =
  | { readonly kind: "loading" }
  | { readonly kind: "failed"; readonly message: string }
  | {
      readonly kind: "loaded";
      readonly data: T;
      /** Why the last reload failed. The data is then from an earlier load. */
      readonly staleBecause: string | null;
    };

export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "The request failed.";

function track<T>(
  load: Promise<T>,
  generation: RefObject<number>,
  setState: Dispatch<SetStateAction<BackendData<T>>>,
) {
  const current = ++generation.current;
  return load.then(
    (data) => {
      if (current === generation.current) setState({ kind: "loaded", data, staleBecause: null });
    },
    (error: unknown) => {
      if (current !== generation.current) return;
      const message = messageOf(error);
      setState((previous) =>
        previous.kind === "loaded"
          ? { ...previous, staleBecause: message }
          : { kind: "failed", message },
      );
    },
  );
}

/**
 * Loads `load(key)` on mount and whenever `key` changes, and again on `reload()`. A reload that
 * fails keeps the data it had and says why, so the page can mark it as old instead of going
 * blank. `load` should be a module-level function.
 */
export function useBackendData<K, T>(key: K, load: (key: K) => Promise<T>) {
  const [state, setState] = useState<BackendData<T>>({ kind: "loading" });
  const generation = useRef(0);

  const reload = () => track(load(key), generation, setState);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- loads the page's data from the backend when the page opens or the key changes.
  useEffect(() => {
    void track(load(key), generation, setState);
    return () => {
      generation.current++;
    };
  }, [key, load]);

  return { state, reload };
}
