import { Button, SettingRow, StatusDot, Switch, confirm } from "@chris/ui";
import { useEffect, useState } from "react";
import { call, useAct, useData, type Bluetooth, type BtDevice } from "../api";
import { Empty, Loading, Section } from "../ui";

const rank = (d: BtDevice) => (d.connected ? 0 : d.paired ? 1 : 2);

export function BluetoothPage() {
  // poll fast while a scan runs (found devices pop in), slowly otherwise
  const [fast, setFast] = useState(false);
  const { data, error, reload } = useData<Bluetooth>("bt_get", fast ? 1500 : 5000);
  const act = useAct(reload);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => setFast(!!data?.scanning || busy === "scan"), [data?.scanning, busy]);
  const run = (key: string, what: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    return act(what, fn).finally(() => setBusy(null));
  };

  if (!data) return (
    <>
      <Loading error={error} />
    </>
  );
  // nameless, unpaired devices are mostly BLE beacons nobody wants to pair with: hidden
  const devices = data.devices
    .filter((d) => d.named || d.paired)
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));

  return (
    <>
      <Section
        title="Bluetooth"
        hint={data.alias ? `This computer appears as “${data.alias}”.` : undefined}
        action={
          <Button icon="scan-search" loading={busy === "scan" || data.scanning} disabled={!data.powered} onClick={() => run("scan", "Scan", () => call("bt_scan"))}>
            {data.scanning ? "Scanning…" : "Scan"}
          </Button>
        }
      >
        <SettingRow label="Bluetooth" hint={data.powered ? "On" : "Off"}>
          <StatusDot tone={data.powered ? "good" : "neutral"} label={data.powered ? "on" : "off"} />
          <Switch label="Bluetooth" tool="setBluetoothPower" checked={data.powered} onChange={(on) => act("Bluetooth", () => call("bt_power", { on }))} />
        </SettingRow>
      </Section>

      <Section title="Devices" hint="Connected first, then paired, then nearby.">
        {!data.powered ? (
          <Empty>Turn Bluetooth on to see devices.</Empty>
        ) : devices.length === 0 ? (
          <Empty>
            {data.scanning
              ? "Looking for devices… Put yours in pairing mode; it shows up here when found."
              : "No devices found. Put a device in pairing mode, then press Scan (it looks for 30 seconds)."}
          </Empty>
        ) : (
          devices.map((d) => (
            <SettingRow
              key={d.mac}
              label={d.name}
              hint={[d.connected ? "Connected" : d.paired ? "Paired" : "Not paired", d.battery != null ? `${d.battery}% battery` : null].filter(Boolean).join(" · ")}
            >
              <StatusDot tone={d.connected ? "good" : "neutral"} label={d.connected ? "connected" : "not connected"} />
              {d.paired ? (
                <Button
                  loading={busy === d.mac}
                  onClick={() => run(d.mac, d.connected ? "Disconnect" : "Connect", () => call(d.connected ? "bt_disconnect" : "bt_connect", { mac: d.mac }))}
                >
                  {d.connected ? "Disconnect" : "Connect"}
                </Button>
              ) : (
                <Button variant="primary" loading={busy === d.mac} onClick={() => run(d.mac, "Pairing", () => call("bt_pair", { mac: d.mac }))}>
                  Pair
                </Button>
              )}
              {d.paired && (
                <Button
                  variant="ghost"
                  size="icon"
                  icon="trash-2"
                  aria-label={`Forget ${d.name}`}
                  onClick={async () => {
                    if (await confirm({ title: `Forget ${d.name}?`, description: "It will have to be paired again.", confirmText: "Forget", danger: true }))
                      run(d.mac, "Forget", () => call("bt_forget", { mac: d.mac }));
                  }}
                />
              )}
            </SettingRow>
          ))
        )}
      </Section>

      <Section title="USB devices" hint="What is plugged in right now (hubs hidden).">
        {data.usb.length === 0 ? (
          <Empty>Nothing plugged in.</Empty>
        ) : (
          data.usb.map((u, i) => (
            <SettingRow key={i} label={u.name} hint={u.vendor || undefined}>
              <StatusDot tone="good" label="connected" />
            </SettingRow>
          ))
        )}
      </Section>
    </>
  );
}
