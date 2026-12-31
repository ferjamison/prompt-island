const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');

async function verify() {
  const server = await chromium.launchServer({ channel: 'msedge' });
  try {
    const browser = await chromium.connect(server.wsEndpoint());
    const page = await browser.newPage();
    const origin = new Date('2026-01-01T00:00:00Z');
    await page.clock.install({ time: origin });
    await page.clock.pauseAt(new Date(origin.getTime() + 1000));
    await page.addInitScript(() => {
      let notify;
      window.catVisibility = (visible) => notify({ visible });
      window.island = {
        list: async () => [],
        subscribe: fn => { notify = fn; queueMicrotask(() => fn('closed')); },
        peek: async () => notify('peek'),
        dismiss: async () => notify('closed'),
      };
    });
    await page.goto('http://127.0.0.1:4184');
    const cat = page.locator('.cat-head');
    assert.equal(await cat.getAttribute('viewBox'), '0 0 40 26');
    assert.equal(await cat.locator('[fill="#ffab45"]').count(), 1);
    assert.equal(await cat.locator('.leg').count(), 4);
    assert.equal(await page.locator('.pill-label').evaluate(n => getComputedStyle(n).color), 'rgba(0, 0, 0, 0)');
    assert.deepEqual(await page.locator('.prompt-island').evaluate(n => [n.offsetWidth, n.offsetHeight]), [160, 28]);
    const face = () => page.locator('.cat-face').getAttribute('d');
    const asleep = 'M22 12q2 2 4 0M30 12q2 2 4 0';
    const awake = 'M24 11v1.4M32 11v1.4';
    assert.equal(await face(), asleep);
    await page.clock.runFor(5000);
    assert.equal(await face(), asleep);
    await page.clock.runFor(5000);
    assert.ok(await cat.evaluate(n => n.classList.contains('walk')));
    assert.equal(await cat.evaluate(n => n.style.left), '118px');
    assert.ok(await cat.evaluate(n => getComputedStyle(n).transitionDuration.includes('3.6s')));
    await page.clock.runFor(5000);
    assert.equal(await face(), asleep);
    await page.clock.runFor(5000);
    assert.equal(await face(), awake); // The reference's sit pose is neutral, awake.
    assert.ok(await cat.evaluate(n => !n.classList.contains('walk') && !n.classList.contains('hang')));
    await page.clock.runFor(5000);
    assert.equal(await face(), asleep);
    await page.clock.runFor(5000);
    assert.ok(await cat.evaluate(n => n.classList.contains('hang')));
    assert.equal(await cat.evaluate(n => getComputedStyle(n).animationDuration), '1.4s');
    await page.evaluate(() => window.catVisibility(false));
    assert.ok(await cat.evaluate(n => n.getAnimations({ subtree: true }).every(a => a.playState !== 'running')));
    await page.clock.runFor(20000);
    assert.ok(await cat.evaluate(n => n.classList.contains('hang')), '不可见时不能推进动作');
    await page.evaluate(() => window.catVisibility(true));
    await page.clock.runFor(4999);
    assert.ok(await cat.evaluate(n => n.classList.contains('hang')));
    await page.clock.runFor(1);
    assert.equal(await face(), asleep);
    await page.clock.runFor(2000);
    await page.evaluate(() => window.catVisibility(false));
    await page.clock.runFor(10000);
    await page.evaluate(() => window.catVisibility(true));
    await page.clock.runFor(2999);
    assert.ok(await cat.evaluate(n => !n.classList.contains('walk')));
    await page.clock.runFor(1);
    assert.ok(await cat.evaluate(n => n.classList.contains('walk') && n.classList.contains('left')));
    assert.equal(await cat.evaluate(n => n.style.left), '12px');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const before = await cat.getAttribute('class');
    await page.clock.runFor(20000);
    assert.equal(await cat.getAttribute('class'), before);
    assert.equal(await cat.locator('.leg').first().evaluate(n => getComputedStyle(n).animationName), 'none');
    await page.locator('.prompt-island').dispatchEvent('pointerenter');
    assert.ok(await cat.evaluate(n => !n.classList.contains('walk') && !n.classList.contains('hang')));
    assert.equal(await page.locator('.pill-label').evaluate(n => getComputedStyle(n).color), 'rgb(255, 255, 255)');
    console.log('橘猫：参考动作顺序和时长、左右行走、倒挂、收起无字、不可见时暂停与续接、减少动画，通过。');
  } finally { await server.kill(); }
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
