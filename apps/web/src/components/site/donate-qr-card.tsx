"use client";

import Image from "next/image";
import { useState } from "react";

import { Button } from "@astrodx/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@astrodx/ui/components/card";

type DonateQrCardProps = {
  title: string;
  description: string;
  wechatPayLabel: string;
  alipayLabel: string;
};

export function DonateQrCard({
  title,
  description,
  wechatPayLabel,
  alipayLabel,
}: DonateQrCardProps) {
  const [selected, setSelected] = useState<"wechat" | "alipay">("wechat");
  const selectedLabel = selected === "wechat" ? wechatPayLabel : alipayLabel;
  const image = selected === "wechat" ? "/img/wechatpay.webp" : "/img/alipay.webp";

  return (
    <Card aria-label={title}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label={title}>
          <Button
            type="button"
            variant={selected === "wechat" ? "default" : "outline"}
            aria-pressed={selected === "wechat"}
            onClick={() => setSelected("wechat")}
          >
            {wechatPayLabel}
          </Button>
          <Button
            type="button"
            variant={selected === "alipay" ? "default" : "outline"}
            aria-pressed={selected === "alipay"}
            onClick={() => setSelected("alipay")}
          >
            {alipayLabel}
          </Button>
        </div>
        <figure className="mx-auto w-full max-w-64">
          <Image
            src={image}
            alt={selectedLabel}
            className="h-auto w-full rounded-lg bg-white"
            width={selected === "wechat" ? 400 : 600}
            height={selected === "wechat" ? 400 : 600}
            decoding="async"
            unoptimized
          />
          <figcaption className="mt-2 text-center text-sm text-muted-foreground">
            {selectedLabel}
          </figcaption>
        </figure>
      </CardContent>
    </Card>
  );
}
