import { defineGuide } from "./define-guide";

export const guideVi = defineGuide({
  install: {
    heading: "Cài đặt AstroDX",
    intro: "AstroDX là trình mô phỏng theo phong cách maimai do cộng đồng phát triển. Trang này chỉ cung cấp chart (bản chơi), không phân phối ứng dụng. Nguồn tải khác nhau tùy nền tảng, nên hãy làm theo hướng dẫn dành cho thiết bị của bạn.",
    platforms: [
      "iOS / iPadOS: tìm và cài AstroDX trực tiếp từ App Store. Đây là bản ổn định được nhà phát triển khuyên dùng. (Các hướng dẫn cũ yêu cầu TestFlight hoặc cài tệp IPA từ bên ngoài đã lỗi thời.)",
      "Android: tải APK mới nhất từ GitHub Releases rồi cài đặt. Nếu Android hỏi có cho phép cài ứng dụng từ nguồn không xác định hay không, bạn cần cấp quyền theo cách thủ công.",
    ],
    firstLaunch: "Sau khi cài, hãy chạy trò chơi ít nhất một lần và chờ trò chơi khởi động xong trước khi nhập chart. AstroDX tạo các thư mục cần thiết trong lần chạy đầu tiên. Nếu bỏ qua bước này, chart được nhập sẽ không có chỗ lưu. Danh sách bài hát trống trong lần đầu mở trò chơi là bình thường.",
    appStoreNote: "bản ổn định cho iOS / iPadOS (được khuyên dùng)",
    githubReleasesNote: "APK Android mới nhất",
    wikiNote: "tài liệu chính thức mà trang này tham khảo (tiếng Anh)",
  },
  download: {
    heading: "Tìm và tải chart trên trang này",
    catalog: "Trong danh mục, bạn có thể tìm theo tên bài, nghệ sĩ hay tên gọi khác trong cộng đồng (kể cả romaji), và lọc theo phiên bản, thể loại, cấp độ, BPM và tài nguyên đi kèm. Khi tìm thấy chart muốn tải, hãy mở trang chi tiết của chart đó.",
    formatIntro: "Chọn định dạng gói trong menu cạnh nút tải xuống. Cả ba định dạng chứa cùng một bộ tệp, chỉ khác cách đóng gói:",
    formats: [
      ".adx — định dạng nên dùng để nhập vào AstroDX. Trên Android, dùng “Mở bằng” hoặc “Chia sẻ” để chuyển tệp cho AstroDX. Trên iOS, chuyển tệp thẳng vào thư mục AstroDX rồi mở lại trò chơi. Không cần giải nén.",
      ".zip — định dạng nén phổ thông, có thể giải nén trên mọi hệ điều hành. Phù hợp nếu bạn muốn sắp xếp tệp trên máy tính trước khi chuyển sang điện thoại.",
      ".tar.gz — thích hợp để dùng với dòng lệnh hoặc lưu trữ. Chỉ đổi đuôi sang .adx thì không nhập được. Để nhập vào trò chơi, hãy tải lại bằng định dạng .adx.",
    ],
    bga: "Chart có BGA sẽ đi kèm video nền (pv.mp4). Video chỉ thay đổi phần hình nền, không ảnh hưởng đến việc chấm thao tác. Tắt “Kèm video BGA” để giảm dung lượng tải xuống. Nếu một chart vẫn quá lớn với điện thoại, hãy bỏ BGA hoặc tải bằng máy tính.",
    mobileSteps: [
      "Khi tải hàng loạt trên điện thoại, các tệp được chia thành từng đợt nhỏ độc lập. Hãy giữ trang mở, chờ đợt hiện tại đóng gói xong rồi chọn “Lưu tệp” cho từng gói.",
      "Kiểm tra danh sách tải xuống của trình duyệt để chắc chắn mọi tệp trong đợt này đã tải xong. Nếu thiếu tệp hoặc cần thử lại, hãy chọn “Lưu lại” trước khi xác nhận giải phóng bộ nhớ đệm.",
      "Chọn “Đã lưu tệp, tiếp tục đợt sau” để giải phóng bộ nhớ đệm của đợt này và bắt đầu đợt tiếp theo. Với đợt cuối, chọn “Đã lưu tệp, hoàn tất” để giải phóng bộ nhớ đệm. Lưu và nhập riêng từng gói. Hướng dẫn nhập vẫn xem được sau khi giải phóng bộ nhớ đệm.",
    ],
    cache: "Sau khi tải lại trang, chỉ có thể đóng gói lại dữ liệu đã tải nếu tác vụ chưa bị xóa và bộ nhớ đệm chưa được giải phóng. Khi đã giải phóng, bạn không thể lưu lại từ dữ liệu đệm đó. Sau khi toàn bộ các chart đã chọn được tải xong, bạn có thể tải lại từ mục “Tải xuống gần đây” trong bảng tải xuống. Nếu chưa xong, hãy hoàn tất các đợt còn lại hoặc chọn lại chart để tải.",
    mirrors: "Trang có nhiều máy chủ tải xuống. Nếu máy chủ hiện tại chậm, bạn có thể đổi máy chủ mặc định trong bảng cài đặt hoặc chọn máy chủ khác chỉ cho lần tải này.",
  },
  import: {
    heading: "Nhập chart",
    archive: "AstroDX nhập tệp .adx. Thực chất đây là gói zip chứa toàn bộ thư mục bài hát, đổi đuôi thành .adx. Tệp .adx tải từ trang này đã được đóng gói sẵn, có thể dùng ngay. Nếu bạn có tệp .zip, chỉ cần đổi đuôi sang .adx. Nếu không đổi được đuôi, tên dạng “ten-tep.adx.zip” cũng dùng được.",
    platformSteps: [
      "iOS / iPadOS: mở ứng dụng Tệp, chuyển .adx vào thư mục AstroDX có biểu tượng của ứng dụng. Đặt tệp ngay trong thư mục đó, không đặt trong các thư mục con levels hay collections.",
      "Android: chạm vào tệp .adx trong trình quản lý tệp và chọn AstroDX từ menu “Mở bằng”. Nếu không thấy AstroDX, nhấn giữ tệp, chọn “Chia sẻ” rồi chọn AstroDX trong menu chia sẻ.",
      "Nếu tải bằng máy tính: không cần giải nén, hãy chuyển nguyên tệp .adx sang điện thoại. Trên Mac có thể dùng AirDrop; trên Windows / Linux có thể dùng LocalSend (theo khuyến nghị của Wiki chính thức), cáp hoặc dịch vụ lưu trữ đám mây. Sau đó làm theo bước tương ứng với thiết bị của bạn ở trên.",
    ],
    progress: "Mở AstroDX để xem thanh tiến trình nhập. Khi quá trình hoàn tất, chart mới sẽ xuất hiện trong màn hình chọn bài. Trên iOS, trò chơi tự xử lý khi bạn mở lại; trên Android, quá trình bắt đầu ngay khi bạn chuyển tệp cho AstroDX.",
    storage: "Hai thư mục levels và collections bên trong AstroDX do trò chơi quản lý. levels chứa tệp chart; collections chứa một tệp manifest.json cho mỗi bộ sưu tập. Wiki chính thức hướng dẫn cách chỉnh sửa bộ sưu tập bằng tay, nhưng khi nhập chart bình thường, bạn không cần đụng đến hai thư mục này.",
    video: { label: "Video hướng dẫn · nhập chart", note: "quay màn hình thao tác trên Bilibili (tiếng Trung)" },
    wikiIos: { label: "Wiki · hướng dẫn nhập trên iOS / iPadOS", note: "các bước chính thức (tiếng Anh)" },
    wikiAndroid: { label: "Wiki · hướng dẫn nhập trên Android", note: "trang tiếng Anh có video minh họa" },
  },
  troubleshooting: {
    heading: "Khắc phục sự cố",
    items: [
      {
        q: "Tải xuống bị đứng hoặc quá chậm thì làm gì?",
        a: "Thường là do đường truyền giữa mạng của bạn và máy chủ tải hiện tại không tốt. Mở bảng cài đặt, đo lại độ trễ trong mục “Tải xuống”, chọn máy chủ có độ trễ thấp hơn rồi bắt đầu lại tác vụ. Bạn có thể thử lại tác vụ bị gián đoạn từ bảng tải xuống; các tệp đã tải xong sẽ không bị tải lại.",
      },
      {
        q: "Tải hàng loạt trên điện thoại dừng ở bước lưu. Vì sao đợt sau không bắt đầu?",
        a: "Trang đang chờ bạn xác nhận đã lưu đợt này. Lưu từng tệp, kiểm tra trong danh sách tải xuống của trình duyệt rồi chọn “Đã lưu tệp, tiếp tục đợt sau”. Với đợt cuối, chọn “Đã lưu tệp, hoàn tất”. Sau khi giải phóng, bạn không thể lưu lại từ bộ nhớ đệm. Khi toàn bộ các chart đã chọn tải xong, bạn có thể tải lại từ mục “Tải xuống gần đây” trong bảng tải xuống. Nếu chưa xong, hãy hoàn tất các đợt còn lại hoặc chọn lại chart. Hãy giữ trang mở trong khi tải.",
      },
      {
        q: "Đã gửi yêu cầu lưu nhưng không tìm thấy tệp, hoặc tệp tải về có đuôi .bin.",
        a: "Thông báo đã gửi yêu cầu lưu chỉ có nghĩa là trình duyệt đã nhận yêu cầu, không phải tệp đã được lưu trên thiết bị. Hãy kiểm tra danh sách tải xuống của trình duyệt rồi tìm tệp đã tải xong trong ứng dụng Tệp hoặc trình quản lý tệp. Nếu chưa giải phóng bộ nhớ đệm, chọn “Lưu lại”. Nếu tệp thành .bin, hãy thử lưu lại hoặc tải bằng định dạng .zip và làm theo bước đổi tên trong phần nhập. Đừng đổi thẳng .bin sang .adx. Nếu đã giải phóng bộ nhớ đệm và tất cả chart đã chọn đều tải xong, hãy tải lại từ mục “Tải xuống gần đây” trong bảng tải xuống. Nếu chưa xong, hãy hoàn tất các đợt còn lại hoặc chọn lại chart.",
      },
      {
        q: "Không mở được gói nén hoặc có báo lỗi tệp bị hỏng.",
        a: "Kiểm tra danh sách tải xuống của trình duyệt để chắc chắn tệp đã được lưu xong. Khi còn bộ nhớ đệm, hãy thử “Lưu lại”; nếu tệp vẫn hỏng hoặc bộ nhớ đệm đã được giải phóng thì tải lại. Không giải nén .adx bằng tay. Để nhập tệp .zip, đổi tên thành .adx hoặc ten-tep.adx.zip. Đổi đuôi .tar.gz không đủ để nhập: hãy tải .adx để dùng trong trò chơi, hoặc dùng công cụ hỗ trợ TAR.GZ nếu muốn giải nén gói lưu trữ.",
      },
      {
        q: "Chart không xuất hiện trong AstroDX sau khi nhập.",
        a: "Nguyên nhân thường gặp nhất là đặt gói nén thẳng vào thư mục levels; Wiki chính thức cũng ghi nhận lỗi này. Hãy đặt .adx ngay trong thư mục AstroDX (iOS), hoặc chuyển tệp cho ứng dụng qua “Mở bằng” hay “Chia sẻ” (Android) để trò chơi tự giải nén. Kiểm tra xem bạn đã chạy trò chơi đến khi khởi động xong một lần sau khi cài chưa, vì trước đó các thư mục chưa được tạo. Nếu vẫn không thấy chart, hãy khởi động lại ứng dụng.",
      },
      {
        q: "Trình quản lý tệp Android không có “Mở bằng” hoặc “Chia sẻ”.",
        a: "Hãy dùng trình quản lý tệp khác. Wiki chính thức gợi ý ZArchiver hoặc Android SAF. Nếu gặp IOException: Permission denied, thường là do trình quản lý tệp có quyền cao đã ghi lại tệp chart khiến AstroDX không đọc được. Hãy nhập lại theo các bước ở trên.",
      },
      {
        q: "Không đổi được đuôi tệp trên iOS.",
        a: "Trong ứng dụng Tệp, mở menu thêm (ba dấu chấm) → Tùy chọn xem, bật “Hiển thị tất cả phần mở rộng tên tệp”, rồi nhấn giữ tệp để đổi tên. Nếu vẫn không được, đặt tên dạng “ten-tep.adx.zip”. AstroDX cũng chấp nhận dạng này.",
      },
      {
        q: "Trò chơi không có âm thanh hoặc ảnh bìa bị trống.",
        a: "Trong thư mục bài hát thiếu tệp track.mp3 hoặc bg.png. Một số chart từ nguồn ban đầu vốn không có âm thanh hoặc ảnh bìa; nhãn tài nguyên ở đầu trang chi tiết cho biết chart có những gì. Nếu trang báo có nhưng bản tải về lại thiếu, hãy tải lại gói nén đầy đủ.",
      },
    ],
    contact: "Vẫn chưa giải quyết được? Hãy gửi tên chart và mô tả hiện tượng qua một trong các kênh sau:",
    siteIssuesNote: "báo lỗi và đề xuất tính năng cho trang này",
    appIssues: { label: "Báo lỗi ứng dụng AstroDX", note: "báo lỗi của trò chơi tại kho mã nguồn của nhà phát triển" },
    qq: { label: "Nhóm QQ", note: "nhóm chính của người chơi tại Trung Quốc" },
    telegram: { label: "Nhóm Telegram", note: "người chơi quốc tế và tin tức của trang" },
  },
}, "en");
