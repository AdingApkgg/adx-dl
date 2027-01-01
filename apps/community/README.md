# AstroDX 自制谱社区站

设计：`docs/superpowers/specs/2026-09-28-community-foundation-design.md`（本机文件）。

## 本机开发

```bash
cd apps/community
docker compose -f compose.dev.yaml up -d   # PG 18（127.0.0.1:55432）和 Valkey 9.2（127.0.0.1:56379）
cp .env.example .env && ops/fill-secrets.sh  # 补上随机密钥（只打印变量名）；再填 Google 的两项，见下
bun run db:migrate
bun run dev                                # http://localhost:5373
bun run worker                             # 另开一个终端：注销的清除、每天的补投和过期会话清理、QQ 机器人都在这里
```

### 账号相关的配置

- 随机密钥（`BETTER_AUTH_SECRET`、`QQ_CODE_HMAC_KEY` 等）：`ops/fill-secrets.sh` 只填还空着的项，已有的不动，只打印变量名。
- Google：在 Google Cloud Console 建一个 OAuth 客户端（类型选 Web application），
  Authorized redirect URIs 填 `http://localhost:5373/api/auth/callback/google`，把 Client ID 和 Secret 填进 `.env`。
- Turnstile：`.env.example` 里已经是 Cloudflare 官方的测试密钥（总是通过），本机不用改。
- QQ：本机用 `QQ_SENDER=console`，验证码直接打印在 `bun run dev` 的终端里，不需要机器人。
  要接真的 NapCat，把 `QQ_SENDER` 改成 `napcat` 并填上 `NAPCAT_*` 四项，再跑 `bun run worker`
  （它负责自动通过好友申请、每分钟检查机器人是否在线）。NapCat 的部署在 1d。
- 浏览器一定用 `http://localhost:5373` 打开：通行密钥不认 `127.0.0.1`。

## 公开隐私说明

`/privacy`、`/en/privacy`、`/ja/privacy` 无需登录即可阅读，首页和登录页都提供入口，待注销用户也能访问。
生产环境必须在 `.env` 填写 `PUBLIC_CONTACT_EMAIL`，该邮箱会公开展示在页面上；本机开发可不填。
Google OAuth 的生产首页应介绍当前开放的功能并链接隐私说明。

## 在线写谱与投稿

登录后在谱面工作台点「在线写谱」进入 `/me/charts/new?studio=1`。已有谱面可从上传页拖入
单个 ADX / ZIP，或一起拖入 TXT 和可选的音乐、曲绘、视频，再点「编辑这份谱面」。

- **桌面分栏**默认平分编辑区和预览。拖动分隔条调整宽度，或点「文件」左边的三个按钮切换比例。
  浏览器会记住选择。双击分隔条恢复平分。键盘选中分隔条后可用左右键微调，按住 Shift 加大步长，Enter 平分。
  要收起站点导航，点右上角的「专注模式」，按 Esc 退出。
- **手机分屏**时，竖屏上下拖动预览下方的横条调高度。横屏左右拖动中间的竖条，向左放大预览，向右加宽编辑区。
  同一浏览器会在本站分别记住竖屏、横屏和桌面的比例。双击分隔条只恢复当前布局的默认比例。选中分隔条后也可用对应的方向键微调，按 Enter 恢复。
  键盘弹出或空间变小时会临时限制预览大小，空间恢复后用回上次的比例。
- **手机录入**时，新建空白谱面默认打开圆盘。点数字放置音符，再点一次移除。同一格可以放多个音符。
  开启「自动进格」可连续录入。圆盘、网格和源码默认都能边写边看预览。暂停时预览跟随打点或光标，播放时改谱不会打断试听。
  点「预览」收起或展开画面，点「试听」从当前拍开始播放。要看大图或调速，点播放器旁的「放大预览」，点「继续编辑」回到原来的工具和拍位。
- **源码、网格和圆盘**共用同一份 UTF-8 文本。每格对应一个逗号，支持 Tap、Break、单拍 Hold 和 B 区 Touch。
  在网格或圆盘内用左右键移动，用数字键 1–8 打点。复杂记号可跳回源码修改。
  开头为 `(BPM){细分}` 时，点「文件」或底部的节拍信息调整起始节拍。
- **试听**用 Ctrl / ⌘ + Enter 从光标播放，「定位到源码」跳回播放位置。预览时间含四拍预备，
  音乐时间会扣除预备并加上 `&first`。解析器会报告不支持的记号，游戏端兼容性需另行验证。
- **本机草稿**用 Ctrl / ⌘ + S 保存到当前账号的 IndexedDB，可保存未完成或存在错误的谱面。
  新开浏览器或清理站点数据前请导出。TXT 只含谱面，ZIP 会保留支持的素材并使用标准文件名。
  含额外文件或同类素材不止一个的包无法直接编辑，仍可走原包上传流程。
- **投稿**前点「用于投稿」在本机打包，回到原表单核对资料。窄屏下从「文件」进入。仅在确认发布后上传。
  编辑中的草稿不能提交旧包，发布结果未确认的草稿沿用原内容重试。

交互参考 [MajdataEdit](https://github.com/LingFeng-bbben/MajdataEdit)、
[Web mai Chart X](https://github.com/Susuy0725/web-mai-chart-x)
和 [majdata-web](https://github.com/mr-eRrion/majdata-web)。解析、渲染和归档使用仓库现有引擎与 Worker。

## 检查和测试

```bash
bun run check        # lint、编译文案、生成路由类型、类型检查、单元与集成测试（需要 compose.dev 的服务在运行），最后是交互测试
bun run test:dom     # 只跑交互测试（vitest）
bun run build
bun run test:http    # 启动构建产物，做页面和接口的 HTTP 级测试，并检查构建产物只 import 生产依赖
```

`test:http` 启动的构建产物用同一个 Valkey 的 1 号库（每次启动前清空）：`napcat:health`、`rl:*` 是固定的键名，
和开发服务器（0 号库）共用会互相串。

部署和备份的 shell 脚本（`deploy.sh`、`ops/*.sh`）的测试在 `test/ops`：把脚本拷进临时目录，`PATH` 最前面放一组假的
`git`、`docker`、`curl`、`pg_dump`、`restic`（`test/ops/fake-commands.ts`），只看脚本按什么顺序调了什么，不连 Docker、
不碰数据库。`check` 和 `test` 脚本都跑它们。

集成测试默认连 `compose.dev.yaml` 起的测试库 `community_test` 和 Valkey；
用 `TEST_DATABASE_URL`、`TEST_REDIS_URL` 可以改。

`test` 和 `check` 使用 Bun 的 `--isolate`。每个调用 `resetTestDatabase()` 的文件都会独立重建测试表并重新跑迁移，
避免其他文件留下的存储策略、任务和维护锁干扰测试。同一文件内的用例仍共享数据，用户和 QQ 号要用随机值。
`TEST_DATABASE_URL` 必须指向名字以 `_test` 结尾的专用测试库。不要在同一个库上并行跑多轮测试。
测试不连外网：Google、Cloudflare、NapCat 都用替身或本机起的假服务。

要投递任务的测试用 `testSender()`（`src/server/testing/test-boss.ts`）：它在测试库重建之后再建 pg-boss 的表和队列
（重建会删掉整个 pgboss schema）。测试里不启动 worker，清除任务的处理函数直接调用。

数据库在远端（比如经 SSH 隧道）时往返慢：`test`、`check`、`test:http` 脚本已经带了 `--timeout 30000`，单独跑某个测试文件时也加上。

交互测试（页头、设置面板、语言切换、语言不一致提示、toast）在 `test/dom`，用 vitest 在 happy-dom 里点和按键，
配置是 `vitest.config.ts`（不用 `vite.config.ts`，那里的插件不该在测试里跑）。vitest 跑在 Node 上，用 Node 24
（vitest 要求 ^22.12、^24 或 >=26），CI 也用 24。其余测试照旧用 `bun test`：脚本只给它 `src`、`test/ops` 和 `test/http` 这几个路径，它扫不到 `test/dom`；
在这个目录下直接跑不带参数的 `bun test` 会把交互测试也拉进来，跑不通。

## Valkey

开发、CI、隔离验收和生产配置共用 Valkey。保留 Compose 服务名 `redis`、`REDIS_URL`、
`TEST_REDIS_URL`、`redis://` 和就绪检查字段 `redis`，现有 Bun 客户端和服务发现无需改动。
用 `docker compose exec -T redis valkey-cli INFO server` 核对 `server_name` 和 `valkey_version`。

Compose 中缓存上限为 256 MiB，沿用 `allkeys-lru`，不启用 RDB 或 AOF。替换实例会重置在线人数、限流计数和未用的验证码，
登录会话仍在 PostgreSQL。上线前确认无外接持久化卷，按正式发布流程切换，不直接加载旧 Redis 8 的数据文件。
正式部署在切换应用前单独执行缓存服务的 Compose 更新，等待健康检查，并通过 `INFO server` 确认运行的是 Valkey。
`--verify-current` 只读检查缓存身份。若需回退到旧部署脚本，旧脚本不会切换缓存，须在原 Compose overlay 下单独核对和处理。
详见 [Valkey 迁移说明](https://valkey.io/topics/migration/)。

## 目录约定

- `src/server`：Hono 应用、接口、数据库、Valkey、任务队列。
- `src/client`：React Router 应用。**不能引用 `src/server`**（Biome 会报错），
  例外是 `import type` 自 `@/server/api/app-type` 和 `@/server/auth/auth-type`（都只有类型）。
- `src/shared`：两边都要用的代码，不能引用 `src/server` 和 `src/client`，
  例外和 `src/client` 一样：`import type` 自 `@/server/api/app-type` 和 `@/server/auth/auth-type`（都只有类型）。
- `src/worker`：pg-boss 的 worker 进程，和网页用同一个镜像。
- `src/paraglide`：Paraglide 编译出的文案函数，不入库，不要手改。

## 多语言

- 文案在 `messages/{zh,en,ja}.json`，以 `zh.json` 为准。键只用小写字母、数字和下划线，按功能加前缀（如 `settings_profile_title`）。
- 代码里 `import { m } from "@/paraglide/messages.js"`，调用 `m.settings_profile_title()`；带参数的写成 `m.reply_count({ count })`。
- `bun run dev` 和 `bun run build` 会自动编译文案；`bun run check`、`bun run test` 会先跑 `bun run i18n`。
- 改了文案要重启 `bun run dev`：用 Bun 跑 Vite 时，Paraglide 的热更新不生效（opral/paraglide-js#609）。
- 漏翻译不会报类型错误，`src/shared/i18n/messages.test.ts` 会检查三种语言的键和参数是否一致。
- 切换语言一律整页跳转。服务端渲染只用 `react-dom/server.edge`（原因写在 `src/client/entry.server.tsx`）。

## 界面

- 社区使用 Cloudflare 官方 [Kumo](https://github.com/cloudflare/kumo) 组件与语义主题，Tailwind 4 负责布局。界面入口是 `src/client/app.css`，扫描范围为 `src/client` 和 Kumo 的组件源码。
- 业务表单和弹层复用 `src/client/components/ui/` 下的 Kumo 适配组件，保留浏览器的原生表单语义和 React Router 链接。Kumo 尚未封装的控件使用其导出的 Base UI primitives；操作和状态图标统一用 `@phosphor-icons/react`，品牌标志和业务图形不替换。文案通过 Paraglide 提供。
- 深浅色、强调色和减少动效沿用原有的浏览器设置。防闪烁脚本在首绘前同步 Kumo 的 `data-theme`、`data-mode`；主题挂在 `<html>` 上，弹层和通知也继承同一套语义色。切页、反馈、进度和自有弹层使用 `motion/mini`，Kumo 控件保留自带动效。减少动效同时覆盖两者；动画不替代业务状态、焦点或可访问性语义。
- 页面按官方 [Kumo 设计规则](https://github.com/cloudflare/kumo/blob/main/skills/kumo-design/SKILL.md) 收敛：正文、操作和数据为 14px，标题采用 24/20/16px 的语义层级；不增加字距，不用粗体堆层级，不对悬停颜色做过渡。手机输入框保留 16px，避免 iOS 聚焦自动放大。
- 信息按任务分组，说明紧跟对应标题或字段。表格筛选、结果和行操作保持在同一区域，不叠放 `LayerCard`；空结果、加载、服务不可用和权限状态分别表达，不把错误伪装成空列表。
- 桌面左栏独立滚动，手机保留底部导航与更多菜单。菜单关闭后将键盘焦点交还入口。
- 运行时外置依赖由 `dependencies` 提供，构建产物依赖由 `test/http/build-output.test.ts` 检查。

## 账号

- Better Auth 1.7.6 挂在 `/api/auth/*`，配置全在 `src/server/auth/auth.ts`。`better-auth` 和
  `@better-auth/passkey` 必须同版本、精确锁版本，一起升级。
- 会话只存 PG，不给 Better Auth 配 Valkey 缓存：Valkey 满了会淘汰键，可能只丢掉"这个用户有哪些会话"那个键，
  之后"退出其他设备"、删除用户就作废不了缓存里的旧会话（已经撤销的会话照样能用），而撤销必须立即生效；
  Valkey 断线时还会全站 401。代价是每个带 Cookie 的请求多查一次 PG。
- 往 Better Auth 的表（`src/server/db/schema/auth.ts`）加列：列要可空或带默认值，并同步改
  `src/server/auth/fields.ts`（或插件的 `schema`）。Better Auth 启动时会逐列比对，对不上时所有认证请求都会失败。
- 登录方式列表、登录设备和踢下线用我们自己的 `/api/v1/me/*`；Better Auth 自带的会话列表、改资料等接口都关掉了
  （`disabledPaths`）。
- 敏感操作（解绑、绑定新的登录方式（Google、QQ）、删除或添加通行密钥、踢下线、退出其他设备）要求 10 分钟内刚登录过，错误码 `REAUTH_REQUIRED`，
  前端引导用户重新登录一次。
- Cookie 前缀 `adxc`、通行密钥的 rpID（站点域名，线上是 `adxc.saop.cc`）上线后都不能改：改了所有人要重新登录，
  已有的通行密钥全部失效。以后要是换域名，所有人都得重新添加通行密钥。
- 新账号只能通过已启用的 OAuth、邮箱验证码或 QQ 验证码创建。密码、验证器和通行密钥用于已有账号登录，
  新增这些登录方式需要先登录；匿名请求不能申请或核验通行密钥注册挑战。
- Turnstile 用真实密钥时，服务端核对 siteverify 带回的 `hostname`（必须是 `PUBLIC_ORIGIN` 的主机名）和 `action`
  （见 `src/shared/turnstile-actions.ts`）；Cloudflare 的测试密钥回的是 `example.com`、没有 action，不核对。
- 换 Google 令牌这一步最多等 10 秒（`src/server/auth/google-timeout.ts`）：Better Auth 自己不设超时，g510 的代理出问题时
  回调会一直挂着。超时后跳回登录页，地址带 `error=invalid_code`。

## 资料和注销

- 昵称在 `user.name`，简介和"引导页看过没有"在 `profiles` 表（第一次写入时才建行）。规则在 `src/shared/nickname.ts`、
  `src/shared/bio.ts`，前后端共用。个人主页 `/u/<数字公开编号>` 公开、允许收录，旁边总显示数字公开编号（昵称可以重名）；
  注销中的账号例外：只显示"该用户正在注销"的占位页和用户 id，不公开昵称和简介，页面 `noindex`。
- 新用户登录后先到 `/onboarding`：确认昵称、选填简介。还没有备用登录方式时，可添加通行密钥或前往账号设置的登录方式区。
  不强制绑定，点"完成"或"以后再说"后不再显示。
- 注销（`POST /api/v1/me/deletion`）要求 10 分钟内刚登录过，还要照着输入自己的用户 id。发起后账号立即进入
  "注销中"、所有会话失效，并投递一个 `user.purge` 任务：没有内容的账号立即清除，有内容的保留 7 天，期间重新登录
  可以撤销（`/account-deletion`）。冷静期里除了注销提示页和隐私说明，页面都跳到注销提示页；`/api/v1/*` 只放行
  `GET /api/v1/me`、`DELETE /api/v1/me/deletion`、`GET /api/v1/meta`、`GET /api/v1/login-options`、
  `GET /api/v1/users/:id` 五个请求（`HEAD` 同 `GET`），其余一律 403 `ACCOUNT_PENDING_DELETION`；Better Auth 里改账号的
  7 个接口（绑定、解绑、添加 / 改名 / 删除通行密钥、绑定 QQ，见 `src/server/auth/account-rules.ts`）也一样，登录和退出
  不受影响。白名单在 `src/server/middleware/pending-deletion.ts`。
- 以后的模块（谱面、论坛……）有用户数据时，在 `src/server/services/user-deletion.ts` 的 `DELETION_HANDLERS` 里加一个
  处理器：`hasContent` 决定要不要冷静期，`purge` 在清除的事务里执行，必须能重复执行。内容表指向作者的外键用
  `ON DELETE SET NULL`（spec 第 9.2 节）；`user-deletion.test.ts` 会检查所有指向 `user` 的外键都是 CASCADE 或 SET NULL。
- 最终清除在一个事务里：锁住用户行、确认"注销中且到了清除时间"、依次调处理器、删 profiles、删用户行（会话、绑定、
  通行密钥由外键级联删除）。撤销和清除都以这一行和数据库的时钟为准，所以同一个任务跑几遍、撤销和清除撞在一起都不会出错。
- `user.purge` 失败会按退避重试 8 次（约 3 到 4 小时），每次失败记 `user_purge_failed`（带用户 id），重试用完进死信队列
  `user.purge.dead`。worker 每天东八区 04:47 跑一次 `user.purge.sweep`：死信队列里有任务就记 `user_purge_dead_letters`；
  清除时间过了一小时还在"注销中"、又没有排队或执行中的清除任务的账号（任务进了死信、超过了保留期、被误删），重新投递一次
  `user.purge`，记 warn `user_purge_requeued`（只有数量）。所以一直清除失败的账号每天会再进一次死信。修好原因后，第二天的
  补投会接着清除；死信里的旧任务用 pg-boss 的 `redrive` 放回 `user.purge` 或者删掉都行（清除按用户行判断，多出来的任务什么也不做）。
- "至少保留一种登录方式"除了钩子里的检查（400 `LAST_LOGIN_METHOD`），数据库里还有一个提交时检查的约束触发器
  （迁移 `0003_login_method_guard.sql`），挡住两个并发的删除把人删到 0 种；撞上的那个请求得到 500。

### 用户数字公开编号（迁移 0013）

- 用户与谱面使用各自独立的自增序列，均从 1 开始。现有用户按 `created_at, id` 顺序补号；
  新注册由数据库触发器在同一事务中分配。序列允许事务回滚产生空号，不承诺连续无缺口。
- `user_public_ids` 不设用户外键，注销后永久保留编号；内部 10 位 ID、会话和文件归属继续沿用。
  新内部 ID 至少有一个字母；迁移分配会跳过极少数历史纯数字短 ID，防止旧地址歧义。
- `/u/<旧短 ID>` 在确认账号仍存在后临时跳转到数字地址，保留语言与查询参数，响应 `private, no-store`；
  API 两种 ID 均兼容。主页、个人资料、导航、谱面作者和注销确认显示数字编号。
- `user_public_id` 事实只含内部用户 ID 与公开编号，沿用加密外部日志；公开主页等待编号事实持久导出。
  新注册首次读 `/me` 会触发已有日志屏障；既有账号无需重复导出。注销不抹除编号预约。
- 恢复旧快照时，先用外部已验证事实为缺失或已删除的用户保留编号，再重放注销，最后给存活的旧用户补号。
  新补号须从目标数据库导出后才 OPEN。未知快照编号事实不能借恢复导出，恢复保持关闭。
- **首发切换需停止旧 web/control/media 读者**，再迁移并用新版本导出日志，之后启动新进程。
  旧版本不能识别 `user_public_id` 事实，导出后不可直接降级到旧日志读者。
- 发布前集中检查迁移补号/并发注册、
  原用户链接/语言/分享/删除状态、登录与注销、签名日志读回及旧快照恢复；确认生成器元数据与 schema 无漂移。

## 发布时校验官方谱面

服务端逐个比对 `maidata.txt` 的难度指纹。任一难度命中官方谱库索引时，发布返回 `CHART_OFFICIAL_NOTATION`，草稿仍可修改。
对照只使用谱文，忽略标题、署名、难度槽、首拍偏移和常见排版差异。配图、音频和视频继续走各自的文件校验。

索引使用仓库中带上游来源的主站谱文，只在社区应用中保存指纹。更新主站曲库谱文后，从仓库根目录运行
`bun run apps/community/ops/charts/generate-official-chart-index.ts`，一并提交更新的索引。CI 以 `--check` 检查索引一致性。
命中范围由索引收录和谱文规范化规则决定。

## 自制谱后台（迁移 0014）

社区站后台入口是 `/dash`，支持现有语言前缀，与 web 主站的 Dash 独立。
包含概览、用户列表、公开谱面下架，以及只读的运行与备份状态。

- 管理员由 `COMMUNITY_ADMIN_PUBLIC_IDS` 配置数字公开用户编号，逗号分隔，默认空值拒绝所有访问。
  当前首批管理员选定为用户 `1`，正式发布时配置 `COMMUNITY_ADMIN_PUBLIC_IDS=1`。
  只有仍处于正常状态的登录账号可访问；菜单标记仅用于显示，每个后台 API 都重新鉴权。
- 用户列表只显示公开编号、昵称、头像、账号状态、注册时间和谱面数量，不显示登录身份或会话信息。
  谱面列表只包含当前公开内容及已下架的公开快照，不提供私有草稿或原始文件读取权限。
- 下架需最近登录、填写原因并明确确认。记录操作人、原因、时间及当时的公开信息；首次决定保持不变，首版不提供撤销。
  下架停止公开页面、资源和下载访问，并阻止原谱面重新发布，作者仍可编辑私有草稿。
  日志持久导出完成前不显示下架确认成功；旧备份及注销保留重放也不得恢复已下架内容。
- 运行状态只提供依赖、角色心跳、队列、日志和维护状态，不提供执行命令或任务的入口。
  缺失角色心跳显示未知。备份状态由真实备份流程写入；没有记录或运行状态超过 30 分钟时显示未知，失败保留上次成功证据。
  数据量是清单中的原件与两份数据库 dump 的逻辑总大小，不是 restic 仓库占用。
  恢复快照时将遗留的运行中状态作废为未知；成功备份记录也不代表已完成恢复演练。
- 页面与接口禁止缓存和搜索收录。迁移和 schema 生成器元数据须在发布前集中核对。
  **首次发布前停止旧 web/control/media 日志读者，再迁移并切换兼容新增 moderation 事实的进程。**
  新事实导出后不可直接降级到不识别它的旧版本。

日常开发不运行测试、构建或浏览器验收；发布前集中验证权限及数据路由、下架和并发重试、
所有公开资源路径、旧快照与保留重放、备份失败/并发/过期状态，以及管理员与普通用户的真实浏览器流程。

## 数据库迁移

```bash
bun run db:generate                        # 改了 src/server/db/schema 之后生成 SQL 迁移（写到 src/server/db/migrations），提交进仓库
bun run db:generate --custom --name <名字>  # 只能手写的 SQL（触发器这类）：生成一个空的迁移文件，把 SQL 写进去
bun run db:migrate                         # 执行 Drizzle 迁移，建好 pg-boss 的表和队列（src/server/jobs/queues.ts）
```

迁移只做向后兼容的改动（spec 第 9.3 节）。队列也在 `db:migrate` 里建：部署时 web 和 worker 同时启动，
web 投递的队列必须已经在了。worker 启动时也会调一次 `ensureQueues`，但不能代替 `db:migrate`：两个进程同时起，
pg-boss 的表和队列还没建好时，web 的 `jobs` 就绪检查不过，`/readyz` 返回 503。已经存在的队列不会被改，
改队列的选项要另写一次性的 `updateQueue`（`policy` 改不了）。

**升级 pg-boss 要单独部署一次，先备份。** 它的 schema 只往上迁（12.35.0 是第 43 版，12.43.0 是第 49 版）：`db:migrate` 和 worker 启动时会把库里
的 schema 升到新版本，但没有降级。升级之后再回滚到旧代码，网页进程的发送端会报 `pg-boss database requires migrations`
（`/readyz` 的 `jobs` 不过，注销投递不了），worker 则是旧代码跑在新 schema 上。这样的部署出了问题只能往前修，或者从备份恢复。

## 统计（Umami）

- Arch 用[共享 Umami](../../ops/shared-umami/README.md)，通过社区 Docker 网络上的别名 `umami` 提供服务。管理后台 `https://adxc-umami.saop.cc` 受 Cloudflare Access 保护。
- 内置 `umami` 仅供独立部署或回退使用，需显式选择 `standalone-analytics` profile。共用网络时只能保留一个提供 `umami` 别名的活动实例。
- 统计脚本和上报都走本站：页面里是 `<script src="/_s/script.js" data-host-url="/_s">`，tracker 把上报发到
  `data-host-url` 加 `/api/send`，也就是 `/_s/api/send`。Hono 只转发这两个地址给 `UMAMI_INTERNAL_URL`
  （`src/server/middleware/umami.ts`）：Umami 的登录、管理接口不经主站暴露。转发时访客 IP 取自 `CF-Connecting-IP`，
  Cookie、Authorization 不转发；上游的 Set-Cookie、CSP 不带回来。
- 开关是 `UMAMI_WEBSITE_ID`：空着时页面里没有脚本，`/_s/*` 返回 404，站点照常运行。在 Umami 后台建好网站以后，把网站 ID
  填进 `.env`，再 `docker compose up -d web`。
- 不记查询串和 `#` 后面的内容（`data-exclude-search`、`data-exclude-hash`），只在本站的域名上记（`data-domains`）。
- 自定义事件只有两个（spec 第 11.6 节），都不带用户 id 和任何个人信息：`login`（`{ method: "google" | "qq" | "passkey" }`）
  和 `onboarding_done`。登录成功以后是整页跳转，登录方式写在新地址的 `#login=…` 里，落地页的 `LoginEvent` 上报一次，
  再把它从地址里去掉（`src/client/lib/analytics.ts`、`src/client/components/login-event.tsx`）。

## 环境变量

`.env.example` 是完整的清单，每一项都有说明；`test/ops/env-example.test.ts` 检查应用读的、`compose.yaml` 用到的变量都在里面。
随机密钥由 `ops/fill-secrets.sh` 生成（只填空着的项，只打印变量名）。所有密钥在密码管理器里另存一份。

| 变量 | 本机开发 | g510（`compose.yaml`） | 谁来填 |
|---|---|---|---|
| `PUBLIC_ORIGIN` | `http://localhost:5373` | `https://adxc.saop.cc` | 手填 |
| `PUBLIC_CONTACT_EMAIL` | 可选 | 必填：公开展示在 `/privacy` 的联系邮箱 | 用户 |
| `DATABASE_URL`、`REDIS_URL` | `compose.dev.yaml` 的地址 | compose 给出容器网络里的地址 | — |
| `PORT`、`HOST` | 默认 `127.0.0.1:3000` | 镜像里是 `0.0.0.0:3000` | — |
| `BETTER_AUTH_SECRET` | 必填 | 必填，上线后不能换（换了所有人要重新登录） | `ops/fill-secrets.sh` |
| `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` | 开发用的客户端 | 可复用社区站已有客户端，核对生产回调地址 | 用户 |
| `TURNSTILE_SITE_KEY`、`TURNSTILE_SECRET_KEY` | 官方测试密钥 | 真实密钥（域名 `adxc.saop.cc`） | 用户 |
| `HTTPS_PROXY` | 可选：本机连 Google 的代理 | 不填；用 `OUTBOUND_HTTPS_PROXY` | 用户 |
| `QQ_SENDER` | `console` | compose 定为 `napcat` | — |
| `QQ_CODE_HMAC_KEY` | 必填 | 必填 | `ops/fill-secrets.sh` |
| `NAPCAT_ACCESS_TOKEN` | `QQ_SENDER=napcat` 时 | 必填；也用来写 NapCat 的配置 | `ops/fill-secrets.sh` |
| `NAPCAT_BOT_QQ` | `QQ_SENDER=napcat` 时 | 必填：社区站专用的机器人小号 | 用户 |
| `NAPCAT_HTTP_URL`、`NAPCAT_WS_URL` | `QQ_SENDER=napcat` 时 | compose 给出 | — |
| `UMAMI_WEBSITE_ID` | 可选 | Umami 后台建好网站以后填，空着就不统计 | 用户 |
| `UMAMI_INTERNAL_URL` | 设了网站 ID 时 | compose 给出 `http://umami:3000` | — |
| `NAPCAT_WEBUI_TOKEN` | — | 必填：NapCat WebUI 第一次启动时的登录令牌 | `ops/fill-secrets.sh` |
| `POSTGRES_PASSWORD` | — | 必填，只在库第一次启动时生效，之后不能改 | `ops/fill-secrets.sh` |
| `UMAMI_DB_PASSWORD` | — | 同上（`ops/postgres-init/10-umami.sh` 建角色时用） | `ops/fill-secrets.sh` |
| `UMAMI_APP_SECRET` | — | 必填 | `ops/fill-secrets.sh` |
| `OUTBOUND_HTTPS_PROXY` | — | `http://host.docker.internal:20171`（宿主机上 v2rayA 的 HTTP 入口），空着就不用代理 | 用户 |
| `BACKUP_REPO_DIR` | — | restic 仓库在宿主机上的绝对路径 | 用户 |
| `RESTIC_PASSWORD` | — | restic 仓库的密码，同时存进密码管理器 | 用户 |

## 部署（g510）

`compose.yaml`（项目名 `astrodx-community`）里的服务：

| 服务 | 镜像 | 宿主机端口 | 说明 |
|---|---|---|---|
| `web` | 本仓库构建的 `astrodx-community:latest` | `127.0.0.1:12703` | 主站，cloudflared 把 `adxc.saop.cc` 转到这里 |
| `worker` | 同上 | 无 | pg-boss 任务和 NapCat 事件；停机最多等 45 秒（`main.ts` 自己等 30 秒） |
| `migrate` | 同上 | 无 | `profiles: [tools]`，`deploy.sh` 里 `docker compose run --rm migrate` |
| `napcat-config` | 同上 | 无 | NapCat 启动前按 `.env` 写它的 OneBot 配置，写完就退出 |
| `napcat` | `mlikiowa/napcat-docker:v4.18.32` | `127.0.0.1:12705`（WebUI） | 社区站专用的机器人；HTTP 3000、WebSocket 3001 只在内部网络 |
| `umami` | `ghcr.io/umami-software/umami:3.5.0` | `127.0.0.1:12704` | `standalone-analytics` 回退端口。共享部署使用独立 Compose 的 18302 |
| `postgres` | `postgres:18` | 无 | `community`、`umami` 两个库，数据在卷 `pgdata` |
| `redis` | `valkey/valkey:9.2.2-alpine` | 无 | 不持久化 |
| `backup` | `ops/backup/Dockerfile`（postgres:18 加 restic） | 无 | `profiles: [tools]`，systemd 定时器每天跑 |

- 端口一律只绑 127.0.0.1：g510 上的 cloudflared 跑在宿主机上，经回环地址连进来。绑到 0.0.0.0 等于让局域网绕过
  Cloudflare，还能自己带 `CF-Connecting-IP` 冒充访客的 IP（限流和登录设备都认这个头）。g510 上给 astrbot 用的 napcat
  容器（WebUI 在宿主机的 6099）和这里的 `napcat` 互不相干。
- **正式部署**：在仓库根目录检出要发布的 `main` 提交，执行 `python3 scripts/remote/community-deploy.py`。
  协调器通过 SSH 启动可断线续跑的任务。生产机拉取源码，用专用 BuildKit 构建应用镜像，再迁移和切换。
  备份由独立定时任务运行，备份镜像单独维护。
  BuildKit 限用 2 个 CPU 核心、3 GiB 内存，不分配 swap，并保留自己的缓存。在限额无效或启动余量不足时停止发布。
  Git、BuildKit 和构建步骤使用生产主机已有的出站代理。默认 `http://127.0.0.1:20171`，可在生产主机的发布环境用
  `COMMUNITY_BUILD_PROXY` 覆盖。发布检查本机 `/readyz`、工作进程、公开首页和 API。
  `.serving-revision` 表示已切换版本，`.deploy-revision` 表示最近一次通过验证的版本。HTTP 检查失败可从
  `.release-status.json` 查看状态，保留上次通过的版本和回滚镜像。发布期间持有部署锁。
  `--verify-current` 只复验当前运行版本，`--status <发布 ID>` 查询断线后的结果。
  回滚到已确认与当前迁移兼容的版本时，明确检出提交并用 `--no-pull` 执行。详见
  `docs/verification/community-headless-e2e.md`。
- `/readyz` 只回答本机的探针：带 `CF-Connecting-IP` 的请求（经 Cloudflare 来的）一律 404。
- **访问 Google 的代理**：`.env` 里 `OUTBOUND_HTTPS_PROXY=http://host.docker.internal:20171`，compose 把它作为
  `HTTPS_PROXY` 交给 web，`extra_hosts` 让容器里认得 `host.docker.internal`。不在 `.env` 里直接写 `HTTPS_PROXY`：
  执行 docker compose 的 shell 里要是设了同名变量，插值时会盖过 `.env`。Turnstile 和容器网络里的服务在 `NO_PROXY` 里。
- **第一次上线**的完整步骤（准备 `.env`、拉镜像、建库、NapCat 扫码、Umami 建站、Cloudflare 隧道和 Access、备份和恢复演练）
  在 `docs/superpowers/plans/2026-10-06-community-1d-launch.md` 的"上线手册"里（本机文件）。
- **NapCat**：第一次启动后用机器人的 QQ 扫码登录。在 Mac 上开一条 SSH 端口转发（`-L 12705:127.0.0.1:12705`），打开
  `http://127.0.0.1:12705/webui`，用 `.env` 里的 `NAPCAT_WEBUI_TOKEN` 登录（自己在终端里看，不要贴到别处）。之后重启用
  `ACCOUNT`（机器人 QQ 号）快速登录。OneBot 配置每次启动前由 `napcat-config` 按 `.env` 重写，WebUI 里改的网络配置会被
  盖掉。NapCat 的日志里有 WebUI 的令牌，贴日志之前先过滤掉。

### 每次改了部署相关的东西之后

在 g510 上（第 1–4 条）和 g510 之外（第 5–7 条）各查一遍，结果不对就当回归处理：

1. `curl -s http://127.0.0.1:12703/readyz`：`{"ok":true,"checks":{"db":"ok","redis":"ok","jobs":"ok"}}`。
2. `curl -s -o /dev/null -w '%{http_code}\n' -H 'cf-connecting-ip: 203.0.113.7' http://127.0.0.1:12703/readyz`：`404`。
3. 在社区目录用 `docker compose ps -a` 核对 web、worker、postgres、redis 和当前 NapCat 部署。在 Arch 的 `~/shared-umami` 确认 `shared` 健康、`collector` 运行中，公网 `/_s/script.js` 返回共享脚本。
4. `docker compose exec web printenv | grep -i proxy`：只有 `HTTPS_PROXY`（等于 `OUTBOUND_HTTPS_PROXY`）和 `NO_PROXY` 两行。
5. 局域网里的另一台机器：`curl -m 5 http://<g510 的局域网地址>:12703/healthz`（当前部署的 12705 和共享统计的 18302、18303 也一样）连不上。
6. `curl -s -o /dev/null -w '%{http_code}\n' https://adxc.saop.cc/readyz`、`…/_s/api/auth/login`（POST）：都是 `404`。
7. 没登录 Cloudflare Access 时打开 `https://adxc-umami.saop.cc/`：跳到 Access 的登录页。

## 备份和恢复

完整快照使用 `community-full` 标签，包含社区与 Umami 两份独立 PostgreSQL 自定义格式备份、经过逐字节 SHA256/大小验证的私有原件，以及记录存储策略、配方和版本的 manifest。临时分片、派生头像均不进入快照。既有 `community-db` 数据库快照继续保留，但不能用来恢复文件。

沿用东八区 03:30 的 `ops/systemd/astrodx-community-backup.timer`，不安装第二个定时器。完整快照按 restic 的 7 daily / 4 weekly / 6 monthly 时间桶保留；失败不会执行保留清理或写完成标记。加密的最小删除/撤回日志保留七个月，并维护认证链锚点。用户浏览器或设备已经保存的副本无法由服务端删除。

当前 Task10 实现了导出/恢复协议及新卷演练，但部署接线仍由 Task11 完成：全部 web/media/control 进程的真实 owner-bound 排空协调、持久私有日志与外部恢复闭锁挂载、首次安装初始化和受限恢复进程的生命周期。`backup.sh` 的未接线入口明确失败 `STORAGE_DRAIN_UNAVAILABLE`；正常入口缺少恢复状态或状态关闭时拒绝启动。完成这些接线和 Task12 真实生产边缘验收之前，不启用新镜像或替换现有运行部署。

恢复必须先关闭外部闭锁并确认正常进程/IO 已停止，再验证所选完整快照和**快照之外**的认证最新日志。旧签名 head 或快照内副本不能证明日志是最新的。恢复原件、重放删除与撤回事实、取消暂存上传并重算配额、按同一固定原生配方重建缺失头像之后，只运行同一应用镜像的受限恢复入口：公开入口只返回无数据的 404/no-store，内部入口执行真实认证 drain。原有两次清理、两次间隔至少 5 秒的匿名 canonical 404/non-HIT 探测和最终代次检查成功，并停止受限入口、验证不变量后，才原子打开闭锁。

完整操作约束、失败锁处理、权限及容量要求见 [备份恢复运行说明](ops/backup/README.md)。禁止沿用旧的“直接 pg_restore 后启动正常网页”步骤，它会绕过删除日志与公开媒体恢复屏障。

## 文件存储运行时

上传与头像的首次初始化、四角色权限、受限磁盘临时目录、容量门槛、备份/恢复互锁、部署与回滚见 [存储运行手册](ops/seaweed/README.md)。本次仅完成本地集成；生产容量与 Task12 的真实边缘验收仍是上线前置条件。现有 NapCat 复用 overlay 与每日03:30备份任务保持。


### 慢速公网链路的上传分片

新建头像和谱面上传会话协商 1 MiB 分片，使慢速隧道下的单次请求更容易在代理超时前完成。客户端按响应的 `partSize` 切片；已存在的 4 MiB 会话继续按保存的大小恢复。HTTP 接收上限仍为 4 MiB，文件大小、用户配额及预约计费不变。数据库迁移 `0010_upload_part_sizes` 只扩宽兼容约束，不改写已有会话。

### AWMC login

Set `AWMC_CLIENT_ID` and `AWMC_CLIENT_SECRET` together in the private server `.env`; unset both to hide the login/link entry. Register `${PUBLIC_ORIGIN}/api/auth/callback/awmc` at the AWMC client (production: `https://adxc.saop.cc/api/auth/callback/awmc`). Use authorization-code grant and `user:read`; keep password grant and skip-consent disabled. Endpoints are `https://bbs.wmc.pub/audapi/oauth2/authorize`, `/api/audapi-oauth2/token` and `/api/me`. The stable subject is `me.user_id`; nickname uses `me.username`. Provider email is ignored; accounts link only through explicit authenticated binding, and provider tokens are never stored. Token/user-info transport and parser failures are redacted before returning to the login page. Existing users explicitly link AWMC in account settings. No database migration or avatar import is required.
