# 共享 Umami 与九站统计

## 入口

| 调用方 | 路径 | 部署 |
| --- | --- | --- |
| 谱面九站 | `https://umami.saop.cc/script.js` 和 `/api/send` | Cloudflare Tunnel 到 Arch 回环 18303。采集脚本共用，按请求来源精确放行上报 |
| 社区 | `https://adxc.saop.cc/_s/` | 现有同源代理通过 Docker 网络访问 `http://umami:3000` |
| WVN | `https://wg.saop.cc/_s/` | 应用先校验来源并重建白名单内的事件，再经本机 18611 转到共享采集入口 |
| 旧 WVN 预览 | 回环 18961、18561 | 由 Arch 的 collector 兼容脚本与事件接口 |
| 后台 | [umami.saop.cc](https://umami.saop.cc/) | 首页跳到 `adxc-umami.saop.cc`。仅 Cloudflare Access 保护的管理入口指向回环 18302 |

上线前先核对 Tunnel 的域名、端口和 Access 策略。不要让未保护的主机名直接指向 18302。Origin 和公开的网站 ID 只能筛选流量，不能用来授权管理操作。

## 部署与备份

- Arch 的 `~/shared-umami` 使用[这份 Compose](compose.yaml)和 [Caddyfile](Caddyfile)。权限 0600 的 `.env` 提供与社区一致的 `UMAMI_DB_PASSWORD` 和 `UMAMI_APP_SECRET`，不要提交到仓库。先确认 `astrodx-community_default` 网络与数据库正常，再运行 `docker compose up -d --wait`。
- 社区的 PostgreSQL 继续提供独立的 `umami` 库。共享实例使用原管理账号，WVN 只迁会话、事件和属性。内置 Umami 默认关闭，避免同时提供两个 `umami` 网络别名。重建社区网络或迁移数据库前要评估对所有站点的影响。
- 备份沿用社区每日 03:30（北京时间）的任务。检查 `astrodx-community-backup.service` 的结果和完整备份状态。合并后 `STORAGE_UMAMI_DUMP_BOUND` 设为 256 MiB。实际压缩导出超过此值会导致整份备份失败，调整前要用现役备份镜像运行 `bun ops/backup/preflight.ts` 核实容量。
- [WVN 服务片段](wvn/compose.json)在原生产 Compose 上合并使用。将 [WVN Caddyfile](wvn/Caddyfile) 放在该 Compose 旁，命名为 `umami-relay.caddy`。保留原网站 ID 和应用回环地址，转发服务只监听 127.0.0.1。WVN 不转发终端 IP，地区和独立访客统计有局限。
- 运行 `python3 ops/shared-umami/check.py` 检查公网脚本、访问保护和九站预检。脚本不登录、不写事件。切换版本时同源代理可能仍命中旧缓存。随后在后台按域名核对新增记录，确认采集真正入库。
- 回退前先保存最新快照，核对切换后的增量。WVN 先停止本机转发，再通过 `standalone-analytics` 启动旧统计数据库和应用。恢复 Arch 旧预览要先处理 18961、18561 占用。社区回退要先安排九站及 WVN 的采集去向，再停共享服务并启用内置实例，管理 Tunnel 改回回环 12704。保留旧卷，禁止用旧快照覆盖切换后的新数据。

## GA4 与 Microsoft Clarity

九站使用同一份 `NEXT_PUBLIC_UMAMI_ID` 和一个 `NEXT_PUBLIC_GTM_ID`。站点在正式 origin 且访客同意后加载两份脚本，页脚可撤回。Umami 直连，GA4 和 Clarity 在 GTM 管理。不要另外在页面或容器中再装一份统计脚本。

1. 准备一个 GA4 Web 数据流和一个 Clarity 项目。用实际的衡量 ID 和项目 ID 分别替换 [GTM 模板](gtm.template.json) 中的 `REPLACE_GA4_ID`、`REPLACE_CLARITY_ID`。
2. 关闭 GA4 增强型衡量里的历史变化页面浏览和站内搜索。建议在 GA4 的[数据隐去](https://support.google.com/analytics/answer/13544947?hl=zh-Hans)中加入查询参数 `q`。Google tag 已设 `send_page_view=false`，由前端发送清洗后的页面位置。Clarity 选择严格遮罩、需要同意，配置查询参数遮罩，至少覆盖 `q`。确认遮罩有效后再启用录制。
3. 备份 GTM 当前版本，导入新工作区并选择合并。核对 3 个标签、1 个自定义事件触发器和 14 个变量。预览首屏和单页导航，检查拒绝时无请求，允许后每个路径一次 PV。核对 GA4 DebugView 和 Clarity 实际接收结果，再发布。
4. 触发器监听 `inote_event`，事件名取 `inote_event_name`。常用维度包括 `site_locale`、`page_type` 和 `method`。搜索只传结果数。下载成功表示客户端已交给浏览器保存或已完成写入。下载可能跨页面，按相同时间窗口分析。
