import { BODY_LIMIT, TITLE_LIMIT, type Draft, type IslandApi, type Prompt } from './contracts';
import { browserPreview } from './preview';
import { cursorFx } from './cursor-fx';
import { syncHitRegions } from './hit-regions';
import { createOrangeCat } from './orange-cat';
import './style.css';

declare global { interface Window { island?: IslandApi } }

const desktop = Boolean(window.island);
document.body.classList.toggle('browser-preview', !desktop);
document.body.classList.add('prompt-island-host');
const api = window.island ?? browserPreview();
const root = document.querySelector<HTMLElement>('#app')!;
root.classList.add('prompt-island');

root.innerHTML = `
  <button class="pill" type="button" aria-label="Open Prompt Island" title="Drag to move. Click to open.">
    <svg class="cat-head" viewBox="0 0 40 26" width="30" height="20" aria-hidden="true"><g class="flip"><g fill="#ffab45"><path d="M10 18C3 19 1 12 5 8" fill="none" stroke="#ffab45" stroke-width="3.6" stroke-linecap="round"/><rect class="leg a" x="8" y="19" width="4" height="6.5" rx="2"/><rect class="leg b" x="12.5" y="19" width="4" height="6.5" rx="2"/><rect class="leg b" x="19" y="19" width="4" height="6.5" rx="2"/><rect class="leg a" x="23.5" y="19" width="4" height="6.5" rx="2"/><ellipse cx="16" cy="18" rx="9" ry="5.5"/><path d="M18.5 8Q18 0 20.5 .5Q23 1.5 25 3Q28 2.3 31 3Q33 1.5 35.5 .5Q38 0 37.5 8Q39 11 38.5 14Q36.5 21 28 21Q19.5 21 17.5 14Q17 11 18.5 8Z"/><path d="M20.3 5.5l.5-3.2L23.5 4ZM35.7 5.5l-.5-3.2L32.5 4Z" fill="#ff9db5"/><path d="M26 3.2l.8 2.8M28 3v3.4M30 3.2L29.2 6" stroke="#d9701a" stroke-width="1.2" stroke-linecap="round"/><ellipse cx="28" cy="16.3" rx="5" ry="3.4" fill="#fff8ee"/><path class="cat-face" fill="none" stroke="#2a1a14" stroke-linecap="round"/><path d="M27 14.8h2l-1 1.1Z" fill="#c4566e"/></g></g></svg>
    <span class="pill-label">提示词库</span>
  </button>
  <div class="quick-prompts" aria-label="常用提示词" hidden></div>
  <div class="quick-bar" aria-hidden="true"></div>
  <section class="panel" aria-label="Prompt library" hidden>
    <button class="island-head" type="button" aria-expanded="true" aria-label="Collapse Prompt Island"></button>
    <header class="top">
      <label class="search"><span class="lens" aria-hidden="true"></span><input type="search" placeholder="Search prompts…" aria-label="Search prompts" autocomplete="off" maxlength="120"></label>
      <button class="back" type="button" hidden>‹ Back</button>
      <button type="button" class="add" aria-label="New" title="New prompt"><span aria-hidden="true">＋</span></button>
      <button class="icon close" type="button" aria-label="Collapse" title="Collapse"><span aria-hidden="true">×</span></button>
    </header>
    <div class="library-view">
      <div class="items" aria-label="Prompts"></div>
      <p class="selection-preview" aria-live="polite"></p>
    </div>
    <section class="reader" aria-labelledby="prompt-title" tabindex="0" hidden>
      <h2 id="prompt-title"></h2>
      <div class="prompt-body"></div>
    </section>
    <form class="editor" novalidate hidden>
      <h2>New prompt</h2>
      <label>Title<input type="text" name="title" placeholder="Leave blank to use the first line" maxlength="${TITLE_LIMIT}" autocomplete="off"></label>
      <label class="body-field">Text<textarea name="body" required maxlength="${BODY_LIMIT}" placeholder="Type or paste your prompt"></textarea></label>
      <div class="editor-actions"><button type="button" class="cancel">Cancel</button><button class="primary" type="submit">Save</button></div>
    </form>
    <div class="confirmation" role="alertdialog" aria-label="Delete prompt" hidden>
      <p class="confirmation-text"></p>
      <button type="button" class="keep">Cancel</button><button type="button" class="danger">Delete</button>
    </div>
    <div class="notice" role="status" aria-live="polite" hidden></div>
    <footer><details class="file-actions"><summary aria-label="Library actions" title="Import / export">⋯</summary><div class="actions-menu"><button type="button" id="import">Import</button><button type="button" id="export">Export</button></div></details>
      <span class="insert-hint">Click a title to insert</span>
      <span class="local" title="${desktop ? 'Ctrl+Alt+Shift+S · Save selection' : 'Browser preview'}">${desktop ? '<kbd>Ctrl</kbd><kbd>Alt</kbd><kbd>Shift</kbd><kbd>S</kbd>' : 'Browser preview'}</span>
    </footer>
  </section>`;

const el = <T extends Element>(selector: string) => root.querySelector<T>(selector)!;
const pill = el<HTMLButtonElement>('.pill');
const panel = el<HTMLElement>('.panel');
const stopHitRegions = syncHitRegions(root, api);
window.addEventListener('pagehide', stopHitRegions, { once: true });
const library = el<HTMLElement>('.library-view');
const reader = el<HTMLElement>('.reader');
const back = el<HTMLButtonElement>('.back');
const footer = el<HTMLElement>('footer');
const search = el<HTMLInputElement>('input[type=search]');
const searchRow = el<HTMLLabelElement>('.search');
const addButton = el<HTMLButtonElement>('.add');
const items = el<HTMLElement>('.items');
const editor = el<HTMLFormElement>('.editor');
const titleField = el<HTMLInputElement>('input[name=title]');
const bodyField = el<HTMLTextAreaElement>('textarea');
const confirmation = el<HTMLElement>('.confirmation');
const notice = el<HTMLElement>('.notice');

let prompts: Prompt[] = [];
let reading: { id: string; scrollTop: number } | undefined;
let editing: string | undefined;
let deleting: Prompt | undefined;
let busy = false;
let updated = 0;
let noticeTimer: number | undefined;
let closing: Animation | undefined;
let pointerDrag: { id: number; started: Promise<boolean> } | undefined;
let removeCursorFx: (() => void) | undefined;
let selectedId: string | undefined;
const preview = el<HTMLElement>('.selection-preview');
const quick = el<HTMLElement>('.quick-prompts');
let quickMode = false;
let quickWanted = false;
let faceTimer: number | undefined;
let progress: Animation | undefined;
const faces = { sleep: 'M22 12q2 2 4 0M30 12q2 2 4 0', awake: 'M24 11v1.4M32 11v1.4', happy: 'M22 12q2-3 4 0M30 12q2-3 4 0' };
const catMotion = createOrangeCat(el<SVGSVGElement>('.cat-head'), (state) => setFace(state, '提示词库'));
window.addEventListener('pagehide', () => catMotion.dispose(), { once: true });
function setFace(state: keyof typeof faces, label: string) {
  el('.cat-face').setAttribute('d', faces[state]);
  el('.cat-face').setAttribute('stroke-width', state === 'awake' ? '3.4' : '1.3');
  el('.pill-label').textContent = label;
}
function renderQuick() {
  quick.replaceChildren();
  [...prompts].sort((a, b) => b.uses - a.uses).slice(0, 3).forEach((prompt) => {
    const button = addAction(prompt.title, 'quick-pick', () => void useQuick(prompt.id));
    button.dataset.promptId = prompt.id;
    button.title = prompt.title;
    quick.append(button);
  });
  const more = addAction('全部', 'quick-more', () => { quickWanted = false; void api.expand(); });
  more.setAttribute('aria-label', 'Open full prompt library');
  quick.append(more);
}
function requestQuick() {
  if (!panel.hidden || pointerDrag) return;
  quickWanted = true;
  if (!quickMode) void api.peek().catch(() => setFace('awake', '操作失败，请重试'));
}
function closeQuick() {
  quickWanted = false;
  if (quickMode && !busy && !pointerDrag) void api.dismiss();
}
function useQuick(id: string) {
  clearTimeout(faceTimer);
  return run(async () => {
    let result;
    try { result = await api.insert(id); }
    catch {
      setFace('awake', '操作失败，请重试');
      if (!quickWanted) window.setTimeout(closeQuick, 0);
      return;
    }
    if (result !== 'inserted') {
      setFace('awake', result === 'copied' || result === 'preview' ? '已复制，请手动粘贴' : result === 'uncertain' ? '请检查原聊天框' : '操作失败，请重试');
      if (!quickWanted) window.setTimeout(closeQuick, 0);
      return;
    }
    setFace('happy', '✓ 已完成');
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      progress?.cancel();
      progress = el('.quick-bar').animate([
        { width: '0px', opacity: 1 }, { width: 'calc(100% - 28px)', opacity: 1 },
      ], { duration: 800, easing: 'ease-out' });
    }
    faceTimer = window.setTimeout(() => {
      setFace('awake', '常用提示词');
      if (!quickWanted) closeQuick();
    }, 1600);
    // The desktop process records the count only after confirmed insertion.
    prompts = await api.list();
  }, 'Could not insert the prompt. Please try again.');
}


function selectPrompt(id: string, scroll = false) {
  selectedId = id;
  const prompt = prompts.find((entry) => entry.id === id);
  preview.textContent = prompt?.body ?? '';
  items.querySelectorAll<HTMLElement>('.item').forEach((row) => {
    const active = row.dataset.id === id;
    row.querySelector('.open-prompt')!.classList.toggle('on', active);
    if (active && scroll) {
      if (row.offsetTop < items.scrollTop) items.scrollTop = row.offsetTop;
      else if (row.offsetTop + row.offsetHeight > items.scrollTop + items.clientHeight)
        items.scrollTop = row.offsetTop + row.offsetHeight - items.clientHeight;
    }
  });
}

function showNotice(message: string) {
  clearTimeout(noticeTimer);
  notice.textContent = message;
  notice.hidden = !message;
  pill.title = message || 'Drag to move. Click to open.';
  pill.classList.toggle('pill-feedback', Boolean(message));
  if (message) noticeTimer = window.setTimeout(() => showNotice(''), 5000);
}

function addAction(label: string, classname: string, action: () => void) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = classname;
  button.textContent = label;
  button.addEventListener('click', action);
  return button;
}

function renderList() {
  const query = search.value.trim().toLocaleLowerCase();
  const visible = query ? prompts.filter(({ title, body }) => [title, body].some((value) => value.toLocaleLowerCase().includes(query))) : prompts;
  items.replaceChildren();
  preview.textContent = '';

  if (visible.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    const heading = document.createElement('p');
    heading.className = 'empty-title';
    heading.textContent = query ? 'No prompts found' : 'No prompts yet';
    const text = document.createElement('p');
    text.textContent = query ? 'Try a different search.' : 'Click New to save your first prompt.';
    const glyph = document.createElement('span');
    glyph.className = 'empty-glyph mark';
    glyph.setAttribute('aria-hidden', 'true');
    empty.append(glyph, heading, text);
    items.append(empty);
    return;
  }

  for (const prompt of visible) {
    const row = document.createElement('article');
    row.className = 'item';
    row.dataset.id = prompt.id;
    let feedbackTimer: number | undefined;
    const feedback = document.createElement('span');
    feedback.className = 'copy-feedback';
    feedback.setAttribute('role', 'status');
    feedback.textContent = '✓ Copied';
    feedback.hidden = true;
    const showCopied = () => {
      clearTimeout(feedbackTimer);
      feedback.hidden = false;
      row.classList.add('is-copied');
      feedbackTimer = window.setTimeout(() => {
        feedback.hidden = true;
        row.classList.remove('is-copied');
      }, 1500);
    };
    row.addEventListener('mousemove', () => { if (selectedId !== prompt.id) selectPrompt(prompt.id, true); });
    row.addEventListener('focusin', () => selectPrompt(prompt.id));
    row.addEventListener('click', (event) => {
      if (event.target instanceof Element && !event.target.closest('button, details'))
        void insertPrompt(prompt.id, showCopied);
    });
    const open = addAction('', 'open-prompt', () => void insertPrompt(prompt.id, showCopied));
    open.setAttribute('aria-label', `Insert ${prompt.title}`);
    open.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && event.repeat) event.preventDefault();
    });
    const title = document.createElement('strong');
    title.textContent = prompt.title;
    open.append(title);
    const actions = document.createElement('div');
    actions.className = 'item-actions';
    const view = addAction('Read', 'secondary read-prompt', () => openReader(prompt));
    view.setAttribute('aria-label', `View ${prompt.title}`);
    view.dataset.promptId = prompt.id;
    const edit = addAction('Edit', 'secondary', () => openEditor(prompt));
    const remove = addAction('Delete', 'secondary', () => confirmRemove(prompt));
    edit.setAttribute('aria-label', `Edit ${prompt.title}`);
    remove.setAttribute('aria-label', `Delete ${prompt.title}`);
    const menu = document.createElement('details');
    menu.className = 'item-menu';
    const summary = document.createElement('summary');
    summary.textContent = '⋯';
    summary.setAttribute('aria-label', `Actions ${prompt.title}`);
    const commands = document.createElement('div');
    commands.className = 'actions-menu';
    commands.append(edit, remove);
    menu.append(summary, commands);
    actions.append(view, menu);
    row.append(open, actions, feedback);
    items.append(row);
  }
  selectPrompt(visible.some((prompt) => prompt.id === selectedId) ? selectedId! : visible[0].id);
}

function insertPrompt(id: string, onCopied: () => void) {
  closeMenus();
  setConfirmation();
  return run(async () => {
    const result = await api.insert(id);
    if (result === 'inserted' || result === 'copied' || result === 'uncertain' || result === 'preview') onCopied();
    if (result === 'inserted') {
      await new Promise((resolve) => window.setTimeout(resolve, 1500));
      await api.dismiss();
    }
    if (result === 'copied') showNotice('Could not insert at the original cursor. Prompt copied for manual paste.');
    if (result === 'uncertain') showNotice('Check the original chat before pasting to avoid duplicates.');
    if (result === 'clipboard-unavailable') showNotice('Clipboard unavailable. Please try again.');
    if (result === 'preview') showNotice('Use the Windows app to insert into a chat.');
  }, 'Could not insert the prompt. Please try again.');
}

async function refresh() {
  const current = ++updated;
  const data = await api.list();
  if (current !== updated) return;
  prompts = data;
  renderList();
  if (quickMode && !busy) renderQuick();
}

function setReading(isReading: boolean) {
  reader.hidden = !isReading;
  back.hidden = !isReading;
  library.hidden = isReading;
  searchRow.hidden = isReading;
  addButton.hidden = isReading;
  footer.hidden = isReading;
}

function openReader(prompt: Prompt) {
  if (busy) return;
  closeMenus();
  setConfirmation();
  reading = { id: prompt.id, scrollTop: items.scrollTop };
  el('#prompt-title').textContent = prompt.title;
  el('.prompt-body').textContent = prompt.body;
  setReading(true);
  reader.scrollTop = 0;
  reader.focus({ preventScroll: true });
}

function closeReader(focus = true) {
  const previous = reading;
  reading = undefined;
  setReading(false);
  if (!previous || !focus) return;
  items.scrollTop = previous.scrollTop;
  const trigger = items.querySelector<HTMLButtonElement>(`[data-prompt-id="${CSS.escape(previous.id)}"]`);
  (trigger ?? search).focus({ preventScroll: true });
}

function openEditor(prompt?: Prompt) {
  if (busy) return;
  closeMenus();
  editing = prompt?.id;
  setConfirmation();
  editor.querySelector('h2')!.textContent = prompt ? 'Edit prompt' : 'New prompt';
  titleField.value = prompt?.title ?? '';
  bodyField.value = prompt?.body ?? '';
  library.hidden = true;
  searchRow.hidden = true;
  addButton.hidden = true;
  editor.hidden = false;
  bodyField.focus();
}

function closeEditor(focus = true) {
  editing = undefined;
  editor.hidden = true;
  library.hidden = false;
  searchRow.hidden = false;
  addButton.hidden = false;
  if (focus) search.focus();
}

function setConfirmation(value?: Prompt) {
  deleting = value;
  confirmation.hidden = !value;
  if (value) {
    el<HTMLElement>('.confirmation-text').textContent = `Delete “${value.title}”?`;
    el<HTMLButtonElement>('.keep').focus();
  }
}

function confirmRemove(prompt: Prompt) {
  closeMenus();
  if (!busy) setConfirmation(prompt);
}

function closeMenus() {
  root.querySelectorAll<HTMLDetailsElement>('details[open]').forEach((menu) => { menu.open = false; });
}

root.addEventListener('toggle', (event) => {
  const details = event.target;
  if (!(details instanceof HTMLDetailsElement) || !details.open) return;
  root.querySelectorAll<HTMLDetailsElement>('details[open]').forEach((menu) => {
    if (menu !== details) menu.open = false;
  });
  const menu = details.querySelector<HTMLElement>('.actions-menu')!;
  const trigger = details.querySelector('summary')!.getBoundingClientRect();
  const bounds = root.getBoundingClientRect();
  menu.style.left = `${Math.max(12, Math.min(root.clientWidth - menu.offsetWidth - 12, trigger.right - bounds.left - menu.offsetWidth))}px`;
  menu.style.top = `${Math.max(8, Math.min(root.clientHeight - menu.offsetHeight - 12, trigger.bottom - bounds.top + 5))}px`;
}, true);
root.addEventListener('click', (event) => {
  if (event.target instanceof Element && !event.target.closest('details')) closeMenus();
});

async function run(work: () => Promise<void>, message: string) {
  if (busy) return;
  busy = true;
  panel.setAttribute('aria-busy', 'true');
  try { await work(); } catch { showNotice(message); }
  finally { busy = false; panel.removeAttribute('aria-busy'); }
}

async function dismissPanel() {
  if (busy || closing || panel.hidden) return;
  root.classList.remove('open');
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const motion = panel.animate([{ opacity: 1 }, { opacity: 1 }], { duration: 450 });
    closing = motion;
    panel.inert = true;
    try { await motion.finished; } catch { return; }
    if (closing !== motion) return;
  }
  try { await api.dismiss(); } finally {
    closing?.cancel();
    closing = undefined;
    panel.inert = false;
  }
}

api.subscribe((event) => {
  if (typeof event === 'object') {
    if ('anchorX' in event) root.style.setProperty('--island-origin', `${event.anchorX}px`);
    else if ('visible' in event) catMotion.setVisible(event.visible);
    else showNotice(event.notice);
    return;
  }
  if (event === 'peek') {
    catMotion.setActive(false);
    if (!quickWanted) { void api.dismiss(); return; }
    quickMode = true;
    pill.hidden = false;
    panel.hidden = true;
    root.classList.add('peek');
    pill.setAttribute('aria-expanded', 'true');
    quick.hidden = false;
    setFace('awake', '常用提示词');
    renderQuick();
    void refresh().catch(() => setFace('awake', '加载失败，请重试'));
  }
  if (event === 'open') {
    catMotion.setActive(false);
    quickMode = false;
    quickWanted = false;
    clearTimeout(faceTimer);
    progress?.cancel();
    root.classList.remove('peek');
    quick.hidden = true;
    pill.hidden = true;
    panel.hidden = false;
    removeCursorFx?.();
    removeCursorFx = cursorFx(root);
    void root.offsetWidth;
    root.classList.add('open');
    closeReader(false);
    closeEditor(false);
    setConfirmation();
    search.value = '';
    renderList();
    items.scrollTop = 0;
    void refresh().catch(() => showNotice('Could not load prompts.'));
    search.focus();
  }
  if (event === 'closed') {
    quickMode = false;
    quickWanted = false;
    clearTimeout(faceTimer);
    progress?.cancel();
    root.classList.remove('peek');
    quick.hidden = true;
    pill.setAttribute('aria-expanded', 'false');
    setFace('sleep', '提示词库');
    catMotion.setActive(true);
    removeCursorFx?.();
    removeCursorFx = undefined;
    closeMenus();
    closing?.cancel();
    closing = undefined;
    panel.inert = false;
    panel.hidden = true;
    root.classList.remove('open');
    pill.hidden = false;
    showNotice('');
  }
  if (event === 'data') void refresh().catch(() => showNotice('Could not load prompts.'));
});

root.addEventListener('pointerenter', requestQuick);
root.addEventListener('pointerleave', closeQuick);
root.addEventListener('focusin', requestQuick);
root.addEventListener('focusout', (event) => {
  if (!(event.relatedTarget instanceof Node) || !root.contains(event.relatedTarget)) closeQuick();
});
root.addEventListener('keydown', (event) => {
  if (quickMode && event.key === 'Escape' && !busy && !event.isComposing) {
    event.preventDefault();
    event.stopPropagation();
    (document.activeElement as HTMLElement)?.blur();
    closeQuick();
  }
});

pill.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || !event.isPrimary || pointerDrag) return;
  event.preventDefault();
  pill.setPointerCapture(event.pointerId);
  pointerDrag = { id: event.pointerId, started: api.beginDrag() };
  pill.classList.add('is-dragging');
});

function finishDrag(event: PointerEvent, cancelled: boolean) {
  if (!pointerDrag || event.pointerId !== pointerDrag.id) return;
  const current = pointerDrag;
  pointerDrag = undefined;
  pill.classList.remove('is-dragging');
  if (pill.hasPointerCapture(current.id)) pill.releasePointerCapture(current.id);
  void (async () => {
    const started = await current.started;
    const moved = started ? await api.endDrag() : false;
    if (!cancelled && !moved) { quickWanted = true; await api.peek(); }
    if (moved && !root.matches(':hover')) closeQuick();
  })().catch(() => showNotice('Could not move the island. Please try again.'));
}

pill.addEventListener('pointerup', (event) => finishDrag(event, false));
pill.addEventListener('pointercancel', (event) => finishDrag(event, true));
pill.addEventListener('lostpointercapture', (event) => finishDrag(event, true));
pill.addEventListener('click', (event) => { if (event.detail === 0) requestQuick(); });
el('.close').addEventListener('click', () => void dismissPanel());
el('.island-head').addEventListener('click', () => void dismissPanel());
items.addEventListener('keydown', (event) => {
  if (event.isComposing || event.keyCode === 229 || !['ArrowDown', 'ArrowUp'].includes(event.key)) return;
  if (!(event.target instanceof Element) || !event.target.closest('.open-prompt')) return;
  const buttons = [...items.querySelectorAll<HTMLButtonElement>('.open-prompt')];
  if (!buttons.length) return;
  event.preventDefault();
  const current = buttons.indexOf(event.target.closest<HTMLButtonElement>('.open-prompt')!);
  const next = (current + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
  selectPrompt(buttons[next].closest<HTMLElement>('.item')!.dataset.id!, true);
  buttons[next].focus({ preventScroll: true });
});
search.addEventListener('input', () => { renderList(); items.scrollTop = 0; });
back.addEventListener('click', () => closeReader());
addButton.addEventListener('click', () => openEditor());
el('.cancel').addEventListener('click', () => closeEditor());
el('.keep').addEventListener('click', () => { setConfirmation(); search.focus(); });
el('.danger').addEventListener('click', () => {
  const id = deleting?.id;
  if (!id) return;
  void run(async () => {
    await api.remove(id);
    setConfirmation();
    await refresh();
    showNotice('Prompt deleted.');
    search.focus();
  }, 'Could not delete the prompt. Please try again.');
});
editor.addEventListener('submit', (event) => {
  event.preventDefault();
  const draft: Draft = { title: titleField.value, body: bodyField.value };
  if (!draft.body.trim()) return showNotice('Enter some prompt text.');
  void run(async () => {
    const isNew = editing === undefined;
    await api.save(draft, editing);
    closeEditor();
    if (isNew) { search.value = ''; items.scrollTop = 0; }
    await refresh();
    showNotice('Prompt saved.');
  }, 'Could not save. Check available disk space and try again.');
});
el('#import').addEventListener('click', () => void run(async () => {
  closeMenus();
  const count = await api.importFile();
  if (count === null) return;
  search.value = '';
  items.scrollTop = 0;
  await refresh();
  showNotice(count ? `Imported ${count} prompt${count === 1 ? '' : 's'}.` : 'No new prompts to import.');
}, 'Could not import. Check the backup file format.'));
el('#export').addEventListener('click', () => void run(async () => {
  closeMenus();
  if (await api.exportFile()) showNotice('Prompts exported.');
}, 'Could not export. Check the save location.'));
document.addEventListener('keydown', (event) => {
  if (event.isComposing || event.keyCode === 229) return;
  if (event.key !== 'Escape' || panel.hidden || busy) return;
  event.preventDefault();
  const menu = root.querySelector<HTMLDetailsElement>('details[open]');
  if (menu) {
    menu.open = false;
    menu.querySelector('summary')!.focus();
    return;
  }
  if (deleting) { setConfirmation(); search.focus(); }
  else if (reading) closeReader();
  else if (!editor.hidden) closeEditor();
  else void dismissPanel();
});

void refresh().catch(() => showNotice('Could not load prompts.'));
if (!desktop) void api.expand();
