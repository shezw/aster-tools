# aster-tools

[English](README.md) | 简体中文

**[Aster](https://github.com/shezw/Aster)** 嵌入式 Web 应用官方前端优化工具链、编译插件与项目脚手架，覆盖 **Vue 3**、**React** 与 **纯 JS/CSS（Vanilla）**。发布到 npm Registry，原生兼容 **npm**、**pnpm** 与 **bun**。

## 快速开始

```bash
# 标准 Vue 3（照常写 Vue 代码，构建期由 @asteros/plugin-vue 自动优化编译）
npm create aster-app my-vue-app -- --template vue
pnpm create aster-app my-vue-app --template vue
bun create aster-app my-vue-app --template vue

# 标准 React TSX（照常写 React 代码，构建期由 @asteros/plugin-react 自动优化编译）
pnpm create aster-app my-react-app --template react

# 纯 JS/TS + CSS（JS -O2 静态优化 + CSS 裁剪与嵌入式诊断）
pnpm create aster-app my-vanilla-app --template vanilla

# Aster 原生 Kernel SLOT ABI v1（直调 BlueprintBuilder + createSlotRuntime，零框架开销）
pnpm create aster-app my-slot-app --template slot
```

进入生成的项目目录：

```bash
pnpm install
pnpm inspect   # 检查 SLOT 覆盖率、回退点与嵌入式 CSS 性能告警
pnpm build     # 生成优化后的离线包 dist/index.html + dist/app.js
```

## 子包一览

| 包名 | 目录 | 职责 |
| --- | --- | --- |
| [`@asteros/kernel-abi`](packages/kernel-abi/README.md) | `packages/kernel-abi` | Aster Kernel SLOT ABI v1 常量、TypeScript 类型定义与 `.astb` 二进制编解码。 |
| [`@asteros/compiler-core`](packages/compiler-core/README.md) | `packages/compiler-core` | 框架无关 SLOT IR、`.astb` 蓝图构建器、静态诊断与零封装 commit 运行时。 |
| [`@asteros/optimizer`](packages/optimizer/README.md) | `packages/optimizer` | 封闭世界 JS `-O2` 静态优化（小函数内联、`Object.hasOwn` 改写、常量折叠）+ CSS 压缩/死规则裁剪/MCU 诊断 + `esbuild`/`Vite` 插件 + `aster-opt` CLI。 |
| [`@asteros/plugin-vue`](packages/plugin-vue/README.md) | `packages/plugin-vue` | Vue 3 SFC -> SLOT ABI v1 编译插件与细粒度响应式运行时（支持 `esbuild` / `Vite` / `Bun`）。 |
| [`@asteros/plugin-react`](packages/plugin-react/README.md) | `packages/plugin-react` | React TSX/JSX -> SLOT ABI v1 编译插件与零 VDOM Hook 运行时（支持 `esbuild` / `Vite` / `Bun`）。 |
| [`create-aster-app`](packages/create-aster-app/README.md) | `packages/create-aster-app` | `npm`/`pnpm`/`bun` 三端脚手架（`vue` / `react` / `vanilla`）与 `aster` CLI（`build` / `inspect`）。 |

## 示例代码（`examples/`）

每套脚手架与接入方式均提供经过 CI 实测的可运行示例：

- [`examples/vue`](examples/vue/README.md) — 标准 Vue 3 SFC 工程，构建期由 `@asteros/plugin-vue` 全自动优化，业务代码零侵入。
- [`examples/react`](examples/react/README.md) — 标准 React TSX 工程，构建期由 `@asteros/plugin-react` 全自动优化，业务代码零侵入。
- [`examples/vanilla`](examples/vanilla/README.md) — 纯 TS/JS + CSS 工程，经 `@asteros/optimizer` 优化（含未使用 CSS 规则裁剪）。
- [`examples/vite-plugin`](examples/vite-plugin/README.md) — 在已有 Vite 项目中直接接入 `@asteros/plugin-vue` + `@asteros/optimizer`。
- [`examples/slot-abi`](examples/slot-abi/README.md) — Aster 专有 **Kernel SLOT ABI v1** 显式示例，直接使用 `@asteros/kernel-abi` + `@asteros/compiler-core`（`BlueprintBuilder`、`createSlotRuntime`、`syncList`、`flush`）。
- [`examples/aster-css`](examples/aster-css/README.md) — Aster **`--aster-*` 策略 CSS** 显式示例，展示 `--aster-xscroll`、`--aster-element: card|static`、`--aster-layer: force|none`、`--aster-container: boundary`、`--aster-scroll-trailing` 与 `--aster-scroll-effect`。

## 本地开发与 npm OIDC 可信发布流程

```bash
pnpm install
pnpm test              # 运行核心单测与 vue/react/vanilla 端到端脚手架测试
pnpm run build:examples
pnpm run pack:check    # 校验全部 6 个 tarball 无 workspace:* 泄漏且符合 OIDC 元数据要求
```

### 零密钥发布（npm Trusted Publishing / OIDC）

1. **首次占位发布 `0.1.0`**（npm 要求包先存在，才能在包设置页绑定 Trusted Publisher）：
   ```bash
   npm login
   pnpm run publish:bootstrap
   ```
2. **在 npmjs.com 绑定 Trusted Publisher**：依次打开 6 个包的 **Settings → Trusted Publishers → GitHub Actions**，填写：
   - Organization / user：`shezw`
   - Repository：`aster-tools`
   - Workflow filename：`release.yml`
   *(绑定完成后可将包发布策略设为“要求 2FA 且禁用长效 Token”，实现真正的零密钥 CI 发版。)*
3. **后续所有发版（无需 `NPM_TOKEN`）**：
   ```bash
   pnpm run bump 0.1.1
   git commit -am "chore(release): v0.1.1"
   git tag v0.1.1 && git push origin main --tags
   ```
   在 GitHub 网页为 `v0.1.1` 发布 Release（或在 Actions 页面手动触发 `release.yml`），Workflow 会自动跑完测试并以 `--provenance` 通过 OIDC 发布全部有版本更新的子包。

## 开源许可

[BSD-3-Clause](LICENSE)
