import { Card, CardContent, CardHeader, CardTitle, Icon, StatusDot } from "@chris/ui";
import type { ReactNode } from "react";
import { useData, type Summary } from "../api";
import { PAGES, SUBPAGES, type PageId } from "../pages";

function Tile({ id, go, children }: { id: PageId; go: (p: PageId) => void; children: ReactNode }) {
  // a sub-page (Sound, Mic & Camera, …) lives under Devices; its title and icon come from SUBPAGES
  const page = PAGES.find((p) => p.id === id) ?? SUBPAGES[id]!;
  return (
    <button type="button" onClick={() => go(id)} className="text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring">
      <Card className="h-full transition-colors hover:bg-accent active:bg-pressed active:transition-none">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Icon name={page.icon} /> {page.title}
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-1 text-muted-foreground">{children}</CardContent>
      </Card>
    </button>
  );
}

const Line = ({ tone, children }: { tone?: "good" | "neutral"; children: ReactNode }) => (
  <span className="flex items-center gap-2">
    {tone && <StatusDot tone={tone} />}
    {children}
  </span>
);

export function HomePage({ go }: { go: (p: PageId) => void }) {
  const { data: s } = useData<Summary>("summary", 6000);

  return (
    <>
        <div className="grid gap-3 sm:grid-cols-2">
          <Tile id="appearance" go={go}>
            <Line>Theme: {s?.theme ?? "…"}</Line>
            <Line>Font: {s?.font ?? "…"}</Line>
            <Line>{s?.dnd ? "Do not disturb is on" : "Notifications on"}</Line>
          </Tile>
          <Tile id="bluetooth" go={go}>
            {s?.bt ? (
              <>
                <Line tone={s.bt.powered ? "good" : "neutral"}>{s.bt.powered ? "On" : "Off"}</Line>
                <Line>{s.bt.connected} connected</Line>
              </>
            ) : (
              <Line>{s ? "No adapter" : "…"}</Line>
            )}
          </Tile>
          <Tile id="sound" go={go}>
            {s?.volume != null ? (
              <>
                <Line>{s.muted ? "Muted" : `Volume ${s.volume}%`}</Line>
                <Line>{s.output}</Line>
              </>
            ) : (
              <Line>{s ? "No output" : "…"}</Line>
            )}
          </Tile>
          <Tile id="inputs" go={go}>
            {s ? (
              <>
                <Line tone={s.capturing.length ? "good" : undefined}>{s.capturing.length ? `In use: ${s.capturing.join(", ")}` : "Not in use"}</Line>
                <Line>{s.mic ? `${s.mic.name}${s.mic.muted ? " · muted" : ""}` : "No microphone"}</Line>
                <Line>{s.cameras === 0 ? "No camera" : s.cameras === 1 ? "1 camera" : `${s.cameras} cameras`}</Line>
              </>
            ) : (
              <Line>…</Line>
            )}
          </Tile>
          <Tile id="keyboard" go={go}>
            {s ? (
              <>
                <Line>Layout: {s.keyboard.layout}</Line>
                <Line>Key repeat: {s.keyboard.repeat}/s</Line>
              </>
            ) : (
              <Line>…</Line>
            )}
          </Tile>
          <Tile id="network" go={go}>
            {s?.net ? (
              <>
                <Line tone={s.net.wired ? "good" : "neutral"}>{s.net.wired ? `Wired ${s.net.wired.ip}` : "No wired link"}</Line>
                <Line tone={s.net.wifi ? "good" : "neutral"}>{!s.net.wifi_enabled ? "Wi-Fi off" : s.net.wifi ? `Wi-Fi: ${s.net.wifi.ssid} ${s.net.wifi.signal}%` : "Wi-Fi not connected"}</Line>
              </>
            ) : (
              <Line>{s ? "Unavailable" : "…"}</Line>
            )}
          </Tile>
        </div>
    </>
  );
}
