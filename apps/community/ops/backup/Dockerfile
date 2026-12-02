# Build context is the repository root; credentials/configuration are mounted at runtime only.
ARG COMMUNITY_TRANSLATIONS_STAGE=translations
FROM oven/bun:1.4.2@sha256:9114c058aeae42162ee16dd5084b95fe9473970bb6bcb5b232ab1630f0546895 AS translations
WORKDIR /repo
COPY package.json bun.lock ./
COPY apps/community/package.json apps/community/
COPY packages/ui/package.json packages/ui/
COPY packages/tsconfig/package.json packages/tsconfig/
COPY packages/maimai-chart-engine/package.json packages/maimai-chart-engine/
COPY patches/ patches/
RUN bun install --frozen-lockfile --filter community
COPY apps/community/project.inlang/settings.json /repo/apps/community/project.inlang/
COPY apps/community/messages /repo/apps/community/messages
WORKDIR /repo/apps/community
RUN bun run i18n

FROM scratch AS verified-translations
COPY --from=verified /paraglide /repo/apps/community/src/paraglide

FROM ${COMMUNITY_TRANSLATIONS_STAGE} AS compiled-translations

FROM oven/bun:1.4.2@sha256:9114c058aeae42162ee16dd5084b95fe9473970bb6bcb5b232ab1630f0546895 AS dependencies
WORKDIR /repo
COPY package.json bun.lock ./
COPY apps/community/package.json apps/community/
COPY packages/ui/package.json packages/ui/
COPY packages/tsconfig/package.json packages/tsconfig/
COPY packages/maimai-chart-engine/package.json packages/maimai-chart-engine/
COPY patches/ patches/
RUN bun install --frozen-lockfile --production --filter community

FROM restic/restic:0.20.0@sha256:93999df80d4ac6cb148e82d2ef1fe6a81996f17ff535e772723538211b31555a AS restic
FROM postgres:19@sha256:4ea94de574c17f0372722806c949757050fbb1cd7648410fe45d6bba275cc00e
COPY --from=dependencies /usr/local/bin/bun /usr/local/bin/bun
COPY --from=dependencies /repo /repo
COPY --from=restic /usr/bin/restic /usr/local/bin/restic
COPY packages/tsconfig/base.json /repo/packages/tsconfig/
COPY packages/maimai-chart-engine/src /repo/packages/maimai-chart-engine/src
COPY apps/community/tsconfig.json /repo/apps/community/
COPY apps/community/src /repo/apps/community/src
COPY --from=compiled-translations /repo/apps/community/src/paraglide /repo/apps/community/src/paraglide
COPY apps/community/ops/backup/*.ts apps/community/ops/backup/backup.sh /repo/apps/community/ops/backup/
WORKDIR /repo/apps/community
# The actual production recipe must load in the backup/restore image, not only in a host harness.
RUN bun -e 'import sharp from "sharp"; if(sharp.versions.sharp!=="0.35.5"||sharp.versions.vips!=="8.18.7")throw new Error("Native recipe mismatch")'
ENTRYPOINT []
CMD ["bash", "./ops/backup/backup.sh"]
