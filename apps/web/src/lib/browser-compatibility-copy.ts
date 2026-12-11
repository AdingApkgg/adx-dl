import type { Locale } from "./i18n";

const baseCopy = {
  zh: {
    title: "浏览器兼容性", mode: "简化兼容模式", normal: "标准界面", simple: "简化界面",
    description: "减少动画、模糊和透明叠层，保留选曲、预览和下载。开启后暂时减少动画，关闭后恢复原动画偏好。",
    diagnostics: "检查浏览器兼容性", checking: "正在检查…", diagnosticHelp: "检查下载缓存和保存接口。结果仅在本机生成，不会自动上传；接口可用不代表文件已经保存。",
    report: "浏览器诊断信息", copy: "复制诊断信息", copied: "已复制", manualCopy: "无法自动复制，请在下方选中文本手动复制。",
    fallback: "下载缓存不可用，请保持页面打开，分批保存文件；关闭或刷新后可能需要重新下载。",
    saveUnsupported: "浏览器未提供所需的文件保存接口，请允许本站下载，或换用支持文件下载的浏览器。",
    noScript: "浏览器未启用 JavaScript，筛选、谱面预览和站内打包无法使用。请允许本站运行 JavaScript；现有页面内容和教程仍可阅读。",
    guide: "查看导入与排障教程", errorDiagnostics: "浏览器诊断与兼容帮助",
  },
  en: {
    title: "Browser compatibility", mode: "Simple compatibility mode", normal: "Standard interface", simple: "Simple interface",
    description: "Reduce motion, blur and translucent layers while keeping chart selection, preview and downloads. Your motion preference is restored when this mode is off.",
    diagnostics: "Check browser compatibility", checking: "Checking…", diagnosticHelp: "Check download storage and save APIs. Results stay on this device and are never uploaded automatically. Available APIs do not confirm that a file was saved.",
    report: "Browser diagnostic information", copy: "Copy diagnostics", copied: "Copied", manualCopy: "Automatic copy failed. Select and copy the text below.",
    fallback: "Download storage is unavailable. Keep this page open and save each batch; closing or reloading may require downloading again.",
    saveUnsupported: "Required file-saving APIs are unavailable. Allow downloads for this site or use a browser that supports file downloads.",
    noScript: "JavaScript is disabled. Filters, chart preview and onsite packing cannot run. Allow JavaScript for this site; existing page content and guides remain readable.",
    guide: "Read the import and troubleshooting guide", errorDiagnostics: "Browser diagnostics and compatibility help",
  },
  ja: {
    title: "ブラウザの互換性", mode: "簡易互換モード", normal: "標準表示", simple: "簡易表示",
    description: "選曲・プレビュー・ダウンロードを維持し、アニメーションやぼかし、半透明の表示を減らします。無効にすると元のアニメーション設定に戻ります。",
    diagnostics: "ブラウザの互換性を確認", checking: "確認中…", diagnosticHelp: "ダウンロードの保存領域と保存 API を確認します。結果は端末内で生成され、自動送信されません。API が使えてもファイルの保存完了を意味しません。",
    report: "ブラウザ診断情報", copy: "診断情報をコピー", copied: "コピーしました", manualCopy: "自動コピーできませんでした。下のテキストを選択してコピーしてください。",
    fallback: "ダウンロード用の保存領域が使えません。ページを開いたまま各バッチを保存してください。閉じるか再読み込みすると再ダウンロードが必要になる場合があります。",
    saveUnsupported: "ファイル保存に必要な API が使えません。このサイトのダウンロードを許可するか、対応ブラウザを使用してください。",
    noScript: "JavaScript が無効です。絞り込み・譜面プレビュー・サイト内のパッケージ作成は使えません。このサイトの JavaScript を許可してください。ページの内容とガイドは引き続き読めます。",
    guide: "インポートとトラブル解決のガイド", errorDiagnostics: "ブラウザ診断と互換性のヘルプ",
  },
};

const copy = {
  ...baseCopy,
  zht: {
    title: "瀏覽器相容性", mode: "簡化相容模式", normal: "標準介面", simple: "簡化介面",
    description: "減少動畫、模糊效果與半透明圖層，保留選曲、預覽和下載功能。關閉此模式後，會恢復原先的動畫偏好設定。",
    diagnostics: "檢查瀏覽器相容性", checking: "正在檢查…", diagnosticHelp: "檢查下載儲存空間與檔案儲存 API。結果只在這台裝置上產生，不會自動上傳。API 可用不代表檔案已儲存。",
    report: "瀏覽器診斷資訊", copy: "複製診斷資訊", copied: "已複製", manualCopy: "無法自動複製。請選取下方文字後手動複製。",
    fallback: "無法使用下載儲存空間。請保持此頁面開啟並分批儲存檔案；關閉或重新整理頁面後可能需要重新下載。",
    saveUnsupported: "瀏覽器未提供必要的檔案儲存 API。請允許本站下載，或改用支援檔案下載的瀏覽器。",
    noScript: "瀏覽器未啟用 JavaScript，無法使用篩選、譜面預覽和站內打包功能。請允許本站執行 JavaScript；原有頁面內容和教學仍可閱讀。",
    guide: "查看匯入與疑難排解教學", errorDiagnostics: "瀏覽器診斷與相容性說明",
  },
  id: {
    title: "Kompatibilitas browser", mode: "Mode kompatibilitas sederhana", normal: "Tampilan standar", simple: "Tampilan sederhana",
    description: "Kurangi animasi, efek buram, dan lapisan transparan tanpa menghilangkan pemilihan chart, pratinjau, atau unduhan. Preferensi animasi awal akan dipulihkan saat mode ini dimatikan.",
    diagnostics: "Periksa kompatibilitas browser", checking: "Sedang memeriksa…", diagnosticHelp: "Periksa penyimpanan unduhan dan API penyimpanan berkas. Hasil hanya dibuat di perangkat ini dan tidak diunggah otomatis. API yang tersedia tidak berarti berkas sudah tersimpan.",
    report: "Informasi diagnostik browser", copy: "Salin hasil diagnostik", copied: "Disalin", manualCopy: "Tidak dapat menyalin otomatis. Pilih dan salin teks di bawah secara manual.",
    fallback: "Penyimpanan unduhan tidak tersedia. Biarkan halaman ini terbuka dan simpan berkas per kelompok. Menutup atau memuat ulang halaman mungkin mengharuskan Anda mengunduh lagi.",
    saveUnsupported: "API yang diperlukan untuk menyimpan berkas tidak tersedia. Izinkan unduhan dari situs ini atau gunakan browser yang mendukung unduhan berkas.",
    noScript: "JavaScript dinonaktifkan. Filter, pratinjau chart, dan pembuatan paket di situs ini tidak bisa dijalankan. Izinkan JavaScript untuk situs ini. Isi halaman dan panduan tetap bisa dibaca.",
    guide: "Baca panduan impor dan pemecahan masalah", errorDiagnostics: "Diagnostik dan bantuan kompatibilitas browser",
  },
  vi: {
    title: "Tương thích trình duyệt", mode: "Chế độ tương thích đơn giản", normal: "Giao diện chuẩn", simple: "Giao diện đơn giản",
    description: "Giảm hiệu ứng động, hiệu ứng làm mờ và các lớp bán trong suốt mà vẫn giữ chức năng chọn chart, xem trước và tải xuống. Tắt chế độ này để khôi phục tùy chọn hiệu ứng động trước đó.",
    diagnostics: "Kiểm tra khả năng tương thích của trình duyệt", checking: "Đang kiểm tra…", diagnosticHelp: "Kiểm tra bộ nhớ tải xuống và API lưu tệp. Kết quả chỉ được tạo trên thiết bị này và không tự động tải lên. API khả dụng không có nghĩa là tệp đã được lưu.",
    report: "Thông tin chẩn đoán trình duyệt", copy: "Sao chép thông tin chẩn đoán", copied: "Đã sao chép", manualCopy: "Không thể tự động sao chép. Hãy chọn và sao chép văn bản bên dưới.",
    fallback: "Bộ nhớ tải xuống không khả dụng. Hãy giữ trang này mở và lưu từng nhóm tệp. Bạn có thể phải tải lại nếu đóng hoặc tải lại trang.",
    saveUnsupported: "Trình duyệt không có API cần thiết để lưu tệp. Hãy cho phép trang này tải tệp xuống hoặc dùng trình duyệt hỗ trợ tải tệp.",
    noScript: "JavaScript đang tắt. Bạn không thể lọc, xem trước chart hay đóng gói tệp trên trang. Hãy bật JavaScript cho trang này. Bạn vẫn có thể đọc nội dung hiện có và các hướng dẫn.",
    guide: "Đọc hướng dẫn nhập và khắc phục sự cố", errorDiagnostics: "Chẩn đoán trình duyệt và trợ giúp tương thích",
  },
  ko: {
    title: "브라우저 호환성", mode: "간소화 호환 모드", normal: "표준 인터페이스", simple: "간소화 인터페이스",
    description: "채보 선택, 미리보기, 다운로드를 유지하면서 애니메이션, 흐림 효과 및 반투명 레이어를 줄입니다. 이 모드를 끄면 원래 애니메이션 설정으로 돌아갑니다.",
    diagnostics: "브라우저 호환성 확인", checking: "확인 중…", diagnosticHelp: "다운로드 저장 공간과 파일 저장 API를 확인합니다. 결과는 이 기기에서만 생성되며 자동으로 업로드되지 않습니다. API를 사용할 수 있어도 파일이 실제로 저장되었다는 뜻은 아닙니다.",
    report: "브라우저 진단 정보", copy: "진단 정보 복사", copied: "복사됨", manualCopy: "자동으로 복사할 수 없습니다. 아래 텍스트를 선택해 직접 복사하세요.",
    fallback: "다운로드 저장 공간을 사용할 수 없습니다. 페이지를 열어 둔 채 파일을 나누어 저장하세요. 페이지를 닫거나 새로고침하면 다시 다운로드해야 할 수 있습니다.",
    saveUnsupported: "파일 저장에 필요한 API를 사용할 수 없습니다. 이 사이트의 다운로드를 허용하거나 파일 다운로드를 지원하는 브라우저를 사용하세요.",
    noScript: "JavaScript가 꺼져 있어 필터, 채보 미리보기, 사이트 내 파일 묶기 기능을 사용할 수 없습니다. 이 사이트에서 JavaScript를 허용하세요. 기존 페이지 내용과 가이드는 계속 읽을 수 있습니다.",
    guide: "가져오기 및 문제 해결 가이드 보기", errorDiagnostics: "브라우저 진단 및 호환성 도움말",
  },
  ms: {
    title: "Keserasian pelayar", mode: "Mod keserasian ringkas", normal: "Antara muka standard", simple: "Antara muka ringkas",
    description: "Kurangkan animasi, kesan kabur dan lapisan lut sinar tanpa menjejaskan pemilihan carta, pratonton atau muat turun. Tetapan animasi asal dipulihkan apabila mod ini dimatikan.",
    diagnostics: "Semak keserasian pelayar", checking: "Sedang menyemak…", diagnosticHelp: "Semak storan muat turun dan API penyimpanan fail. Keputusan dijana pada peranti ini sahaja dan tidak dimuat naik secara automatik. Ketersediaan API tidak bermakna fail telah disimpan.",
    report: "Maklumat diagnostik pelayar", copy: "Salin maklumat diagnostik", copied: "Disalin", manualCopy: "Tidak dapat menyalin secara automatik. Pilih dan salin teks di bawah secara manual.",
    fallback: "Storan muat turun tidak tersedia. Biarkan halaman ini terbuka dan simpan fail secara berkelompok. Anda mungkin perlu memuat turun semula jika menutup atau memuat semula halaman.",
    saveUnsupported: "API yang diperlukan untuk menyimpan fail tidak tersedia. Benarkan muat turun daripada laman ini atau gunakan pelayar yang menyokong muat turun fail.",
    noScript: "JavaScript dimatikan. Penapis, pratonton carta dan pembungkusan fail pada laman ini tidak dapat digunakan. Benarkan JavaScript untuk laman ini. Kandungan sedia ada dan panduan masih boleh dibaca.",
    guide: "Baca panduan import dan penyelesaian masalah", errorDiagnostics: "Diagnostik pelayar dan bantuan keserasian",
  },
  fil: {
    title: "Compatibility ng browser", mode: "Simpleng compatibility mode", normal: "Karaniwang interface", simple: "Simpleng interface",
    description: "Bawasan ang animation, blur, at mga bahagyang transparent na layer. Magagamit pa rin ang pagpili ng chart, pag-preview, at pag-download. Babalik ang dati mong setting ng animation kapag pinatay ang mode na ito.",
    diagnostics: "Suriin ang compatibility ng browser", checking: "Sinusuri…", diagnosticHelp: "Sinusuri ang storage para sa mga download at ang mga API para sa pag-save ng file. Sa device lang na ito ginagawa ang resulta at hindi ito awtomatikong ina-upload. Hindi ibig sabihin na naka-save na ang file kapag available ang mga API.",
    report: "Impormasyon sa diagnosis ng browser", copy: "Kopyahin ang resulta ng pagsusuri", copied: "Nakopya na", manualCopy: "Hindi awtomatikong nakopya. Piliin at kopyahin ang teksto sa ibaba.",
    fallback: "Hindi available ang storage para sa mga download. Hayaang bukas ang page na ito at i-save ang bawat grupo ng file. Baka kailanganin mong mag-download ulit kapag isinara o ni-reload ang page.",
    saveUnsupported: "Hindi available ang mga API na kailangan para mag-save ng file. Payagan ang mga download mula sa site na ito o gumamit ng browser na sumusuporta sa pag-download ng file.",
    noScript: "Naka-off ang JavaScript. Hindi magagamit ang mga filter, chart preview, at pagbuo ng file package sa site. Payagan ang JavaScript para sa site na ito. Mababasa pa rin ang nilalaman ng page at mga gabay.",
    guide: "Basahin ang gabay sa pag-import at pag-aayos ng problema", errorDiagnostics: "Pagsusuri at tulong sa compatibility ng browser",
  },
} satisfies Record<Locale, Record<keyof typeof baseCopy.en, string>>;

export function getBrowserCompatibilityCopy(locale: Locale) {
  return copy[locale];
}
