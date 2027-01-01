import { Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Icon, Input, SettingRow, StatusDot, Switch, confirm } from "@chris/ui";
import { useState, type FormEvent } from "react";
import { call, useAct, useData, type Network, type WifiNetwork } from "../api";
import { Empty, Loading, Section } from "../ui";

export function NetworkPage() {
  const { data, error, reload } = useData<Network>("net_get", 5000);
  const act = useAct(reload);
  const [busy, setBusy] = useState<string | null>(null);
  const [askFor, setAskFor] = useState<WifiNetwork | null>(null);
  const [password, setPassword] = useState("");
  const [askWhy, setAskWhy] = useState<string | null>(null); // why the password box opened again (wrong password…)
  const run = (key: string, what: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    return act(what, fn).finally(() => setBusy(null));
  };

  if (!data) return (
    <>
      <Loading error={error} />
    </>
  );
  const knownNames = new Set(data.known.map((k) => k.ssid));
  const wifiDev = data.devices.find((d) => d.device === data.wifi_device);

  // connect; if the network wants a (new) password, the error starts with "needs-password:" and the
  // password box opens with the reason instead of a failure toast
  const connect = (n: WifiNetwork, pw?: string) =>
    run(n.ssid, "Connect", async () => {
      try {
        await call("wifi_connect", { ssid: n.ssid, password: pw ?? null });
      } catch (e) {
        const msg = String(e);
        if (!msg.startsWith("needs-password:")) throw e;
        setPassword("");
        setAskWhy(pw ? msg.slice("needs-password:".length).trim() : null);
        setAskFor(n);
      }
    });
  const join = (n: WifiNetwork) => {
    if (n.secured && !knownNames.has(n.ssid)) {
      setPassword("");
      setAskWhy(null);
      setAskFor(n);
    } else connect(n);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!askFor) return;
    const n = askFor;
    const pw = password;
    setAskFor(null);
    setPassword("");
    connect(n, pw);
  };

  return (
    <>

      <Section title="Connections" hint="Wired and wireless links and their addresses.">
        {data.devices.map((d) => (
          <SettingRow
            key={d.device}
            label={d.type === "ethernet" ? "Wired" : d.type === "wifi" ? "Wi-Fi adapter" : d.device}
            hint={d.state === "connected" ? [d.connection, d.ip, d.gateway && `gateway ${d.gateway}`, d.dns.length ? `DNS ${d.dns.join(", ")}` : ""].filter(Boolean).join(" · ") : d.state}
          >
            <StatusDot tone={d.state === "connected" ? "good" : "neutral"} label={d.state} />
          </SettingRow>
        ))}
        {data.devices.length === 0 && <Empty>No network devices found.</Empty>}
      </Section>

      <Section
        title="Wi-Fi"
        action={
          <Button icon="refresh-cw" disabled={!data.wifi_enabled} loading={busy === "scan"} onClick={() => run("scan", "Scan", async () => { await call("wifi_scan"); })}>
            Scan
          </Button>
        }
      >
        <SettingRow label="Wi-Fi" hint={wifiDev?.state === "connected" ? `Connected to ${wifiDev.connection}` : data.wifi_enabled ? "On, not connected" : "Off"}>
          <StatusDot tone={data.wifi_enabled ? "good" : "neutral"} label={data.wifi_enabled ? "on" : "off"} />
          <Switch label="Wi-Fi" tool="setWifiPower" checked={data.wifi_enabled} onChange={(on) => act("Wi-Fi", () => call("wifi_power", { on }))} />
        </SettingRow>
        {data.wifi_enabled &&
          (data.networks.length === 0 ? (
            <Empty>No networks in range. Try Scan.</Empty>
          ) : (
            data.networks.map((n) => (
              <SettingRow key={n.ssid} label={n.ssid} hint={`${n.signal}% signal${n.secured ? " · secured" : " · open"}${knownNames.has(n.ssid) ? " · saved" : ""}`}>
                {n.secured && <Icon name="lock" size="sm" className="text-muted-foreground" />}
                {n.active ? (
                  <span className="text-xs text-muted-foreground">Connected</span>
                ) : (
                  <Button loading={busy === n.ssid} onClick={() => join(n)}>
                    Connect
                  </Button>
                )}
              </SettingRow>
            ))
          ))}
      </Section>

      <Section title="Saved Wi-Fi networks">
        {data.known.length === 0 ? (
          <Empty>No saved networks.</Empty>
        ) : (
          data.known.map((k) => (
            <SettingRow key={k.name} label={k.name} hint={k.active ? "Connected" : "Saved"}>
              <Button
                variant="ghost"
                size="icon"
                icon="trash-2"
                aria-label={`Forget ${k.name}`}
                onClick={async () => {
                  if (await confirm({ title: `Forget ${k.name}?`, description: "Its password is removed.", confirmText: "Forget", danger: true }))
                    run(k.name, "Forget", () => call("wifi_forget", { name: k.name }));
                }}
              />
            </SettingRow>
          ))
        )}
      </Section>

      <Section title="VPN">
        {data.vpns.length === 0 ? (
          <Empty>No VPN connections are set up.</Empty>
        ) : (
          data.vpns.map((v) => (
            <SettingRow key={v.name} label={v.name} hint={v.active ? "Connected" : "Off"}>
              <Switch label={v.name} tool="setVpn" checked={v.active} onChange={(up) => act("VPN", () => call("connection_set", { name: v.name, up }))} />
            </SettingRow>
          ))
        )}
      </Section>

      <Dialog open={askFor != null} onOpenChange={(o) => !o && setAskFor(null)}>
        <DialogContent>
          <form onSubmit={submit} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Connect to {askFor?.ssid}</DialogTitle>
              <DialogDescription>{askWhy ?? "Enter the network password."}</DialogDescription>
            </DialogHeader>
            <Input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" aria-label="Wi-Fi password" />
            <DialogFooter>
              <Button type="button" onClick={() => setAskFor(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={password.length < 8}>
                Connect
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
