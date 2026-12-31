import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { normalizeDraft, normalizeUses, FILE_LIMIT, type Draft, type Prompt } from '../src/contracts';

function readDocument(path: string): unknown[] {
  if (statSync(path).size > FILE_LIMIT) throw new Error('The file is too large.');
  const doc = JSON.parse(readFileSync(path, 'utf8'));
  if (doc?.version !== 1 || !Array.isArray(doc.prompts)) throw new Error('Unsupported file format.');
  return doc.prompts;
}

function readDraft(raw: unknown): Draft {
  if (!raw || typeof raw !== 'object' || !('title' in raw) || !('body' in raw) ||
      typeof raw.title !== 'string' || typeof raw.body !== 'string') throw new Error('Invalid prompt format.');
  const validated = normalizeDraft({ title: raw.title, body: raw.body });
  if (validated.title !== raw.title) throw new Error('Invalid prompt title.');
  return validated;
}

function writeDocument(path: string, prompts: Draft[]) {
  const text = JSON.stringify({ version: 1, prompts }, null, 2);
  if (Buffer.byteLength(text, 'utf8') > FILE_LIMIT) throw new Error('The prompt library exceeds the size limit.');
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    const file = openSync(temp, 'wx', 0o600);
    try {
      writeFileSync(file, text, 'utf8');
      fsyncSync(file);
    } finally {
      closeSync(file);
    }
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

export class Library {
  private prompts: Prompt[];

  constructor(private path: string) {
    const identifiers = new Set<string>();
    this.prompts = existsSync(path) ? readDocument(path).map((raw) => {
      const draft = readDraft(raw);
      const { id, uses } = raw as Partial<Prompt>;
      if (typeof id !== 'string' || identifiers.has(id)) {
        throw new Error('Invalid local prompt library format.');
      }
      identifiers.add(id);
      return { ...draft, id, uses: normalizeUses(uses) };
    }) : [];
  }

  list() { return this.prompts.map((prompt) => ({ ...prompt })); }

  get(id: string) {
    const prompt = this.prompts.find((entry) => entry.id === id);
    if (!prompt) throw new Error('This prompt no longer exists.');
    return prompt;
  }

  private commit(prompts: Prompt[]) {
    writeDocument(this.path, prompts);
    this.prompts = prompts;
  }

  save(draft: Draft, id?: string) {
    const previous = id === undefined ? null : this.get(id);
    const next = { ...normalizeDraft(draft), id: previous?.id ?? randomUUID(), uses: previous?.uses ?? 0 };
    this.commit(previous ? this.prompts.map((prompt) => prompt.id === next.id ? next : prompt) : [next, ...this.prompts]);
    return next;
  }

  remove(id: string) {
    this.get(id);
    this.commit(this.prompts.filter((prompt) => prompt.id !== id));
  }

  recordUse(id: string) {
    const prompt = this.get(id);
    this.commit(this.prompts.map((entry) => entry.id === id
      ? { ...entry, uses: Math.min(Number.MAX_SAFE_INTEGER, prompt.uses + 1) } : entry));
  }

  exportFile(path: string) {
    writeDocument(path, this.prompts.map(({ title, body, uses }) => ({ title, body, uses })));
  }

  importFile(path: string) {
    const keys = new Set(this.prompts.map(({ title, body }) => JSON.stringify([title, body])));
    const imported: Prompt[] = [];
    for (const raw of readDocument(path)) {
      const draft = readDraft(raw);
      const key = JSON.stringify([draft.title, draft.body]);
      if (keys.has(key)) continue;
      keys.add(key);
      imported.push({ ...draft, id: randomUUID(), uses: normalizeUses((raw as Partial<Prompt>).uses) });
    }
    if (imported.length) this.commit([...imported, ...this.prompts]);
    return imported.length;
  }
}
