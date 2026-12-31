const assert = require('node:assert/strict');
const { mkdtemp, writeFile, readFile, access, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { _electron: electron, chromium } = require('playwright-core');

async function until(check, timeout, message) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(message);
}

async function verify() {
  const root = await mkdtemp(join(tmpdir(), 'island-insert-check-'));
  const title = 'Prompt Island Insert Fixture ' + process.pid;
  const body = '测试提示词\n第二行🙂';
  await writeFile(join(root, 'prompts.json'), JSON.stringify({ version: 1, prompts: [
    { id: 'insert', title: '原光标验收', body }
  ] }), 'utf8');
  let app, server, appPid;
  try {
    app = await electron.launch({ executablePath: require('electron'), args: ['.', '--profile=' + root] });
    appPid = await app.evaluate(() => process.pid);
    await app.evaluate((_, path) => {
      const load = process.getBuiltinModule('node:module').createRequire(path);
      const { WindowsInput } = load(path);
      const original = WindowsInput.prototype.request;
      globalThis.inputChecks = [];
      WindowsInput.prototype.request = async function(action, body) {
        const result = await original.call(this, action, body);
        globalThis.inputChecks.push({ action, result });
        return result;
      };
    }, require.resolve('../dist/desktop/windows.js'));
    const island = await app.firstWindow();
    await island.getByRole('button', { name: 'Open Prompt Island' }).waitFor();
    server = await chromium.launchServer({
      channel: process.env.PROMPT_ISLAND_BROWSER || 'msedge', headless: false,
      args: ['--force-renderer-accessibility']
    });
    const browser = await chromium.connect(server.wsEndpoint());
    const fixture = await browser.newPage();
    await fixture.route('**/*', route => route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><html lang="zh-CN"><title>' + title + '</title><style>body{padding:70px;font:20px sans-serif}textarea{display:block;width:600px;height:160px;font-size:24px}button{margin-top:18px}</style><label>Message ChatGPT<textarea id="prompt-textarea" aria-label="Message ChatGPT"></textarea></label><button id="send">发送</button><script>window.sends=0;window.enters=0;document.querySelector("#send").onclick=()=>window.sends++;document.querySelector("textarea").onkeydown=e=>{if(e.key==="Enter")window.enters++};</script>'
    }));
    await fixture.goto('https://chatgpt.com/');
    await fixture.bringToFront();
    const cdp = await fixture.context().newCDPSession(fixture);
    const { windowId } = await cdp.send('Browser.getWindowForTarget');
    await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
    const draft = fixture.getByRole('textbox', { name: 'Message ChatGPT' });
    await draft.fill('前文后文');
    await draft.evaluate(node => { node.focus(); node.setSelectionRange(2, 2); });
    console.log(title + ' 就绪。将测试 Edge 窗口切到前台后创建信号文件 ' + join(root, 'ready'));
    await until(() => access(join(root, 'ready')).then(()=>true,()=>false), 180000, '未激活隔离测试窗口');
    await draft.click();
    await draft.evaluate(node => node.setSelectionRange(2, 2));
    await island.getByRole('button', { name: 'Open Prompt Island' }).evaluate(button => button.click());
    await island.getByRole('searchbox').waitFor();
    const capture = await app.evaluate(() => globalThis.inputChecks.filter(x=>x.action==='capture').at(-1)?.result);
    console.log('capture', capture);
    assert.equal(capture, 'captured', '原聊天框及光标未成功记录');
    await island.getByRole('searchbox').fill('原光标验收');
    await island.getByRole('button', { name: 'Insert 原光标验收', exact: true }).click();
    await until(() => draft.inputValue().then(value => value.replace(/\r\n/g,'\n') === '前文' + body + '后文'), 6000, '未填入原光标');
    await island.getByRole('button', { name: 'Open Prompt Island' }).waitFor();
    assert.equal(await fixture.evaluate(() => window.sends), 0);
    assert.equal(await fixture.evaluate(() => window.enters), 0);
    assert.equal(await app.evaluate(() => globalThis.inputChecks.filter(x=>x.action==='insert').at(-1)?.result), 'inserted');
    console.log('Windows 原光标、多行和表情、前后草稿保留、未触发 Enter 或发送通过。');

    // A changed draft must not be overwritten or receive a second paste.
    await draft.fill('前文后文');
    await draft.evaluate(node => node.setSelectionRange(2, 2));
    await island.getByRole('button', { name: 'Open Prompt Island' }).evaluate(button => button.click());
    await island.getByRole('searchbox').waitFor();
    assert.equal(await app.evaluate(() => globalThis.inputChecks.filter(x=>x.action==='capture').at(-1)?.result), 'captured');
    await draft.evaluate(node => { node.value='已改动的草稿'; });
    await island.getByRole('button', { name: 'Insert 原光标验收', exact: true }).click();
    await island.getByRole('status').getByText('Could not insert at the original cursor. Prompt copied for manual paste.').waitFor();
    assert.equal(await draft.inputValue(), '已改动的草稿');
    assert.equal((await app.evaluate(async ({clipboard}) => clipboard.readText())).replace(/\r\n/g,'\n'), body);
    console.log('原草稿改变后保留原内容并提示手动粘贴通过。');

    await island.keyboard.press('Escape');
    await island.getByRole('button', { name: 'Open Prompt Island' }).waitFor();
    await draft.fill('前文后文');
    await draft.evaluate(node => node.setSelectionRange(2, 2));
    await island.getByRole('button', { name: 'Open Prompt Island' }).evaluate(button => button.click());
    await island.getByRole('searchbox').waitFor();
    await fixture.close();
    await island.getByRole('button', { name: 'Insert 原光标验收', exact: true }).click();
    await island.getByRole('status').getByText('Could not insert at the original cursor. Prompt copied for manual paste.').waitFor();
    console.log('原测试页关闭后只复制提示词通过。');
  } catch(error) {
    if(app) console.error('输入助手结果', await app.evaluate(()=>globalThis.inputChecks).catch(()=>[]));
    throw error;
  } finally {
    if(app) await app.evaluate(({app})=>{setTimeout(()=>app.quit(),25)}).catch(()=>{});
    if(server) await server.kill().catch(()=>{});
    if(appPid) {
      await new Promise(resolve=>setTimeout(resolve,1000));
      try {process.kill(appPid)} catch {}
    }
    await rm(root,{recursive:true,force:true,maxRetries:3,retryDelay:100});
  }
}
verify().catch(error=>{console.error(error);process.exitCode=1});
