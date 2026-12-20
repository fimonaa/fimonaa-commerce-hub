import { useCallback, useEffect, useState } from "react";

type ResourceResult<T> =
  | {
      status: "success";
      data: T;
    }
  | {
      status: "error";
      error: string;
    };

interface ResourceSnapshot<T> {
  loader: ResourceLoader<T>;
  revision: number;
  result: ResourceResult<T>;
}

type ResourceLoader<T> = (signal: AbortSignal) => Promise<T>;

interface AsyncResourceOptions<T> {
  loader: ResourceLoader<T> | null;
  fallbackError: string;
}

/**
 * Load an asynchronous resource with cancellation and refresh support.
 * The caller must memoize the loader using its request dependencies.
 */
export function useAsyncResource<T>({
  loader,
  fallbackError,
}: AsyncResourceOptions<T>) {
  const [revision, setRevision] = useState(0);

  const [snapshot, setSnapshot] = useState<ResourceSnapshot<T> | null>(null);

  // Only expose results belonging to the current request.
  // This prevents stale data from appearing after a workspace,
  // filter, pagination, or refresh change.
  const currentResult =
    loader !== null &&
    snapshot?.loader === loader &&
    snapshot.revision === revision
      ? snapshot.result
      : null;

  useEffect(() => {
    if (!loader) return;

    const controller = new AbortController();

    async function load(resourceLoader: ResourceLoader<T>) {
      try {
        const data = await resourceLoader(controller.signal);

        if (!controller.signal.aborted) {
          setSnapshot({
            loader: resourceLoader,
            revision,
            result: {
              status: "success",
              data,
            },
          });
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setSnapshot({
            loader: resourceLoader,
            revision,
            result: {
              status: "error",
              error: error instanceof Error ? error.message : fallbackError,
            },
          });
        }
      }
    }

    void load(loader);

    return () => controller.abort();
  }, [loader, revision, fallbackError]);

  // Keep the refresh callback stable for consumers that use it
  // in effects or external event subscriptions.
  const refresh = useCallback((): void => {
    setRevision((current) => current + 1);
  }, []);
  return {
    data: currentResult?.status === "success" ? currentResult.data : null,
    error: currentResult?.status === "error" ? currentResult.error : "",
    loading: loader !== null && currentResult === null,
    refresh,
  };
}
