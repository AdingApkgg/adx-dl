"use client";

import { useState } from "react";

import { Button } from "@astrodx/ui/components/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@astrodx/ui/components/dropdown-menu";
import { MotionPicker } from "@astrodx/ui/components/appearance-pickers";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@astrodx/ui/components/sheet";
import { Skeleton } from "@astrodx/ui/components/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@astrodx/ui/components/tabs";
import { DrawnCheck, Reveal, RevealGroup, RevealItem, RollingNumber, useMotionReady, useReducedMotion } from "@astrodx/ui/motion";
import type { Locale } from "@/lib/i18n";

const en = { title: "Motion", note: "Try press, selection, surfaces and reveals, including reduced motion.", press: "Press feedback", link: "Link press", menu: "Open menu", item: "Menu item", side: "Side panel", centered: "Centered dialog", fullscreen: "Fullscreen panel", close: "Close", body: "Press Escape to close and return focus to the trigger.", replay: "Replay", number: "Update number", success: "Complete", mode: { system: "Follow system", on: "Always animate", off: "Reduce motion" }, reduced: "Reduced motion active", full: "Full motion active" };

const copy = {
  zh: { title: "动效", note: "体验按压、选中、弹层和内容入场；可切换减少动态效果。", press: "按压反馈", link: "链接按压", menu: "打开菜单", item: "菜单选项", side: "侧边面板", centered: "居中弹窗", fullscreen: "全屏面板", close: "关闭", body: "可使用 Esc 关闭，焦点会回到打开按钮。", replay: "再次展示", number: "更新数字", success: "完成", mode: { system: "跟随系统", on: "始终开启动画", off: "减少动态效果" }, reduced: "当前：减少动态效果", full: "当前：完整动效" },
  en,
  ja: { title: "モーション", note: "押下、選択、パネル、表示アニメーションと動きの軽減を確認できます。", press: "押下の反応", link: "リンクの反応", menu: "メニューを開く", item: "メニュー項目", side: "サイドパネル", centered: "中央ダイアログ", fullscreen: "全画面パネル", close: "閉じる", body: "Esc で閉じると、開いたボタンにフォーカスが戻ります。", replay: "もう一度表示", number: "数値を更新", success: "完了", mode: { system: "システムに従う", on: "常にアニメーション", off: "動きを軽減" }, reduced: "動きを軽減中", full: "通常のモーション" },
  zht: {
    title: "動態效果",
    note: "試試按下、選取、彈出面板和內容進場的效果，也可以切換至減少動態效果。",
    press: "按下回饋", link: "連結按下效果", menu: "開啟選單", item: "選單項目",
    side: "側邊面板", centered: "置中對話框", fullscreen: "全螢幕面板", close: "關閉",
    body: "按 Esc 可關閉面板，焦點會回到開啟面板的按鈕。",
    replay: "重播", number: "更新數字", success: "完成",
    mode: { system: "跟隨系統", on: "一律播放動畫", off: "減少動態效果" },
    reduced: "目前：減少動態效果", full: "目前：完整動態效果",
  },
  id: {
    title: "Animasi",
    note: "Coba efek saat tombol ditekan, opsi dipilih, panel dibuka, atau konten muncul. Anda juga dapat mengurangi animasi.",
    press: "Umpan balik tombol", link: "Efek saat tautan ditekan", menu: "Buka menu", item: "Opsi menu",
    side: "Panel samping", centered: "Dialog di tengah", fullscreen: "Panel layar penuh", close: "Tutup",
    body: "Tekan Esc untuk menutup panel dan mengembalikan fokus ke tombol pembuka.",
    replay: "Putar ulang", number: "Perbarui angka", success: "Selesai",
    mode: { system: "Ikuti sistem", on: "Selalu tampilkan animasi", off: "Kurangi animasi" },
    reduced: "Pengurangan animasi aktif", full: "Animasi penuh aktif",
  },
  vi: {
    title: "Hiệu ứng chuyển động",
    note: "Thử hiệu ứng khi nhấn nút, chọn mục, mở bảng hoặc khi nội dung xuất hiện. Bạn cũng có thể bật chế độ giảm chuyển động.",
    press: "Hiệu ứng khi nhấn", link: "Hiệu ứng khi nhấn liên kết", menu: "Mở menu", item: "Mục menu",
    side: "Bảng bên", centered: "Hộp thoại ở giữa", fullscreen: "Bảng toàn màn hình", close: "Đóng",
    body: "Nhấn Esc để đóng bảng và đưa tiêu điểm về nút đã mở bảng.",
    replay: "Phát lại", number: "Cập nhật số", success: "Hoàn tất",
    mode: { system: "Theo hệ thống", on: "Luôn bật hiệu ứng chuyển động", off: "Giảm hiệu ứng chuyển động" },
    reduced: "Đang giảm hiệu ứng chuyển động", full: "Đang hiển thị đầy đủ hiệu ứng chuyển động",
  },
  ko: {
    title: "동작 효과",
    note: "누르기, 선택, 패널 열기, 콘텐츠 나타나기 효과를 체험하고 동작 줄이기 모드도 전환해 보세요.",
    press: "누를 때 반응", link: "링크를 누를 때 반응", menu: "메뉴 열기", item: "메뉴 항목",
    side: "측면 패널", centered: "가운데 대화상자", fullscreen: "전체 화면 패널", close: "닫기",
    body: "Esc 키를 눌러 닫으면 패널을 열었던 버튼으로 포커스가 돌아갑니다.",
    replay: "다시 재생", number: "숫자 갱신", success: "완료",
    mode: { system: "시스템 설정 따르기", on: "항상 동작 효과 켜기", off: "동작 줄이기" },
    reduced: "동작 줄이기 모드 켜짐", full: "모든 동작 효과 켜짐",
  },
  ms: {
    title: "Kesan gerakan",
    note: "Cuba kesan apabila butang ditekan, pilihan dibuat, panel dibuka atau kandungan dipaparkan. Anda juga boleh mengurangkan gerakan.",
    press: "Maklum balas butang", link: "Kesan apabila pautan ditekan", menu: "Buka menu", item: "Pilihan menu",
    side: "Panel sisi", centered: "Dialog di tengah", fullscreen: "Panel skrin penuh", close: "Tutup",
    body: "Tekan Esc untuk menutup panel. Fokus akan kembali ke butang yang membukanya.",
    replay: "Mainkan semula", number: "Kemas kini nombor", success: "Selesai",
    mode: { system: "Ikut tetapan sistem", on: "Sentiasa mainkan animasi", off: "Kurangkan gerakan" },
    reduced: "Pengurangan gerakan aktif", full: "Gerakan penuh aktif",
  },
  fil: {
    title: "Galaw",
    note: "Subukan ang mga epekto sa pagpindot, pagpili, pagbukas ng panel, at paglitaw ng nilalaman. Puwede ring bawasan ang galaw.",
    press: "Tugon sa pagpindot", link: "Tugon sa pagpindot sa link", menu: "Buksan ang menu", item: "Opsyon sa menu",
    side: "Panel sa gilid", centered: "Dialog sa gitna", fullscreen: "Panel na sakop ang buong screen", close: "Isara",
    body: "Pindutin ang Esc para isara ang panel at ibalik ang focus sa button na nagbukas nito.",
    replay: "Ulitin", number: "I-update ang numero", success: "Tapos na",
    mode: { system: "Sundin ang device", on: "Palaging gumamit ng animation", off: "Bawasan ang galaw" },
    reduced: "Naka-on ang bawas na galaw", full: "Naka-on ang lahat ng epekto ng galaw",
  },
} satisfies Record<Locale, typeof en>;

/** Real shared components for visual calibration; mounted only on the /ui page. */
export function MotionShowcase({ locale }: { locale: Locale }) {
  const c = copy[locale];
  const [iteration, setIteration] = useState(0);
  const [value, setValue] = useState(128);
  const reduced = useReducedMotion();
  const ready = useMotionReady();
  return (
    <section id="motion" data-motion-ready={ready} className="flex flex-col gap-4" aria-labelledby="motion-title">
      <h2 id="motion-title" className="ui-section-title">{c.title}</h2>
      <Reveal ssrVisible data-motion-readable><p className="text-sm text-muted-foreground">{c.note}</p></Reveal>
      <MotionPicker labels={{ modes: c.mode, hints: c.mode }} />
      <p role="status" className="text-sm text-muted-foreground">{reduced ? c.reduced : c.full}</p>
      <div className="flex flex-wrap gap-2">
        <Button>{c.press}</Button>
        <Button variant="outline" nativeButton={false} role="link" render={<a href="#motion" />}>
          {c.link}
        </Button>
        <DropdownMenu><DropdownMenuTrigger render={<Button variant="outline" />}>{c.menu}</DropdownMenuTrigger><DropdownMenuContent>{[1, 2, 3].map((n) => <DropdownMenuItem key={n}>{c.item} {n}</DropdownMenuItem>)}</DropdownMenuContent></DropdownMenu>
        {(["side", "centered", "fullscreen"] as const).map((variant) => (
          <Sheet key={variant}>
            <SheetTrigger render={<Button variant="outline" />}>{c[variant]}</SheetTrigger>
            <SheetContent variant={variant} closeLabel={c.close} className="p-6">
              <SheetTitle>{c[variant]}</SheetTitle><SheetDescription>{c.body}</SheetDescription>
              <Button className="mt-6 w-fit">{c.press}</Button>
              <Skeleton className="mt-4 h-8 w-40" />
            </SheetContent>
          </Sheet>
        ))}
      </div>
      <div className="flex flex-wrap gap-6">
        {(["default", "line"] as const).map((variant) => (
          <Tabs key={variant} defaultValue="one">
            <TabsList variant={variant}>{["one", "two", "three"].map((tab, index) => <TabsTrigger key={tab} value={tab}>{index + 1}</TabsTrigger>)}</TabsList>
            {["one", "two", "three"].map((tab, index) => <TabsContent key={tab} value={tab}>{c.title} {index + 1}</TabsContent>)}
          </Tabs>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <Button variant="secondary" onClick={() => setValue((v) => v + 127)}>{c.number}</Button>
        <span className="text-xl tabular-nums"><RollingNumber value={value} /></span>
        <Button variant="secondary" onClick={() => setIteration((v) => v + 1)}>{c.replay}</Button>
      </div>
      <RevealGroup key={iteration} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => <RevealItem key={i} ssrVisible={false} className="flex items-center gap-2 rounded-lg border p-3"><DrawnCheck withCircle={false} /><span>{c.success} {i + 1}</span></RevealItem>)}
      </RevealGroup>
      <Skeleton className="h-8 w-48" />
    </section>
  );
}
