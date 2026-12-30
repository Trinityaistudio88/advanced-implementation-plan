import { useEffect, useState } from "react";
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

export function LiveCompanion({ paused = false }: { paused?: boolean }) {
  const { t } = useI18n();
  const [devices, setDevices] = useState<CompanionDevice[]>([]);
  const [history, setHistory] = useState<CompanionRequest[]>([]);
  const [label, setLabel] = useState("");
  const [pairing, setPairing] = useState<{ pairingCode: string; expiresAt: string } | null>(null);
  const [deviceId, setDeviceId] = useState("");
  const [kind, setKind] = useState<"note" | "link">("note");
  const [payload, setPayload] = useState("");
  const [code, setCode] = useState("");
  const [platform, setPlatform] = useState<"mobile-web" | "desktop-web">("mobile-web");
  const [credential, setCredential] = useState("");
  const [incoming, setIncoming] = useState<IncomingRequest[]>([]);
  const [accepted, setAccepted] = useState<IncomingRequest | null>(null);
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
      setCredential("");
      setCode("");
      setPairing(null);
      setIncoming([]);
      setAccepted(null);
    }
  }, [paused]);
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
  const activeDevices = devices.filter((d) => d.active && d.paired_at);
  const selected = activeDevices.some((d) => d.id === deviceId)
    ? deviceId
    : (activeDevices[0]?.id ?? "");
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
            <Button
              disabled={busy || !label.trim()}
              onClick={() =>
                void run(async () => {
                  if (!window.confirm(t("Create a one-time pairing code for this device?"))) return;
                  setPairing(await companionService.pair(label));
                  setLabel("");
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
                setKind(e.target.value === "link" ? "link" : "note");
                setPayload("");
              }}
              aria-label={t("Request type")}
            >
              <option value="note">{t("Note")}</option>
              <option value="link">{t("HTTPS link")}</option>
            </select>
            <Textarea
              value={payload}
              onChange={(e) => setPayload(e.target.value)}
              maxLength={2000}
              aria-label={t("Device message")}
            />
            <Button
              disabled={busy || !selected || !payload.trim()}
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
                    onClick={() => {
                      setCredential("");
                      setIncoming([]);
                      setAccepted(null);
                    }}
                  >
                    {t("Disconnect locally")}
                  </Button>
                </div>
                {incoming.map((r) => (
                  <div key={r.id} className="grid gap-2 rounded-lg border p-3">
                    <p className="break-all whitespace-pre-wrap">{r.payload}</p>
                    <div className="flex gap-2">
                      {[true, false].map((accept) => (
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
      <h4 className="font-medium">{t("Paired devices")}</h4>
      {devices.map((d) => (
        <div key={d.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2">
          <div>
            <p>{d.label}</p>
            <p className="text-xs text-muted-foreground">
              {d.active ? (d.paired_at ? t("Paired") : t("Awaiting pairing")) : t("Inactive")}{" "}
              {d.last_seen_at ? new Date(d.last_seen_at).toLocaleString() : ""}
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
      {history.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2">
          <p>
            {r.kind === "link" ? t("HTTPS link") : t("Note")} · {statuses[r.status] ?? r.status} ·{" "}
            {new Date(r.created_at).toLocaleString()}
          </p>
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
