# 构建上下文是仓库根目录（bun.lock 在根目录）：
#   docker build -f apps/community/Dockerfile .
# Bun ≥ 1.4 允许 --frozen-lockfile 时其他 workspace 的目录不存在，所以只复制根清单、本应用的清单，以及本应用依赖的
# 两个工作区包（@astrodx/ui、@astrodx/tsconfig）的清单：少一个就报 "listed in bun.lock but not on disk"，
# 只装生产依赖的运行阶段也一样。

FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS builder
WORKDIR /repo
COPY package.json bun.lock ./
COPY apps/community/package.json apps/community/
COPY packages/ui/package.json packages/ui/
COPY packages/tsconfig/package.json packages/tsconfig/
COPY packages/maimai-chart-engine/package.json packages/maimai-chart-engine/
RUN --mount=type=cache,id=community-bun-packages,target=/var/cache/bun-packages,sharing=locked \
    BUN_CONFIG_HTTP_IDLE_TIMEOUT=20 bun install --frozen-lockfile --network-concurrency 8 --cache-dir /var/cache/bun-packages --filter community
# 只按白名单复制源码，不整目录复制，避免把 .env 带进镜像层。
# The checksum-pinned offline IP data cache is independent of application source changes.
COPY apps/community/ops/geolocation/fetch-ip2region.ts ./fetch-ip2region.ts
RUN bun ./fetch-ip2region.ts ./ip-location-data
COPY apps/community/tsconfig.json apps/community/react-router.config.ts apps/community/vite.config.ts apps/community/
COPY apps/community/project.inlang/settings.json apps/community/project.inlang/
COPY apps/community/messages apps/community/messages
COPY apps/community/public apps/community/public
COPY apps/community/src apps/community/src
COPY apps/community/ops/backup/*.ts apps/community/ops/backup/
COPY apps/community/ops/seaweed/*.ts apps/community/ops/seaweed/
COPY apps/community/ops/charts/*.ts apps/community/ops/charts/
# tsconfig 继承 @astrodx/tsconfig；共享界面包只放源码，构建时打进产物。
COPY packages/tsconfig/base.json packages/tsconfig/
COPY packages/ui/tsconfig.json packages/ui/
COPY packages/ui/src packages/ui/src
COPY packages/maimai-chart-engine/src packages/maimai-chart-engine/src
WORKDIR /repo/apps/community
# 构建时 Vite 插件把文案编译进 src/paraglide/，插件从 node_modules 加载，不连 CDN。
RUN bun run build \
    && test -s build/client/favicon.ico \
    && test -s build/client/opengraph-image.png

# 服务端渲染的构建产物只把生产依赖（dependencies）留给运行时 import（test/http/build-output.test.ts 检查），
# 共享界面包和它用到的库都打进了产物。运行阶段要自己装生产依赖，
# 不能照搬 dash 的单文件做法；devDependencies 不装。@astrodx/ui 是社区站的 devDependency，它整棵依赖树
# （包括它依赖的 shadcn CLI）都不装。
FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d AS runner
WORKDIR /repo
COPY package.json bun.lock ./
COPY apps/community/package.json apps/community/
COPY packages/ui/package.json packages/ui/
COPY packages/tsconfig/package.json packages/tsconfig/
COPY packages/maimai-chart-engine/package.json packages/maimai-chart-engine/
RUN --mount=type=cache,id=community-bun-packages,target=/var/cache/bun-packages,sharing=locked \
    BUN_CONFIG_HTTP_IDLE_TIMEOUT=20 bun install --frozen-lockfile --network-concurrency 8 --cache-dir /var/cache/bun-packages --production --filter community
COPY --from=builder /repo/apps/community/build apps/community/build
COPY --from=builder /repo/ip-location-data apps/community/ip-location-data
COPY apps/community/ops/geolocation/ip2region-LICENSE.txt apps/community/ip-location-data/LICENSE.txt
# worker 和迁移直接用 Bun 跑 TypeScript 源码：需要 src（SQL 迁移文件在里面）和
# tsconfig（@/ 路径别名）。src 从构建阶段复制，因为编译好的文案 src/paraglide/
# 只在那里有（它不入库）。
COPY apps/community/tsconfig.json apps/community/
# 上面的 tsconfig 继承 @astrodx/tsconfig（在 dependencies 里，bun install 链接了它），它的 base.json 也要在。
COPY packages/tsconfig/base.json packages/tsconfig/
COPY --from=builder /repo/apps/community/src apps/community/src
COPY packages/maimai-chart-engine/src packages/maimai-chart-engine/src
COPY apps/community/ops/backup/*.ts apps/community/ops/backup/
COPY apps/community/ops/seaweed/*.ts apps/community/ops/seaweed/
COPY apps/community/ops/charts/*.ts apps/community/ops/charts/
WORKDIR /repo/apps/community
RUN bun -e 'import { RECIPE_BUILD } from "./src/media-worker/image-child"; import { AVATAR_RECIPE_BUILD } from "./src/server/charts/recipe"; if (RECIPE_BUILD !== AVATAR_RECIPE_BUILD) throw new Error("Native recipe mismatch")' \
    && bun ./src/media-worker/legacy-sharp.ts
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
EXPOSE 3000
# 静态资源的路径相对于当前目录，所以必须在 apps/community 下启动。
CMD ["bun", "./build/server/index.js"]
