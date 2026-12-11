import content from "@content/donate.json";

import {
  localizeLinkText,
  type DescribedLinkTranslation,
  type LocalizedLinkText,
} from "@/lib/site-link-localization";

export type DonateMethod = {
  name: LocalizedLinkText;
  url: string;
  description: LocalizedLinkText;
};

// USDT (TRC20) wallet address, rendered on /donate with a copy button.
export const DONATE_TRC20_ADDRESS = "TGXpGgXBrFGjQLX8WuS3QAswCGzFyrnp1r";

// Public block-explorer page for the address above, linked from the TRC20 card.
export const DONATE_TRC20_EXPLORER_URL = `https://tronscan.org/address/${DONATE_TRC20_ADDRESS}`;

const translations: Partial<Record<string, DescribedLinkTranslation>> = {
  "https://afdian.com/a/scale": {
    name: {
      zht: "愛發電",
      id: "Afdian (爱发电)",
      vi: "Afdian (爱发电)",
      ko: "Afdian (爱发电)",
      ms: "Afdian (爱发电)",
      fil: "Afdian (爱发电)",
    },
    description: {
      zht: "適合中國大陸的支持者，支援支付寶和微信支付。",
      id: "Cocok untuk pendukung di Tiongkok. Mendukung Alipay dan WeChat Pay.",
      vi: "Phù hợp với người ủng hộ ở Trung Quốc, hỗ trợ Alipay và WeChat Pay.",
      ko: "중국 내 후원자에게 적합하며 Alipay와 WeChat Pay를 지원합니다.",
      ms: "Sesuai untuk penyokong di China. Menyokong Alipay dan WeChat Pay.",
      fil: "Para sa mga tagasuporta sa China. Tumatanggap ng Alipay at WeChat Pay.",
    },
  },
  "https://patreon.com/KirigayaAsuna": {
    name: "en",
    description: {
      zht: "適合國際支持者，可用信用卡等方式付款。",
      id: "Cocok untuk pendukung internasional, dengan opsi pembayaran kartu dan lainnya.",
      vi: "Phù hợp với người ủng hộ quốc tế, hỗ trợ thanh toán bằng thẻ và các phương thức khác.",
      ko: "해외 후원자에게 적합하며 카드 등으로 결제할 수 있습니다.",
      ms: "Sesuai untuk penyokong antarabangsa, dengan pilihan bayaran kad dan kaedah lain.",
      fil: "Para sa mga tagasuporta sa iba't ibang bansa. Puwedeng magbayad gamit ang card at iba pang paraan.",
    },
  },
  "https://ko-fi.com/narusaka": {
    name: "en",
    description: {
      zht: "透過 Ko-fi 請我喝杯咖啡，送出單次贊助。",
      id: "Traktir saya kopi lewat donasi sekali bayar di Ko-fi.",
      vi: "Mời mình một ly cà phê bằng khoản ủng hộ một lần qua Ko-fi.",
      ko: "Ko-fi에서 일회성 후원으로 커피 한 잔을 사 주세요.",
      ms: "Belanja saya secawan kopi dengan sumbangan sekali sahaja di Ko-fi.",
      fil: "Ilibre ako ng kape gamit ang minsanang donasyon sa Ko-fi.",
    },
  },
  "https://paypal.me/asunanarusaka": {
    name: "en",
    description: {
      zht: "透過 PayPal.Me 直接送出單次贊助。",
      id: "Kirim donasi satu kali langsung melalui PayPal.Me.",
      vi: "Gửi khoản ủng hộ một lần trực tiếp qua PayPal.Me.",
      ko: "PayPal.Me에서 일회성 후원을 바로 보낼 수 있습니다.",
      ms: "Hantar sumbangan sekali sahaja terus melalui PayPal.Me.",
      fil: "Direktang magpadala ng minsanang donasyon gamit ang PayPal.Me.",
    },
  },
  "https://liberapay.com/iii/": {
    name: "en",
    description: {
      zht: "透過 Liberapay 定期贊助本站。",
      id: "Dukung situs ini dengan donasi rutin melalui Liberapay.",
      vi: "Ủng hộ trang web bằng các khoản đóng góp định kỳ qua Liberapay.",
      ko: "Liberapay에서 정기 후원으로 이 사이트를 지원할 수 있습니다.",
      ms: "Sokong laman ini dengan sumbangan berkala melalui Liberapay.",
      fil: "Suportahan ang site sa pamamagitan ng regular na donasyon sa Liberapay.",
    },
  },
};

// Link-based donation methods rendered on /donate. Keep destination and order
// from the editor JSON; Liberapay can pick its own language on arrival.
export const donateMethods: DonateMethod[] = content.methods.map((method) => {
  const translation = translations[method.url];
  return {
    ...method,
    name: localizeLinkText(method.name, translation?.name),
    description: localizeLinkText(method.description, translation?.description),
  };
});
