const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { _electron: electron } = require('playwright-core');
const { Library } = require('../dist/desktop/store.js');

async function verify() {
  const root = await fs.mkdtemp(join(tmpdir(), 'prompt-island-quick-'));
  let app;
  try {
    const profile = join(root, 'profile');
    await fs.mkdir(profile);
    const file = join(profile, 'prompts.json');
    const rows = [
      { id: 'a', title: '新增零次', body: '测试 A' },
      { id: 'b', title: '三次', body: '测试 B', uses: 3 },
      { id: 'c', title: '九次甲', body: '测试 C', uses: 9 },
      { id: 'd', title: '九次乙', body: '测试 D', uses: 9 },
    ];
    const original = JSON.stringify({ version: 1, prompts: rows });
    await fs.writeFile(file, original);
    let library = new Library(file);
    assert.equal(library.get('a').uses, 0);
    assert.equal(await fs.readFile(file, 'utf8'), original, '读取旧库不能擅自重写文件');
    library.save({ title: '九次甲', body: '测试 C 修改' }, 'c');
    assert.equal(new Library(file).get('c').uses, 9, '编辑保留次数');
    library.recordUse('c');
    library = new Library(file);
    assert.equal(library.get('c').uses, 10);
    const backup = join(root, 'backup.json');
    library.exportFile(backup);
    const restored = new Library(join(root, 'restored.json'));
    assert.equal(restored.importFile(backup), 4);
    assert.equal(restored.list().find(p => p.title === '九次甲').uses, 10);
    assert.equal(restored.importFile(backup), 0);

    app = await electron.launch({ executablePath: require('electron'), args: ['.', '--profile=' + profile] });
    await app.evaluate((_, path) => {
      const load = process.getBuiltinModule('node:module').createRequire(path);
      const { WindowsInput } = load(path);
      globalThis.testOutcome = 'failed';
      globalThis.testCaptures = 0;
      WindowsInput.prototype.allowTargetActivation = () => true;
      WindowsInput.prototype.request = async function(action) {
        if (action === 'capture') { globalThis.testCaptures++; return 'captured'; }
        if (action === 'insert') return globalThis.testOutcome;
        return null;
      };
    }, require.resolve('../dist/desktop/windows.js'));
    const page = await app.firstWindow();
    await app.evaluate(async ({ clipboard }) => { globalThis.savedClipboard = await clipboard.readText(); });
    const head = page.getByRole('button', { name: 'Open Prompt Island', exact: true });
    async function openQuick() {
      await page.mouse.move(0, 150);
      await page.waitForFunction(() => !document.querySelector('.prompt-island').classList.contains('peek'));
      await head.hover();
      await page.locator('.quick-pick').first().waitFor();
      await page.waitForTimeout(400);
    }
    await openQuick();
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFocused()), false,
      '悬停常用区不应抢走聊天框焦点');
    assert.deepEqual(await page.locator('.quick-pick').allTextContents(), ['九次甲', '九次乙', '三次']);
    assert.equal(await page.locator('#app').count(), 1);
    assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
    assert.equal(await page.locator('.cat-face').getAttribute('d'), 'M24 11v1.4M32 11v1.4');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus());
    await page.locator('.quick-pick').first().click();
    await page.waitForFunction(() => document.querySelector('.pill-label').textContent.includes('手动粘贴'));
    assert.equal(await page.locator('.cat-face').getAttribute('d'), 'M24 11v1.4M32 11v1.4');
    assert.equal(new Library(file).get('c').uses, 10, '复制回退不计数');
    await page.keyboard.press('Escape');
    await openQuick();
    await app.evaluate(() => { globalThis.testOutcome = 'inserted'; });
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus());
    await page.locator('.quick-pick').first().click();
    await page.waitForFunction(() => document.querySelector('.cat-face').getAttribute('d') === 'M22 12q2-3 4 0M30 12q2-3 4 0');
    assert.equal(new Library(file).get('c').uses, 11, '成功只计一次并写入本机库');
    const captures = await app.evaluate(() => globalThis.testCaptures);
    await page.getByRole('button', { name: 'Open full prompt library' }).click();
    await page.getByRole('searchbox').waitFor();
    assert.equal(await app.evaluate(() => globalThis.testCaptures), captures, '全部面板复用原聊天框记录');
    assert.deepEqual(await page.locator('.open-prompt strong').allTextContents(), rows.map(p => p.title));
    assert.equal(await page.locator('.quick-prompts').isHidden(), true);
    await app.evaluate(async ({ clipboard }) => { await clipboard.writeText(globalThis.savedClipboard); });
    console.log('常用区：旧库兼容、次数持久化和备份、排序、复制不笑不计数、成功笑脸及计数、单岛完整面板和捕获复用通过。');
  } finally {
    if (app) {
      await app.evaluate(async ({ clipboard }) => {
        if (typeof globalThis.savedClipboard === 'string') await clipboard.writeText(globalThis.savedClipboard);
      }).catch(() => {});
      await app.close().catch(() => {});
    }
    await fs.rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
