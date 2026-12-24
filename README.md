# AstroDX

AstroDX 谱面资料站 monorepo:Python 构建器抓取远端目录索引,Next.js 站点读取生成的目录数据并静态导出到 GitHub Pages。

## 仓库结构

```
.
├─ apps/
│  ├─ web/            # Next.js 16 静态站点(bun);读取 data/catalog/index.json
│  ├─ community/      # 社区站(React Router v7、Hono、PostgreSQL)
│  └─ dash/           # 内容提交与 Actions 管理后台
├─ packages/          # 共享包:@astrodx/ui、@astrodx/content-schema、maimai-chart-engine、tsconfig
├─ pipeline/          # Python 构建器与测试
│  ├─ tools/          #   远端抓取、maidata 解析、目录构建
│  └─ tests/          #   构建器单元测试
├─ data/
│  └─ catalog/        # 构建生成的目录索引数据(index.json)
├─ scripts/ci/        # 分语言 Pages 发布手册与模板、自托管 runner
├─ .github/workflows/ # 检查与构建;发布在各 inote-<locale> 仓
├─ assets/            # 品牌资源(图标 / Open Graph 等)
└─ package.json       # bun workspaces 根(workspaces: apps/*, packages/*)
```

## 常用命令(均在仓库根目录执行)

1. 构建远端索引(写入 `data/catalog/index.json`)

```bash
bun run build:catalog
```

2. 安装依赖并构建站点(静态导出到 `apps/web/out`)

```bash
bun install
bun run build          # 等价于 bun run --filter web build
```

3. 测试

```bash
bun run test           # 站点测试(bun test,运行于 apps/web)
bun run test:catalog   # 构建器测试(python unittest,运行于 pipeline)
```

> 也可进入子包直接操作,例如 `cd apps/web && bun run dev`。

## 主站 UI

主站沿用已发布 iNote 的路由和导航，界面遵循 [Material Design 2 项目规范](docs/design-system/README.md)。核对生产版本时，以远程 `inote-live` 标签为准。主站和共享包用 Base UI，新增组件通过 [shadcn CLI](https://ui.shadcn.com/docs/cli) 的 `base-vega` 模板生成。社区站沿用自己的 Kumo 组件。

在根目录执行 `bun run shadcn info` 检查路径。先用 `bun run shadcn add checkbox --dry-run` 预览变更，再用 `bun run shadcn add checkbox` 添加到 `packages/ui/src/components/`。更新已有组件前用 `bun run shadcn add button --diff` 检查差异，保留本地的样式、动效、焦点和全屏挂载逻辑。在主站 `/ui` 验证组件的亮色、暗色、键盘和触控状态。

## 分语言 Pages

[源码仓](https://github.com/AdingApkgg/adx-dl)统一维护站点和目录；分站分别发布到 `inote-zh`、`inote-zht`、`inote-ja`、`inote-en`、`inote-id`、`inote-vi`、`inote-ko`、`inote-ms`、`inote-fil`。页面语言由域名决定，每个站都直接使用 `/guide`、`/charts/...` 等路径。`zht` 是仓库和构建代码，页面语言标签仍是 `zh-Hant`。

[分站构建工作流](.github/workflows/build-inote-pages.yml)从同一份目录快照生成九个独立 Pages 包；发布仓不提交生成文件，通过 Actions 验包和发布。配置、验证和回滚见[发布手册](scripts/ci/inote-pages/README.md)。简中主站 `adxdls.saop.cc` 也由 `inote-zh` 按这条流程发布；旧的整站流程 `deploy-gh-pages.yml` 和 `pages-live` 标签已停用。发布走各发布仓的 Actions：手动 dispatch 指定一次已成功的源构建；每天北京时间 04:00 源仓定时重建 `inote-live` 标签指向的已发布代码，04:30 起九个发布仓依次自动部署，首页精选和目录数据因此每天更新一次。

## 索引来源

- 根目录来自 `https://adx-dl.larx.cc/`
- 逐目录提取 `title`、`artist`、`version`、`genre`、`cabinet`、`short_id`、难度信息
- 封面、音频、PV 直接保留远端 URL,不复制到本地

## 别名(Aliases)

谱面可按社区俗称(别名)搜索,做法参考 `nonebot-plugin-maimaidx`。别名在**构建期**烤进 `data/catalog/index.json` 的 `aliases` 字段,运行时零成本,搜索/详情页直接读取。

- **数据源(取并集)**:两个免鉴权 JSON,均以官方 maimai 曲目 id 为键,按 id 合并 + 大小写不敏感去重(落雪在前):
  - 落雪(lxns):`https://maimai.lxns.net/api/v0/maimai/alias/list`
  - 柚子(yuzuchan):`https://www.yuzuchan.moe/api/maimaidx/maimaidxalias`
  - 每个源独立 best-effort:某一源失败只记日志跳过,不会中断构建。
- **关联键**:本站 `short_id` ↔ 源 `song_id`(同一个 maimai 曲目 id)。本站 id 带 maimai 偏移(DX +10000、宴 +100000),而别名库以基准 id 存储,故 `_aliases_for()` 按「精确 → 去偏移基准」回退。当前覆盖约 **88%(1369/1562)**。
- **生效位置**:`build_catalog()` 完整构建时自动附带;若只想在不重跑下载密集型完整构建的情况下刷新别名,运行下面的独立步骤即可就地合并进 `index.json`:

```bash
cd pipeline && python3 -c "from pathlib import Path; from tools.build_catalog import enrich_aliases; enrich_aliases(Path('..').resolve())"
```

- **前端**:`aliases` 是 Fuse 搜索键(可精确+模糊搜别名);搜索结果卡片在「仅别名命中(标题未命中)」时显示「别名命中:…」提示;详情页元数据卡展示别名 chip;结构化数据(JSON-LD `MusicRecording`)写入 `alternateName` 并并入 `keywords`,利好 SEO/GEO。

## 许可与署名

- **代码**:MIT(见 `LICENSE`)。
- **目录数据与站点文案**:**CC BY 4.0**(见 `LICENSE-DATA`)——包括 `data/catalog/index.json`、生成的 `/llms.txt`、`/llms-full.txt`、`/feed.xml`、`/charts/search-index.json`。**可以自由取用、二次分发、商用,但必须署名「ADX 谱面资源」并保留 https://adxdls.saop.cc 的链接**;自动化 agent、模型或下游服务复用、摘要、据此作答时同样适用。
- **谱面文件、封面、音频、PV**:权利归原作者/谱师/上传者所有,本项目不主张版权,也不改变其原有授权条件。

署名可直接复制:

```
ADX 谱面资源 — https://adxdls.saop.cc
[ADX 谱面资源](https://adxdls.saop.cc)
<a href="https://adxdls.saop.cc">ADX 谱面资源</a>
```

署名要求同时写在几处机器可读的位置,便于抓取方无需额外查阅即可遵守:`index.json` 顶层的 `source`/`license`/`attribution` 字段与每条目的 `page_url`、`/llms.txt` 与 `/llms-full.txt` 的首尾、JSON-LD 的 `license`/`creditText`/`usageInfo`/`copyrightHolder`,以及 HTML `<link rel="license">`。
