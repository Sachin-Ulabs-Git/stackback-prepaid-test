import { useCallback, useEffect, useRef, useState } from "react";

const DEFAULT_DURATION_MS = 2500;

export function useToast() {
  const [toast, setToast] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const showToast = useCallback((msg: string, durationMs = DEFAULT_DURATION_MS) => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setToast(msg);
    timerRef.current = window.setTimeout(() => setToast(null), durationMs);
  }, []);

  useEffect(() => () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
  }, []);

  return { toast, showToast };
}
