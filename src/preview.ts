import { FILE_LIMIT, normalizeDraft, normalizeUses, type IslandApi, type Prompt } from './contracts';

// Browser preview exercises the same interface using synthetic, browser-local data.
export function browserPreview(): IslandApi {
  const key = 'prompt-island-preview';
  let items = (JSON.parse(localStorage.getItem(key) ?? '[]') as Prompt[]).map(({ id, title, body, uses }) => ({ id, title, body, uses: normalizeUses(uses) }));
  let update: Parameters<IslandApi['subscribe']>[0] = () => undefined;
  const commit = (next: Prompt[]) => {
    localStorage.setItem(key, JSON.stringify(next));
    items = next;
  };
  return {
    list: async () => items.slice(),
    async save(draft, id) {
      const previous = items.find((item) => item.id === id);
      const prompt = { ...normalizeDraft(draft), id: id ?? crypto.randomUUID(), uses: previous?.uses ?? 0 };
      commit(previous ? items.map((item) => item.id === id ? prompt : item) : [prompt, ...items]);
      return prompt;
    },
    async remove(id) { commit(items.filter((item) => item.id !== id)); },
    async exportFile() {
      const prompts = items.map(({ title, body, uses }) => ({ title, body, uses }));
      const file = new Blob([JSON.stringify({ version: 1, prompts }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'prompt-island.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    },
    async importFile() {
      const file = await new Promise<File | null>((resolve) => {
        const picker = document.createElement('input');
        picker.type = 'file';
        picker.accept = '.json,application/json';
        picker.addEventListener('cancel', () => resolve(null), { once: true });
        picker.addEventListener('change', () => resolve(picker.files?.[0] ?? null), { once: true });
        picker.click();
      });
      if (!file) return null;
      if (file.size > FILE_LIMIT) throw new Error('The file is too large.');
      const data = JSON.parse(await file.text());
      if (data.version !== 1 || !Array.isArray(data.prompts)) throw new Error('Unsupported file format.');
      const imported: Prompt[] = [];
      const keys = new Set(items.map(({ title, body }) => JSON.stringify([title, body])));
      for (const raw of data.prompts) {
        const draft = normalizeDraft(raw);
        const key = JSON.stringify([draft.title, draft.body]);
        if (keys.has(key)) continue;
        keys.add(key);
        imported.push({ ...draft, id: crypto.randomUUID(), uses: normalizeUses(raw.uses) });
      }
      if (imported.length) commit([...imported, ...items]);
      return imported.length;
    },
    async insert(id) {
      const prompt = items.find((item) => item.id === id);
      if (!prompt) throw new Error('This prompt no longer exists.');
      try { await navigator.clipboard.writeText(prompt.body); }
      catch { return 'clipboard-unavailable'; }
      return 'preview';
    },
    async beginDrag() { return false; },
    async endDrag() { return false; },
    async peek() { update('peek'); },
    async expand() { update('open'); },
    async dismiss() { update('closed'); },
    subscribe(listener) { update = listener; },
  };
}
