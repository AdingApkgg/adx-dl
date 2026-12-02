#!/usr/bin/env bash
set -euo pipefail

revision="$1"
legacy_offline="$2"
cd "$(git rev-parse --show-toplevel)"

builder=astrodx-community-prod
container="buildx_buildkit_${builder}0"
memory=3221225472
period=100000
quota=200000
proxy="${COMMUNITY_BUILD_PROXY:-http://127.0.0.1:20171}"
export HTTP_PROXY="$proxy" HTTPS_PROXY="$proxy" http_proxy="$proxy" https_proxy="$proxy"
export NO_PROXY="localhost,127.0.0.1,::1"
export no_proxy="$NO_PROXY"

# 开始前保留至少 2 GiB 可用内存给同机服务。余量不足就在换容器前退出。
available_kib="$(awk '/^MemAvailable:/ { print $2 }' /proc/meminfo)"
free_kib="$(df -Pk -- "$(docker info --format '{{.DockerRootDir}}')" | awk 'NR==2 { print $4 }')"
if [[ ! "$available_kib" =~ ^[0-9]+$ || ! "$free_kib" =~ ^[0-9]+$ ]] ||
  (( available_kib < 5 * 1024 * 1024 || free_kib < 12 * 1024 * 1024 )); then
  echo 'COMMUNITY_BUILD_INSUFFICIENT_HOST_CAPACITY' >&2
  exit 1
fi

if ! docker buildx inspect "$builder" >/dev/null 2>&1; then
  docker buildx create --name "$builder" --driver docker-container \
    --buildkitd-config apps/community/ops/release/buildkitd.toml \
    --driver-opt "cpu-period=$period,cpu-quota=$quota,memory=$memory,memory-swap=$memory,network=host" \
    --driver-opt "env.HTTP_PROXY=$proxy" --driver-opt "env.HTTPS_PROXY=$proxy"
fi
# 先引导专用构建器，再核验 cgroup 的实际值。任何限额未生效都停止发版。
timeout 5m docker buildx inspect --bootstrap "$builder"
actual="$(docker exec "$container" sh -c 'cat /sys/fs/cgroup/cpu.max /sys/fs/cgroup/memory.max /sys/fs/cgroup/memory.swap.max')"
expected="$(printf '%s %s\n%s\n0' "$quota" "$period" "$memory")"
if [ "$actual" != "$expected" ]; then
  echo 'COMMUNITY_BUILD_RESOURCE_LIMITS_MISMATCH' >&2
  exit 1
fi
if ! docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$container" |
  grep -Fxq "HTTPS_PROXY=$proxy"; then
  echo 'COMMUNITY_BUILD_PROXY_MISMATCH' >&2
  exit 1
fi
echo '== 构建限额：2 个 CPU 核心、3 GiB 内存、无额外 swap，串行执行'

build() {
  local dockerfile="$1" image="$2"
  shift 2
  timeout --signal=INT --kill-after=30s 16m docker buildx build \
    --builder "$builder" --load \
    --build-arg HTTP_PROXY --build-arg HTTPS_PROXY --build-arg NO_PROXY \
    --build-arg http_proxy --build-arg https_proxy --build-arg no_proxy \
    --label "org.opencontainers.image.revision=$revision" \
    --file "$dockerfile" --tag "$image" "$@" .
}
web_image="astrodx-community:release-$revision"
build apps/community/Dockerfile "$web_image"

translations="$(mktemp -d)"
trap 'rm -rf -- "$translations"' EXIT
docker run --rm --pull never --network none --cpus 0.25 --memory 128m --memory-swap 128m \
  --entrypoint tar "$web_image" -C /repo/apps/community/src/paraglide -cf - . |
  tar -xf - -C "$translations"
test -s "$translations/runtime.js"
build apps/community/ops/backup/Dockerfile "astrodx-community-backup:release-$revision" \
  --build-context "community_translations=$translations" \
  --build-arg BACKUP_TRANSLATIONS_STAGE=prepared-translations
if [ "$legacy_offline" = 0 ]; then
  build apps/community/ops/seaweed/Dockerfile astrodx-community-seaweed:latest
fi
