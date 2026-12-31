const assert = require('node:assert/strict');
const { buffer } = require('node:stream/consumers');
const { chromium } = require('playwright-core');

async function verify() {
  const server = await chromium.launchServer({ channel: 'msedge' });
  try {
    const browser = await chromium.connect(server.wsEndpoint());
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:4184/');
    const search = page.getByRole('searchbox', { name: 'Search prompts' });
    assert.equal(await page.locator('.cursor-fx-layer').count(), 1);
    const fx = await page.locator('.prompt-island').evaluate((panel) => {
      const bounds = panel.getBoundingClientRect();
      panel.dispatchEvent(new PointerEvent('pointermove', { clientX: bounds.left + 60, clientY: bounds.top + 40 }));
      panel.dispatchEvent(new PointerEvent('pointerdown', { clientX: bounds.left + 60, clientY: bounds.top + 40 }));
      const layer = panel.querySelector('.cursor-fx-layer');
      return {
        passthrough: getComputedStyle(layer).pointerEvents,
        glow: layer.querySelector('.cursor-fx-glow').style.opacity,
        rings: layer.querySelectorAll('.cursor-fx-ring').length,
      };
    });
    assert.deepEqual(fx, { passthrough: 'none', glow: '1', rings: 1 });
    await page.waitForFunction(() => document.querySelectorAll('.cursor-fx-ring').length === 0, undefined, { timeout: 2000 });
    const keys = await page.locator('.prompt-island').evaluate((panel) => {
      panel.dispatchEvent(new PointerEvent('pointerleave'));
      const input = panel.querySelector('input');
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', repeat: true, bubbles: true }));
      return {
        rings: panel.querySelectorAll('.cursor-fx-ring').length,
        glow: panel.querySelector('.cursor-fx-glow').style.opacity,
      };
    });
    assert.deepEqual(keys, { rings: 1, glow: '0' });
    const button = (name) => page.getByRole('button', { name, exact: true });
    const titles = () => page.locator('.open-prompt strong').allTextContents();
    const longBody = '共用关键词\n\n' + Array.from({ length: 60 }, (_, i) => '  第 ' + i + ' 行阅读内容').join('\n');
    async function save(title, body) {
      await button('New').click();
      await page.getByLabel('Title', { exact: true }).fill(title);
      await page.getByLabel('Text', { exact: true }).fill(body);
      await button('Save').click();
      await button('View ' + title).waitFor();
    }
    await save('共用关键词长文', longBody);
    for (let i = 0; i < 10; i++) await save('短文 ' + i, '共用关键词');
    await save('仅命中标题', '其他文本');
    await page.reload();
    await button('View 仅命中标题').waitFor();
    await page.locator('.prompt-island').evaluate((node) => Promise.all(node.getAnimations().map((animation) => animation.finished)));
    assert.ok(await search.evaluate((input) => document.activeElement === input));
    assert.equal((await titles()).length, 12);
    assert.equal((await titles())[0], '仅命中标题');
    assert.equal(await button('Recently used').count(), 0);
    const firstCard = page.locator('.item').nth(0);
    await firstCard.evaluate((node) => { window.referenceCard = node; });
    await firstCard.locator('.open-prompt').focus();
    await page.keyboard.press('ArrowDown');
    assert.equal(await page.locator('.open-prompt.on strong').textContent(), '短文 9');
    assert.equal(await page.locator('.selection-preview').textContent(), '共用关键词');
    await firstCard.locator('.open-prompt').hover();
    assert.ok(await firstCard.evaluate((node) => node === window.referenceCard), '移动鼠标不应重建列表');
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.open-prompt.on')).fontSize === '38px');
    const visual = await page.locator('.prompt-island').evaluate((node) => {
      const css = getComputedStyle(node);
      return [node.offsetWidth, node.offsetHeight, css.borderRadius, css.backgroundColor, css.transitionDuration];
    });
    assert.deepEqual(visual, [600, 480, '34px', 'rgb(5, 5, 7)', '0.45s']);
    // A foreign button must retain its own font/background outside the island.
    assert.ok(await page.evaluate(() => {
      const button = document.createElement('button');
      button.style.cssText = 'font-size:23px;background:rgb(200,100,50)';
      document.body.append(button);
      const css = getComputedStyle(button);
      const valid = css.fontSize === '23px' && css.backgroundColor === 'rgb(200, 100, 50)';
      button.remove();
      return valid;
    }));
    await search.fill('共用关键词');
    const matching = await titles();
    assert.equal(matching.length, 11);
    assert.equal(matching[0], '短文 9');
    assert.equal(matching.at(-1), '共用关键词长文');

    const list = page.locator('.items');
    await list.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
      node.addEventListener('click', () => { node.dataset.scrollBeforeReading = String(node.scrollTop); },
        { capture: true, once: true });
    });
    const entry = button('View 共用关键词长文');
    await button('Insert 共用关键词长文').hover();
    await entry.click();
    const reader = page.getByRole('region', { name: '共用关键词长文' });
    await reader.waitFor();
    assert.equal(await reader.locator('.prompt-body').textContent(), longBody);
    assert.equal(await reader.locator('textarea, [contenteditable]').count(), 0);
    await page.keyboard.press('End');
    await page.waitForFunction(() => document.querySelector('.reader').scrollTop > 0, undefined, { timeout: 5000 });
    await page.getByRole('button', { name: /Back/ }).click();
    assert.equal(await search.inputValue(), '共用关键词');
    const previousScroll = Number(await list.getAttribute('data-scroll-before-reading'));
    assert.ok(previousScroll > 0);
    assert.equal(await list.evaluate((node) => node.scrollTop), previousScroll);
    assert.ok(await entry.evaluate((node) => document.activeElement === node));
    await page.keyboard.press('Enter');
    await reader.waitFor();
    await page.keyboard.press('Escape');
    await entry.waitFor();
    await search.fill('仅命中标题');
    assert.deepEqual(await titles(), ['仅命中标题']);
    await button('Insert 仅命中标题').click();
    await page.locator('.copy-feedback').filter({ visible: true }).getByText('✓ Copied', { exact: true }).waitFor();
    await page.locator('.copy-feedback').filter({ visible: true }).waitFor({ state: 'hidden', timeout: 2500 });
    await page.getByRole('status').getByText('Use the Windows app to insert into a chat.').waitFor();

    await search.clear();
    await button('Insert 共用关键词长文').hover();
    await page.getByLabel('Actions 共用关键词长文').click();
    await button('Edit 共用关键词长文').click();
    await page.getByLabel('Title', { exact: true }).fill('修改后的长文');
    await button('Save').click();
    await button('View 修改后的长文').waitFor();
    assert.equal((await titles()).at(-1), '修改后的长文');
    const downloaded = page.waitForEvent('download');
    await page.getByLabel('Library actions').click();
    await button('Export').click();
    const backup = await buffer(await (await downloaded).createReadStream());
    assert.equal(JSON.parse(backup).prompts.at(-1).body, longBody);
    await button('Insert 修改后的长文').hover();
    await page.getByLabel('Actions 修改后的长文').click();
    await button('Delete 修改后的长文').click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await button('View 修改后的长文').waitFor({ state: 'detached' });

    const choosing = page.waitForEvent('filechooser');
    await page.getByLabel('Library actions').click();
    await button('Import').click();
    await (await choosing).setFiles({ name: 'backup.json', mimeType: 'application/json', buffer: backup });
    await button('View 修改后的长文').waitFor();
    assert.equal((await titles())[0], '修改后的长文');
    if (process.env.PROMPT_ISLAND_SCREENSHOT) await page.locator('.panel').screenshot({ path: process.env.PROMPT_ISLAND_SCREENSHOT });
    await page.keyboard.press('Escape');
    await button('Open Prompt Island').waitFor();
    assert.equal(await page.locator('.cursor-fx-layer').count(), 0);
    await page.mouse.move(10, 150);
    await page.waitForTimeout(400);
    assert.deepEqual(await page.locator('.prompt-island').evaluate(n => [n.offsetWidth,n.offsetHeight,getComputedStyle(n).borderRadius]), [160,28,'0px 0px 14px 14px']);
    assert.equal(await page.locator('.cat-face').getAttribute('d'), 'M22 12q2 2 4 0M30 12q2 2 4 0');
    assert.equal(await page.locator('.cursor-fx-layer').count(), 0);
    await button('Open Prompt Island').hover();
    await page.waitForTimeout(450);
    assert.deepEqual(await page.locator('.prompt-island').evaluate(n => [n.offsetWidth,n.offsetHeight]), [360,76]);
    assert.equal(await page.locator('.cat-face').getAttribute('d'), 'M24 11v1.4M32 11v1.4');
    assert.equal(await page.locator('.quick-pick').count(), 3);
    await page.locator('.quick-pick').first().click();
    assert.equal(await page.locator('.cat-face').getAttribute('d'), 'M24 11v1.4M32 11v1.4', '浏览器复制不能让小猫笑');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await button('Open full prompt library').click();
    assert.equal(await page.locator('.cursor-fx-layer').count(), 1);
    const reducedRings = await page.locator('.prompt-island').evaluate((panel) => {
      panel.dispatchEvent(new PointerEvent('pointerdown', { clientX: 50, clientY: 30 }));
      return panel.querySelectorAll('.cursor-fx-ring').length;
    });
    assert.equal(reducedRings, 0);
    assert.equal(await page.locator('.panel').evaluate((node) => getComputedStyle(node).animationName), 'none');
    await page.keyboard.press('Escape');
    await button('Open Prompt Island').waitFor();
    console.log('Edge：保存、搜索、长文滚动、返回恢复、排序、编辑、删除和导入导出通过。');
  } catch (error) {
    console.error(error);
    process.exitCode = 1;
  } finally {
    await server.kill();
  }
}

verify().catch((error) => { console.error(error); process.exitCode = 1; });
