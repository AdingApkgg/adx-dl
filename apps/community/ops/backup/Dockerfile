# Build context is the repository root; credentials/configuration are mounted at runtime only.
FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS translations
WORKDIR /repo
COPY package.json bun.lock ./
COPY apps/community/package.json apps/community/
COPY packages/ui/package.json packages/ui/
COPY packages/tsconfig/package.json packages/tsconfig/
COPY packages/maimai-chart-engine/package.json packages/maimai-chart-engine/
RUN bun install --frozen-lockfile --filter community
COPY apps/community/project.inlang/settings.json /repo/apps/community/project.inlang/
COPY apps/community/messages /repo/apps/community/messages
WORKDIR /repo/apps/community
RUN bun run i18n

FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS dependencies
WORKDIR /repo
COPY package.json bun.lock ./
COPY apps/community/package.json apps/community/
COPY packages/ui/package.json packages/ui/
COPY packages/tsconfig/package.json packages/tsconfig/
COPY packages/maimai-chart-engine/package.json packages/maimai-chart-engine/
RUN bun install --frozen-lockfile --production --filter community

FROM restic/restic:0.20.0@sha256:93999df80d4ac6cb148e82d2ef1fe6a81996f17ff535e772723538211b31555a AS restic
FROM postgres:18@sha256:74935e72241653ca55e0414067e6d8763aceb8a810eb51b452253ec3dcfc4336
COPY --from=dependencies /usr/local/bin/bun /usr/local/bin/bun
COPY --from=dependencies /repo /repo
COPY --from=restic /usr/bin/restic /usr/local/bin/restic
COPY packages/tsconfig/base.json /repo/packages/tsconfig/
COPY packages/maimai-chart-engine/src /repo/packages/maimai-chart-engine/src
COPY apps/community/tsconfig.json /repo/apps/community/
COPY apps/community/src /repo/apps/community/src
COPY --from=translations /repo/apps/community/src/paraglide /repo/apps/community/src/paraglide
COPY apps/community/ops/backup/*.ts apps/community/ops/backup/backup.sh /repo/apps/community/ops/backup/
WORKDIR /repo/apps/community
# The actual production recipe must load in the backup/restore image, not only in a host harness.
RUN bun -e 'import { RECIPE_BUILD } from "./src/media-worker/image-child"; import { AVATAR_RECIPE_BUILD } from "./src/server/charts/recipe"; if (RECIPE_BUILD !== AVATAR_RECIPE_BUILD) throw new Error("Native recipe mismatch")' \
    && bun ./src/media-worker/legacy-sharp.ts
ENTRYPOINT []
CMD ["bash", "./ops/backup/backup.sh"]
