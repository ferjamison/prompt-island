# 01 开发者能在本机启动和检查应用

**状态** `done`。Windows 已实启，类型检查和构建通过。

## 范围

建立 Windows 应用入口和 `package.json`，接通三个 npm 脚本。将实际环境要求和依赖安装步骤写入 [README.md](../README.md)。

## 验收步骤

1. 在 Windows 上按 README 的步骤准备环境和安装依赖。
2. 从项目根目录运行 `npm run dev`，确认应用启动。
3. 运行 `npm run typecheck`，确认实际执行了类型检查并通过。
4. 运行 `npm run build`，确认构建成功并能找到构建产物。
