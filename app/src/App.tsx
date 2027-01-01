import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { type DragRef, AppShell, DialogHost, NavHeader, NavItem, Page, RefProvider, ResizableSidebar, SidebarGroup, SidebarSearch, SidebarSection, ToastProvider, TooltipProvider, useNavHistory, connectControls } from "@chris/ui";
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
import { AccessPage } from "./pages/Access";
import { SoundPage } from "./pages/Sound";
import { ClaudeUsagePage, SupabaseUsagePage } from "./pages/Usage";
import { OpenAIPage, OpenCodePage, ProvidersOverview } from "./pages/Providers";
import { ClaudeLogo, OpenAILogo, OpenCodeLogo, SupabaseLogo } from "./logos";

/** The marks the Providers submenus show in the sidebar. */
const SERVICE_LOGOS: Partial<Record<PageId, typeof ClaudeLogo>> = {
  claude: ClaudeLogo,
  openai: OpenAILogo,
  supabase: SupabaseLogo,
  opencode: OpenCodeLogo,
};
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

  // agentd reads this window's live controls and presses declared ones (glasshost --controls: docs/glasshost.md)
  useEffect(() => connectControls(listen, invoke), []);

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
  const openHere = (r: DragRef) => (r.kind === "model" ? setPage("providers") : ["build", "generation", "commit"].includes(r.kind) ? setPage("system") : openRef(r));
  const sub = SUBPAGES[page];
  const current = PAGES.find((p) => p.id === (sub?.parent ?? page))!; // a sub-page sits under its parent in the sidebar and the path
  const full = page === "system" || page === "providers" || page === "claude" || page === "supabase" || page === "opencode";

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
                        {children.map((id) => {
                          // a service's own mark where there is one (Providers' submenus), else the Lucide icon
                          const Logo = SERVICE_LOGOS[id];
                          return (
                            <NavItem key={id} icon={Logo ? undefined : SUBPAGES[id]!.icon} active={page === id} onClick={() => go(id)} className="pl-7">
                              {Logo ? (
                                <span className="flex items-center gap-2">
                                  <Logo className="size-4" />
                                  {SUBPAGES[id]!.title}
                                </span>
                              ) : (
                                SUBPAGES[id]!.title
                              )}
                            </NavItem>
                          );
                        })}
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
              {page === "access" && <AccessPage />}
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
              {page === "providers" && <ProvidersOverview go={setPage} />}
              {page === "claude" && <ClaudeUsagePage />}
              {page === "openai" && <OpenAIPage />}
              {page === "supabase" && <SupabaseUsagePage />}
              {page === "opencode" && <OpenCodePage />}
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
