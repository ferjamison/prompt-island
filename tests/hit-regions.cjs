const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { _electron: electron } = require('playwright-core');

async function verify() {
  const profile = await mkdtemp(join(tmpdir(), 'prompt-island-hit-'));
  let app;
  try {
    app = await electron.launch({ executablePath: require('electron'), args: ['.', '--profile=' + profile] });
    const page = await app.firstWindow();
    await app.evaluate((_, path) => {
      const load = process.getBuiltinModule('node:module').createRequire(path);
      const { WindowsInput } = load(path);
      WindowsInput.prototype.request = async () => null;
    }, require.resolve('../dist/desktop/windows.js'));
    await page.mouse.move(0, 150);
    await page.waitForTimeout(500);
    const setup = await app.evaluate(async ({ BrowserWindow, screen }, entry) => {
      const load = process.getBuiltinModule('node:module').createRequire(entry);
      const koffi = load('koffi');
      const user32 = koffi.load('user32.dll');
      const point = koffi.struct('HitRegionTestPoint', { x: 'int32', y: 'int32' });
      const fromPoint = user32.func('WindowFromPoint', 'uintptr_t', [point]);
      const ancestor = user32.func('uintptr_t __stdcall GetAncestor(uintptr_t hwnd, uint32_t flags)');
      const position = user32.func('bool __stdcall SetWindowPos(uintptr_t, intptr_t, int32_t, int32_t, int32_t, int32_t, uint32_t)');
      const island = BrowserWindow.getAllWindows()[0];
      const area = screen.getPrimaryDisplay().bounds;
      const x = area.x + 70, y = area.y + 180;
      globalThis.hitFixture = new BrowserWindow({ x: x - 10, y: y - 10, width: 500, height: 220,
        frame: false, alwaysOnTop: true, show: false, backgroundColor: '#ffffff' });
      await globalThis.hitFixture.loadURL('data:text/html,<title>Click-through fixture</title><button style="width:100vw;height:100vh">Underlying test application</button>');
      globalThis.hitFixture.showInactive();
      position(globalThis.hitFixture.getNativeWindowHandle().readBigUInt64LE(), -1n, 0, 0, 0, 0, 0x13);
      island.setPosition(x, y);
      island.showInactive();
      island.moveTop();
      position(island.getNativeWindowHandle().readBigUInt64LE(), -1n, 0, 0, 0, 0, 0x13);
      const realPointer = screen.getCursorScreenPoint.bind(screen);
      globalThis.hitPoint = { x: x + 100, y: y + 35 };
      globalThis.hitPointReads = 0;
      screen.getCursorScreenPoint = () => { globalThis.hitPointReads++; return { ...globalThis.hitPoint }; };
      globalThis.nativeHit = () => {
        const physical = screen.dipToScreenPoint(globalThis.hitPoint);
        return String(ancestor(fromPoint(physical), 2));
      };
      globalThis.restoreHitPointer = () => { screen.getCursorScreenPoint = realPointer; };
      return {
        island: String(island.getNativeWindowHandle().readBigUInt64LE()),
        fixture: String(globalThis.hitFixture.getNativeWindowHandle().readBigUInt64LE()),
        x, y, bounds: island.getBounds(),
      };
    }, require.resolve('../package.json'));
    assert.ok(setup.bounds.width <= 201 && setup.bounds.height <= 66, '透明窗口应同步缩小 ' + JSON.stringify(setup.bounds));
    const box = await page.locator('.prompt-island').boundingBox();
    async function target(localX, localY) {
      await app.evaluate((_, p) => { globalThis.hitPoint = p; }, { x: setup.x + localX, y: setup.y + localY });
      await page.waitForTimeout(80);
      return app.evaluate(() => globalThis.nativeHit());
    }
    assert.notEqual(await target(box.x + 80, 35), setup.island, '小岛下方透明区应交给下方窗口');
    assert.notEqual(await target(box.x + 1, 27), setup.island, '底部圆角外侧应穿透');
    assert.notEqual(await target(box.x - 8, 8), setup.island, '内凹弧透明缺口应穿透');
    assert.equal(await target(box.x + 80, 12), setup.island, '可见小岛仍应接收鼠标');
    await page.locator('.prompt-island').dispatchEvent('pointerenter');
    await page.locator('.quick-more').waitFor();
    await page.waitForTimeout(450);
    await app.evaluate(({ BrowserWindow }, p) => {
      const island = BrowserWindow.getAllWindows().find(w => w.getTitle() === 'Prompt Island');
      island.setPosition(p.x, p.y);
      island.moveTop();
    }, setup);
    assert.deepEqual(await page.locator('.prompt-island').evaluate(n => [n.offsetWidth,n.offsetHeight]), [360,76]);
    assert.notEqual(await target(200, 85), setup.island, '常用区下方透明空间应穿透');
    assert.equal(await target(200, 48), setup.island, '常用区仍应接收鼠标');
    await page.locator('.prompt-island').dispatchEvent('pointerleave');
    await page.waitForTimeout(600);
    const closed = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.getTitle() === 'Prompt Island').getBounds());
    assert.ok(closed.width <= 201 && closed.height <= 66, '动画完成后应回收透明窗口');
    await app.evaluate(({ BrowserWindow }, p) => {
      const island = BrowserWindow.getAllWindows().find(w => w.getTitle() === 'Prompt Island');
      island.setPosition(p.x, p.y); island.moveTop();
    }, setup);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.getTitle() === 'Prompt Island').webContents.send('island:update', { visible: false }));
    await page.locator('.cat-head').evaluate(cat => cat.classList.add('hang'));
    await page.waitForTimeout(400);
    const hanging = await page.locator('.cat-head').boundingBox();
    assert.ok(hanging.y + hanging.height > 28 && hanging.y + hanging.height < 64, '倒挂要伸出岛外并留在透明窗口内');
    const head = await page.locator('.cat-head path[d^="M18.5"]').boundingBox();
    assert.notEqual(await target(head.x + head.width / 2, head.y + head.height / 2), setup.island,
      '倒挂小猫伸出的可见部分也不能挡住下面的软件');
    await page.evaluate(() => window.island.subscribe(event => {
      if (typeof event === 'object' && 'visible' in event) window.nativeVisibility = event.visible;
    }));
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.getTitle() === 'Prompt Island').hide());
    await page.waitForTimeout(80);
    assert.equal(await page.evaluate(() => window.nativeVisibility), false);
    assert.ok(await page.locator('.cat-head').evaluate(n => n.getAnimations({ subtree: true }).every(a => a.playState !== 'running')));
    const stopped = await app.evaluate(() => globalThis.hitPointReads);
    await page.waitForTimeout(100);
    assert.equal(await app.evaluate(() => globalThis.hitPointReads), stopped, '隐藏时鼠标轮询也应停止');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.getTitle() === 'Prompt Island').showInactive());
    await page.waitForTimeout(80);
    assert.equal(await page.evaluate(() => window.nativeVisibility), true);
    assert.ok(await app.evaluate(() => globalThis.hitPointReads) > stopped);
    console.log('Windows 原生命中检查：透明区穿透、倒挂完整且不挡鼠标、隐藏暂停及显示恢复，通过。');
  } finally {
    if (app) {
      await app.evaluate(() => { globalThis.restoreHitPointer?.(); globalThis.hitFixture?.destroy(); }).catch(() => {});
      await app.close().catch(() => {});
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
  }
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
