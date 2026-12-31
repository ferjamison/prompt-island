const assert = require('node:assert/strict');
const { access, mkdir, mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { _electron: electron, chromium } = require('playwright-core');

const longBody = '阅读标记\n\n' + Array.from({ length: 65 }, (_, i) => '  测试正文 ' + i).join('\n');
const selectedText = '请检查付款失败时页面显示什么。';
const legacyTitle = '阅读标记旧条目';

async function openApp(profile) {
  const args = ['.', '--profile=' + profile];
  if (process.env.PROMPT_ISLAND_TEST_SCALE) args.push('--force-device-scale-factor=' + process.env.PROMPT_ISLAND_TEST_SCALE);
  const app = await electron.launch({ executablePath: require('electron'), args });
  // Library regression uses synthetic data and must not inspect an unrelated foreground draft.
  await app.evaluate((_, path) => {
    const load = process.getBuiltinModule('node:module').createRequire(path);
    const { WindowsInput } = load(path);
    const request = WindowsInput.prototype.request;
    WindowsInput.prototype.request = function(action, body) {
      if (action === 'capture') return Promise.resolve(null);
      return request.call(this, action, body);
    };
  }, require.resolve('../dist/desktop/windows.js'));
  const pid = await app.evaluate(() => process.pid);
  return { app, pid };
}

async function quitApp({ app, pid }) {
  const exited = () => {
    try { process.kill(pid, 0); return false; }
    catch (error) { if (error.code === 'ESRCH') return true; throw error; }
  };
  if (exited()) return;
  await app.evaluate(({ app }) => { setTimeout(() => app.quit(), 50); });
  try {
    await waitFor(exited, 1500, '测试进程尚未退出');
  } catch {
    if (!exited()) process.kill(pid);
    await waitFor(exited, 5000, '测试进程仍在运行');
  }
}

async function pointer(app, x, y) {
  await app.evaluate(({ screen }, point) => {
    const bounds = screen.getPrimaryDisplay().bounds;
    screen.getCursorScreenPoint = () => ({ x: bounds.x + Math.floor(bounds.width * point.x), y: bounds.y + point.y });
  }, { x, y });
}

async function waitFor(check, timeout, message) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(message);
}

async function checkCollapsed(app) {
  await waitFor(() => app.evaluate(({ BrowserWindow }) => Math.abs(BrowserWindow.getAllWindows()[0].getBounds().width - 200) <= 1),
    2000, '收起动画后窗口尺寸未恢复').catch(async error => { console.error(await app.evaluate(({ BrowserWindow }) => ({ bounds: BrowserWindow.getAllWindows()[0].getBounds(), focused: BrowserWindow.getAllWindows()[0].isFocused() }))); console.error(await (await app.firstWindow()).locator('.prompt-island').getAttribute('class')); throw error; });
  const state = await app.evaluate(({ BrowserWindow, screen }) => {
    const window = BrowserWindow.getAllWindows()[0];
    const display = screen.getPrimaryDisplay().bounds;
    const bounds = window.getBounds();
    return { display, bounds, visible: window.isVisible(), focused: window.isFocused(), above: window.isAlwaysOnTop() };
  });
  const { bounds, display } = state;
  assert.ok(state.visible && !state.focused && state.above
    && bounds.y === display.y && Math.abs(bounds.width - 200) <= 1 && Math.abs(bounds.height - 64) <= 1
    && Math.abs(bounds.x + bounds.width / 2 - display.x - display.width / 2) <= 1,
  '收起后应常驻在主屏顶部中央且不抢焦点 ' + JSON.stringify(state));
}

async function openIsland(app) {
  const page = await app.firstWindow();
  await page.getByRole('button', { name: 'Open Prompt Island', exact: true }).hover();
  await page.getByRole('button', { name: 'Open full prompt library', exact: true }).click();
  await page.getByRole('searchbox').waitFor();
  return page;
}

async function desktop() {
  const root = await mkdtemp(join(tmpdir(), 'prompt-island-check-'));
  const profile = join(root, 'first');
  const library = join(profile, 'prompts.json');
  const backupFile = join(root, 'backup.json');
  const oldBackup = join(root, 'old-backup.json');
  const oldBackupDraft = { title: '旧备份条目', body: '原始第一行\n\n  原始末行' };
  const legacyRecords = Array.from({ length: 11 }, (_, i) => ({
    id: 'old-' + i, title: '旧短文 ' + i, body: '阅读标记', lastUsed: i + 1,
  }));
  legacyRecords.push({ id: 'legacy', title: legacyTitle, body: longBody, lastUsed: 9999999 });
  let running;
  let browserServer;
  try {
    await mkdir(profile);
    const raw = JSON.stringify({ version: 1, prompts: legacyRecords });
    await writeFile(library, raw, 'utf8');
    await writeFile(oldBackup, JSON.stringify({ version: 1, prompts: [oldBackupDraft] }), 'utf8');
    running = await openApp(profile);
    let { app } = running;
    await pointer(app, .2, 250);
    const initialPage = await app.firstWindow();
    const initialPill = initialPage.getByRole('button', { name: 'Open Prompt Island' });
    await initialPill.waitFor();
    await initialPage.locator('.cat-head').waitFor();
    await initialPage.mouse.move(0, 75);
    await initialPage.waitForTimeout(400);
    await checkCollapsed(app);
    assert.equal((await initialPill.textContent()).trim(), '提示词库');
    assert.ok(await initialPill.evaluate((pill) => {
      const body = pill.getBoundingClientRect();
      const cat = pill.querySelector('.cat-head').getBoundingClientRect();
      return body.y === 0 && body.width === 160 && body.height === 28
        && cat.left >= body.left && cat.top >= body.top && cat.right <= body.right && cat.bottom <= body.bottom;
    }), '小猫应完整放在黑色轮廓内');

    browserServer = await chromium.launchServer({ channel: 'msedge', headless: !process.argv.includes('--shortcut'),
      args: ['--force-renderer-accessibility'] });
    const browser = await chromium.connect(browserServer.wsEndpoint());
    const testPage = await browser.newPage();
    const fixtureTitle = 'Prompt Island Shortcut Fixture ' + process.pid;
    await testPage.setContent('<!doctype html><title>' + fixtureTitle + '</title><label>测试草稿 <textarea autofocus></textarea></label>');
    const draft = testPage.getByRole('textbox', { name: '测试草稿' });
    await draft.fill('前文后文');
    await draft.evaluate((node) => node.setSelectionRange(2, 2));

    const page = await openIsland(app);
    const button = (name) => page.getByRole('button', { name, exact: true });
    const search = page.getByRole('searchbox');
    await page.emulateMedia({ colorScheme: 'light' });
    assert.equal(await page.locator('.prompt-island').evaluate((node) => getComputedStyle(node).colorScheme), 'dark');
    const titles = () => page.locator('.open-prompt strong').allTextContents();
    await button('View ' + legacyTitle).waitFor();
    assert.deepEqual(await titles(), legacyRecords.map(({ title }) => title));
    assert.equal(await button('Recently used').count(), 0);
    await search.fill('阅读标记');
    const list = page.locator('.items');
    await list.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
      node.addEventListener('click', () => { node.dataset.scrollBeforeReading = String(node.scrollTop); },
        { capture: true, once: true });
    });
    const oldEntry = button('View ' + legacyTitle);
    await button('Insert ' + legacyTitle).hover();
    await app.evaluate(async ({ clipboard }) => { globalThis.testClipboard = await clipboard.readText(); });
    await oldEntry.click();
    const reader = page.getByRole('region', { name: legacyTitle });
    await reader.waitFor();
    assert.ok(await app.evaluate(async ({ clipboard }) => await clipboard.readText() === globalThis.testClipboard),
      '打开只读详情时剪贴板内容发生变化');
    assert.equal(await reader.locator('.prompt-body').textContent(), longBody);
    await reader.evaluate((node) => { node.scrollTop = node.scrollHeight; });
    assert.ok(await reader.evaluate((node) => node.scrollTop > 0));
    assert.equal(await draft.inputValue(), '前文后文');
    assert.equal(await readFile(library, 'utf8'), raw);
    await page.getByRole('button', { name: /Back/ }).click();
    assert.equal(await search.inputValue(), '阅读标记');
    const previousScroll = Number(await list.getAttribute('data-scroll-before-reading'));
    assert.ok(previousScroll > 0);
    assert.equal(await list.evaluate((node) => node.scrollTop), previousScroll);

    await button('New').click();
    await page.getByLabel('Title', { exact: true }).fill('桌面新增');
    await page.getByLabel('Text', { exact: true }).fill('临时正文');
    await button('Save').click();
    await button('View 桌面新增').waitFor();
    assert.equal((await titles())[0], '桌面新增');
    await button('Insert ' + legacyTitle).hover();
    await page.getByLabel('Actions ' + legacyTitle).click();
    await button('Edit ' + legacyTitle).click();
    await page.getByLabel('Title', { exact: true }).fill('编辑后的旧条目');
    await button('Save').click();
    await button('View 编辑后的旧条目').waitFor();
    assert.equal((await titles()).at(-1), '编辑后的旧条目');
    await button('Insert 旧短文 0').hover();
    await page.getByLabel('Actions 旧短文 0').click();
    await button('Delete 旧短文 0').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await button('View 旧短文 0').waitFor({ state: 'detached' });

    await app.evaluate(({ dialog }, filePath) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
    }, oldBackup);
    await page.getByLabel('Library actions').click();
    await button('Import').click();
    await button('View 旧备份条目').waitFor();
    await button('Insert 旧备份条目').hover();
    await button('View 旧备份条目').click();
    assert.equal(await page.locator('.prompt-body').textContent(), oldBackupDraft.body);
    await page.keyboard.press('Escape');
    await page.getByLabel('Library actions').click();
    await button('Import').click();
    await page.getByRole('status').getByText('No new prompts to import.').waitFor();

    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, backupFile);
    await page.getByLabel('Library actions').click();
    await button('Export').click();
    await page.getByRole('status').getByText('Prompts exported.').waitFor();
    const exported = JSON.parse(await readFile(backupFile, 'utf8'));
    assert.deepEqual(exported.prompts[0], { ...oldBackupDraft, uses: 0 });
    assert.deepEqual(exported.prompts.at(-1), { title: '编辑后的旧条目', body: longBody, uses: 0 });
    const rows = JSON.parse(await readFile(library, 'utf8')).prompts;
    assert.ok(rows.every((row) => !('lastUsed' in row)));
    await quitApp(running);
    running = await openApp(profile);
    app = running.app;
    const reopened = await openIsland(app);
    await reopened.getByRole('button', { name: 'View 旧备份条目', exact: true }).waitFor();
    assert.deepEqual(await reopened.locator('.open-prompt strong').allTextContents(), exported.prompts.map(({ title }) => title));
    await reopened.keyboard.press('Escape');
    await reopened.getByRole('button', { name: 'Open Prompt Island' }).waitFor();
    await reopened.mouse.move(0, 150);
    await reopened.waitForTimeout(100);
    await checkCollapsed(app);
    console.log('Windows Electron：旧库只读兼容、全文及滚动、返回恢复、草稿和剪贴板、排序、重启及旧备份通过。');

    if (!process.argv.includes('--shortcut')) {
      await app.evaluate(({ screen }) => {
        const area = screen.getPrimaryDisplay().bounds;
        globalThis.dragPointer = { x: area.x + area.width / 2, y: area.y + 10 };
        globalThis.dragPointerReads = 0;
        screen.getCursorScreenPoint = () => {
          globalThis.dragPointerReads++;
          return { ...globalThis.dragPointer };
        };
      });
      const bounds = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
      const area = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().bounds);
      async function dragTo(deltaX) {
        await reopened.getByRole('button', { name: 'Open Prompt Island' }).hover();
        await reopened.getByRole('button', { name: 'Open full prompt library' }).waitFor();
        await reopened.waitForTimeout(400);
        const before = await bounds();
        const box = await reopened.getByRole('button', { name: 'Open Prompt Island' }).boundingBox();
        await app.evaluate((_, x) => {
          globalThis.dragPointer.x = x;
          globalThis.dragPointerReads = 0;
        }, before.x + 72);
        await reopened.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await reopened.waitForTimeout(80);
        await reopened.mouse.down();
        await reopened.waitForTimeout(200);
        assert.ok(await reopened.locator('.pill').evaluate(n => n.classList.contains('is-dragging')), '按下未开始拖动');
        await app.evaluate((_, delta) => { globalThis.dragPointer.x += delta; }, deltaX);
        const expected = Math.max(area.x, Math.min(area.x + area.width - 400, before.x + deltaX));
        await waitFor(async () => Math.abs((await bounds()).x - expected) <= 1, 3000, '小岛未沿顶边移动').catch(async error => { console.error({ expected, actual: await bounds(), peek: await reopened.locator('.prompt-island').getAttribute('class'), drag: await reopened.locator('.pill').getAttribute('class') }); throw error; });
        await reopened.mouse.up();
        await waitFor(() => access(join(profile, 'island-position.json')).then(() => true, () => false),
          3000, '未保存停放位置');
        assert.ok(await reopened.locator('.panel').isHidden(), '拖动结束误触展开');
        assert.equal((await bounds()).y, area.y);
      }
      await dragTo(-area.width);
      const atLeft = await openIsland(app);
      assert.equal((await bounds()).x, area.x, '左侧展开越界');
      await atLeft.keyboard.press('Escape');
      await atLeft.getByRole('button', { name: 'Open Prompt Island' }).waitFor();
      assert.equal((await bounds()).x, area.x);
      await dragTo(area.width * 2);
      const atRight = await openIsland(app);
      const expandedBounds = await bounds();
      assert.equal(expandedBounds.x + expandedBounds.width, area.x + area.width, '右侧展开越界');
      await atRight.keyboard.press('Escape');
      await atRight.getByRole('button', { name: 'Open Prompt Island' }).waitFor();
      const parkedX = (await bounds()).x;
      await quitApp(running);
      running = await openApp(profile);
      app = running.app;
      await (await app.firstWindow()).getByRole('button', { name: 'Open Prompt Island' }).waitFor();
      await waitFor(async () => (await bounds()).x === parkedX, 3000, '重启后位置未恢复');
      console.log('Windows Electron：拖动不展开、左右边界、原位展开收起及重启后位置恢复通过。');
    }

    if (process.argv.includes('--shortcut')) {
      assert.ok(await app.evaluate(({ globalShortcut }) => globalShortcut.isRegistered('Control+Shift+Alt+S')),
        'Windows 快捷键被其他进程占用');
      await testPage.bringToFront();
      await draft.fill(selectedText);
      await draft.evaluate((node) => node.select());
      console.log(fixtureTitle + ' 已选中测试草稿，请按 Ctrl+Alt+Shift+S。');
      await waitFor(async () => JSON.parse(await readFile(library, 'utf8')).prompts[0].body === selectedText,
        120_000, '实际全局快捷键未保存所选文字');
      const afterShortcut = await openIsland(app);
      await afterShortcut.getByRole('button', { name: 'Insert ' + selectedText, exact: true }).hover();
      await afterShortcut.getByRole('button', { name: 'View ' + selectedText, exact: true }).click();
      assert.equal(await afterShortcut.locator('.prompt-body').textContent(), selectedText);
      console.log('Windows 实际全局快捷键：选中文字成功保存并置顶，标题和全文正确。');
    }
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    if (running) await quitApp(running).catch(() => {});
    await browserServer?.kill();
    await rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }
}

desktop().catch((error) => { console.error(error); process.exitCode = 1; });
