# 社区站发布和按需浏览器诊断

在仓库根目录执行 `python3 scripts/remote/community-deploy.py`。生产从 `main` 发布，`dev` 用于开发验证。远程任务持有部署锁，完成构建、迁移和存储预检后切换服务，随后检查：

- 本机 `/readyz` 与媒体工作进程。
- 公开首页的 HTTP 状态和 HTML 响应类型。
- 公开 `/api/v1/meta` 的应用名与版本。
- 探针前后 web、worker、media-worker 容器一致。

全部通过后才写入 `.deploy-revision`。切换后但公开探针失败时，`.serving-revision` 记录当前运行版本，保留上一通过版本作为回滚基准。`--verify-current` 只复验当前运行版本，不构建、不迁移、不重启。

启动时的 `RELEASE_ID` 可用于断线续查。执行 `python3 scripts/remote/community-deploy.py --status <发布 ID>`，返回退出码、通过回执和远程日志路径。登录态 Playwright 可按需从 `bash scripts/remote/community-smoke.sh --authenticated` 单独运行，适用于页面和播放器问题的专项复现。
