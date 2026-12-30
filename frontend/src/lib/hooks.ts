import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import { errorMessage } from "./format";

export interface Collection<T> {
  items: T[];
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  create: (payload: Partial<T> | Record<string, unknown>) => Promise<T>;
  update: (id: number, payload: Partial<T> | Record<string, unknown>) => Promise<T>;
  remove: (id: number) => Promise<void>;
  setItems: React.Dispatch<React.SetStateAction<T[]>>;
}

/** Load a REST collection from the local API and keep it in sync with mutations. */
export function useCollection<T extends { id: number }>(resource: string, enabled = true): Collection<T> {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api.get<T[]>(`/${resource}`);
      if (mounted.current) setItems(data);
    } catch (err) {
      if (mounted.current) setError(errorMessage(err));
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [resource, enabled]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const create = useCallback(
    async (payload: Partial<T> | Record<string, unknown>) => {
      const created = await api.post<T>(`/${resource}`, payload);
      setItems((prev) => [created, ...prev]);
      return created;
    },
    [resource],
  );

  const update = useCallback(
    async (id: number, payload: Partial<T> | Record<string, unknown>) => {
      const updated = await api.patch<T>(`/${resource}/${id}`, payload);
      setItems((prev) => prev.map((item) => (item.id === id ? updated : item)));
      return updated;
    },
    [resource],
  );

  const remove = useCallback(
    async (id: number) => {
      await api.del(`/${resource}/${id}`);
      setItems((prev) => prev.filter((item) => item.id !== id));
    },
    [resource],
  );

  return { items, loading, error, reload, create, update, remove, setItems };
}

/** Load one async value with loading and error state. */
export function useAsync<T>(loader: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    loader()
      .then((result) => {
        if (active) setData(result);
      })
      .catch((err) => {
        if (active) setError(errorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const setDataPublic = useCallback((value: React.SetStateAction<T | null>) => setData(value), []);
  return { data, loading, error, reload, setData: setDataPublic };
}

export function useDebouncedEffect(callback: () => void, deps: unknown[], delay = 600) {
  useEffect(() => {
    const handle = window.setTimeout(callback, delay);
    return () => window.clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, delay]);
}

/** Close a modal or panel when the Escape key is pressed. */
export function useEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, onClose]);
}
