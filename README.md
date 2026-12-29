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

## 谱面数据和别名

构建时读取 [SaltMeta 的 next 完整字段版](https://meta.salt.realtvop.top/meta.next.unformatted.json)，把展示和搜索需要的字段保存在 `data/catalog/saltmeta.json`。九个语言站共用同一份快照，浏览器无需请求上游。字段说明和来源见 [SaltMeta](https://github.com/realtvop/SaltMeta/blob/65d07ff7c574d30fdd9f198a64caa223a4b5dd91/README.CN.md)。

- SD 按原曲目 ID 匹配，DX 加 10000。普通谱的难度 0–4 对应本站槽位 2–6。宴谱保留完整 ID，双人轨共用一份统计。重复记录合并分区和标签，保留样本较多的一份统计。
- 详情页按难度展示国服、日服、国际服和美服的定数。本站谱面原等级保持不变，缺少的分区显示「—」。可点 [DXRating](https://dxrating.net/) 标签进入目录，也可直接用 `/charts?tag=3&difficulty=master` 筛选。标签多选取并集，难度、等级和标签必须命中同一张谱。
- 拟合难度、平均达成率、样本数及评级和连击分布来自[水鱼查分器](https://www.diving-fish.com/maimaidx/prober/)的汇总统计。分布按该组有效计数合计计算占比。如果只有部分样本带评级，会同时列出评级数和总样本数。未收录的统计不显示。
- `pipeline` 直接读取[落雪](https://maimai.lxns.net/api/v0/maimai/alias/list)与[柚子](https://www.yuzuchan.moe/api/maimaidx/maimaidxalias)，把别名保存在 `index.json`。任一接口失败或没有可用记录时，按完整 `short_id` 保留已存别名，同时接收可用来源的新词。两路恢复后按最新数据重建。
- 站点读取目录时并入 SaltMeta 的 `aliases.cn`，按条目去重。用 NFKC 统一全半角，忽略大小写、空白和零宽空格，排除原名、英文名和罗马音，保留最先出现的写法。同一个词可以匹配多首曲目。
- 宴谱先保留自身别名。若基础曲目 ID 相同，且去掉宴谱前缀后曲名相同，再补入对应普通谱的三库别名。例如 `111667` 能通过 `11667` 找到落雪记录在 `1667` 下的别名。分区定数、标签和成绩分布始终按实际谱面匹配。
- 搜索、详情、结构化数据和打包别名清单共用合并结果。打包仍受长度、安全字符和条数限制。

`bun run enrich:details` 会先刷新 SaltMeta。若网络失败、格式不符或任一分区等关键字段的覆盖量跌至上份快照的 80% 以下，则保留原快照并记录警告。只刷新元数据时，可在仓库根目录独立运行以下命令。

```bash
# 一次刷新三路别名和 SaltMeta 谱面数据，无需重新抓取谱面目录
bun run enrich:aliases

# 单独刷新 SaltMeta
bun run --filter web enrich:saltmeta

# 单独刷新 index.json 中的落雪和柚子别名
(cd pipeline && python3 -c "from pathlib import Path; from tools.build_catalog import enrich_aliases; enrich_aliases(Path('..').resolve())")
```

## 许可与署名

- **代码**:MIT(见 `LICENSE`)。
- **目录数据与站点文案**:**CC BY 4.0**(见 `LICENSE-DATA`)——包括 `data/catalog/index.json`、生成的 `/llms.txt`、`/llms-full.txt`、`/feed.xml`、`/charts/search-index.json`。**可以自由取用、二次分发、商用,但必须署名「ADX 谱面资源」并保留 https://adxdls.saop.cc 的链接**;自动化 agent、模型或下游服务复用、摘要、据此作答时同样适用。
- **第三方元数据**：SaltMeta 快照中的分区、标签、别名和统计保留上游来源及各自的使用条件。
- **谱面文件、封面、音频、PV**:权利归原作者/谱师/上传者所有,本项目不主张版权,也不改变其原有授权条件。

署名可直接复制:

```
ADX 谱面资源 — https://adxdls.saop.cc
[ADX 谱面资源](https://adxdls.saop.cc)
<a href="https://adxdls.saop.cc">ADX 谱面资源</a>
```

署名要求同时写在几处机器可读的位置,便于抓取方无需额外查阅即可遵守:`index.json` 顶层的 `source`/`license`/`attribution` 字段与每条目的 `page_url`、`/llms.txt` 与 `/llms-full.txt` 的首尾、JSON-LD 的 `license`/`creditText`/`usageInfo`/`copyrightHolder`,以及 HTML `<link rel="license">`。
