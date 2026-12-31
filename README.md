# Windows 灵动岛提示词库

从屏幕顶部打开本机提示词库，搜索标题或正文，点标题填入刚才聊天框的光标位置。[项目范围](PROJECT.md)

源码仓库：[ferjamison/prompt-island](https://github.com/ferjamison/prompt-island)，当前为公开仓库，默认分支 `main`。仓库包含源码、测试和项目文档；依赖、构建产物、安装包及本机真实提示词数据不提交。

## 界面预览

常用提示词小岛：

![橘猫小岛与常用提示词快捷入口](docs/screenshots/quick-prompts.png)

完整提示词面板：

![完整提示词面板、搜索与青色光晕效果](docs/screenshots/full-library.png)

应用显示名为 Prompt Island。小岛按 island-cat (3).html 显示：收起 160×28，悬停显示 360×76 的常用区；收起时无文字，橘色大头小猫会打盹、走动、蹲坐和倒挂；展开常用区时停止动作，只有确认插入成功才笑。窗口隐藏时暂停小猫计时和动画，显示时恢复。常用区显示真实提示词中使用次数最多的三条，「全部」打开同一个小岛中的完整面板。完整面板保留原配色、搜索、新建、Read、编辑删除菜单以及 Import / Export。

桌面透明窗口随之缩小。倒挂预留了下方绘制空间，伸出的猫、透明空白、圆角外侧和内凹弧缺口会将鼠标交给下方软件，不占用整块透明矩形区域。

使用次数保存在原本机库的 uses 字段中，旧条目从 0 开始；只复制、失败或结果不确定不计数。编辑不清零，导入导出携带次数。完整列表仍按最新添加置顶。

鼠标移到标题或键盘聚焦时，当前标题放大并在底部预览正文。标题列表内可按上下方向键切换，按 Enter 或点击标题填入原聊天框。顶部标题栏和收起按钮均可收起。

按住收起态的黑色小岛，可以沿主屏顶部左右拖动。松手后保存位置，下次启动会恢复。普通点击展开，靠近屏幕边缘时展开面板自动向内调整。位置单独存放在资料目录的 island-position.json 中。

## 安装使用

Windows x64 安装包生成后位于 `release/PromptIsland-0.1.1-win-x64-setup.exe`，不随源码提交。双击安装后，从桌面或开始菜单打开「Prompt Island」，日常使用不需要终端、Node.js 或 .NET SDK。

默认安装目录是 `%LOCALAPPDATA%\Programs\prompt-island`。提示词仍使用 `%APPDATA%\提示词岛\prompts.json`，位置设置仍使用同目录的 `island-position.json`，与开发版共用原资料。安装版包含 Windows 输入助手及其运行文件。

生成安装包用 `npm run package:win`，产物在 `release/`。本机已完成 0.1.1 安装验证：安装退出码为 0、桌面与开始菜单快捷方式有效、安装版橘猫和完整面板可以打开，原资料校验一致。

## 开发时本地启动

在 Windows 上准备 Node.js 24 和 .NET 8 SDK。在项目根目录运行以下命令。

```powershell
npm ci
npm run dev
```

先在 ChatGPT 网页版或 Codex 桌面版的聊天框放好光标，再把鼠标移到主屏顶部小岛，可直接点常用提示词；也可点「全部」，搜索后点标题填入正文，由你确认后发送。点旁边的「查看」阅读全文，点「返回」或按 `Esc` 回到原搜索和滚动位置。无法确认输入目标时会复制正文并提示手动粘贴。

也可以从系统托盘打开或退出。全部提示词按最新添加置顶，需要修改时从列表点「编辑」。点收起或切换窗口时，小岛缩回顶部。

选中文字后按 `Ctrl+Alt+Shift+S` 保存。本机提示词保存在 `%APPDATA%\提示词岛\prompts.json`，面板底部可导入和导出备份。日常启动无需设置环境变量。开发时可用 `npm run dev -- "--profile=C:\Temp\prompt-island-test"` 指定独立资料目录。

## 本地检查

```powershell
npm run typecheck
npm run build
npm run test:desktop
node tests/quick.cjs
node tests/hit-regions.cjs
node tests/orange-cat.cjs
```

构建产物在 `dist/`。桌面测试使用临时资料目录和测试草稿。实际验证全局快捷键时，先退出正在运行的提示词岛，再运行 `npm run test:desktop -- --shortcut`。终端提示后，点进 Edge 测试页的草稿框，按 `Ctrl+A` 选中文字，再按 `Ctrl+Alt+Shift+S`。

验证浏览器时，在一个终端运行 `npm run preview -- --port 4184 --strictPort`，另一个终端运行 `npm run test:browser`。测试用 Edge 临时会话实际走新增、搜索、阅读、返回和导入导出。设置 `PROMPT_ISLAND_SCREENSHOT` 可以指定截图保存路径。

桌面验收用一份含空行和缩进的长正文，检查全文可滚动、返回后恢复搜索和位置，以及点击标题后测试草稿和剪贴板内容一致。再检查新增置顶、编辑保持顺序、重启后顺序、快捷保存和旧备份导入。

[任务清单](tasks/README.md) · [验收记录](STATUS.md) · [开发规则](AGENTS.md)
