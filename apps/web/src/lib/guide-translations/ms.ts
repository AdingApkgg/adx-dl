import { defineGuide } from "./define-guide";

export const guideMs = defineGuide({
  install: {
    heading: "Memasang AstroDX",
    intro: "AstroDX ialah simulator gaya maimai yang dibangunkan oleh komuniti. Laman ini hanya menyediakan carta, bukan aplikasinya. Sumber muat turun aplikasi berbeza mengikut platform, jadi ikuti panduan untuk peranti anda.",
    platforms: [
      "iOS / iPadOS: cari dan pasang AstroDX terus daripada App Store. Inilah keluaran stabil yang disyorkan oleh pembangun. (Panduan lama yang menyebut TestFlight atau memasang fail IPA dari luar App Store tidak lagi terpakai.)",
      "Android: muat turun dan pasang APK terkini daripada GitHub Releases. Jika Android meminta kebenaran untuk memasang aplikasi daripada sumber yang tidak diketahui, berikan kebenaran secara manual.",
    ],
    firstLaunch: "Selepas memasang permainan, buka dan biarkannya bermula sepenuhnya sekurang-kurangnya sekali sebelum mengimport carta. AstroDX menyediakan foldernya semasa pelancaran pertama. Jika langkah ini dilangkau, carta yang diimport tiada tempat untuk disimpan. Senarai lagu memang kosong pada pelancaran pertama.",
    appStoreNote: "keluaran stabil iOS / iPadOS (disyorkan)",
    githubReleasesNote: "APK Android terkini",
    wikiNote: "dokumentasi rasmi yang dirujuk oleh halaman ini (bahasa Inggeris)",
  },
  download: {
    heading: "Mencari dan memuat turun carta di laman ini",
    catalog: "Dalam katalog, anda boleh mencari tajuk lagu, artis dan nama lain yang digunakan oleh komuniti (termasuk romaji). Anda juga boleh menapis mengikut versi, genre, tahap, BPM dan aset yang tersedia. Buka halaman butiran carta untuk memuat turunnya.",
    formatIntro: "Pilih format arkib daripada menu di sebelah butang muat turun. Ketiga-tiga format mengandungi fail yang sama; hanya format pembungkusnya berbeza:",
    formats: [
      ".adx — format yang disyorkan untuk import ke AstroDX. Pada Android, buka atau kongsi fail dengan AstroDX. Pada iOS, pindahkan fail terus ke folder AstroDX, kemudian buka semula permainan. Fail tidak perlu diekstrak.",
      ".zip — arkib biasa yang boleh diekstrak pada semua sistem pengendalian. Sesuai jika anda mahu menyusun fail pada komputer terlebih dahulu sebelum memindahkannya ke telefon.",
      ".tar.gz — sesuai untuk kegunaan baris perintah atau pengarkiban. Menukar sambungan fail kepada .adx sahaja tidak membolehkan fail diimport. Muat turun semula dalam format .adx untuk mengimport ke permainan.",
    ],
    bga: "Carta yang mempunyai BGA turut menyertakan video animasi latar (pv.mp4). Video ini hanya mempengaruhi paparan latar, bukan penilaian ketepatan. Matikan “Sertakan video BGA” untuk mengurangkan saiz muat turun. Jika satu carta masih terlalu besar untuk telefon, muat turun tanpa BGA atau gunakan komputer.",
    mobileSteps: [
      "Pada telefon, muat turun pukal dibahagikan kepada beberapa kelompok kecil yang berasingan. Biarkan halaman terbuka, tunggu sehingga kelompok semasa siap dibungkus, kemudian pilih “Simpan fail” untuk setiap arkib.",
      "Semak sejarah muat turun pelayar untuk memastikan setiap fail dalam kelompok ini selesai dimuat turun. Jika ada fail yang hilang atau perlu dicuba semula, pilih “Simpan semula” sebelum mengesahkan pengosongan cache.",
      "Pilih “Fail sudah disimpan, teruskan ke kelompok seterusnya” untuk mengosongkan cache kelompok ini dan memulakan kelompok seterusnya. Untuk kelompok terakhir, pilih “Fail sudah disimpan, tamatkan” untuk mengosongkan cache. Simpan dan import setiap arkib secara berasingan. Panduan import masih boleh dilihat selepas cache dikosongkan.",
    ],
    cache: "Selepas memuat semula halaman, data yang sudah dimuat turun hanya boleh dibungkus semula jika tugas muat turun belum dibuang dan cache belum dikosongkan. Selepas cache dikosongkan, data yang sama tidak boleh disimpan semula. Setelah semua carta yang dipilih selesai dimuat turun, gunakan “Muat turun terkini” dalam panel muat turun untuk memuat turunnya semula. Jika belum selesai, habiskan kelompok yang tinggal atau pilih semula carta untuk dimuat turun.",
    mirrors: "Terdapat beberapa pelayan cermin untuk muat turun. Jika pelayan semasa perlahan, tukar pelayan lalai dalam panel tetapan atau pilih pelayan lain untuk muat turun ini sahaja.",
  },
  import: {
    heading: "Mengimport carta",
    archive: "AstroDX mengimport fail .adx, iaitu arkib zip yang mengandungi seluruh folder lagu dan telah ditukar sambungannya kepada .adx. Fail .adx daripada laman ini sudah siap dibungkus dan boleh terus digunakan. Jika anda mempunyai fail .zip, tukar sahaja sambungannya kepada .adx. Jika sambungan tidak boleh diubah, nama seperti “nama-fail.adx.zip” juga boleh digunakan.",
    platformSteps: [
      "iOS / iPadOS: buka aplikasi Fail dan pindahkan .adx ke folder AstroDX yang bertanda ikon aplikasi itu. Letakkan fail terus dalam folder tersebut, bukan di dalam subfolder levels atau collections.",
      "Android: ketik fail .adx dalam pengurus fail dan pilih AstroDX daripada menu “Buka dengan”. Jika AstroDX tidak tersenarai, tekan lama pada fail, pilih “Kongsi”, kemudian pilih AstroDX daripada menu perkongsian.",
      "Jika memuat turun pada komputer: jangan ekstrak fail. Pindahkan .adx terus ke telefon. Gunakan AirDrop pada Mac, atau LocalSend (disyorkan oleh Wiki rasmi), kabel atau storan awan pada Windows / Linux. Kemudian ikuti langkah di atas untuk platform anda.",
    ],
    progress: "Buka AstroDX untuk melihat bar kemajuan import. Apabila selesai, carta baharu akan muncul pada skrin pilihan lagu. Pada iOS, permainan memproses fail secara automatik pada pelancaran seterusnya. Pada Android, proses bermula sebaik sahaja fail diserahkan kepada AstroDX.",
    storage: "Folder levels dan collections dalam AstroDX diuruskan oleh permainan. levels mengandungi fail carta, manakala collections menyimpan satu fail manifest.json untuk setiap koleksi. Wiki rasmi menerangkan cara menyunting koleksi secara manual, tetapi anda tidak perlu mengubah kedua-dua folder itu untuk import biasa.",
    video: { label: "Panduan video · mengimport carta", note: "rakaman skrin di Bilibili (bahasa Cina)" },
    wikiIos: { label: "Wiki · panduan import iOS / iPadOS", note: "panduan rasmi langkah demi langkah (bahasa Inggeris)" },
    wikiAndroid: { label: "Wiki · panduan import Android", note: "halaman berbahasa Inggeris dengan video demonstrasi" },
  },
  troubleshooting: {
    heading: "Penyelesaian masalah",
    items: [
      {
        q: "Muat turun tersekat atau sangat perlahan. Apa yang perlu saya buat?",
        a: "Biasanya sambungan antara rangkaian anda dengan pelayan cermin semasa kurang baik. Buka panel tetapan, ukur semula kependaman di bahagian “Muat turun”, tukar kepada pelayan dengan kependaman lebih rendah dan mulakan semula tugas. Tugas yang terputus boleh dicuba semula daripada panel muat turun. Fail yang sudah selesai tidak akan dimuat turun lagi.",
      },
      {
        q: "Muat turun pukal pada telefon berhenti pada langkah simpan. Mengapa kelompok seterusnya tidak bermula?",
        a: "Laman sedang menunggu pengesahan bahawa kelompok ini sudah disimpan. Simpan setiap fail, pastikan semua muat turun selesai dalam sejarah pelayar, kemudian pilih “Fail sudah disimpan, teruskan ke kelompok seterusnya”. Untuk kelompok terakhir, pilih “Fail sudah disimpan, tamatkan”. Selepas cache dikosongkan, fail tidak boleh disimpan semula daripada cache. Selepas semua carta yang dipilih selesai dimuat turun, anda boleh memuat turun semula daripada “Muat turun terkini” dalam panel muat turun. Jika belum selesai, habiskan kelompok yang tinggal atau pilih semula carta. Biarkan halaman terbuka semasa memuat turun.",
      },
      {
        q: "Permintaan simpan sudah dihantar, tetapi fail tidak ditemui atau dimuat turun sebagai .bin.",
        a: "Permintaan simpan bermaksud pelayar telah menerima permintaan, bukan fail sudah disimpan pada peranti. Semak sejarah muat turun pelayar, kemudian cari fail yang selesai dimuat turun dalam aplikasi Fail atau pengurus fail. Jika cache belum dikosongkan, pilih “Simpan semula”. Jika fail menjadi .bin, cuba simpan semula atau muat turun .zip dan ikuti langkah penamaan semula dalam panduan import. Jangan terus menamakan semula .bin kepada .adx. Jika cache sudah dikosongkan, gunakan “Muat turun terkini” dalam panel muat turun selepas semua carta pilihan selesai. Jika belum selesai, habiskan kelompok yang tinggal atau pilih semula carta.",
      },
      {
        q: "Arkib tidak dapat dibuka atau fail dilaporkan rosak.",
        a: "Pastikan fail selesai disimpan melalui sejarah muat turun pelayar. Pilih “Simpan semula” jika cache masih ada; muat turun semula jika fail masih rosak atau cache sudah dikosongkan. Jangan ekstrak .adx secara manual. Namakan semula .zip kepada .adx atau nama-fail.adx.zip untuk mengimportnya. Menukar sambungan .tar.gz sahaja tidak memadai untuk import. Muat turun .adx untuk digunakan dalam permainan, atau gunakan alat yang menyokong TAR.GZ untuk mengekstrak arkib.",
      },
      {
        q: "Carta tidak muncul dalam AstroDX selepas diimport.",
        a: "Punca paling lazim ialah arkib diletakkan terus dalam folder levels. Wiki rasmi menyenaraikannya sebagai kesilapan yang diketahui. Letakkan .adx terus dalam folder AstroDX (iOS) atau serahkan fail itu kepada AstroDX melalui “Buka dengan” atau “Kongsi” (Android), dan biarkan permainan mengekstraknya. Pastikan permainan sudah dibuka sepenuhnya sekali selepas pemasangan supaya foldernya telah disediakan. Jika carta masih tidak muncul, mulakan semula aplikasi.",
      },
      {
        q: "Pengurus fail Android tiada pilihan “Buka dengan” atau “Kongsi”.",
        a: "Cuba pengurus fail lain. Wiki rasmi mencadangkan ZArchiver atau Android SAF. Jika IOException: Permission denied muncul, biasanya pengurus fail dengan keizinan lebih tinggi telah menulis semula fail carta sehingga AstroDX tidak dapat membacanya. Import semula menggunakan kaedah di atas.",
      },
      {
        q: "Saya tidak dapat menukar sambungan fail pada iOS.",
        a: "Dalam aplikasi Fail, buka menu Lagi (tiga titik) → Pilihan Paparan dan hidupkan “Tunjukkan Semua Sambungan Nama Fail”. Kemudian tekan lama pada fail untuk menamakannya semula. Jika masih tidak boleh, gunakan nama seperti “nama-fail.adx.zip”. AstroDX menerima format ini juga.",
      },
      {
        q: "Tiada bunyi dalam permainan atau imej kulit tidak kelihatan.",
        a: "Folder lagu tiada fail track.mp3 atau bg.png. Sesetengah carta asal memang tidak menyertakan audio atau imej kulit. Label aset di bahagian atas halaman butiran carta menunjukkan aset yang tersedia. Jika aset ditandakan ada tetapi tiada dalam salinan anda, muat turun semula arkib lengkap.",
      },
    ],
    contact: "Masih belum selesai? Hubungi kami melalui saluran berikut dengan nama carta dan butiran masalah:",
    siteIssuesNote: "laporan pepijat dan cadangan ciri untuk laman ini",
    appIssues: { label: "Laporan masalah aplikasi AstroDX", note: "laporkan pepijat permainan kepada repositori pembangun" },
    qq: { label: "Kumpulan QQ", note: "kumpulan utama pemain di China" },
    telegram: { label: "Kumpulan Telegram", note: "pemain antarabangsa dan berita laman" },
  },
}, "en");
