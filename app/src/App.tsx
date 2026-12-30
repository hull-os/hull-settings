import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { type DragRef, AppShell, DialogHost, NavHeader, NavItem, Page, RefProvider, ResizableSidebar, SidebarGroup, SidebarSearch, SidebarSection, ToastProvider, TooltipProvider, useNavHistory } from "@chris/ui";
import { openRef, resolveRef } from "./api";
import { AppearancePage } from "./pages/Appearance";
import { DevicesPage } from "./pages/Devices";
import { BluetoothPage } from "./pages/Bluetooth";
import { HomePage } from "./pages/Home";
import { InputsPage } from "./pages/Inputs";
import { DisplayPage } from "./pages/Display";
import { KeyboardPage } from "./pages/Keyboard";
import { RecordingPage } from "./pages/Recording";
import { ShortcutsPage } from "./pages/Shortcuts";
import { NetworkPage } from "./pages/Network";
import { SystemPage } from "./pages/System";
import { SoundPage } from "./pages/Sound";
import { UsagePage } from "./pages/Usage";
import { ThemePage } from "./pages/Theme";
import { WallpaperPage } from "./pages/Wallpaper";
import { PAGE_ALIASES, PAGES, SETTINGS_INDEX, SUBPAGES, type PageId } from "./pages";

export function App() {
  const nav = useNavHistory<PageId>("home");
  const page = nav.current;
  const setPage = nav.go;
  const [query, setQuery] = useState("");
  // `settings --page <id>` (the bar's Bluetooth / network icons): open on that page, or switch to it
  useEffect(() => {
    const open = (p: string | null) => {
      const id = p ? (PAGE_ALIASES[p] ?? p) : null;
      if (id && (PAGES.some((x) => x.id === id) || id in SUBPAGES)) setPage(id as PageId);
    };
    invoke<string | null>("start_page").then(open);
    const off = listen<string>("goto", (e) => open(e.payload));
    return () => void off.then((f) => f());
  }, []);

  const q = query.trim().toLowerCase();
  const hits = useMemo(
    () => (q ? SETTINGS_INDEX.filter((i) => `${i.label} ${i.words} ${PAGES.find((p) => p.id === (SUBPAGES[i.page]?.parent ?? i.page))?.title}`.toLowerCase().includes(q)) : []),
    [q],
  );
  const go = (p: PageId) => {
    setPage(p);
    setQuery("");
  };
  // a ref that lives in Settings opens its page here (a model: Usage; a build, version or commit: System); the rest in their app
  const openHere = (r: DragRef) => (r.kind === "model" ? setPage("usage") : ["build", "generation", "commit"].includes(r.kind) ? setPage("system") : openRef(r));
  const sub = SUBPAGES[page];
  const current = PAGES.find((p) => p.id === (sub?.parent ?? page))!; // a sub-page sits under its parent in the sidebar and the path
  const full = page === "system" || page === "usage";

  return (
    <ToastProvider>
      <TooltipProvider>
        <RefProvider resolve={resolveRef} onOpen={openHere}>
        <AppShell
          mobileTitle={current.title}
          sidebar={
            <ResizableSidebar storageKey="settings">
              <SidebarSearch value={query} onChange={setQuery} placeholder="Search settings" onSubmit={() => hits[0] && go(hits[0].page)} />
              <SidebarSection>
                {q ? (
                  hits.length === 0 ? (
                    <p className="px-2 py-2 text-sm text-muted-foreground">Nothing matches “{query}”.</p>
                  ) : (
                    hits.map((h) => {
                      const p = PAGES.find((x) => x.id === (SUBPAGES[h.page]?.parent ?? h.page))!;
                      return (
                        <NavItem key={h.label} icon={p.icon} onClick={() => go(h.page)}>
                          {h.label} <span className="text-muted-foreground">· {p.title}</span>
                        </NavItem>
                      );
                    })
                  )
                ) : (
                  PAGES.map((p) => {
                    const children = (Object.keys(SUBPAGES) as PageId[]).filter((id) => SUBPAGES[id]?.parent === p.id);
                    if (children.length === 0)
                      return (
                        <NavItem key={p.id} icon={p.icon} active={page === p.id} onClick={() => go(p.id)}>
                          {p.title}
                        </NavItem>
                      );
                    // a parent with sub-pages slides its children open while it (or one of them) is selected
                    return (
                      <SidebarGroup key={p.id} label={p.title} icon={p.icon} active={page === p.id} open={current.id === p.id} onClick={() => go(p.id)}>
                        {children.map((id) => (
                          <NavItem key={id} icon={SUBPAGES[id]!.icon} active={page === id} onClick={() => go(id)} className="pl-7">
                            {SUBPAGES[id]!.title}
                          </NavItem>
                        ))}
                      </SidebarGroup>
                    );
                  })
                )}
              </SidebarSection>
            </ResizableSidebar>
          }
        >
          <Page
            // System (one full-size graph) and Usage (a board of panels) fill the window: no scrolling page, no
            // padding, no column width
            scroll={full ? "fill" : "auto"}
            padding={full ? "none" : "md"}
            header={
              <NavHeader
                crumbs={[
                  { id: "home", label: "Settings", icon: "house", onSelect: () => go("home") },
                  ...(page === "home" ? [] : [sub ? { id: current.id, label: current.title, icon: current.icon, onSelect: () => go(current.id) } : { id: page, label: current.title, icon: current.icon }]),
                  ...(sub ? [{ id: page, label: sub.title, icon: sub.icon }] : []),
                ]}
                onBack={nav.back}
                onForward={nav.forward}
                canBack={nav.canBack}
                canForward={nav.canForward}
              />
            }
          >
            {/* data-help: the page's entry in the app map (help.ts; page ids are the help ids) */}
            <main data-help={page} className={full ? "flex min-h-0 flex-1 flex-col" : page === "wallpaper" ? "flex flex-col gap-4" : page === "theme" ? "mx-auto flex max-w-6xl flex-col gap-4" : "mx-auto flex max-w-3xl flex-col gap-4"}>
              {page === "home" && <HomePage go={setPage} />}
              {page === "appearance" && <AppearancePage go={setPage} />}
              {page === "devices" && <DevicesPage go={setPage} />}
              {page === "theme" && <ThemePage />}
              {page === "wallpaper" && <WallpaperPage />}
              {page === "bluetooth" && <BluetoothPage />}
              {page === "sound" && <SoundPage />}
              {page === "inputs" && <InputsPage />}
              {page === "display" && <DisplayPage />}
              {page === "keyboard" && <KeyboardPage />}
              {page === "recording" && <RecordingPage go={setPage} />}
              {page === "shortcuts" && <ShortcutsPage />}
              {page === "network" && <NetworkPage />}
              {page === "usage" && <UsagePage />}
              {page === "system" && <SystemPage />}
            </main>
          </Page>
        </AppShell>
        <DialogHost />
        </RefProvider>
      </TooltipProvider>
    </ToastProvider>
  );
}
