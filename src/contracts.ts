export interface Draft { title: string; body: string }
export interface Prompt extends Draft { id: string; uses: number }
export type InsertResult = 'inserted' | 'copied' | 'uncertain' | 'clipboard-unavailable' | 'preview';
export interface HitRegion { x: number; y: number; width: number; height: number }

export interface IslandApi {
  setHitRegions?(regions: HitRegion[]): void;
  list(): Promise<Prompt[]>;
  save(draft: Draft, id?: string): Promise<Prompt>;
  remove(id: string): Promise<void>;
  importFile(): Promise<number | null>;
  exportFile(): Promise<boolean>;
  insert(id: string): Promise<InsertResult>;
  beginDrag(): Promise<boolean>;
  endDrag(): Promise<boolean>;
  peek(): Promise<void>;
  expand(): Promise<void>;
  dismiss(): Promise<void>;
  subscribe(update: (event: 'open' | 'peek' | 'closed' | 'data' | { notice: string } | { anchorX: number } | { visible: boolean }) => void): void;
}

export function normalizeUses(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

export const TITLE_LIMIT = 120;
export const BODY_LIMIT = 100_000;
export const FILE_LIMIT = 20 * 1024 * 1024;

export function normalizeDraft(draft: Draft): Draft {
  if (typeof draft?.body !== 'string' || !draft.body.trim() || draft.body.length > BODY_LIMIT) {
    throw new Error('Enter valid prompt text.');
  }
  const firstLine = draft.body.trim().split(/\r?\n/, 1)[0];
  const title = typeof draft.title === 'string' ? draft.title.trim() : '';
  return { title: title.slice(0, TITLE_LIMIT) || [...firstLine].slice(0, 36).join(''), body: draft.body };
}
