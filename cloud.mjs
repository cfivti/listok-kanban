const tableName = "listok_workspaces";
const sdkUrl = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2";
const sdkIntegrity = "sha384-7i/4BYWz4Mn+lJfg2HWfEPfZQ7tmFKF3CTSKlXBpxWjNlLjcg+T6smpHG4gLmU1u";
const taskStatuses = new Set(["todo", "doing", "done", "ideas"]);
const themes = new Set(["blue", "classic", "glass"]);
const viewFields = ["showIdeas", "showHeadings", "showTitles", "showDescriptions"];

export async function createCloudClient({ url, publishableKey }) {
  const origin = new URL(url);
  if (origin.protocol !== "https:" || origin.href !== origin.origin + "/" ||
      !/^sb_publishable_[\w-]+$/.test(publishableKey)) {
    throw new Error("Invalid Listok cloud configuration");
  }

  await new Promise((resolve, reject) => {
    const loader = document.createElement("script");
    loader.src = sdkUrl;
    loader.integrity = sdkIntegrity;
    loader.crossOrigin = "anonymous";
    loader.addEventListener("load", resolve, { once: true });
    loader.addEventListener("error", reject, { once: true });
    document.head.append(loader);
  });
  return globalThis.supabase.createClient(origin.origin, publishableKey, {
    auth: { flowType: "pkce", detectSessionInUrl: true, storageKey: "listok-auth-v1" },
  });
}

export async function enabledSocialProviders({ url, publishableKey }) {
  const response = await fetch(new URL("/auth/v1/settings", url), {
    headers: { apikey: publishableKey },
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Could not load sign-in settings");
  const { external } = await response.json();
  return ["google", "apple"].filter(provider => external?.[provider] === true);
}

function uniqueId(item, used) {
  if (typeof item?.id !== "string" || !item.id || used.has(item.id)) {
    throw new Error("Invalid workspace item ID");
  }
  used.add(item.id);
  return item.id;
}

function name(value) {
  if (typeof value !== "string" || !value.trim()) throw new Error("Invalid workspace title");
  return value;
}

export function normalizeDocument(value) {
  if (!Array.isArray(value?.boards) || !value.boards.length) throw new Error("Invalid workspace");
  const boardIds = new Set();
  const view = Object.fromEntries(viewFields.flatMap(key =>
    typeof value.view?.[key] === "boolean" ? [[key, value.view[key]]] : []
  ));
  if (themes.has(value.view?.theme)) {
    view.theme = value.view.theme;
  }
  return {
    boards: value.boards.map(board => {
      const id = uniqueId(board, boardIds);
      const title = name(board.title);
      if (!Array.isArray(board.tasks)) throw new Error("Invalid workspace task list");
      const taskIds = new Set();
      const tasks = board.tasks.map(task => {
        const id = uniqueId(task, taskIds);
        const title = name(task.title);
        if (!taskStatuses.has(task.status) || typeof task.description !== "string") {
          throw new Error("Invalid workspace task");
        }
        const card = { id, status: task.status, title, description: task.description };
        if (task.status === "done" && Number.isSafeInteger(task.completedAt) && task.completedAt > 0) {
          card.completedAt = task.completedAt;
        }
        return card;
      });
      return { id, title, tasks };
    }),
    ...(Object.keys(view).length ? { view } : {}),
  };
}

export function addLegacyBoards(current, legacy, deviceId) {
  const existing = new Set(current.boards.map(board => board.id));
  const additions = legacy
    .map(board => ({ ...board, id: `local:${deviceId}:${board.id}` }))
    .filter(board => !existing.has(board.id));
  return additions.length
    ? { ...current, boards: [...current.boards, ...additions] }
    : current;
}

export function supabaseRepository(client, ownerId) {
  return {
    async read() {
      const { data, error } = await client.from(tableName).select("document,revision")
        .eq("owner_id", ownerId).maybeSingle();
      if (error) throw error;
      return data && { document: normalizeDocument(data.document), revision: data.revision };
    },
    async write(document, baseRevision) {
      const revision = (baseRevision ?? 0) + 1;
      const query = client.from(tableName);
      const change = baseRevision === null
        ? query.insert({ owner_id: ownerId, document, revision })
        : query.update({ document, revision }).eq("owner_id", ownerId).eq("revision", baseRevision);
      const { data, error } = await change.select("revision").maybeSingle();
      if (baseRevision === null && error?.code === "23505") return null;
      if (error) throw error;
      return data?.revision ?? null;
    },
  };
}

export class WorkspaceSync {
  constructor(repository, initial, onStatus) {
    this.repository = repository;
    this.initial = normalizeDocument(initial);
    this.onStatus = onStatus;
    this.document = this.initial;
    this.revision = null;
    this.pending = null;
    this.running = null;
    this.generation = 0;
    this.status = "ready";
    this.closed = false;
  }

  setStatus(status) {
    this.status = status;
    if (!this.closed) this.onStatus(status);
  }

  async refresh(mayReplace = () => true) {
    if (this.closed || this.pending || this.running) return false;
    const generation = this.generation;
    const saved = await this.repository.read();
    if (this.closed || this.pending || this.running || this.generation !== generation || !mayReplace()) {
      return false;
    }
    if ((saved?.revision ?? null) === this.revision) return false;
    this.accept(saved);
    this.setStatus("ready");
    return true;
  }

  accept(saved) {
    this.revision = saved?.revision ?? null;
    this.document = saved ? normalizeDocument(saved.document) : this.initial;
  }

  enqueue(document) {
    this.document = normalizeDocument(document);
    this.pending = this.document;
    this.generation += 1;
    return this.flush();
  }

  flush() {
    if (this.closed || !this.pending || this.status === "conflict") return Promise.resolve();
    this.running ??= this.send().finally(() => { this.running = null; });
    return this.running;
  }

  async send() {
    this.setStatus("saving");
    while (this.pending && !this.closed) {
      const next = this.pending;
      try {
        const revision = await this.repository.write(next, this.revision);
        if (revision === null) {
          const remote = await this.repository.read();
          if (!remote || JSON.stringify(normalizeDocument(remote.document)) !== JSON.stringify(next)) {
            this.setStatus("conflict");
            return;
          }
          this.revision = remote.revision;
        } else {
          this.revision = revision;
        }
        if (this.pending === next) this.pending = null;
      } catch {
        this.setStatus("error");
        return;
      }
    }
    this.setStatus("ready");
  }

  async takeRemote() {
    const saved = await this.repository.read();
    if (this.closed) return;
    this.accept(saved);
    this.pending = null;
    this.generation += 1;
    this.setStatus("ready");
  }

  close() {
    this.closed = true;
  }
}
