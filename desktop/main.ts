import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, screen, Tray } from 'electron';
import { isAbsolute, join, resolve } from 'node:path';
import { mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import type { Draft, HitRegion, InsertResult, IslandApi } from '../src/contracts';
import { Library } from './store';
import { WindowsInput } from './windows';

const shortcut = 'Control+Shift+Alt+S';
const title = 'Prompt Island';
// Transparent margins contain the outer arcs and the quick-view transition.
const collapsedSize = { width: 200, height: 64 };
const quickSize = { width: 400, height: 100 };
const panelSize = { width: 624, height: 512 };
const windows = new WindowsInput();
type Update = Parameters<Parameters<IslandApi['subscribe']>[0]>[0];

app.setName(title);
app.setAppUserModelId('PromptIsland.Windows');
const profile = !app.isPackaged && process.argv.find((arg) => arg.startsWith('--profile='))?.slice(10);
app.setPath('userData', profile && isAbsolute(profile) ? profile : join(app.getPath('appData'), '提示词岛'));

let panel: BrowserWindow;
let tray: Tray;
let library: Library;
let expanded = false;
let quickOpen = false;
let opening = false;
let inserting = false;
let captured = false;
let shortcutOk = false;
let dialogOpen = false;
let savingSelection = false;
let horizontalPosition = 0.5;
let drag: { startX: number; startY: number; left: number; moved: boolean } | undefined;
let dragTimer: NodeJS.Timeout | undefined;
let collapseTimer: NodeJS.Timeout | undefined;
let mouseTimer: NodeJS.Timeout | undefined;
let hitRegions: HitRegion[] = [];
let ignoringMouse = false;

function updateMousePassThrough() {
  if (!panel || panel.isDestroyed()) return;
  const point = screen.getCursorScreenPoint();
  const bounds = panel.getContentBounds();
  const x = point.x - bounds.x, y = point.y - bounds.y;
  const inside = hitRegions.some((r) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height);
  const ignore = !drag && !inside;
  if (ignore !== ignoringMouse) {
    panel.setIgnoreMouseEvents(ignore, { forward: true });
    ignoringMouse = ignore;
  }
}

function watchMouseAndVisibility() {
  clearInterval(mouseTimer);
  const visible = panel.isVisible() && !panel.isMinimized();
  update({ visible });
  if (visible) {
    if (!panel.isAlwaysOnTop()) panel.setAlwaysOnTop(true);
    if (!panel.isAlwaysOnTop()) windows.keepOnTop(panel.getNativeWindowHandle());
    mouseTimer = setInterval(updateMousePassThrough, 16);
  }
}

function readPosition() {
  try {
    const path = join(app.getPath('userData'), 'island-position.json');
    if ((statSync(path, { throwIfNoEntry: false })?.size ?? 0) > 1024) return;
    const saved = JSON.parse(readFileSync(path, 'utf8'));
    if (saved.version === 1 && typeof saved.left === 'number' && Number.isFinite(saved.left))
      horizontalPosition = Math.max(0, Math.min(1, saved.left));
  } catch {
    // Older profiles have no saved position. An unreadable preference uses the center.
  }
}

function savePosition() {
  const directory = app.getPath('userData');
  const path = join(directory, 'island-position.json');
  const temporary = path + '.tmp';
  try {
    mkdirSync(directory, { recursive: true });
    writeFileSync(temporary, JSON.stringify({ version: 1, left: horizontalPosition }), 'utf8');
    renameSync(temporary, path);
  } catch {
    update({ notice: 'Position could not be saved. Please try again.' });
  } finally {
    try { rmSync(temporary, { force: true }); } catch { /* Preserve the original save error. */ }
  }
}

function update(event: Update) {
  if (panel && !panel.isDestroyed()) panel.webContents.send('island:update', event);
}

function positionIsland() {
  const area = screen.getPrimaryDisplay().bounds;
  const size = expanded ? (quickOpen ? quickSize : panelSize) : collapsedSize;
  const width = Math.min(area.width, size.width);
  const height = Math.min(area.height, size.height);
  const islandWidth = Math.min(area.width, collapsedSize.width);
  const center = area.x + horizontalPosition * (area.width - islandWidth) + islandWidth / 2;
  const x = Math.max(area.x, Math.min(area.x + area.width - width, Math.round(center - width / 2)));
  panel.setBounds({ x, y: area.y, width, height });
  update({ anchorX: center - x });
}

function moveDrag() {
  if (!drag || panel.isDestroyed()) return;
  const pointer = screen.getCursorScreenPoint();
  if (!drag.moved && Math.hypot(pointer.x - drag.startX, pointer.y - drag.startY) < 6) return;
  drag.moved = true;
  const area = screen.getPrimaryDisplay().bounds;
  const space = Math.max(0, area.width - Math.min(area.width, collapsedSize.width));
  const left = Math.max(0, Math.min(space, drag.left + pointer.x - drag.startX - area.x));
  horizontalPosition = space > 0 ? left / space : 0.5;
  positionIsland();
}

function beginDrag() {
  if ((expanded && !quickOpen) || opening || inserting || drag) return false;
  const pointer = screen.getCursorScreenPoint();
  clearTimeout(collapseTimer);
  if (!expanded) positionIsland();
  const area = screen.getPrimaryDisplay().bounds;
  const left = area.x + horizontalPosition * Math.max(0, area.width - collapsedSize.width);
  drag = { startX: pointer.x, startY: pointer.y, left, moved: false };
  updateMousePassThrough();
  dragTimer = setInterval(moveDrag, 16);
  return true;
}

function endDrag() {
  moveDrag();
  const moved = drag?.moved ?? false;
  clearInterval(dragTimer);
  dragTimer = undefined;
  drag = undefined;
  updateMousePassThrough();
  if (moved) savePosition();
  return moved;
}

function collapse() {
  clearTimeout(collapseTimer);
  const animateQuick = expanded && quickOpen;
  if (captured) void windows.request('clear').catch(() => {});
  captured = false;
  expanded = false;
  quickOpen = false;
  if (panel.isFocused()) panel.hide();
  panel.setFocusable(false);
  if (animateQuick) {
    const area = screen.getPrimaryDisplay().bounds;
    const width = Math.min(area.width, collapsedSize.width);
    const center = area.x + horizontalPosition * (area.width - width) + width / 2;
    update({ anchorX: center - panel.getBounds().x });
    // Retain the larger transparent surface until the reference's closing
    // transition finishes, then return to the small native window.
    collapseTimer = setTimeout(() => {
      if (!expanded && !opening && !drag && !panel.isDestroyed()) positionIsland();
    }, 350);
  } else positionIsland();
  panel.showInactive();
  watchMouseAndVisibility();
  update('closed');
}

async function expand(quick = false) {
  if ((expanded && (!quickOpen || quick)) || opening || inserting || drag) return;
  clearTimeout(collapseTimer);
  opening = true;
  try { if (!expanded) captured = await windows.request('capture') === 'captured'; }
  catch { captured = false; }
  finally { opening = false; }
  if (panel.isDestroyed()) return;
  expanded = true;
  quickOpen = quick;
  positionIsland();
  panel.setFocusable(true);
  if (quick) panel.showInactive();
  else { panel.show(); panel.focus(); }
  update(quick ? 'peek' : 'open');
  if (!shortcutOk) update({ notice: 'Shortcut already in use. Click New to add a prompt.' });
}

async function insertPrompt(id: string): Promise<InsertResult> {
  if (!expanded || inserting || dialogOpen) throw new Error('Open the prompt library first.');
  const { body } = library.get(id);
  inserting = true;
  try {
    try { await clipboard.writeText(body); }
    catch { return 'clipboard-unavailable'; }
    if (!captured || !panel.isFocused()) return 'copied';

    captured = false;
    if (!windows.allowTargetActivation()) panel.hide();
    const result = await windows.request('insert', body).catch(() => undefined);
    if (result === 'inserted') {
      try { library.recordUse(id); }
      catch { update({ notice: 'Inserted, but the usage count could not be saved.' }); }
      // The original chat now has the new caret. Keep quick picks usable again
      // without ever treating the island itself as the insertion target.
      if (quickOpen && !panel.isFocused()) {
        try { captured = await windows.request('capture') === 'captured'; }
        catch { captured = false; }
      }
      if (quickOpen && !panel.isVisible()) panel.showInactive();
      return 'inserted';
    }
    if (!panel.isVisible()) panel.showInactive();
    return result === 'failed' ? 'copied' : 'uncertain';
  } finally { inserting = false; }
}

async function saveSelection() {
  if (savingSelection || (expanded && !quickOpen) || opening || inserting) return;
  savingSelection = true;
  try {
    const body = await windows.request('selection');
    if (typeof body !== 'string') return update({ notice: 'Select readable text first.' });
    library.save({ title: '', body });
    update('data');
    update({ notice: 'Selection saved.' });
  } catch {
    update({ notice: 'Could not save the selection. Open the island and click New.' });
  } finally { savingSelection = false; }
}

function registerHandlers(storagePath: string) {
  ipcMain.on('island:hit-regions', (event, regions: unknown) => {
    if (event.sender !== panel.webContents || event.senderFrame !== panel.webContents.mainFrame ||
        !Array.isArray(regions) || regions.length > 2048) return;
    const [width, height] = panel.getContentSize();
    if (!regions.every((r) => r && [r.x, r.y, r.width, r.height].every(Number.isInteger) &&
        r.x >= 0 && r.y >= 0 && r.width > 0 && r.height > 0 &&
        r.x + r.width <= width + 1 && r.y + r.height <= height + 1)) return;
    hitRegions = regions;
    updateMousePassThrough();
  });
  const handle = <Args extends unknown[]>(name: string, fn: (...args: Args) => unknown) => {
    ipcMain.handle(`island:${name}`, (event, ...args: unknown[]) => {
      if (event.sender !== panel.webContents || event.senderFrame !== panel.webContents.mainFrame) throw new Error('Invalid request.');
      return fn(...args as Args);
    });
  };
  handle('list', () => library.list());
  handle('save', (draft: Draft, id?: string) => library.save(draft, id));
  handle('remove', (id: string) => library.remove(id));
  handle('insert', insertPrompt);
  handle('drag-start', async () => {
    for (let attempt = 0; opening && attempt < 100; attempt++)
      await new Promise((resolve) => setTimeout(resolve, 20));
    return beginDrag();
  });
  handle('drag-end', endDrag);
  handle('expand', expand);
  handle('peek', () => expand(true));
  handle('dismiss', () => { if (expanded && !dialogOpen && !inserting && !drag) collapse(); });
  const options = { filters: [{ name: 'Prompt backup', extensions: ['json'] }] };
  handle('export', async () => {
    if (dialogOpen) return false;
    dialogOpen = true;
    try {
      const result = await dialog.showSaveDialog(panel, { ...options, title: 'Export prompts', buttonLabel: 'Save', defaultPath: 'prompt-island.json' });
      if (result.canceled || !result.filePath) return false;
      const path = resolve(result.filePath);
      if (path.toLowerCase() === storagePath.toLowerCase() ||
          (statSync(path, { throwIfNoEntry: false }) && statSync(storagePath, { throwIfNoEntry: false }) &&
           realpathSync(path).toLowerCase() === realpathSync(storagePath).toLowerCase())) {
        throw new Error('Choose a location outside the active prompt library.');
      }
      library.exportFile(path);
      return true;
    } finally { dialogOpen = false; }
  });
  handle('import', async () => {
    if (dialogOpen) return null;
    dialogOpen = true;
    try {
      const result = await dialog.showOpenDialog(panel, { ...options, title: 'Import prompts', buttonLabel: 'Open', properties: ['openFile'] });
      return result.canceled ? null : library.importFile(result.filePaths[0]);
    } finally { dialogOpen = false; }
  });
}

function trayIcon() {
  const pixels = Buffer.alloc(16 * 16 * 4);
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      const distance = Math.max(0, Math.abs(x - 7.5) - 3.5) ** 2 + Math.max(0, Math.abs(y - 7.5) - 3.5) ** 2;
      if (distance > 14) continue;
      const bar = x >= 4 && x <= (y <= 7 ? 11 : 8) && (y === 5 || y === 6 || y === 9 || y === 10);
      const index = (y * 16 + x) * 4;
      pixels.set(bar ? [255, 182, 201, 255] : [48, 35, 40, 255], index);
    }
  }
  return nativeImage.createFromBitmap(pixels, { width: 16, height: 16 });
}

async function start() {
  const path = join(app.getPath('userData'), 'prompts.json');
  library = new Library(path);
  readPosition();
  await windows.initialize().catch(() => {});
  panel = new BrowserWindow({
    ...collapsedSize, show: false, frame: false, transparent: true, backgroundColor: '#00000000',
    alwaysOnTop: true, focusable: false, skipTaskbar: true, resizable: false, hasShadow: false,
    title, icon: trayIcon(),
    webPreferences: { preload: join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  panel.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  panel.webContents.on('will-navigate', (event) => event.preventDefault());
  panel.on('show', watchMouseAndVisibility);
  panel.on('hide', watchMouseAndVisibility);
  panel.on('minimize', watchMouseAndVisibility);
  panel.on('restore', watchMouseAndVisibility);
  panel.on('blur', () => {
    if (!expanded || quickOpen || dialogOpen || inserting) return;
    setTimeout(() => {
      if (expanded && !quickOpen && !dialogOpen && !inserting && !panel.isDestroyed() && !panel.isFocused()) collapse();
    }, 100);
  });
  registerHandlers(path);
  await panel.loadFile(join(__dirname, '../ui/index.html'));
  watchMouseAndVisibility();
  tray = new Tray(trayIcon());
  tray.setToolTip(title);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Prompt Island', click: () => { void expand(); } },
    { label: 'Quit', click: () => app.quit() },
  ]));
  tray.on('click', () => { void expand(); });
  shortcutOk = globalShortcut.register(shortcut, () => { void saveSelection(); });
  screen.on('display-added', positionIsland);
  screen.on('display-removed', positionIsland);
  screen.on('display-metrics-changed', positionIsland);
  collapse();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (panel && !panel.isDestroyed()) void expand(); });
  app.whenReady().then(start).catch(() => {
    dialog.showErrorBox(title, 'Could not start. Check your local prompt library and app installation.');
    app.quit();
  });
  app.on('will-quit', () => {
    clearInterval(mouseTimer);
    clearTimeout(collapseTimer);
    endDrag();
    globalShortcut.unregisterAll();
    windows.dispose();
    tray?.destroy();
  });
}
