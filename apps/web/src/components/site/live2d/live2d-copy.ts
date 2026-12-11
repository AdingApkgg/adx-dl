import type { Locale } from "@/lib/i18n";

// The mascot's speech (public/live2d/waifu-tips.json and hitokoto) is part of
// the character and stays Chinese; only the controls around her are localized.
export type Live2DCopy = {
  toolbar: string;
  tools: {
    hitokoto: string;
    asteroids: string;
    switchModel: string;
    switchTexture: string;
    photo: string;
    info: string;
    quit: string;
  };
  settings: {
    title: string;
    description: string;
    enable: string;
    disable: string;
    /** Link to the mascot page, for everyone the corner leaves out. */
    openPage: string;
  };
  page: {
    /** "More" menu entry. */
    navLabel: string;
    title: string;
    description: string;
    loading: string;
    failed: string;
    tapHint: string;
    actionsTitle: string;
    cornerTitle: string;
    credits: string;
  };
};

const copies: Record<Locale, Live2DCopy> = {
  zh: {
    toolbar: "看板娘工具栏",
    tools: {
      hitokoto: "一言",
      asteroids: "打飞机",
      switchModel: "换人",
      switchTexture: "换装",
      photo: "拍照",
      info: "关于",
      quit: "再见（可在设置中重新打开）",
    },
    settings: {
      title: "看板娘",
      description: "右下角的 Live2D 看板娘。仅在宽屏、使用鼠标且未开启简化兼容模式时出现。",
      enable: "显示",
      disable: "隐藏",
      openPage: "打开看板娘页面（手机和触屏也能用）",
    },
    page: {
      navLabel: "看板娘",
      title: "看板娘",
      description:
        "和站里的 Live2D 看板娘玩一会儿吧：换衣服、换人、听她念一句一言，或者给她拍张照。手机和触屏设备也能在这里见到她。",
      loading: "看板娘正在赶来…",
      failed: "看板娘没能出现。可能是连不上模型所在的 CDN（npmmirror），或者浏览器不支持 WebGL。",
      tapHint: "点她一下，她会做动作。",
      actionsTitle: "互动",
      cornerTitle: "在其他页面的右下角",
      credits: "模型来自 AdingApkgg/live2d-api（weblive2d），由 Live2D Cubism 2 Core 渲染（© Live2D Inc.）。",
    },
  },
  en: {
    toolbar: "Mascot tools",
    tools: {
      hitokoto: "Random quote",
      asteroids: "Play Asteroids",
      switchModel: "Switch character",
      switchTexture: "Change outfit",
      photo: "Take a photo",
      info: "About",
      quit: "Goodbye (turn her back on in Settings)",
    },
    settings: {
      title: "Live2D mascot",
      description:
        "The Live2D mascot in the bottom-right corner. She only appears on wide screens with a mouse, with simple compatibility mode off.",
      enable: "Show",
      disable: "Hide",
      openPage: "Open the mascot page (works on phones and touch screens too)",
    },
    page: {
      navLabel: "Live2D mascot",
      title: "Live2D Mascot",
      description:
        "Spend a moment with the site's Live2D mascot: change her outfit, switch characters, hear a random quote, or take her photo. Phones and touch screens can meet her here too.",
      loading: "She's on her way…",
      failed:
        "The mascot couldn't appear. The model CDN (npmmirror) may be unreachable, or this browser lacks WebGL.",
      tapHint: "Tap her and she'll move. Her lines are in Chinese.",
      actionsTitle: "Play",
      cornerTitle: "In the corner of other pages",
      credits:
        "Models from AdingApkgg/live2d-api (weblive2d), rendered with the Live2D Cubism 2 Core (© Live2D Inc.).",
    },
  },
  ja: {
    toolbar: "看板娘ツール",
    tools: {
      hitokoto: "ひとこと",
      asteroids: "シューティング",
      switchModel: "キャラ切替",
      switchTexture: "着替え",
      photo: "撮影",
      info: "について",
      quit: "さようなら（設定から再表示できます）",
    },
    settings: {
      title: "看板娘",
      description:
        "右下に表示される Live2D の看板娘です。ワイド画面でマウスを使い、簡易互換モードがオフのときだけ表示されます。",
      enable: "表示",
      disable: "非表示",
      openPage: "看板娘ページを開く（スマホ・タッチ端末でも使えます）",
    },
    page: {
      navLabel: "看板娘",
      title: "看板娘",
      description:
        "サイトの Live2D 看板娘とひと休み。着替え、キャラ切替、ひとこと、撮影ができます。スマホやタッチ端末でもここで会えます。",
      loading: "看板娘が向かっています…",
      failed:
        "看板娘を表示できませんでした。モデルの CDN（npmmirror）に接続できないか、ブラウザが WebGL に対応していない可能性があります。",
      tapHint: "タップすると動きます。セリフは中国語です。",
      actionsTitle: "あそぶ",
      cornerTitle: "ほかのページの右下",
      credits:
        "モデルは AdingApkgg/live2d-api（weblive2d）、描画は Live2D Cubism 2 Core（© Live2D Inc.）です。",
    },
  },
  zht: {
    toolbar: "看板娘工具列",
    tools: {
      hitokoto: "隨機語錄",
      asteroids: "玩太空射擊遊戲",
      switchModel: "切換角色",
      switchTexture: "換裝",
      photo: "拍照",
      info: "關於",
      quit: "再見（可在設定中重新顯示）",
    },
    settings: {
      title: "看板娘",
      description: "在右下角顯示 Live2D 看板娘。只有使用寬螢幕和滑鼠，且未開啟簡化相容模式時，才會出現。",
      enable: "顯示",
      disable: "隱藏",
      openPage: "開啟看板娘頁面（也支援手機和觸控螢幕）",
    },
    page: {
      navLabel: "看板娘",
      title: "看板娘",
      description: "來和本站的 Live2D 看板娘玩吧：幫她換裝、切換角色、聽一句隨機語錄，或給她拍張照。在手機和觸控裝置上也能在這裡見到她。",
      loading: "看板娘正在趕來…",
      failed: "無法顯示看板娘。可能是無法連線至模型 CDN（npmmirror），或瀏覽器不支援 WebGL。",
      tapHint: "點一下她，她就會動。台詞維持原文。",
      actionsTitle: "互動",
      cornerTitle: "其他頁面的右下角",
      credits: "模型來自 AdingApkgg/live2d-api（weblive2d），以 Live2D Cubism 2 Core（© Live2D Inc.）渲染。",
    },
  },
  id: {
    toolbar: "Alat maskot",
    tools: {
      hitokoto: "Kutipan acak",
      asteroids: "Main Asteroids",
      switchModel: "Ganti karakter",
      switchTexture: "Ganti pakaian",
      photo: "Ambil foto",
      info: "Tentang",
      quit: "Sampai jumpa (tampilkan lagi di Pengaturan)",
    },
    settings: {
      title: "Maskot Live2D",
      description: "Maskot Live2D di sudut kanan bawah. Ia hanya muncul di layar lebar dengan mouse dan saat mode kompatibilitas sederhana nonaktif.",
      enable: "Tampilkan",
      disable: "Sembunyikan",
      openPage: "Buka halaman maskot (bisa juga di ponsel dan layar sentuh)",
    },
    page: {
      navLabel: "Maskot Live2D",
      title: "Maskot Live2D",
      description: "Temui maskot Live2D situs ini. Ganti pakaiannya, pilih karakter lain, dengarkan kutipan acak, atau ambil fotonya. Halaman ini juga bisa dibuka di ponsel dan layar sentuh.",
      loading: "Maskot sedang dalam perjalanan…",
      failed: "Maskot tidak bisa ditampilkan. CDN model (npmmirror) mungkin tidak dapat dijangkau, atau browser tidak mendukung WebGL.",
      tapHint: "Ketuk dia agar bergerak. Dialognya berbahasa Mandarin.",
      actionsTitle: "Interaksi",
      cornerTitle: "Di sudut kanan bawah halaman lain",
      credits: "Model dari AdingApkgg/live2d-api (weblive2d), dirender dengan Live2D Cubism 2 Core (© Live2D Inc.).",
    },
  },
  vi: {
    toolbar: "Công cụ linh vật",
    tools: {
      hitokoto: "Câu nói ngẫu nhiên",
      asteroids: "Chơi Asteroids",
      switchModel: "Đổi nhân vật",
      switchTexture: "Đổi trang phục",
      photo: "Chụp ảnh",
      info: "Giới thiệu",
      quit: "Tạm biệt (có thể bật lại trong Cài đặt)",
    },
    settings: {
      title: "Linh vật Live2D",
      description: "Linh vật Live2D ở góc dưới bên phải. Cô ấy chỉ xuất hiện trên màn hình rộng có chuột khi tắt chế độ tương thích đơn giản.",
      enable: "Hiện",
      disable: "Ẩn",
      openPage: "Mở trang linh vật (dùng được trên điện thoại và màn hình cảm ứng)",
    },
    page: {
      navLabel: "Linh vật Live2D",
      title: "Linh vật Live2D",
      description: "Gặp linh vật Live2D của trang: thay trang phục, đổi nhân vật, nghe một câu nói ngẫu nhiên hoặc chụp ảnh. Bạn cũng có thể gặp cô ấy ở đây trên điện thoại và thiết bị cảm ứng.",
      loading: "Linh vật đang đến…",
      failed: "Không thể hiển thị linh vật. Có thể không kết nối được với CDN của mô hình (npmmirror) hoặc trình duyệt không hỗ trợ WebGL.",
      tapHint: "Chạm vào cô ấy để xem chuyển động. Lời thoại bằng tiếng Trung.",
      actionsTitle: "Tương tác",
      cornerTitle: "Ở góc dưới bên phải các trang khác",
      credits: "Mô hình từ AdingApkgg/live2d-api (weblive2d), hiển thị bằng Live2D Cubism 2 Core (© Live2D Inc.).",
    },
  },
  ko: {
    toolbar: "마스코트 도구 모음",
    tools: {
      hitokoto: "무작위 한마디",
      asteroids: "Asteroids 플레이",
      switchModel: "캐릭터 바꾸기",
      switchTexture: "의상 바꾸기",
      photo: "사진 찍기",
      info: "정보",
      quit: "안녕 (설정에서 다시 표시할 수 있어요)",
    },
    settings: {
      title: "Live2D 마스코트",
      description: "오른쪽 아래에 나타나는 Live2D 마스코트입니다. 넓은 화면에서 마우스를 사용하고 간소화 호환 모드를 껐을 때만 나타납니다.",
      enable: "표시",
      disable: "숨기기",
      openPage: "마스코트 페이지 열기 (휴대전화 및 터치스크린 지원)",
    },
    page: {
      navLabel: "Live2D 마스코트",
      title: "Live2D 마스코트",
      description: "사이트의 Live2D 마스코트를 만나 보세요. 의상을 바꾸거나, 다른 캐릭터로 바꾸거나, 무작위 한마디를 듣거나, 사진을 찍을 수 있어요. 휴대전화와 터치스크린에서도 이 페이지를 열 수 있습니다.",
      loading: "마스코트가 오고 있어요…",
      failed: "마스코트를 표시할 수 없습니다. 모델 CDN(npmmirror)에 연결할 수 없거나 브라우저가 WebGL을 지원하지 않을 수 있습니다.",
      tapHint: "마스코트를 누르면 움직여요. 대사는 중국어입니다.",
      actionsTitle: "상호작용",
      cornerTitle: "다른 페이지의 오른쪽 아래",
      credits: "AdingApkgg/live2d-api(weblive2d)의 모델을 Live2D Cubism 2 Core(© Live2D Inc.)로 렌더링합니다.",
    },
  },
  ms: {
    toolbar: "Alat maskot",
    tools: {
      hitokoto: "Petikan rawak",
      asteroids: "Main Asteroids",
      switchModel: "Tukar watak",
      switchTexture: "Tukar pakaian",
      photo: "Ambil gambar",
      info: "Perihal",
      quit: "Jumpa lagi (boleh dipaparkan semula dalam Tetapan)",
    },
    settings: {
      title: "Maskot Live2D",
      description: "Maskot Live2D di sudut kanan bawah. Ia hanya muncul pada skrin lebar yang menggunakan tetikus apabila mod keserasian ringkas dimatikan.",
      enable: "Papar",
      disable: "Sembunyi",
      openPage: "Buka halaman maskot (boleh juga digunakan pada telefon dan skrin sentuh)",
    },
    page: {
      navLabel: "Maskot Live2D",
      title: "Maskot Live2D",
      description: "Luangkan masa bersama maskot Live2D laman ini. Tukar pakaiannya, pilih watak lain, dengar petikan rawak atau ambil gambarnya. Telefon dan skrin sentuh juga boleh membuka halaman ini.",
      loading: "Maskot sedang dalam perjalanan…",
      failed: "Maskot tidak dapat dipaparkan. CDN model (npmmirror) mungkin tidak dapat dicapai, atau pelayar tidak menyokong WebGL.",
      tapHint: "Ketik maskot untuk melihatnya bergerak. Dialognya dalam bahasa Cina.",
      actionsTitle: "Interaksi",
      cornerTitle: "Di sudut kanan bawah halaman lain",
      credits: "Model daripada AdingApkgg/live2d-api (weblive2d), dipaparkan menggunakan Live2D Cubism 2 Core (© Live2D Inc.).",
    },
  },
  fil: {
    toolbar: "Mga tool ng mascot",
    tools: {
      hitokoto: "Random na quote",
      asteroids: "Maglaro ng Asteroids",
      switchModel: "Palitan ang karakter",
      switchTexture: "Palitan ang damit",
      photo: "Kunan ng litrato",
      info: "Tungkol sa mascot",
      quit: "Paalam (puwedeng ipakita ulit sa Mga Setting)",
    },
    settings: {
      title: "Live2D mascot",
      description: "Ang Live2D mascot sa ibabang kanang sulok. Lumalabas lang siya sa malapad na screen na may mouse at kapag naka-off ang simpleng compatibility mode.",
      enable: "Ipakita",
      disable: "Itago",
      openPage: "Buksan ang page ng mascot (gagana rin sa phone at touchscreen)",
    },
    page: {
      navLabel: "Live2D mascot",
      title: "Live2D Mascot",
      description: "Kilalanin ang Live2D mascot ng site. Palitan ang damit o karakter, makinig sa random na quote, o kunan siya ng litrato. Makikita rin siya rito sa phone at touchscreen.",
      loading: "Papunta na ang mascot…",
      failed: "Hindi maipakita ang mascot. Baka hindi maabot ang CDN ng modelo (npmmirror) o hindi suportado ng browser ang WebGL.",
      tapHint: "I-tap siya para gumalaw. Nasa wikang Chinese ang mga linya niya.",
      actionsTitle: "Makipaglaro",
      cornerTitle: "Sa ibabang kanang sulok ng ibang page",
      credits: "Mga modelo mula sa AdingApkgg/live2d-api (weblive2d), na-render gamit ang Live2D Cubism 2 Core (© Live2D Inc.).",
    },
  },
};

export function getLive2DCopy(locale: Locale): Live2DCopy {
  return copies[locale];
}
