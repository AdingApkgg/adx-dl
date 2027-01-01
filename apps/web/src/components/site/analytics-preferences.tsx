"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Locale } from "@/lib/i18n";
import { enabled, pageView, preferenceKey, startAnalytics, stopAnalytics, track } from "@/lib/site-analytics";
import { useDownloadsStore } from "./downloads/downloads-store";

const copy = {
  zh: ["统计偏好","允许使用以下工具分析访问、下载和交互（可能含 Cookie 和操作回放）？可随时在页脚更改。","允许","拒绝"],
  zht: ["統計偏好","允許以下工具分析瀏覽、下載和互動（可能含 Cookie 和操作回放）？可隨時在頁尾更改。","允許","拒絕"],
  en: ["Analytics preferences","Allow these tools to measure visits, downloads and interactions? This may include cookies and session replay. Change anytime in the footer.","Allow","Decline"],
  ja: ["アクセス解析設定","閲覧・ダウンロード・操作の分析を許可しますか？Cookie や操作の再生を含む場合があります。フッターで変更できます。","許可","拒否"],
  ko: ["분석 설정","방문, 다운로드 및 상호작용 분석을 허용할까요? 쿠키 및 세션 재생이 포함될 수 있습니다. 하단에서 변경할 수 있습니다.","허용","거부"],
  id: ["Preferensi analitik","Izinkan analisis kunjungan, unduhan, dan interaksi? Dapat mencakup cookie dan rekaman sesi. Ubah di bagian bawah halaman.","Izinkan","Tolak"],
  vi: ["Tùy chọn phân tích","Cho phép phân tích lượt truy cập, tải xuống và tương tác? Có thể bao gồm cookie và phát lại phiên. Thay đổi ở chân trang.","Cho phép","Từ chối"],
  ms: ["Tetapan analitik","Benarkan analisis lawatan, muat turun dan interaksi? Ini mungkin termasuk kuki dan rakaman sesi. Ubah di bahagian bawah halaman.","Benarkan","Tolak"],
  fil: ["Mga setting ng analytics","Payagan ang pagsusuri ng pagbisita, pag-download at paggamit? Maaaring kasama ang cookies at pag-replay ng session. Baguhin sa ibaba ng pahina.","Payagan","Tanggihan"],
} as const;

export function AnalyticsPreferences({locale}: {locale: Locale}) {
  const path = usePathname();
  const trigger = useRef<HTMLButtonElement>(null);
  const [choice,setChoice] = useState<null | "yes" | "no">(null);
  const [visible,setVisible] = useState(false);
  const [open,setOpen] = useState(false);
  useEffect(() => {
    if (!enabled(location.origin)) return;
    setVisible(true);
    let saved: string | null = null;
    try { saved = localStorage.getItem(preferenceKey); } catch { /* ask for this page */ }
    if (saved === "yes" || saved === "no") setChoice(saved);
    else setOpen(true);
  },[]);
  useEffect(() => {
    if (choice !== "yes" || !path) return;
    startAnalytics();
    pageView();
  },[choice,path]);
  useEffect(() => {
    if (choice !== "yes") return;
    const unsubscribe = useDownloadsStore.subscribe((state,prev) => {
      if (state.jobs === prev.jobs) return;
      const previous = new Map(prev.jobs.map(job => [job.id, job]));
      for (const job of state.jobs) {
        const prior = previous.get(job.id);
        if (prior?.status === job.status && prior.startedAt === job.startedAt) continue;
        const data = {method:job.kind};
        if ((!prior || prior.startedAt !== job.startedAt) && (job.status === "queued" || job.status === "packing")) {
          track("download_start",data);
          if (job.kind === "batch") track("batch_download",data);
        }
        if (prior && job.status === "success") track("download_success",data);
        if (prior && job.status === "error") track("download_error",data);
      }
    });
    const install = () => track("pwa_install");
    const click = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest("a") : null;
      if (!link) return;
      if (link.hostname === "adxc.saop.cc" || link.pathname === "/community") track("community_click");
      if (link.pathname === "/donate") track("donate_click");
      const match = /^adxdls(?:-(zht|ja|en|id|vi|ko|ms|fil))?\.saop\.cc$/.exec(link.hostname);
      if (match && link.hostname !== location.hostname) track("language_switch",{target_locale:match[1] || "zh"});
    };
    window.addEventListener("appinstalled",install);
    document.addEventListener("click",click,true);
    return () => {
      unsubscribe();
      window.removeEventListener("appinstalled",install);
      document.removeEventListener("click",click,true);
    };
  },[choice]);
  if (!visible) return null;
  const [title,body,yes,no] = copy[locale];
  const decide = (value: "yes" | "no") => {
    try { localStorage.setItem(preferenceKey,value); } catch { /* session only */ }
    if (choice !== null) trigger.current?.focus({preventScroll:true});
    setChoice(value);
    setOpen(false);
    if (value === "no" && choice === "yes") {
      stopAnalytics();
      location.reload();
    }
  };
  const services = [
    process.env.NEXT_PUBLIC_UMAMI_ID && "Umami",
    process.env.NEXT_PUBLIC_GTM_ID && "Google Analytics · Microsoft Clarity",
  ].filter(Boolean).join(" · ");
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="min-h-11 w-fit rounded px-2 text-sm text-primary underline underline-offset-4 hover:bg-primary/5"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {title}
      </button>
      {open && (
        <section
          aria-label={title}
          className="fixed inset-x-3 z-[55] mx-auto max-w-lg overflow-auto rounded-lg border bg-card p-4 text-sm text-card-foreground shadow-lg"
          style={{
            bottom: "calc(var(--floating-bottom) + var(--music-player-mobile-reserve))",
            maxHeight: "calc(100dvh - var(--floating-bottom) - var(--music-player-mobile-reserve) - 1rem)",
          }}
        >
          <strong className="text-base font-medium">{title}</strong>
          <p className="my-2 leading-relaxed">{body}</p>
          <p className="text-xs text-muted-foreground">{services}</p>
          <div className="mt-3 flex gap-3">
            <button type="button" className="min-h-11 flex-1 rounded border text-primary hover:bg-primary/5" onClick={() => decide("no")}>{no}</button>
            <button type="button" className="min-h-11 flex-1 rounded border text-primary hover:bg-primary/5" onClick={() => decide("yes")}>{yes}</button>
          </div>
        </section>
      )}
    </>
  );
}
