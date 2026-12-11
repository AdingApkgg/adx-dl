## AstroDX Site

`site/` 是 AstroDX 的 Next.js 前端，读取仓库根目录下的 `catalog/index.json` 并渲染曲目列表、详情页和相关状态信息。

曲目支持按社区别名（`aliases` 字段）搜索：别名是 Fuse 检索键，搜索卡片会在「仅别名命中」时给出提示，详情页展示别名 chip。别名数据的来源与刷新方式见仓库根目录 `README.md` 的「别名(Aliases)」一节。

## 开发

在 `site/` 目录运行：

```bash
bun install
bun run dev
```

默认开发地址为 [http://localhost:3000](http://localhost:3000)。

## 构建

```bash
bun run build
```

如需让构建产出的 metadata 与线上域名一致，请带上站点基址：

```bash
NEXT_PUBLIC_SITE_URL=https://adxdls.saop.cc bun run build
```

如果需要先更新索引，请先回到仓库根目录执行：

```bash
python3 -c "from pathlib import Path; from tools.build_catalog import build_catalog; print(build_catalog(Path('.').resolve(), max_workers=16))"
```

## IndexNow

目前没有工作流自动提交 IndexNow:旧的整站发布流程已下线,分语言发布流程(见 `scripts/ci/inote-pages/README.md`)也不提交。需要时在 `apps/web` 下手动运行下面的脚本。

IndexNow key 按协议本就是公开的（站点根目录可访问 `/indexnow-<key>.txt`），因此直接随仓库提交：

- key 文件：`public/indexnow-<key>.txt`
- 默认 key：`src/lib/indexnow.ts` 中的 `defaultIndexNowKey`（可被 `INDEXNOW_KEY` 环境变量覆盖）

站点基址沿用 `NEXT_PUBLIC_SITE_URL`（GitHub Actions Variable，未设置时回退到 `src/lib/site-url.ts` 的默认值）。`INDEXNOW_SITE_URL` 为可选覆盖。无需任何 Secret。

脚本在 `apps/web` 下运行:

```bash
bun run submit:indexnow
```

`INDEXNOW_BASE_REF` 可设为上一次发布的提交(旧的整站流程用 `pages-live` 标签)。谱面新增或更新时,会提交对应详情页和有 `maidata` 的预览页;前端代码更新时,会提交全部现有预览页。没有可用基线时回退到全量提交,每批最多 10,000 个 URL。九个语言站是独立域名,要按站分别指定 `INDEXNOW_SITE_URL` 运行。脚本日志会显示预览 URL 数量、分批情况和每批响应状态。

本地验证时可直接运行（无参数即使用仓库内默认值）；如需临时覆盖：

```bash
NEXT_PUBLIC_SITE_URL=https://adxdls.saop.cc INDEXNOW_KEY=your-key bun run submit:indexnow
```

> 轮换 key：替换 `public/` 下的 key 文件并更新 `defaultIndexNowKey` 即可，两者必须一致。

## 相关目录

- `src/app/`：应用路由与页面
- `src/lib/`：索引读取、搜索与共享工具
- `public/`：站点静态资源

更多项目背景与主流程请查看仓库根目录的 `README.md`。
