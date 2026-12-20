import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useAsyncResource } from "./useAsyncResource";

const fallbackError = "Unable to load resource.";

type Loader = (signal: AbortSignal) => Promise<string>;

// Control request completion independently of request initiation
// to verify cancellation and out-of-order responses.
function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;

  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });

  return { promise, resolve, reject };
}

function renderResource(loader: Loader | null) {
  return renderHook(
    ({ loader }: { loader: Loader | null }) =>
      useAsyncResource({ loader, fallbackError }),
    {
      initialProps: { loader },
    },
  );
}

describe("useAsyncResource", () => {
  it("initializes without loading when no loader is provided", () => {
    const { result } = renderResource(null);

    expect(result.current).toMatchObject({
      data: null,
      error: "",
      loading: false,
    });
  });

  it("exposes a loading state while the request is pending", async () => {
    const deferred = createDeferred<string>();
    const loader = vi.fn<Loader>(() => deferred.promise);

    const { result } = renderResource(loader);

    expect(result.current).toMatchObject({
      data: null,
      error: "",
      loading: true,
    });

    expect(loader).toHaveBeenCalledExactlyOnceWith(
      expect.any(AbortSignal),
    );

    await act(async () => {
      deferred.resolve("Resource loaded");
    });

    expect(result.current.loading).toBe(false);
  });

  it("exposes data after a successful request", async () => {
    const loader = vi.fn<Loader>().mockResolvedValue("Inventory data");

    const { result } = renderResource(loader);

    await waitFor(() => {
      expect(result.current).toMatchObject({
        data: "Inventory data",
        error: "",
        loading: false,
      });
    });
  });

  it("exposes the original Error message after a failure", async () => {
    const loader = vi.fn<Loader>().mockRejectedValue(
      new Error("Request failed"),
    );

    const { result } = renderResource(loader);

    await waitFor(() => {
      expect(result.current).toMatchObject({
        data: null,
        error: "Request failed",
        loading: false,
      });
    });
  });

  it("uses the fallback message for non-Error failures", async () => {
    const loader = vi.fn<Loader>().mockRejectedValue(
      "Unexpected failure",
    );

    const { result } = renderResource(loader);

    await waitFor(() => {
      expect(result.current).toMatchObject({
        data: null,
        error: fallbackError,
        loading: false,
      });
    });
  });

  it("handles synchronous loader failures", async () => {
    const loader = vi.fn<Loader>(() => {
      throw new Error("Synchronous failure");
    });

    const { result } = renderResource(loader);

    await waitFor(() => {
      expect(result.current.error).toBe("Synchronous failure");
      expect(result.current.loading).toBe(false);
    });
  });

  it("reloads the resource when refresh is requested", async () => {
    const deferred = createDeferred<string>();

    const loader = vi.fn<Loader>()
      .mockResolvedValueOnce("Original data")
      .mockReturnValueOnce(deferred.promise);

    const { result } = renderResource(loader);

    await waitFor(() => {
      expect(result.current.data).toBe("Original data");
    });

    act(() => {
      result.current.refresh();
    });

    expect(result.current).toMatchObject({
      data: null,
      error: "",
      loading: true,
    });

    expect(loader).toHaveBeenCalledTimes(2);

    await act(async () => {
      deferred.resolve("Refreshed data");
    });

    expect(result.current.data).toBe("Refreshed data");
    expect(result.current.loading).toBe(false);
  });

  it("recovers from a failed request after refresh", async () => {
    const loader = vi.fn<Loader>()
      .mockRejectedValueOnce(new Error("Temporary failure"))
      .mockResolvedValueOnce("Recovered data");

    const { result } = renderResource(loader);

    await waitFor(() => {
      expect(result.current.error).toBe("Temporary failure");
    });

    act(() => {
      result.current.refresh();
    });

    await waitFor(() => {
      expect(result.current).toMatchObject({
        data: "Recovered data",
        error: "",
        loading: false,
      });
    });
  });

  it("does not reload when the loader reference remains unchanged", async () => {
    const loader = vi.fn<Loader>().mockResolvedValue("Resource data");

    const { result, rerender } = renderResource(loader);

    await waitFor(() => {
      expect(result.current.data).toBe("Resource data");
    });

    rerender({ loader });

    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("loads a resource when a previously absent loader becomes available", async () => {
    const loader = vi.fn<Loader>().mockResolvedValue("Resource data");

    const { result, rerender } = renderResource(null);

    rerender({ loader });

    await waitFor(() => {
      expect(result.current.data).toBe("Resource data");
      expect(result.current.loading).toBe(false);
    });
  });

  it("aborts an active request when the hook unmounts", async () => {
    const deferred = createDeferred<string>();
    const loader = vi.fn<Loader>(() => deferred.promise);

    const { unmount } = renderResource(loader);

    const signal = loader.mock.calls[0][0];

    expect(signal.aborted).toBe(false);

    unmount();

    expect(signal.aborted).toBe(true);

    await act(async () => {
      deferred.resolve("Late response");
    });
  });

  it("aborts the previous request when the loader changes", async () => {
    const deferred = createDeferred<string>();
    const firstLoader = vi.fn<Loader>(() => deferred.promise);
    const secondLoader = vi.fn<Loader>().mockResolvedValue("New data");

    const { result, rerender } = renderResource(firstLoader);

    const previousSignal = firstLoader.mock.calls[0][0];

    rerender({ loader: secondLoader });

    expect(previousSignal.aborted).toBe(true);

    await waitFor(() => {
      expect(result.current.data).toBe("New data");
    });

    await act(async () => {
      deferred.resolve("Old data");
    });

    expect(result.current.data).toBe("New data");
  });

  it("ignores stale errors after the loader changes", async () => {
    const deferred = createDeferred<string>();
    const firstLoader = vi.fn<Loader>(() => deferred.promise);
    const secondLoader = vi.fn<Loader>().mockResolvedValue("New data");

    const { result, rerender } = renderResource(firstLoader);

    rerender({ loader: secondLoader });

    await waitFor(() => {
      expect(result.current.data).toBe("New data");
    });

    await act(async () => {
      deferred.reject(new Error("Stale request failure"));
    });

    expect(result.current).toMatchObject({
      data: "New data",
      error: "",
      loading: false,
    });
  });

  it("hides previous data immediately when the loader changes", async () => {
    const deferred = createDeferred<string>();
    const firstLoader = vi.fn<Loader>().mockResolvedValue("Old data");
    const secondLoader = vi.fn<Loader>(() => deferred.promise);

    const { result, rerender } = renderResource(firstLoader);

    await waitFor(() => {
      expect(result.current.data).toBe("Old data");
    });

    rerender({ loader: secondLoader });

    expect(result.current).toMatchObject({
      data: null,
      error: "",
      loading: true,
    });

    await act(async () => {
      deferred.resolve("New data");
    });

    expect(result.current.data).toBe("New data");
  });

  it("ignores an earlier response after a newer refresh completes", async () => {
    const first = createDeferred<string>();
    const second = createDeferred<string>();

    const loader = vi.fn<Loader>()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { result } = renderResource(loader);

    const firstSignal = loader.mock.calls[0][0];

    act(() => {
      result.current.refresh();
    });

    expect(firstSignal.aborted).toBe(true);

    await act(async () => {
      second.resolve("Latest data");
    });

    await act(async () => {
      first.resolve("Stale data");
    });

    expect(result.current).toMatchObject({
      data: "Latest data",
      error: "",
      loading: false,
    });
  });

  it("aborts the active request when the loader is removed", async () => {
    const deferred = createDeferred<string>();
    const loader = vi.fn<Loader>(() => deferred.promise);

    const { result, rerender } = renderResource(loader);

    const signal = loader.mock.calls[0][0];

    rerender({ loader: null });

    expect(signal.aborted).toBe(true);

    await act(async () => {
      deferred.resolve("Late response");
    });

    expect(result.current).toMatchObject({
      data: null,
      error: "",
      loading: false,
    });
  });

  it("hides previously loaded data when the loader is removed", async () => {
    const loader = vi.fn<Loader>().mockResolvedValue("Workspace data");

    const { result, rerender } = renderResource(loader);

    await waitFor(() => {
      expect(result.current.data).toBe("Workspace data");
    });

    rerender({ loader: null });

    expect(result.current).toMatchObject({
      data: null,
      error: "",
      loading: false,
    });
  });

  it("remains idle when refreshed without an active loader", () => {
    const { result } = renderResource(null);

    act(() => {
      result.current.refresh();
    });

    expect(result.current).toMatchObject({
      data: null,
      error: "",
      loading: false,
    });
  });
});
