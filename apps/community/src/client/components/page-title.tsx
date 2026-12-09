import { Text } from "@cloudflare/kumo";
import { useId, type ReactNode } from "react";
import { MotionSurface } from "./motion-ui";

// 页面标题（spec 第 7.2 节）：每个页面一个 <h1>，下面可以跟一行说明。
export function PageTitle({ children, description }: { children: ReactNode; description?: ReactNode }) {
  const descriptionId = useId();
  return (
    <MotionSurface tone="title" className="community-motion-title community-page-heading-copy">
      <Text as="h1" variant="heading" aria-describedby={description ? descriptionId : undefined} DANGEROUS_className="community-page-title">{children}</Text>
      {description ? <Text as="p" id={descriptionId} variant="secondary" DANGEROUS_className="community-page-description">{description}</Text> : null}
    </MotionSurface>
  );
}

/** 正文里的文字链接（按钮样式的链接用 Button asChild）。 */
export const textLinkClass = "font-medium text-primary underline-offset-4 hover:underline";
