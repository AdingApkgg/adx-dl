# inote 分语言 Pages：构建与发布手册

源仓 `AdingApkgg/inote` 只构建。九个发布仓 `AdingApkgg/inote-<locale>` 各自部署本站，语言固定为仓库名后缀：`zh`、`zht`、`ja`、`en`、`id`、`vi`、`ko`、`ms`、`fil`。每站都直接使用自己的根路径，如 `/`、`/charts`、`/charts/<shortid>`；不是 `/en/charts`，首页也不是转跳页。此流程不改 DNS、自定义域名或 Pages 设置；每站发布成功后由发布仓把本站 URL 提交给 IndexNow（尽力而为，失败只告警）。简中主站 `adxdls.saop.cc` 同样由 `inote-zh` 发布；旧的整站流程 `deploy-gh-pages.yml` 和 `pages-live` 标签已停用，不要再按它们操作。

## 源仓构建

- 源仓 Actions 仓库变量 `NEXT_PUBLIC_INOTE_SITE_URLS` 必须是包含以上九个键的 JSON 对象。如 `{"zh":"https://zh.example.test","zht":"https://zht.example.test", ...}`（示意，`...` 不可作为实际输入）。值是互不相同的 HTTPS origin，使用小写 ASCII 域名（IDN 用 Punycode），可带一个结尾 `/`，不能带路径、账号、查询串或片段。没有默认值，错误配置在构建目录前失败。
- 可选统计使用源仓变量 `NEXT_PUBLIC_UMAMI_ID`（九站同一网站 UUID）和 `NEXT_PUBLIC_GTM_ID`（Web 容器 ID）。仅在正式 origin 且访客选择允许后加载。改容器内的标签无需重新发布前端，变更这两个变量则要重建九站。详见[共享统计与 GTM 配置](../../../ops/shared-umami/README.md)。
- 在源仓 `main` 手动运行 `.github/workflows/build-inote-pages.yml`。默认 `scope=all` 构建九站；首次繁中试发可用 `scope=zht`，只产出繁中包。触发时的完整 SHA 固定，以**整轮成功**为发布门槛。目录生成和 enrichment 只跑一次；目录、调色板、SaltMeta 谱面数据与别名快照、随仓 LXNS 快照及覆盖、存在时的隐藏 LXNS 区域缓存一起封包。本轮的每个构建校验同一个包的 SHA-256，再执行 `apps/web` 的 `bun run build:locale`。上游不可达时沿用 `ci_build_catalog` 的已提交目录回退，不保证数据是最新的。
- 如果任何构建失败，从 `main` **发起新 run**，不要使用 GitHub 的 Re-run。只接受源 attempt `1`，不允许拼接不同 run/attempt 的产物。取源 run 摘要中的 `source_run_id`、`source_run_attempt`、`source_sha` 和 `snapshot_sha256`。同批九个目标使用同一组值；发布前确认成功状态和所需 bundle 仍在。
- 每个语言包是 `artifact.tar`（站点根目录，含公钥文件 `indexnow-<key>.txt`）、`manifest.json` 和 `indexnow.json`（本站 URL 列表，取自导出的 sitemap，不含旧的语言前缀路径）。快照 artifact `inote-catalog-1` 里除了 `catalog.tar` 还有 `source.json`：源 SHA、run ID、attempt、事件和快照 SHA-256，发布仓的定时任务靠它认出「这是哪个构建」。

## 每日发布

- 源仓每天 20:00 UTC（北京时间 04:00）定时运行 `build-inote-pages.yml`，构建的是 **`inote-live` 标签指向的提交**，不是未发布的 `main`。手动运行默认仍构建 `main`；选 `source=inote-live` 可以走同一条路径演练。解析 job 要求标签提交在 `main` 上或与 `main` 相同，且带有本流程依赖的工具（`.github/actions/setup-site` 和含 `auto-source` 的 `bundle.py`），否则直接失败，不会发布旧代码。
- 一批发布验收后，把标签移到这次发布的源提交：`git tag -f inote-live <sha> && git push --force-with-lease=refs/tags/inote-live:<旧提交> origin refs/tags/inote-live`。移动标签等于授权定时任务发布这次代码，按发布审批执行。标签可以落后于 `main`；`main` 上未发布的代码永远不会被定时任务发布。
- 九个发布仓每天 20:30 UTC（北京时间 04:30）起运行自己的 `deploy-pages.yml`，按 `zh`、`zht`、`ja`、`en`、`ko`、`id`、`vi`、`ms`、`fil` 的顺序每隔 4 分钟开始一个，给前一个站留出 Pages 同步时间。每站解析最新一次 `inote-live` 构建（定时任务最多等 100 分钟），再对照自己最近一次真正发布过的 run 留下的 `publication` 记录：同一个构建已经发布过就跳过，否则验包、以 45 分钟同步窗口部署，成功后把 `indexnow.json` 提交到 IndexNow。提交规则和旧整站流程一致：换了代码（标签移动后的第一次发布）提交整份列表；同一份代码的每日重建只提交上次发布之后新出现的 URL，没有新 URL 就不发请求。提交失败只告警，不影响部署。
- 标签构建的 run 跑在 `main` 上，所以 run 的 `head_sha` 是 `main` 当时的提交，不等于它构建的 `source_sha`。自动选择把 run 自己的 head 一并交给校验器；手动指定源 run 仍要求 head 等于构建提交，`main` 已经前进后的标签构建只能用 `auto_source=true` 发布。没有新构建时准备 job 在选择之后全部跳过，run 以成功结束。2026-12-13 第一次定时发布九站都在这一步被拒，当天修正。
- `publication` 记录和 `announced` 标记各保留 7 天：只有 IndexNow 接受了这次提交（或这次本来没有要提交的 URL），deploy job 才留下 `announced`；下一次发布发现上一次没被接受，就重新提交整份列表。新域名第一次提交时 IndexNow 通常返回 `403 SiteVerificationNotCompleted`（它要先抓到站点根目录的 key 文件），按上面的规则等下一天重试，不用人工补发。
- 定时任务只重建和发布已验收的代码，首页精选和上游目录数据因此每天更新一次。手动发布（下一节）仍是指定某一次源 run 的方式。

## 目标仓模板与手动传递

在另行获准配置目标仓后，每仓复制本目录的 `deploy-pages.yml` 至 `.github/workflows/deploy-pages.yml`，复制 `bundle.py` 至 `scripts/ci/inote-pages/bundle.py`。这两个文件一起审查、一起更新，目标仓无需 web 源码、Bun 或构建依赖。工作流需在目标仓默认分支 `main`，目标的 `INOTE_SITE_URL` 仓库变量须与本批源仓配置中该语言的 origin 一致。实际发布前，目标的 Pages Source 必须设为 **GitHub Actions**，按发布策略保护 `github-pages` 环境，并单独确认域名已获准使用。如无正确的根域名，`github.io/<repo>/` 不是等价预览环境：站点没有为项目子路径构建。

1. 在目标仓 `main` 手动运行工作流，输入同一组源 run 标识，先保持 `deploy=false`（默认）。准备 job 核对固定源仓、工作流路径、事件、分支、SHA、run ID、attempt 和成功状态；只下载 `inote-pages-1-<locale>`。缺包、过期、权限不足或 API 行为不符即失败，不回退到最新产物。勾选 `auto_source` 时忽略四个源 run 输入，改由发布仓按「每日发布」的规则自己解析最新的 `inote-live` 构建；手动触发的自动解析不等待正在进行的构建。
2. 检查目标工作流摘要的 manifest：目标仓、locale、origin、源 SHA/attempt、快照 SHA-256、tar SHA-256。校验器也检查 tar 结构、根路由、首页与一个谱面详情的 `lang` 和 canonical。摘要说明产物通过闸门，不说明任何 Pages 已上线；摘要和 SHA-256 绑定到受信源 `main` 及 GitHub run，不是独立的签名证明。
3. 获准发布后，同一组标识重跑目标的手动 dispatch，这次明确选 `deploy=true`。准备 job 重新验包，只把 `artifact.tar` 上传为**本仓本次 run** 的 `github-pages` artifact；独立 deploy job 调 `actions/deploy-pages`，成功后提交 IndexNow。`auto_source` 解析到新构建时总会部署，解析不到或已发布过则什么都不做。没有跨仓写令牌，九个站点也不是原子发布；若某仓失败，用同一原始包补发。
4. 回滚时用上一个已知正常且还在保留期的源 run 和原快照，重新走校验与审批。源包请求保留 14 天，目标运行内的 `github-pages` 包请求保留 1 天，实际受 GitHub 策略与删除影响。过期后不能从同一 SHA 重新抓目录来冒充原包。

### 等待 Pages 同步

- `deploy_wait_minutes` 默认 `10`，允许 `10`–`60`，只在 `deploy=true` 时生效。`actions/deploy-pages` 把等待上限固定在 10 分钟，到点会主动取消部署；实测同一个包曾连续十多次停在 `syncing_files` 被取消，而换一次部署身份后几十秒就完成，所以需要更长的窗口来区分「慢」和「卡住」。
- 大于 `10` 时模板不调用 `actions/deploy-pages`，改用同一组 GitHub API 做同样的事：取默认 audience 的 OIDC 令牌，`POST /repos/{owner}/{repo}/pages/deployments`（`artifact_id`、`pages_build_version`、`oidc_token`），再轮询部署状态。`succeed` 算成功；终态错误状态直接失败；超过等待上限或连续 10 次查询出错才取消部署。响应里没有部署 ID 时沿用官方 action 的做法，用本次提交 SHA 查询。
- deploy job 的超时是等待上限加 10 分钟，在准备 job 算好再传给 deploy job（Actions 表达式没有算术运算）。包、校验和权限与默认路径完全相同。

### 跨仓权限和实测门槛

- `prepare` 的本仓 `GITHUB_TOKEN` 仅有 `contents: read`，用于读取本仓校验器、本仓上一次的发布记录，并在未配置源读取凭证时尝试读取公开源仓的 run 和 artifact；九站的历次实际发布都用的是这个默认令牌。模板不假定它能读私有仓。如果两条读取路径任一被拒，停止。经批准才配置 `INOTE_SOURCE_ACTIONS_READ`，最小权限为仅源仓 `AdingApkgg/inote` 的 `Actions: read`（例如短期 fine-grained PAT），不要授任何跨仓写权限。源凭证只传给校验 API 和下载步骤。目标只有独立的 deploy job 拿本仓 `pages: write` / `id-token: write`。
- 本地归档夹具不等于 GitHub 托管构建、跨仓读取或 Pages/OIDC 已验证。首次用获准的非生产目标跑完整构建、只读取包，再单独试部署。测每个 locale 的 tar、压缩体积与耗时：校验器的 10 GB 是归档格式门槛，不代替 Pages 的站点配额或 GitHub runner/Artifacts 的容量、时限。不要用以前的多语言整站大小推断现在的九个包。
- 部署冒烟：访问站点 `/`、`/charts`、`/charts/<shortid>`，确认刷新和客户端导航都通，HTML `lang` 正确（`zh-CN` / `zh-Hant` 等），canonical 与 sitemap 指向本站根路径，hreflang 与语言切换指向对应站点的同一路径。确认 `/<locale>/charts` 没有可用的重复页面，robots 引用本站 sitemap，未知路径返回正确的 404；静态资源与 RSC 请求用本站根路径。域名、TLS 与上述 URL 的业务验收另做，不以一次 deploy 成功替代。

### 新 origin 上线前

- 站点用新的 origin 提供服务之前（加语言站、换域名），先把这个 origin 加进按 Origin 放行的各处，再开始发布。已经上线再补，就要多清一次缓存（见下一条）：
  - R2 桶 `astrodx-charts` 的 CORS 允许列表（`cf r2 buckets cors get astrodx-charts` 查看，`cors update` 修改）。谱面封面、音频和视频从 `astrodx-charts.saop.cc` 以 CORS 模式加载，浏览器按请求的 `Origin` 精确匹配；不在列表里的 origin 拿不到 `Access-Control-Allow-Origin`，谱面页试玩、导出和封面绘制都会失败。
  - 启用统计时，同步更新[共享采集服务](../../../ops/shared-umami/Caddyfile)的 `@send` 来源列表。测试 POST 预检应返回 204，且只包含一个与来源完全相符的 `Access-Control-Allow-Origin` 头。
  - Artalk 服务端的 `trusted_domains`（改完要重启才生效），否则评论和留言板读不到配置。
- Cloudflare 对这些媒体按请求 `Origin` 分变体缓存 30 天。origin 还没放行时，访客的请求会留下不带 CORS 头的变体，事后加进列表也不会立刻生效：按 URL 清缓存清不掉这类变体，要带上请求头清——`{"url": "https://astrodx-charts.saop.cc/<路径>", "headers": {"Origin": "https://<origin>"}}`——或者 Purge Everything。2026-12-14 八个语言站的谱面媒体就是这样修复的。
- 验证用 GET，HEAD 不经过缓存：`curl -sS -D - -o /dev/null -r 0-0 -H 'Origin: https://adxdls-en.saop.cc' https://astrodx-charts.saop.cc/0/10/track.mp3` 应返回 `access-control-allow-origin: https://adxdls-en.saop.cc`。

## 本地夹具

在源仓根目录运行：

```bash
PYTHONDONTWRITEBYTECODE=1 python3 -m unittest discover -s scripts/ci/inote-pages -v
actionlint .github/workflows/build-inote-pages.yml scripts/ci/inote-pages/deploy-pages.yml
python3 scripts/ci/inote-pages/workflow_harness.py .   # 需要 PyYAML
```

`workflow_harness.py` 用桩 `gh`、`sleep` 和本地 HTTP 服务把两个工作流里新增的 `run` 脚本真跑一遍（解析构建、错峰、等待上限、IndexNow 记录与提交、源仓的标签解析），不访问 GitHub。

## 可放入各目标仓 README 的简介

> 此仓仅发布 inote 的 `<locale>` 语言站。站点为 `<该语言已批准的 HTTPS origin>`，路径从 `/` 开始。源码、目录数据及署名/授权信息见 [AdingApkgg/inote](https://github.com/AdingApkgg/inote) 的 README、`LICENSE` 与 `LICENSE-DATA`。发布从该源仓一次已成功的 `main` 构建取本站包，通过本仓 Actions 手动选择 `deploy`；默认只验包。每天北京时间 04:30 起本仓 Actions 自动检查源仓 `inote-live` 标签的最新构建，有新构建才部署，并向 IndexNow 提交本站 URL。回滚使用仍未过期的上一个已知正常源 run（连同原 SHA、attempt 与快照摘要），不重新抓取数据。
