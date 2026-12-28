import { useCallback, useRef, useState } from "react";
import { services } from "@/services";
import type { Attachment } from "./Composer";

/** Sends a message and exposes the streaming text while the reply is being written. */
export function useAssistant() {
  const [streaming, setStreaming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const send = useCallback(async (text: string, attachments: Attachment[] = []) => {
    if (abortRef.current) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    try {
      await services.assistant.send({
        text,
        attachments,
        signal: controller.signal,
        onDelta: setStreaming,
      });
    } finally {
      abortRef.current = null;
      setStreaming(null);
      setBusy(false);
    }
  }, []);

  const stop = useCallback(() => abortRef.current?.abort(), []);
  return { send, stop, busy, streaming };
}
