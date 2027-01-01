import { useEffect, useRef, useState } from "react";
import { acceptsScreenshot, readImage, watchScreen } from "./attachments";
import type { ImageInput } from "@/domain/media";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/i18n";
import {
  companionService,
  type CompanionDevice,
  type CompanionRequest,
  type IncomingRequest,
} from "@/services/live-companion";

/** The browser picker is opened only by a local gesture; image is re-encoded and previewed before upload. */
function VisualReply({
  onShare,
  disabled,
}: {
  onShare: (image: ImageInput) => void;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const [image, setImage] = useState<ImageInput | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      controller.current?.abort();
    },
    [],
  );
  async function choose(file: File) {
    setError(false);
    setImage(null);
    setWorking(true);
    try {
      if (!acceptsScreenshot(file)) throw new Error("invalid_image");
      setImage(await readImage(file));
    } catch {
      setError(true);
    } finally {
      setWorking(false);
    }
  }
  async function capture() {
    setError(false);
    setImage(null);
    setWorking(true);
    const abort = new AbortController();
    controller.current = abort;
    try {
      let frame: Blob | null = null;
      await watchScreen({
        limit: 1,
        signal: abort.signal,
        onFrame: (b) => {
          frame = b;
        },
      });
      if (frame && !abort.signal.aborted) {
        setImage(await readImage(new File([frame], "screen.png", { type: "image/png" })));
      }
    } catch {
      if (!abort.signal.aborted) setError(true);
    } finally {
      setWorking(false);
    }
  }
  return (
    <div className="grid gap-2">
      <p className="text-xs text-muted-foreground">
        {t(
          "Choose only an image you want to share. Review it before sending; no screen is recorded.",
        )}
      </p>
      <Input
        type="file"
        accept="image/png,image/jpeg,image/webp"
        aria-label={t("Choose screenshot")}
        disabled={disabled || working}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void choose(f);
          e.target.value = "";
        }}
      />
      {typeof navigator !== "undefined" &&
        typeof navigator.mediaDevices?.getDisplayMedia === "function" && (
          <Button variant="outline" disabled={disabled || working} onClick={() => void capture()}>
            {t("Capture one screen image")}
          </Button>
        )}
      {working && (
        <Button variant="outline" onClick={() => controller.current?.abort()}>
          {t("Stop capture")}
        </Button>
      )}
      {error && <p role="alert">{t("Image unavailable or too large")}</p>}
      {image && (
        <>
          <img
            className="max-h-64 w-full object-contain rounded border"
            src={"data:image/jpeg;base64," + image.data}
            alt={t("Image preview before sharing")}
          />
          <div className="flex gap-2">
            <Button
              disabled={disabled || working}
              onClick={() => {
                if (window.confirm(t("Share this exact image with your paired workspace?")))
                  onShare(image);
              }}
            >
              {t("Share reviewed image")}
            </Button>
            <Button variant="outline" disabled={disabled} onClick={() => setImage(null)}>
              {t("Discard image")}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

export function LiveCompanion({ paused = false }: { paused?: boolean }) {
  const { t } = useI18n();
  const [devices, setDevices] = useState<CompanionDevice[]>([]);
  const [history, setHistory] = useState<CompanionRequest[]>([]);
  const [label, setLabel] = useState("");
  const [chatConsent, setChatConsent] = useState(false);
  const [briefConsent, setBriefConsent] = useState(false);
  const [pairing, setPairing] = useState<{ pairingCode: string; expiresAt: string } | null>(null);
  const [deviceId, setDeviceId] = useState("");
  const [kind, setKind] = useState<"note" | "link" | "visual">("note");
  const [payload, setPayload] = useState("");
  const [code, setCode] = useState("");
  const [platform, setPlatform] = useState<"mobile-web" | "desktop-web">("mobile-web");
  const [credential, setCredential] = useState("");
  const [incoming, setIncoming] = useState<IncomingRequest[]>([]);
  const [accepted, setAccepted] = useState<IncomingRequest | null>(null);
  const [watch, setWatch] = useState(false);
  const [receipt, setReceipt] = useState<ImageInput | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function refresh() {
    const data = await companionService.list();
    setDevices(data.devices);
    setHistory(data.requests);
  }
  useEffect(() => {
    let active = true;
    void companionService
      .list()
      .then((data) => {
        if (active) {
          setDevices(data.devices);
          setHistory(data.requests);
        }
      })
      .catch(() => {
        if (active) setError("Unavailable");
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (paused) {
      setWatch(false);
      setReceipt(null);
      setCredential("");
      setCode("");
      setPairing(null);
      setIncoming([]);
      setAccepted(null);
    }
  }, [paused]);
  useEffect(() => {
    if (!watch || !credential || paused || busy) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const result = await companionService.poll(credential);
        if (active) setIncoming(result.requests);
      } catch {
        if (active) {
          setWatch(false);
          setIncoming([]);
          setAccepted(null);
          setError("poll_unavailable");
        }
        return;
      }
      if (active) timer = setTimeout(() => void poll(), 15000);
    }
    timer = setTimeout(() => void poll(), 15000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [watch, credential, paused, busy]);
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : "request_failed");
    } finally {
      setBusy(false);
    }
  }
  function clearLocal() {
    setWatch(false);
    setCredential("");
    setCode("");
    setPairing(null);
    setIncoming([]);
    setAccepted(null);
    setReceipt(null);
  }
  const activeDevices = devices.filter((d) => d.active && d.paired_at);
  const selected = activeDevices.some((d) => d.id === deviceId)
    ? deviceId
    : (activeDevices[0]?.id ?? "");
  const visualSupported = activeDevices.some(
    (d) => d.id === selected && ["mobile-web", "desktop-web"].includes(d.platform ?? ""),
  );
  const statuses: Record<string, string> = {
    pending: t("Pending"),
    accepted: t("Accepted locally"),
    declined: t("Declined"),
    expired: t("Expired"),
    cancelled: t("Cancelled"),
  };
  return (
    <section className="grid gap-4 rounded-xl border p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{t("Secure device companion")}</h3>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => void run(refresh)}>
          {t("Refresh")}
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        {t(
          "Pair a device to receive notes and HTTPS links. Nothing opens without local confirmation.",
        )}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {t("Companion request failed")}: {error}
        </p>
      )}
      {message && (
        <p role="status" className="text-sm">
          {message}
        </p>
      )}
      {!paused && (
        <>
          <div className="grid gap-2 border-b pb-4">
            <Input
              value={label}
              maxLength={80}
              onChange={(e) => setLabel(e.target.value)}
              aria-label={t("Device name")}
              placeholder={t("Device name")}
            />
            <label className="flex gap-2 items-start text-sm">
              <input
                type="checkbox"
                checked={chatConsent}
                onChange={(e) => setChatConsent(e.target.checked)}
                disabled={busy}
              />
              {t(
                "Allow this native device to read and send personal AI conversations. Sending may use your configured AI budget.",
              )}
            </label>
            <label className="flex gap-2 items-start text-sm">
              <input
                type="checkbox"
                checked={briefConsent}
                onChange={(e) => setBriefConsent(e.target.checked)}
                disabled={busy}
              />
              {t(
                "Allow this native device to read your personal briefing (Pro or Omni). No task execution or approvals.",
              )}
            </label>
            <Button
              disabled={busy || !label.trim()}
              onClick={() =>
                void run(async () => {
                  if (!window.confirm(t("Create a one-time pairing code for this device?"))) return;
                  setPairing(await companionService.pair(label, chatConsent, briefConsent));
                  setLabel("");
                  setChatConsent(false);
                  setBriefConsent(false);
                  await refresh();
                })
              }
            >
              {t("Create pairing code")}
            </Button>
            {pairing && (
              <div className="grid gap-2 rounded-lg border p-3">
                <p className="text-sm">
                  {t("One-time code, expires in five minutes. Share only with your own device.")}
                </p>
                <Input readOnly value={pairing.pairingCode} aria-label={t("Pairing code")} />
                <Button size="sm" variant="outline" onClick={() => setPairing(null)}>
                  {t("Hide code")}
                </Button>
              </div>
            )}
          </div>
          <div className="grid gap-2 border-b pb-4">
            <h4 className="font-medium">{t("Send to a paired device")}</h4>
            <select
              className="rounded-md border bg-background p-2"
              value={selected}
              onChange={(e) => setDeviceId(e.target.value)}
              aria-label={t("Paired device")}
            >
              {!activeDevices.length && <option value="">{t("No paired devices")}</option>}
              {activeDevices.map((d) => (
                <option value={d.id} key={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
            <select
              className="rounded-md border bg-background p-2"
              value={kind}
              onChange={(e) => {
                setKind(
                  e.target.value === "link"
                    ? "link"
                    : e.target.value === "visual"
                      ? "visual"
                      : "note",
                );
                setPayload("");
              }}
              aria-label={t("Request type")}
            >
              <option value="note">{t("Note")}</option>
              <option value="link">{t("HTTPS link")}</option>
              <option value="visual" disabled={!visualSupported}>
                {t("Request a reviewed image")}
              </option>
            </select>
            <Textarea
              value={payload}
              onChange={(e) => setPayload(e.target.value)}
              maxLength={2000}
              aria-label={t("Device message")}
            />
            <Button
              disabled={
                busy || !selected || !payload.trim() || (kind === "visual" && !visualSupported)
              }
              onClick={() =>
                void run(async () => {
                  if (!window.confirm(t("Send this request to the selected device?"))) return;
                  await companionService.send(selected, kind, payload);
                  setPayload("");
                  setMessage(t("Request queued for local approval"));
                  await refresh();
                })
              }
            >
              {t("Send request")}
            </Button>
          </div>
          <div className="grid gap-2 border-b pb-4">
            <h4 className="font-medium">{t("Use this browser as a companion")}</h4>
            {!credential ? (
              <>
                <Input
                  type="password"
                  autoComplete="off"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  aria-label={t("Pairing code")}
                />
                <select
                  className="rounded-md border bg-background p-2"
                  value={platform}
                  onChange={(e) =>
                    setPlatform(e.target.value === "desktop-web" ? "desktop-web" : "mobile-web")
                  }
                  aria-label={t("Device platform")}
                >
                  <option value="mobile-web">{t("Mobile browser")}</option>
                  <option value="desktop-web">{t("Desktop browser")}</option>
                </select>
                <Button
                  disabled={busy || !code.trim()}
                  onClick={() =>
                    void run(async () => {
                      if (!window.confirm(t("Allow this browser to receive device requests?")))
                        return;
                      const result = await companionService.connect(code.trim(), platform);
                      setCredential(result.credential);
                      setCode("");
                      setPairing(null);
                      await refresh();
                    })
                  }
                >
                  {t("Pair this browser")}
                </Button>
              </>
            ) : (
              <>
                <p className="text-sm">
                  {t(
                    "Connected for this page only. Closing or reloading clears the local credential.",
                  )}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        setAccepted(null);
                        setIncoming((await companionService.poll(credential)).requests);
                      })
                    }
                  >
                    {t("Check for requests")}
                  </Button>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        try {
                          await companionService.disconnect(credential);
                          setMessage(t("Device credential revoked"));
                        } finally {
                          clearLocal();
                        }
                        await refresh();
                      })
                    }
                  >
                    {t("Disconnect and revoke")}
                  </Button>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={watch}
                    onChange={(e) => setWatch(e.target.checked)}
                  />
                  {t("Check for requests every 15 seconds while this page is open")}
                </label>
                {incoming.map((r) => (
                  <div key={r.id} className="grid gap-2 rounded-lg border p-3">
                    <p className="break-all whitespace-pre-wrap">{r.payload}</p>
                    {r.kind === "visual" && (
                      <VisualReply
                        disabled={busy}
                        onShare={(image) =>
                          void run(async () => {
                            await companionService.share(credential, r.id, image);
                            setIncoming((current) => current.filter((item) => item.id !== r.id));
                            await refresh();
                            setMessage(t("Reviewed image shared"));
                          })
                        }
                      />
                    )}
                    <div className="flex gap-2">
                      {(r.kind === "visual" ? [false] : [true, false]).map((accept) => (
                        <Button
                          key={String(accept)}
                          variant={accept ? "default" : "outline"}
                          disabled={busy}
                          onClick={() =>
                            void run(async () => {
                              const result = await companionService.decide(
                                credential,
                                r.id,
                                accept,
                              );
                              setIncoming((current) => current.filter((item) => item.id !== r.id));
                              setAccepted(result.request ?? null);
                              await refresh();
                            })
                          }
                        >
                          {accept ? t("Accept locally") : t("Decline")}
                        </Button>
                      ))}
                    </div>
                  </div>
                ))}
                {accepted && (
                  <div className="rounded-lg border p-3">
                    <p className="whitespace-pre-wrap break-all">{accepted.payload}</p>
                    {accepted.kind === "note" && (
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => {
                          const url = URL.createObjectURL(
                            new Blob([accepted.payload], { type: "text/plain;charset=utf-8" }),
                          );
                          const anchor = document.createElement("a");
                          anchor.href = url;
                          anchor.download = "jarvis-note.txt";
                          anchor.click();
                          setTimeout(() => URL.revokeObjectURL(url), 1000);
                        }}
                      >
                        {t("Save note as text file")}
                      </Button>
                    )}
                    {accepted.kind === "link" && (
                      <a
                        className="underline"
                        href={accepted.payload}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {t("Open accepted link")}
                      </a>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </>
      )}
      <div className="grid gap-2 rounded-lg border border-destructive/40 p-3">
        <Button
          variant="destructive"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              if (
                !window.confirm(
                  t("Revoke every companion pairing and cancel all pending device requests?"),
                )
              )
                return;
              await companionService.emergencyStop();
              clearLocal();
              setMessage(t("Companion pairings revoked. Pair again to resume."));
              await refresh();
            })
          }
        >
          {t("Emergency stop — devices")}
        </Button>
        <p className="text-xs text-muted-foreground">
          {t("Stops future companion requests. Already completed local actions cannot be undone.")}
        </p>
      </div>
      <h4 className="font-medium">{t("Paired devices")}</h4>
      {devices.map((d) => (
        <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2">
          <div>
            <p>{d.label}</p>
            {d.chat_access && <p className="text-xs">{t("Personal AI chat authorized")}</p>}
            {d.brief_access && <p className="text-xs">{t("Personal briefing authorized")}</p>}
            <p className="text-xs text-muted-foreground">
              {d.active ? (d.paired_at ? t("Paired") : t("Awaiting pairing")) : t("Inactive")}{" "}
              {d.last_seen_at ? new Date(d.last_seen_at).toLocaleString() : ""}
              {d.revoked_at ? ` · ${t("Revoked")} ${new Date(d.revoked_at).toLocaleString()}` : ""}
            </p>
          </div>
          {d.active && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  if (!window.confirm(t("Revoke this device and cancel its pending requests?")))
                    return;
                  await companionService.revoke(d.id);
                  setPairing(null);
                  setIncoming([]);
                  setAccepted(null);
                  await refresh();
                })
              }
            >
              {t("Revoke device")}
            </Button>
          )}
        </div>
      ))}
      <h4 className="font-medium">{t("Delivery history")}</h4>
      {receipt && !paused && (
        <div className="grid gap-2 rounded border p-2">
          <img
            src={"data:image/jpeg;base64," + receipt.data}
            alt={t("Received reviewed image")}
            className="max-h-96 w-full object-contain"
          />
          <Button variant="outline" onClick={() => setReceipt(null)}>
            {t("Close image")}
          </Button>
        </div>
      )}
      {history.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2">
          <p>
            {r.kind === "link"
              ? t("HTTPS link")
              : r.kind === "visual"
                ? t("Reviewed image")
                : t("Note")}{" "}
            · {statuses[r.status] ?? r.status} · {new Date(r.created_at).toLocaleString()}
          </p>
          {r.image_available && !paused && (
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    if (
                      !window.confirm(t("View this image once? The server copy will be removed."))
                    )
                      return;
                    setReceipt((await companionService.visual(r.id)).image);
                    await refresh();
                  })
                }
              >
                {t("View once")}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await companionService.discard(r.id);
                    await refresh();
                  })
                }
              >
                {t("Discard image")}
              </Button>
            </div>
          )}
          {r.status === "pending" && (
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await companionService.cancel(r.id);
                  await refresh();
                })
              }
            >
              {t("Cancel")}
            </Button>
          )}
        </div>
      ))}
    </section>
  );
}
