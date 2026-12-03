import { Avatar as FluentAvatar, type AvatarProps as FluentAvatarProps, type SlotRenderFunction } from "@fluentui/react-components";
import type { ComponentProps } from "react";
import { avatarColor, avatarInitial, COMPACT_AVATAR_PATH, compactAvatarUrl } from "@/shared/avatar";

export type AvatarProps = { id: string; name: string; size?: number; image?: string | null; priority?: boolean };

const fluentAvatarSizes = [128, 120, 96, 72, 64, 56, 48, 40, 36, 32, 28, 24, 20, 16] as const;

function imageSlot(src: string, size: number, priority: boolean): FluentAvatarProps["image"] {
  const match = COMPACT_AVATAR_PATH.exec(src);
  const avifSource = match?.[2] === "webp" ? compactAvatarUrl(match[1], "avif") : null;
  const image = { src, width: size, height: size, loading: priority ? "eager" : "lazy", decoding: "async" } satisfies ComponentProps<"img">;

  if (!avifSource) return image;
  const renderPicture: SlotRenderFunction<ComponentProps<"img">> = (Image, props) => (
    <picture>
      <source srcSet={avifSource} type="image/avif" />
      <Image {...props} />
    </picture>
  );
  // Griffel's JSX slots support custom rendering on native void elements.
  return { ...image, children: renderPicture } as unknown as FluentAvatarProps["image"];
}

// 旁边已经显示昵称，头像只作装饰。图片加载失败时，Fluent 会显示定制首字。
export function Avatar({ id, name, size = 40, image = null, priority = false }: AvatarProps) {
  const fluentSize = fluentAvatarSizes.find(candidate => candidate <= size) ?? 16;

  return (
    <FluentAvatar
      key={image ?? undefined}
      aria-hidden="true"
      className="shrink-0"
      size={fluentSize}
      style={fluentSize === size ? undefined : { width: size, height: size }}
      initials={{ children: avatarInitial(name), style: { backgroundColor: avatarColor(id), color: "#ffffff" } }}
      image={image ? imageSlot(image, size, priority) : undefined}
    />
  );
}
