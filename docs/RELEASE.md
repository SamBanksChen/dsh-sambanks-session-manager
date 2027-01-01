# 发版与分发

发新版、改市场条目时读这篇。模块本身的功能与架构见 `README.md`、`ARCHITECTURE.md`。

## 仓库

- 源码开源在 <https://github.com/SamBanksChen/dsh-sambanks-session-manager>（public，MIT，版权人 Sambanks Chen，2026-12）。
- `modules/dsh-sambanks-session-manager/` 本身就是 git 仓库根（origin 指向该仓库，分支 `main`）；`.gitignore` 排除 `node_modules/`、`.build/`、`*.tgz`，所以 tgz 不随仓库走，从源码装要先 `node build.mjs` 再 `pnpm pack`。
- 仓库内 git 身份用 `SamBanksChen@users.noreply.github.com`（仓库级配置，不暴露 QQ 邮箱）。

## 发版流程

bump `package.json` + README 版本 → 宿主契约自检 `scripts/host-contract.cjs`（DSH 升级后必须先跑，见 README「开发」）→ `node build.mjs` → 校验构建可复现（重跑后 `client/client.js` 哈希不变）→ `node --test` → `pnpm pack` → tgz 拷到 `modules/`、`latest/download` 用的无版本名副本放 `.build/` → commit / tag / `gh release create`（同时传两个文件）→ 老 tgz 移进 `.build/archive/`。

- 最新：GitHub Release `v1.7.4`（2027-01-02）挂了两个 tgz：带版本号的 `dsh-sambanks-session-manager-1.7.4.tgz`，和**不带版本号**的 `dsh-sambanks-session-manager.tgz`（专供 `releases/latest/download/` 不失效）。以后每次发版两个名字都要传。

## npm

**已决定不发**（2026-12，用户嫌注册/组织流程麻烦）：`package.json` 仍保留 npm 就绪的元数据（去掉 `private`、`license: MIT`、`repository/homepage/bugs/keywords/publishConfig`），本机无 npm CLI/token。将来若要发，用 DSH 自带 pnpm `publish --no-git-checks`（凭据走 `~/.npmrc` 或 `npm_config_//registry.npmjs.org/:_authToken`）。分发链路只靠 GitHub Release tgz，市场卡片在没有 npm 映射时直接拿 tgz 当安装命令。

## 市场条目（awesome-dsh-plugin）

- 已 fork 到 `SamBanksChen/awesome-dsh-plugin`；条目文件 `data/plugins/SamBanksChen__dsh-sambanks-session-manager.yml`，category `session`，tarball 指向 latest 的无版本名附件，描述写 18 个工具 + HTTP 路由无权限校验的披露。PR #21893 已合并（2026-12-09）。
- **发新版不用再开 PR**（条目里没有版本号，tarball 走 `releases/latest/download/`）；**改描述 / 换分类 / 换图标才要 PR**，推同一分支即更新已有 PR——改描述走 PR #22053（分支 `update-session-manager-description`）。
- 改条目用 GitHub Contents API：`merge-upstream` 把 fork main 快进到上游 → 从上游 main 建分支 → PUT 文件（带原 blob sha）→ `gh pr create --head SamBanksChen:<branch>`。
- **卡片怎么变丰富**：`screenshots.json`（放自己仓库、和 `package.json` 同级，1–8 张相对路径）由 nightly 构建自动抓，**不用 PR**；`icon:` 要 PR 且必须是 GitHub 图床位图（png/jpg/webp，>96px 方形最清楚，SVG 不收）。
- 卡片上的「未声明宿主要求」推测来自 tarball 未钉 tag（unpinned 的 manifest 探测保持 unknown）；钉 tag 能显示版本但要每次发版改 yml，不值。CI 的 age 门槛只在新增/改名条目时看（仓库 2026-12-07 创建已达标）；`regate.yml` 每 6 小时重跑兜底。
