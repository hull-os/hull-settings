import { Badge, Button, Input, SettingRow } from "@chris/ui";
import { useState } from "react";
import { call, useData } from "../api";
import type { PageId } from "../pages";
import { ProviderUsage } from "./Usage";
import { Empty, Loading, Section } from "../ui";

type Provider = { id: string; name: string; set: boolean; key_page: string };
type Providers = { providers: Provider[] };
type Test = { status: string; ok: boolean };

/** One provider's key: its status, a field to save a new key, Test and Remove. A key is typed here, saved to the
 *  agent's key file (private, mode 600) and never shown again. Test makes one call to the provider's model list.
 *  (~/system docs/settings-app.md → Providers.) */
export function ProviderPage({ id }: { id: string }) {
  const { data, error, reload } = useData<Providers>("providers_get", 60000);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; tone: "good" | "bad" } | null>(null);

  if (!data) return <Loading error={error} />;
  const p = data.providers.find((x) => x.id === id);
  if (!p) return <Empty>No provider {id}.</Empty>;

  const run = async (what: string, fn: () => Promise<string>) => {
    setBusy(what);
    setNote(null);
    try {
      setNote({ text: await fn(), tone: "good" });
    } catch (e) {
      setNote({ text: `${what} failed: ${String(e)}`, tone: "bad" });
    } finally {
      setBusy(null);
      await reload();
    }
  };

  const save = () =>
    run("Save", async () => {
      await call("provider_set", { id: p.id, key: draft });
      setDraft("");
      return "Key saved.";
    });
  const remove = () =>
    run("Remove", async () => {
      await call("provider_set", { id: p.id, key: "" });
      return "Key removed.";
    });
  const test = () =>
    run("Test", async () => {
      const r = await call<Test>("provider_test", { id: p.id });
      return r.ok ? "The key works." : `The provider answered ${r.status}. Check the key.`;
    });

  return (
    <Section title={p.name}>
      <SettingRow label="Key" hint={`Create a key at ${p.key_page}`}>
        <Badge tone={p.set ? "good" : "neutral"}>{p.set ? "Key set" : "No key"}</Badge>
      </SettingRow>
      <SettingRow label={p.set ? "Replace the key" : "Add a key"}>
        <div className="flex w-full max-w-md items-center gap-2">
          <Input
            type="password"
            autoComplete="off"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`${p.name} API key`}
            aria-label={`${p.name} API key`}
          />
          <Button variant="primary" disabled={!draft.trim()} loading={busy === "Save"} onClick={save}>
            Save
          </Button>
        </div>
      </SettingRow>
      <SettingRow label="Check and remove">
        <div className="flex items-center gap-2">
          <Button disabled={!p.set} loading={busy === "Test"} onClick={test}>
            Test
          </Button>
          <Button disabled={!p.set} loading={busy === "Remove"} onClick={remove}>
            Remove
          </Button>
        </div>
      </SettingRow>
      {note && <p className={`px-3 pb-2 text-sm ${note.tone === "bad" ? "text-destructive" : "text-muted-foreground"}`}>{note.text}</p>}
    </Section>
  );
}

/** OpenCode: the coding harness in the terminal, and the providers it uses (Groq, Gemini): each one's key, then the
 *  free-model usage the local agent sends them. Under Providers → OpenCode. */
type OpenCodeStatus = {
  installed: boolean;
  connections: { target: string; name: string; credential: string; label: string }[];
};

/** OpenCode's own saved logins: log in (a terminal sign-in) and log out of each. */
function OpenCodeAccount() {
  const { data, error, reload } = useData<OpenCodeStatus>("opencode_status", 60000);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  if (!data)
    return (
      <Section title="OpenCode login">
        <SettingRow label="Status">
          <Badge tone="neutral">{error ? "Unknown" : "Checking…"}</Badge>
        </SettingRow>
      </Section>
    );
  const login = async () => {
    setNote(null);
    try {
      await call("opencode_login");
      setNote("Sign in in the terminal that opened. This list updates when you come back to Settings.");
    } catch (e) {
      setNote(`Could not open a terminal: ${String(e)}`);
    }
  };
  const logout = async (target: string, credential: string) => {
    setBusy(credential);
    setNote(null);
    try {
      await call("opencode_logout", { target, credential });
      setNote("Logged out.");
    } catch (e) {
      setNote(`Log out failed: ${String(e)}`);
    } finally {
      setBusy(null);
      await reload();
    }
  };
  return (
    <Section title="OpenCode login">
      <SettingRow label="OpenCode" hint={data.installed ? "Installed on this machine" : "Not installed on this machine"}>
        <Badge tone={data.installed ? "good" : "neutral"}>{data.installed ? "Installed" : "Not installed"}</Badge>
      </SettingRow>
      {data.installed && (
        <SettingRow label="Log in" hint="Opens OpenCode's sign-in in a terminal">
          <Button onClick={login}>Log in</Button>
        </SettingRow>
      )}
      {data.connections.map((c) => (
        <SettingRow key={c.credential} label={c.name} hint={c.label}>
          <Button loading={busy === c.credential} onClick={() => logout(c.target, c.credential)}>
            Log out
          </Button>
        </SettingRow>
      ))}
      {note && <p className="px-3 pb-2 text-sm text-muted-foreground">{note}</p>}
    </Section>
  );
}

/** A provider's graph, shown under its card once its key is set. */
function ProviderGraph({ id }: { id: string }) {
  const { data } = useData<Providers>("providers_get", 60000);
  return data?.providers.find((x) => x.id === id)?.set ? <ProviderUsage provider={id} /> : null;
}

/** OpenCode: its own login at the top, then a card for each provider it uses (Groq, Gemini). Each card holds the key
 *  (add, replace, test, remove), and its graph appears once the key is set. Under Providers → OpenCode. */
export function OpenCodePage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <OpenCodeAccount />
      {["groq", "gemini"].map((id) => (
        <div key={id} className="flex flex-col">
          <ProviderPage id={id} />
          <ProviderGraph id={id} />
        </div>
      ))}
    </div>
  );
}

/** OpenAI: no account is connected yet. Under Providers → OpenAI. */
export function OpenAIPage() {
  return (
    <Section title="OpenAI">
      <SettingRow label="Account" hint="Sign-in or an API key for OpenAI is not set up yet.">
        <Badge tone="neutral">Not connected</Badge>
      </SettingRow>
    </Section>
  );
}

/** Providers: the top menu. Each submenu is one provider or service. */
export function ProvidersOverview({ go }: { go: (page: PageId) => void }) {
  const items: { id: PageId; title: string; hint: string }[] = [
    { id: "claude", title: "Claude", hint: "Plan limits for each account" },
    { id: "openai", title: "OpenAI", hint: "Account status" },
    { id: "supabase", title: "Supabase", hint: "Database transfer against the free allowance" },
    { id: "opencode", title: "OpenCode", hint: "The terminal coding tool, its providers and their keys" },
  ];
  return (
    <Section title="Providers">
      {items.map((i) => (
        <SettingRow key={i.id} label={i.title} hint={i.hint}>
          <Button onClick={() => go(i.id)}>Open {i.title}</Button>
        </SettingRow>
      ))}
    </Section>
  );
}
