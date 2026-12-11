import { defineGuide } from "./define-guide";

export const guideFil = defineGuide({
  install: {
    heading: "Pag-install ng AstroDX",
    intro: "Ang AstroDX ay simulator na kahawig ng maimai at binuo ng komunidad. Mga chart lang ang makukuha sa site na ito, hindi ang app mismo. Magkaiba ang pinagkukunan ng app sa bawat platform, kaya sundin ang gabay para sa device mo.",
    platforms: [
      "iOS / iPadOS: hanapin at i-install ang AstroDX mula mismo sa App Store. Ito ang stable na bersiyong inirerekomenda ng mga developer. (Hindi na kailangan ang TestFlight o pag-sideload ng IPA na binabanggit sa mga lumang gabay.)",
      "Android: i-download at i-install ang pinakabagong APK mula sa GitHub Releases. Kapag humingi ng pahintulot ang Android na mag-install ng app mula sa hindi kilalang source, kailangan mo itong payagan nang manu-mano.",
    ],
    firstLaunch: "Pagkatapos mag-install, buksan muna ang laro at hintaying ganap itong mag-load kahit isang beses bago mag-import ng mga chart. Sa unang pagbukas pa lang ginagawa ng AstroDX ang mga folder nito. Kung lalaktawan mo ito, walang mapaglalagyan ang mga ini-import na chart. Normal na walang laman ang listahan ng kanta sa unang pagbukas.",
    appStoreNote: "stable na bersiyon para sa iOS / iPadOS (inirerekomenda)",
    githubReleasesNote: "pinakabagong APK para sa Android",
    wikiNote: "opisyal na dokumentasyong sinusundan ng pahinang ito (Ingles)",
  },
  download: {
    heading: "Paghahanap at pag-download ng mga chart dito",
    catalog: "Sa katalogo, puwede kang maghanap ayon sa pamagat ng kanta, artist, o ibang tawag na gamit ng komunidad (puwede rin ang romaji). Puwede ring mag-filter ayon sa bersiyon, genre, level, BPM, at mga asset na kasama. Buksan ang pahina ng chart para i-download ito.",
    formatIntro: "Piliin ang format ng archive sa menu sa tabi ng button sa pag-download. Pareho ang mga file sa tatlong format; ang lalagyan lang ang naiiba:",
    formats: [
      ".adx — inirerekomendang format para sa pag-import sa AstroDX. Sa Android, buksan o i-share ang file gamit ang AstroDX. Sa iOS, ilipat ito sa mismong folder na AstroDX, tapos buksan ulit ang laro. Hindi kailangang i-extract.",
      ".zip — karaniwang archive na mabubuksan sa anumang operating system. Magandang gamitin kung gusto mo munang ayusin ang mga file sa computer bago ilipat sa cellphone.",
      ".tar.gz — para sa command line o pagtatago ng archive. Hindi ito mai-import sa pagpapalit lang ng extension sa .adx. Para ma-import sa laro, i-download ulit sa format na .adx.",
    ],
    bga: "Ang chart na may BGA ay may kasamang video na pang-background (pv.mp4). Background lang ang naaapektuhan nito, hindi ang paghusga sa timing. I-off ang “Isama ang BGA video” para lumiit ang download. Kung malaki pa rin ang isang chart para sa cellphone, huwag isama ang BGA o mag-download sa computer.",
    mobileSteps: [
      "Sa cellphone, hinahati sa magkakahiwalay na maliliit na batch ang sabayang pag-download. Huwag isara ang pahina. Hintaying matapos ang pagbuo ng kasalukuyang batch, tapos piliin ang “I-save ang file” para sa bawat archive.",
      "Tingnan ang listahan ng mga download sa browser at tiyaking tapos nang ma-download ang lahat ng file sa batch na ito. Kung may kulang o kailangang ulitin, piliin ang “I-save ulit” bago kumpirmahing burahin ang cache.",
      "Piliin ang “Na-save na ang mga file, ituloy sa susunod na batch” para burahin ang cache ng batch na ito at simulan ang susunod. Sa huling batch, piliin ang “Na-save na ang mga file, tapusin na” para burahin ang cache. I-save at i-import nang paisa-isa ang mga archive. Mababasa pa rin ang gabay sa pag-import pagkatapos burahin ang cache.",
    ],
    cache: "Pagkatapos i-reload ang pahina, mabubuo lang ulit ang archive mula sa na-download na data kung hindi pa inaalis ang gawain sa pag-download at hindi pa binubura ang cache. Kapag nabura na ang cache, hindi na magagamit ang data nito sa muling pag-save. Kapag tapos nang ma-download ang lahat ng piniling chart, puwede mo itong i-download ulit mula sa “Mga kamakailang download” sa panel ng mga download. Kung hindi pa tapos, kumpletuhin muna ang natitirang batch o piliin ulit ang mga chart na ida-download.",
    mirrors: "May ilang mirror na puwedeng pagkunan ng download. Kung mabagal ang kasalukuyang mirror, palitan ang default sa panel ng mga setting o pumili ng ibang mirror para sa download na ito lang.",
  },
  import: {
    heading: "Pag-import ng mga chart",
    archive: "Ang ina-import ng AstroDX ay file na .adx. Isa lang itong zip na naglalaman ng buong folder ng kanta at pinalitan ang extension ng .adx. Handa nang gamitin ang .adx na galing sa site na ito. Kung .zip ang meron ka, palitan lang ang extension ng .adx. Kung hindi mapalitan ang extension, puwede ring pangalanang “pangalan.adx.zip”.",
    platformSteps: [
      "iOS / iPadOS: buksan ang Files app at ilipat ang .adx sa folder na AstroDX na may icon ng app. Sa mismong folder na iyon ito ilagay, hindi sa mga folder na levels o collections sa loob nito.",
      "Android: i-tap ang .adx sa file manager at piliin ang AstroDX sa menu na “Open with” (Buksan gamit ang). Kung wala roon ang AstroDX, pindutin nang matagal ang file, piliin ang “Share” (Ibahagi), at piliin ang AstroDX sa sharing menu.",
      "Kung sa computer nag-download: huwag nang i-extract ang .adx; ilipat lang ito sa cellphone. Gumamit ng AirDrop sa Mac, o LocalSend (inirerekomenda ng opisyal na Wiki), cable, o cloud storage sa Windows / Linux. Pagkatapos, sundin ang hakbang sa itaas para sa device mo.",
    ],
    progress: "Pagbukas ng AstroDX, makikita mo ang progress bar ng pag-import. Kapag tapos na, lilitaw ang mga bagong chart sa pagpili ng kanta. Sa iOS, awtomatikong pinoproseso ang mga file sa susunod na pagbukas ng laro. Sa Android, nagsisimula ito kapag ibinigay mo ang file sa AstroDX.",
    storage: "Ang laro ang namamahala sa levels at collections sa loob ng folder na AstroDX. Nasa levels ang mga chart file, at may tig-isang manifest.json ang bawat koleksiyon sa collections. Nasa opisyal na Wiki kung paano manu-manong mag-edit ng koleksiyon, pero hindi kailangang galawin ang dalawang folder sa karaniwang pag-import.",
    video: { label: "Gabay sa video · pag-import ng mga chart", note: "screen recording sa Bilibili (Tsino)" },
    wikiIos: { label: "Wiki · gabay sa pag-import sa iOS / iPadOS", note: "opisyal na gabay na may mga hakbang (Ingles)" },
    wikiAndroid: { label: "Wiki · gabay sa pag-import sa Android", note: "pahina sa Ingles na may video" },
  },
  troubleshooting: {
    heading: "Mga karaniwang problema",
    items: [
      {
        q: "Natigil o napakabagal ng download. Ano ang gagawin?",
        a: "Kadalasan, hindi maayos ang koneksiyon ng network mo sa kasalukuyang mirror. Buksan ang panel ng mga setting, sukatin ulit ang latency sa seksiyong “Mga download”, lumipat sa mirror na mas mababa ang latency at simulang muli ang pag-download. Puwedeng ulitin ang naputol na download mula sa panel ng mga download. Hindi na kukunin ulit ang mga file na tapos nang ma-download.",
      },
      {
        q: "Naghihintay sa pag-save ang sabayang pag-download sa cellphone. Bakit hindi nagsisimula ang susunod na batch?",
        a: "Hinihintay ng site ang kumpirmasyong na-save na ang batch na ito. I-save ang bawat file, tiyaking tapos na ang mga ito sa listahan ng mga download ng browser, tapos piliin ang “Na-save na ang mga file, ituloy sa susunod na batch”. Sa huling batch, piliin ang “Na-save na ang mga file, tapusin na”. Hindi na makakapag-save ulit mula sa cache kapag nabura na ito. Kapag tapos nang ma-download ang lahat ng piniling chart, gamitin ang “Mga kamakailang download” sa panel ng mga download para kunin ang mga ito ulit. Kung hindi pa tapos, kumpletuhin ang natitirang batch o piliin ulit ang mga chart. Panatilihing bukas ang pahina habang nagda-download.",
      },
      {
        q: "Naipadala na ang kahilingang mag-save, pero hindi ko makita ang file o naging .bin ito.",
        a: "Ibig sabihin lang nito na natanggap ng browser ang kahilingan, hindi na naka-save na ang file sa device. Tingnan muna ang mga download ng browser, tapos hanapin ang natapos na file sa Files o sa file manager. Habang hindi pa nabubura ang cache, piliin ang “I-save ulit”. Kung naging .bin ang file, subukang i-save ulit o mag-download ng .zip at sundin ang mga hakbang sa pagpapalit ng pangalan sa gabay sa pag-import. Huwag basta palitan ang .bin ng .adx. Kung nabura na ang cache at tapos nang ma-download ang lahat ng piniling chart, gamitin ang “Mga kamakailang download” sa panel. Kung hindi pa tapos, kumpletuhin ang natitirang batch o piliin ulit ang mga chart.",
      },
      {
        q: "Ayaw bumukas ng archive o sinasabing sira ang file.",
        a: "Tiyaking tapos na itong ma-save sa listahan ng mga download ng browser. Piliin ang “I-save ulit” habang may cache pa. Kung sira pa rin ang file o nabura na ang cache, i-download ulit. Huwag manu-manong i-extract ang .adx. Palitan ang pangalan ng .zip ng .adx o pangalan.adx.zip para ma-import ito. Hindi sapat ang pagpapalit lang ng extension ng .tar.gz: mag-download ng .adx para sa laro, o gumamit ng tool na sumusuporta sa TAR.GZ para i-extract ang archive.",
      },
      {
        q: "Hindi lumalabas ang chart sa AstroDX pagkatapos i-import.",
        a: "Ang pinakakaraniwang dahilan ay nailagay ang archive sa folder na levels. Nakalista ito sa opisyal na Wiki bilang isang kilalang pagkakamali. Ilagay ang .adx sa mismong folder na AstroDX (iOS), o ibigay ito sa AstroDX sa pamamagitan ng “Open with” o “Share” (Android) at hayaang ang laro ang mag-extract. Tiyakin ding nabuksan at nag-load nang buo ang laro kahit isang beses pagkatapos i-install para malikha ang mga folder nito. Kung wala pa rin ang chart, buksan ulit ang app.",
      },
      {
        q: "Walang “Open with” o “Share” sa file manager ng Android.",
        a: "Gumamit ng ibang file manager. Iminumungkahi ng opisyal na Wiki ang ZArchiver o Android SAF. Kung lumabas ang IOException: Permission denied, karaniwang naisulat ulit ng file manager na may mas mataas na pahintulot ang mga chart file, kaya hindi na mabasa ng AstroDX. I-import ulit gamit ang paraang nasa itaas.",
      },
      {
        q: "Hindi ko mapalitan ang extension ng file sa iOS.",
        a: "Sa Files app, buksan ang menu na may tatlong tuldok → View Options at i-on ang “Show All Filename Extensions”. Pindutin nang matagal ang file para palitan ang pangalan. Kung ayaw pa rin, pangalanan itong “pangalan.adx.zip”. Tinatanggap din iyon ng AstroDX.",
      },
      {
        q: "Walang tunog sa laro o blangko ang cover art.",
        a: "Walang track.mp3 o bg.png sa folder ng kanta. May mga chart na sadyang walang kasamang audio o cover art mula sa pinagmulan. Nakalagay sa mga label ng asset sa itaas ng pahina ng chart kung ano ang kasama. Kung ipinapakita ng pahina na naroon ang asset pero wala sa kopya mo, i-download ulit ang buong archive.",
      },
    ],
    contact: "May problema pa rin? Ipadala ang pangalan ng chart at detalye ng nangyayari sa alinman sa mga channel na ito:",
    siteIssuesNote: "pag-uulat ng mga bug at mungkahi para sa site na ito",
    appIssues: { label: "Mga isyu sa AstroDX app", note: "iulat ang mga bug ng laro sa repository ng mga developer" },
    qq: { label: "Grupo sa QQ", note: "pangunahing grupo ng mga manlalaro sa Tsina" },
    telegram: { label: "Grupo sa Telegram", note: "mga manlalaro sa iba't ibang bansa at balita sa site" },
  },
}, "en");
