import { useEffect, useState } from 'preact/hooks';

/** State kept over a reload. */
export function useStored<T>(key: string, start: T) {
  const [value, set] = useState<T>(() => {
    try {
      return (JSON.parse(localStorage.getItem(key) ?? 'null') as T | null) ?? start;
    } catch {
      return start;
    }
  });
  useEffect(() => localStorage.setItem(key, JSON.stringify(value)), [key, value]);
  return [value, set] as const;
}
