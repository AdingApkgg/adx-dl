import { Avatar as KumoAvatar } from "@cloudflare/kumo/primitives/avatar";
import type { ComponentProps } from "react";
import { avatarColor, avatarInitial, COMPACT_AVATAR_PATH, compactAvatarUrl } from "@/shared/avatar";

export type AvatarProps = { id: string; name: string; size?: number; image?: string | null; priority?: boolean };

const renderAvatarImage: NonNullable<ComponentProps<typeof KumoAvatar.Image>["render"]> = (props, state) => (
  <img {...props} alt="" aria-hidden="true" hidden={state.imageLoadingStatus === "error"} />
);

// 旁边已经显示昵称，头像只作装饰。加载中和失败时由 Kumo primitive 显示首字。
export function Avatar({ id, name, size = 40, image = null, priority = false }: AvatarProps) {
  const match = image ? COMPACT_AVATAR_PATH.exec(image) : null;
  const avifSource = match?.[2] === "webp" ? compactAvatarUrl(match[1], "avif") : null;
  const avatarImage = image ? (
    <KumoAvatar.Image src={image} alt="" aria-hidden="true" width={size} height={size}
      render={renderAvatarImage} keepMounted loading={priority ? "eager" : "lazy"} decoding="async"
      className="community-kumo-avatar-image absolute inset-0 size-full object-cover"
      style={({ imageLoadingStatus }) => ({ opacity: imageLoadingStatus === "loaded" ? 1 : 0 })}
    />
  ) : null;

  return (
    <KumoAvatar.Root key={image ?? undefined} aria-hidden="true"
      className="community-kumo-avatar relative inline-flex shrink-0 overflow-hidden rounded-full"
      style={{ width: size, height: size }}
    >
      <KumoAvatar.Fallback className="community-kumo-avatar-fallback flex size-full items-center justify-center font-medium"
        style={{ backgroundColor: avatarColor(id), color: "#ffffff" }}
      >{avatarInitial(name)}</KumoAvatar.Fallback>
      {avifSource ? <picture><source srcSet={avifSource} type="image/avif" />{avatarImage}</picture> : avatarImage}
    </KumoAvatar.Root>
  );
}
