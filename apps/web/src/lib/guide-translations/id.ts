import { defineGuide } from "./define-guide";

export const guideId = defineGuide({
  install: {
    heading: "Memasang AstroDX",
    intro: "AstroDX adalah simulator bergaya maimai yang dikembangkan oleh komunitas. Situs ini hanya menyediakan chart, bukan aplikasinya. Sumber unduhan aplikasi berbeda untuk tiap platform, jadi ikuti petunjuk yang sesuai dengan perangkatmu.",
    platforms: [
      "iOS / iPadOS: cari dan pasang AstroDX langsung dari App Store. Ini versi stabil yang direkomendasikan pengembang. (Panduan lama yang menyebut TestFlight atau sideload IPA sudah tidak berlaku.)",
      "Android: unduh dan pasang APK terbaru dari GitHub Releases. Jika Android meminta izin memasang aplikasi dari sumber tidak dikenal, berikan izin secara manual.",
    ],
    firstLaunch: "Setelah memasang, jalankan game sampai terbuka sepenuhnya setidaknya sekali sebelum mengimpor chart. AstroDX membuat foldernya saat pertama kali dijalankan. Jika langkah ini dilewati, chart yang diimpor tidak punya tempat penyimpanan. Daftar lagu yang kosong saat pertama kali membuka game itu normal.",
    appStoreNote: "versi stabil iOS / iPadOS (direkomendasikan)",
    githubReleasesNote: "APK Android terbaru",
    wikiNote: "dokumentasi resmi yang dirujuk halaman ini (bahasa Inggris)",
  },
  download: {
    heading: "Mencari dan mengunduh chart di situs ini",
    catalog: "Di katalog, kamu bisa mencari judul lagu, nama artis, dan alias komunitas (termasuk romaji). Kamu juga bisa menyaring berdasarkan versi, genre, level, BPM, dan aset yang tersedia. Buka halaman detail chart untuk mengunduhnya.",
    formatIntro: "Pilih format arsip dari menu di samping tombol unduh. Ketiga format berisi berkas yang sama; hanya format pembungkusnya yang berbeda:",
    formats: [
      ".adx — format yang disarankan untuk impor ke AstroDX. Di Android, buka atau bagikan berkas lewat AstroDX. Di iOS, pindahkan berkas langsung ke folder AstroDX, lalu buka kembali game. Tidak perlu diekstrak.",
      ".zip — arsip umum yang bisa diekstrak di semua sistem. Cocok jika kamu ingin merapikan berkas di komputer sebelum mengirimnya ke ponsel.",
      ".tar.gz — cocok untuk penggunaan lewat terminal atau untuk pengarsipan. Mengganti ekstensi ke .adx saja tidak membuatnya bisa diimpor. Untuk impor ke game, unduh ulang dalam format .adx.",
    ],
    bga: "Chart yang punya BGA menyertakan video animasi latar (pv.mp4). Video hanya memengaruhi tampilan latar, bukan penilaian ketepatan. Nonaktifkan “Sertakan video BGA” untuk mengurangi ukuran unduhan. Jika satu chart masih terlalu besar untuk ponsel, unduh tanpa BGA atau gunakan komputer.",
    mobileSteps: [
      "Di ponsel, unduhan massal dibagi menjadi beberapa kelompok kecil yang terpisah. Biarkan halaman tetap terbuka, tunggu sampai kelompok ini selesai dikemas, lalu pilih “Simpan file” untuk setiap arsip.",
      "Periksa riwayat unduhan browser untuk memastikan semua berkas dalam kelompok ini sudah selesai diunduh. Jika ada berkas yang hilang atau perlu dicoba lagi, pilih “Simpan lagi” sebelum mengonfirmasi pengosongan cache.",
      "Pilih “File sudah disimpan, lanjutkan ke batch berikutnya” untuk mengosongkan cache kelompok ini dan memulai kelompok berikutnya. Untuk kelompok terakhir, pilih “File sudah disimpan, selesaikan” untuk mengosongkan cache. Simpan dan impor setiap arsip secara terpisah. Petunjuk impor tetap tersedia setelah cache dikosongkan.",
    ],
    cache: "Setelah memuat ulang halaman, data yang sudah diunduh hanya bisa dikemas ulang jika tugas unduhan belum dihapus dan cache belum dikosongkan. Setelah cache dikosongkan, data yang sama tidak bisa disimpan ulang. Jika semua chart yang dipilih sudah selesai diunduh, unduh lagi lewat “Unduhan terbaru” di panel unduhan. Jika belum, selesaikan kelompok yang tersisa atau pilih ulang chart untuk diunduh.",
    mirrors: "Situs ini punya beberapa server cermin untuk unduhan. Jika server yang dipakai lambat, ubah server bawaan di panel pengaturan atau gunakan server lain khusus untuk unduhan ini.",
  },
  import: {
    heading: "Mengimpor chart",
    archive: "AstroDX mengimpor berkas .adx, yaitu arsip zip berisi seluruh folder lagu dengan ekstensi yang diubah menjadi .adx. Berkas .adx dari situs ini sudah siap dipakai. Jika berkasmu berformat .zip, cukup ubah ekstensinya menjadi .adx. Jika ekstensi tidak bisa diubah, nama seperti “nama-berkas.adx.zip” juga bisa dipakai.",
    platformSteps: [
      "iOS / iPadOS: buka app File dan pindahkan .adx ke folder AstroDX yang bertanda ikon aplikasinya. Taruh langsung di folder itu, bukan di subfolder levels atau collections.",
      "Android: ketuk berkas .adx di pengelola berkas, lalu pilih AstroDX dari menu “Buka dengan”. Jika AstroDX tidak muncul, tekan lama berkas, pilih “Bagikan”, lalu pilih AstroDX dari menu berbagi.",
      "Jika mengunduh di komputer: tidak perlu diekstrak. Pindahkan .adx ke ponsel apa adanya. Gunakan AirDrop di Mac, atau LocalSend (rekomendasi Wiki resmi), kabel, atau penyimpanan cloud di Windows / Linux. Setelah itu, ikuti langkah yang sesuai dengan perangkatmu di atas.",
    ],
    progress: "Buka AstroDX untuk melihat bilah progres impor. Setelah selesai, chart baru muncul di menu pemilihan lagu. Di iOS pemrosesan berlangsung otomatis saat game dibuka kembali; di Android pemrosesan langsung dimulai begitu berkas diserahkan ke AstroDX.",
    storage: "Folder levels dan collections di dalam AstroDX dikelola oleh game. Folder levels menampung berkas chart; collections menyimpan satu manifest.json untuk setiap koleksi. Wiki resmi menjelaskan cara menyunting koleksi secara manual, tetapi saat mengimpor chart biasa, kedua folder ini tidak perlu diubah.",
    video: { label: "Panduan video · mengimpor chart", note: "rekaman langkah-langkah di Bilibili (bahasa Tionghoa)" },
    wikiIos: { label: "Wiki · panduan impor iOS / iPadOS", note: "petunjuk resmi langkah demi langkah (bahasa Inggris)" },
    wikiAndroid: { label: "Wiki · panduan impor Android", note: "dilengkapi video (halaman berbahasa Inggris)" },
  },
  troubleshooting: {
    heading: "Pemecahan masalah",
    items: [
      {
        q: "Unduhan macet atau sangat lambat. Apa yang harus dilakukan?",
        a: "Biasanya koneksi dari jaringanmu ke server cermin saat ini kurang lancar. Buka panel pengaturan, ukur ulang latensi di bagian “Unduhan”, pilih server dengan latensi lebih rendah, lalu mulai ulang tugas. Unduhan yang terputus bisa dicoba lagi dari panel unduhan. Berkas yang sudah selesai tidak akan diunduh ulang.",
      },
      {
        q: "Unduhan massal di ponsel berhenti pada tahap penyimpanan. Kenapa kelompok berikutnya tidak mulai?",
        a: "Situs sedang menunggu konfirmasi bahwa kelompok ini sudah disimpan. Simpan setiap berkas, pastikan unduhannya selesai di riwayat browser, lalu pilih “File sudah disimpan, lanjutkan ke batch berikutnya”. Untuk kelompok terakhir, pilih “File sudah disimpan, selesaikan”. Setelah cache dikosongkan, berkas tidak bisa disimpan lagi dari cache. Jika semua chart yang dipilih sudah selesai diunduh, unduh lagi lewat “Unduhan terbaru” di panel unduhan. Jika belum, selesaikan kelompok yang tersisa atau pilih ulang chart. Biarkan halaman tetap terbuka selama mengunduh.",
      },
      {
        q: "Penyimpanan sudah diminta, tetapi berkas tidak ditemukan atau terunduh sebagai .bin.",
        a: "Permintaan penyimpanan berarti browser sudah menerima permintaan, bukan berarti berkas sudah tersimpan di perangkat. Periksa riwayat unduhan browser, lalu cari berkas yang sudah selesai di app File atau pengelola berkas. Sebelum cache dikosongkan, pilih “Simpan lagi”. Jika berkas menjadi .bin, coba simpan lagi atau unduh sebagai .zip dan ikuti petunjuk penggantian nama di bagian impor. Jangan langsung mengganti .bin menjadi .adx. Jika cache sudah dikosongkan dan semua chart pilihan sudah selesai diunduh, unduh lagi lewat “Unduhan terbaru” di panel unduhan. Jika belum selesai, tuntaskan kelompok yang tersisa atau pilih ulang chart.",
      },
      {
        q: "Arsip tidak bisa dibuka atau dinyatakan rusak.",
        a: "Pastikan penyimpanan selesai di riwayat unduhan browser. Selagi cache tersedia, coba “Simpan lagi”; jika berkas masih rusak atau cache sudah dikosongkan, unduh ulang. Jangan mengekstrak .adx secara manual. Ganti nama .zip menjadi .adx atau nama-berkas.adx.zip untuk mengimpornya. Mengganti ekstensi .tar.gz saja tidak cukup: unduh .adx untuk dipakai di game, atau gunakan alat yang mendukung TAR.GZ jika ingin mengekstrak arsip.",
      },
      {
        q: "Chart tidak muncul di AstroDX setelah diimpor.",
        a: "Penyebab paling umum adalah arsip dimasukkan langsung ke folder levels. Wiki resmi menyebutnya sebagai kesalahan yang umum. Taruh .adx langsung di folder AstroDX (iOS), atau serahkan ke AstroDX lewat “Buka dengan” atau “Bagikan” (Android) dan biarkan game mengekstraknya. Pastikan juga game sudah dijalankan sampai terbuka sepenuhnya sekali setelah dipasang agar foldernya sudah dibuat. Jika chart masih belum muncul, mulai ulang aplikasi.",
      },
      {
        q: "Pengelola berkas Android tidak punya pilihan “Buka dengan” atau “Bagikan”.",
        a: "Gunakan pengelola berkas lain. Wiki resmi menyarankan ZArchiver atau Android SAF. Jika muncul IOException: Permission denied, biasanya pengelola berkas dengan hak akses lebih tinggi sudah menulis ulang berkas chart sehingga AstroDX tidak bisa membacanya. Impor ulang dengan cara di atas.",
      },
      {
        q: "Ekstensi berkas tidak bisa diubah di iOS.",
        a: "Di app File, buka menu lainnya (tiga titik) → Pilihan Tampilan, lalu aktifkan “Tampilkan Semua Ekstensi Nama File”. Setelah itu, tekan lama berkas untuk mengganti namanya. Jika masih tidak bisa, beri nama “nama-berkas.adx.zip”. AstroDX juga bisa membacanya.",
      },
      {
        q: "Tidak ada suara atau gambar sampulnya kosong.",
        a: "Berkas track.mp3 atau bg.png tidak ada di folder lagu. Sebagian chart memang tidak menyertakan audio atau sampul dari sumbernya. Label aset di bagian atas halaman detail chart menunjukkan ketersediaannya. Jika halaman menunjukkan asetnya tersedia tetapi tidak ada dalam unduhan, unduh kembali arsip lengkapnya.",
      },
    ],
    contact: "Masih mengalami kendala? Hubungi kami lewat saluran berikut dengan menyertakan nama chart dan detail masalahnya:",
    siteIssuesNote: "laporan masalah situs dan usulan fitur",
    appIssues: { label: "Laporan masalah aplikasi AstroDX", note: "laporkan masalah game ke repositori pengembangnya" },
    qq: { label: "Grup QQ", note: "grup utama pemain di Tiongkok" },
    telegram: { label: "Grup Telegram", note: "pemain internasional dan kabar situs" },
  },
}, "en");
