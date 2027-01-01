# Arch 共享统计

在 Arch 的 `~/shared-umami` 使用此目录的 Compose 和 Caddyfile。用权限 0600 的 .env 提供与原社区一致的 UMAMI_DB_PASSWORD 和 UMAMI_APP_SECRET，不入库。先确认 astrodx-community_default 网络与 PostgreSQL 可用，再运行 docker compose up -d --wait。数据库沿用原 PostgreSQL 的独立 umami 库，仍由社区备份任务覆盖，扩容时检查 STORAGE_UMAMI_DUMP_BOUND。社区默认不再启动内置实例，单机回退使用 standalone-analytics profile。不可同时长期运行两个 umami 网络别名。

- 18302 仅供 adxc-umami.saop.cc 的 Cloudflare Access 管理入口使用。切勿把未保护的流量直接指向此端口。
- umami.saop.cc 经 Tunnel 到 18303。只转发采集脚本和九站上报，首页跳管理入口。Origin 过滤仅用于浏览器跨域控制。
- 18961 和 18561 为 WVN 本机旧采集端口。旧 Compose 重新启动前需先处理端口冲突，旧库和卷保留。WVN 生产和预览的会话、事件及属性已按原网站 ID 合并，未迁移旧管理员账号。
- 回退先停止共享 collector，恢复旧 WVN 数据库与应用，再恢复社区内置 Umami，将管理 Tunnel 改回 localhost:12704 并停共享实例。新采集入口需同时停用或改指可用采集代理。不要删除数据库卷。

九站源仓使用 NEXT_PUBLIC_UMAMI_ID 和 NEXT_PUBLIC_GTM_ID。仅在正式 origin 且用户同意后加载。GTM 监听 inote_event，使用 inote_event_name 作为 GA4 事件名，页面参数取 page_location、page_title、page_referrer，另传 site_locale、page_type、chart_id、result_count、method、target_locale、preview_type、difficulty。关闭 GA4 增强型衡量的历史变化和站内搜索，Google tag 设 send_page_view=false。Clarity 采用严格遮罩、隐藏查询参数和 Consent V2，拒绝广告存储。下载成功仅指客户端已发起保存或完成写入，不保证操作系统实际留存文件。
