import type { DeepQuestionRecord, DeepStimulusGroupRecord } from '../deep-assessment.types';

export const DEEP_LISTENING_GROUPS: readonly DeepStimulusGroupRecord[] = [
  // ==================== PART 1: PHOTOGRAPHS (9) ====================
  {
    groupId: 'p1-01',
    part: 1,
    skill: 'listening',
    title: 'Part 1 · Mô tả tranh 01',
    audioPath: '/audio/deep/p1-01.wav',
    imagePath: '/images/assessment/part1-01.jpg',
    imageAlt: 'A desk lamp standing on a wooden shelf above stacked notebooks on a white desk',
    transcriptEn:
      '(A) A lamp is sitting on a shelf above some notebooks.\n(B) Someone is plugging a lamp into a wall outlet.\n(C) The notebooks have been scattered across the floor.\n(D) A chair is being pushed under the desk.',
    translationVi:
      '(A) Một chiếc đèn đang đặt trên kệ phía trên vài cuốn sổ.\n(B) Ai đó đang cắm phích đèn vào ổ điện trên tường.\n(C) Những cuốn sổ bị vứt rải rác trên sàn nhà.\n(D) Một chiếc ghế đang được đẩy vào dưới gầm bàn.',
  },
  {
    groupId: 'p1-02',
    part: 1,
    skill: 'listening',
    title: 'Part 1 · Mô tả tranh 02',
    audioPath: '/audio/deep/p1-02.wav',
    imagePath: '/images/assessment/part1-02.jpg',
    imageAlt: 'A woman wearing glasses typing on a laptop at an office desk with a ceramic mug',
    transcriptEn:
      '(A) A woman is packing a laptop into a backpack.\n(B) A woman is typing on a laptop at a desk.\n(C) A woman is pouring coffee from a glass pot.\n(D) A woman is speaking on a desk telephone.',
    translationVi:
      '(A) Một người phụ nữ đang cất máy tính xách tay vào ba lô.\n(B) Một người phụ nữ đang gõ máy tính xách tay tại bàn làm việc.\n(C) Một người phụ nữ đang rót cà phê từ bình thủy tinh.\n(D) Một người phụ nữ đang nói chuyện qua điện thoại bàn.',
  },
  {
    groupId: 'p1-03',
    part: 1,
    skill: 'listening',
    title: 'Part 1 · Mô tả tranh 03',
    audioPath: '/audio/deep/p1-03.wav',
    imagePath: '/images/assessment/part1-03.jpg',
    imageAlt: 'Two coworkers seated at a conference table looking at printed charts together',
    transcriptEn:
      '(A) Two people are shaking hands near a doorway.\n(B) A presenter is writing notes on a whiteboard.\n(C) Two colleagues are reviewing documents at a table.\n(D) All the chairs around the table are empty.',
    translationVi:
      '(A) Hai người đang bắt tay nhau gần lối ra vào.\n(B) Một người thuyết trình đang viết ghi chú lên bảng trắng.\n(C) Hai đồng nghiệp đang xem xét tài liệu tại bàn họp.\n(D) Tất cả ghế quanh bàn đều đang trống.',
  },
  {
    groupId: 'p1-04',
    part: 1,
    skill: 'listening',
    title: 'Part 1 · Mô tả tranh 04',
    audioPath: '/audio/deep/p1-04.wav',
    imagePath: '/images/assessment/part1-04.jpg',
    imageAlt: 'A barista wearing an apron pouring coffee into a cup behind a wooden cafe counter',
    transcriptEn:
      '(A) A customer is wiping down a dining table.\n(B) Pastries are being loaded into a delivery van.\n(C) Dishes are stacked in a kitchen sink.\n(D) A barista is pouring a beverage behind a counter.',
    translationVi:
      '(A) Một khách hàng đang lau sạch bàn ăn.\n(B) Bánh ngọt đang được chất lên xe giao hàng.\n(C) Bát đĩa được xếp chồng trong bồn rửa bếp.\n(D) Một nhân viên pha chế đang rót đồ uống phía sau quầy.',
  },
  {
    groupId: 'p1-05',
    part: 1,
    skill: 'listening',
    title: 'Part 1 · Mô tả tranh 05',
    audioPath: '/audio/deep/p1-05.wav',
    imagePath: '/images/assessment/part1-05.jpg',
    imageAlt: 'A man standing beside tall library bookshelves reaching up for a hardcover book',
    transcriptEn:
      '(A) A man is reaching for a book on a high shelf.\n(B) A man is seated at a reading table with headphones.\n(C) Library shelves are being painted white.\n(D) Boxes of magazines are blocking the aisle.',
    translationVi:
      '(A) Một người đàn ông đang với tay lấy cuốn sách trên kệ cao.\n(B) Một người đàn ông đang ngồi ở bàn đọc sách đeo tai nghe.\n(C) Các kệ thư viện đang được sơn màu trắng.\n(D) Các thùng tạp chí đang chắn lối đi.',
  },
  {
    groupId: 'p1-06',
    part: 1,
    skill: 'listening',
    title: 'Part 1 · Mô tả tranh 06',
    audioPath: '/audio/deep/p1-06.wav',
    imagePath: '/images/assessment/part1-06.jpg',
    imageAlt: 'Passengers waiting on a train station platform near an overhead departure sign',
    transcriptEn:
      '(A) Travelers are boarding an airplane on the runway.\n(B) Passengers are waiting on a train platform.\n(C) Workers are repairing railway tracks with tools.\n(D) A conductor is collecting tickets inside a bus.',
    translationVi:
      '(A) Hành khách đang lên máy bay trên đường băng.\n(B) Hành khách đang chờ tàu trên sân ga.\n(C) Công nhân đang sửa đường ray bằng dụng cụ.\n(D) Người soát vé đang thu vé bên trong xe buýt.',
  },
  {
    groupId: 'p1-07',
    part: 1,
    skill: 'listening',
    title: 'Part 1 · Mô tả tranh 07',
    audioPath: '/audio/deep/p1-07.wav',
    imagePath: '/images/assessment/part1-07.jpg',
    imageAlt: 'A technician kneeling beside an open office printer inspecting the paper tray',
    transcriptEn:
      '(A) A technician is carrying a monitor up some stairs.\n(B) An office printer is being moved onto a cart.\n(C) A technician is inspecting an open office printer.\n(D) Papers are being shredded beside a filing cabinet.',
    translationVi:
      '(A) Một kỹ thuật viên đang bê màn hình lên cầu thang.\n(B) Một máy in văn phòng đang được chuyển lên xe đẩy.\n(C) Một kỹ thuật viên đang kiểm tra một máy in văn phòng đang mở.\n(D) Giấy tờ đang được hủy cạnh tủ hồ sơ.',
  },
  {
    groupId: 'p1-08',
    part: 1,
    skill: 'listening',
    title: 'Part 1 · Mô tả tranh 08',
    audioPath: '/audio/deep/p1-08.wav',
    imagePath: '/images/assessment/part1-08.jpg',
    imageAlt: 'A receptionist handing a visitor badge across a modern office lobby desk',
    transcriptEn:
      '(A) A visitor is unlocking a glass entrance door.\n(B) A receptionist is handing an item across the desk.\n(C) Potted plants are lined up along a balcony.\n(D) Several suitcases are resting on a sofa.',
    translationVi:
      '(A) Một vị khách đang mở khóa cửa kính lối vào.\n(B) Nhân viên lễ tân đang trao một vật qua bàn tiếp đón.\n(C) Các chậu cây được xếp dọc theo ban công.\n(D) Nhiều chiếc vali đang đặt trên ghế sofa.',
  },
  {
    groupId: 'p1-09',
    part: 1,
    skill: 'listening',
    title: 'Part 1 · Mô tả tranh 09',
    audioPath: '/audio/deep/p1-09.wav',
    imagePath: '/images/assessment/part1-09.jpg',
    imageAlt:
      'A warehouse worker in a safety vest holding a clipboard beside stacked cardboard boxes',
    transcriptEn:
      '(A) A worker is driving a forklift out of the building.\n(B) Cardboard boxes are being unfolded on the ground.\n(C) Shelves in the storage room are completely bare.\n(D) A worker in a safety vest is checking a clipboard near stacked boxes.',
    translationVi:
      '(A) Một công nhân đang lái xe nâng ra khỏi tòa nhà.\n(B) Các thùng các-tông đang được mở phẳng trên mặt đất.\n(C) Các kệ trong kho hoàn toàn trống rỗng.\n(D) Một nhân viên mặc áo bảo hộ đang kiểm tra bảng kẹp tài liệu gần các thùng xếp chồng.',
  },

  // ==================== PART 2: QUESTION–RESPONSE (15) ====================
  {
    groupId: 'p2-01',
    part: 2,
    skill: 'listening',
    title: 'Part 2 · Hỏi – Đáp 01',
    audioPath: '/audio/deep/p2-01.wav',
    transcriptEn:
      'Q: When does the quarterly budget review start?\n(A) In the main conference room.\n(B) At two-thirty this afternoon.\n(C) Yes, the budget was approved.',
    translationVi:
      'Hỏi: Cuộc họp rà soát ngân sách theo quý bắt đầu khi nào?\n(A) Ở phòng họp chính.\n(B) Lúc 2 giờ 30 chiều nay.\n(C) Vâng, ngân sách đã được duyệt.',
  },
  {
    groupId: 'p2-02',
    part: 2,
    skill: 'listening',
    title: 'Part 2 · Hỏi – Đáp 02',
    audioPath: '/audio/deep/p2-02.wav',
    transcriptEn:
      'Q: Where should I leave the signed supplier contract?\n(A) Put it in Ms. Tran’s inbox tray.\n(B) I signed it yesterday morning.\n(C) About fifteen pages long.',
    translationVi:
      'Hỏi: Tôi nên để hợp đồng nhà cung cấp đã ký ở đâu?\n(A) Hãy đặt nó vào khay tài liệu của cô Trần.\n(B) Tôi đã ký sáng hôm qua.\n(C) Dài khoảng mười lăm trang.',
  },
  {
    groupId: 'p2-03',
    part: 2,
    skill: 'listening',
    title: 'Part 2 · Hỏi – Đáp 03',
    audioPath: '/audio/deep/p2-03.wav',
    transcriptEn:
      'Q: Who is leading the client onboarding call tomorrow?\n(A) No, the phone line is clear.\n(B) Next Tuesday morning.\n(C) Daniel from account management.',
    translationVi:
      'Hỏi: Ai sẽ chủ trì cuộc gọi hướng dẫn khách hàng vào ngày mai?\n(A) Không, đường dây điện thoại rõ lắm.\n(B) Sáng thứ Ba tuần tới.\n(C) Daniel ở bộ phận quản lý khách hàng.',
  },
  {
    groupId: 'p2-04',
    part: 2,
    skill: 'listening',
    title: 'Part 2 · Hỏi – Đáp 04',
    audioPath: '/audio/deep/p2-04.wav',
    transcriptEn:
      'Q: How long does it take to walk to the subway station?\n(A) Roughly ten minutes at a steady pace.\n(B) Every fifteen minutes on weekdays.\n(C) Take the blue line northbound.',
    translationVi:
      'Hỏi: Đi bộ ra ga tàu điện ngầm mất bao lâu?\n(A) Khoảng mười phút nếu đi đều bước.\n(B) Cứ mười lăm phút một chuyến vào ngày thường.\n(C) Đi tuyến màu xanh hướng bắc.',
  },
  {
    groupId: 'p2-05',
    part: 2,
    skill: 'listening',
    title: 'Part 2 · Hỏi – Đáp 05',
    audioPath: '/audio/deep/p2-05.wav',
    transcriptEn:
      'Q: Did you receive the revised shipping invoice?\n(A) By express air courier.\n(B) Yes, I forwarded it to accounting an hour ago.\n(C) The warehouse closes at six.',
    translationVi:
      'Hỏi: Bạn đã nhận được hóa đơn vận chuyển bản chỉnh sửa chưa?\n(A) Bằng chuyển phát nhanh đường hàng không.\n(B) Rồi, tôi đã chuyển tiếp cho kế toán cách đây một giờ.\n(C) Kho hàng đóng cửa lúc sáu giờ.',
  },
  {
    groupId: 'p2-06',
    part: 2,
    skill: 'listening',
    title: 'Part 2 · Hỏi – Đáp 06',
    audioPath: '/audio/deep/p2-06.wav',
    transcriptEn:
      'Q: Would you prefer to meet in person or join by video?\n(A) Either works fine for me.\n(B) The projector needs a new cable.\n(C) Yes, I met her last month.',
    translationVi:
      'Hỏi: Bạn muốn gặp trực tiếp hay tham gia qua video hơn?\n(A) Cách nào cũng tiện cho tôi cả.\n(B) Máy chiếu cần một dây cáp mới.\n(C) Vâng, tôi đã gặp cô ấy tháng trước.',
  },
  {
    groupId: 'p2-07',
    part: 2,
    skill: 'listening',
    title: 'Part 2 · Hỏi – Đáp 07',
    audioPath: '/audio/deep/p2-07.wav',
    transcriptEn:
      'Q: Why was the marketing workshop moved to Friday?\n(A) On the fourth floor.\n(B) Only twelve people registered.\n(C) Our guest speaker’s flight was delayed.',
    translationVi:
      'Hỏi: Vì sao buổi hội thảo tiếp thị bị dời sang thứ Sáu?\n(A) Ở tầng bốn.\n(B) Chỉ có mười hai người đăng ký.\n(C) Chuyến bay của diễn giả khách mời bị hoãn.',
  },
  {
    groupId: 'p2-08',
    part: 2,
    skill: 'listening',
    title: 'Part 2 · Hỏi – Đáp 08',
    audioPath: '/audio/deep/p2-08.wav',
    transcriptEn:
      'Q: Could you help me review these presentation slides before lunch?\n(A) I already had a sandwich.\n(B) Sure, send me the link and I will look right away.\n(C) The screen is quite bright.',
    translationVi:
      'Hỏi: Bạn có thể giúp tôi xem qua các trang thuyết trình này trước bữa trưa không?\n(A) Tôi đã ăn bánh mì kẹp rồi.\n(B) Được chứ, gửi tôi đường dẫn để tôi xem ngay.\n(C) Màn hình khá sáng.',
  },
  {
    groupId: 'p2-09',
    part: 2,
    skill: 'listening',
    title: 'Part 2 · Hỏi – Đáp 09',
    audioPath: '/audio/deep/p2-09.wav',
    transcriptEn:
      'Q: Haven’t the replacement keyboards arrived yet?\n(A) They are scheduled for delivery this afternoon.\n(B) Place the keyboard on the shelf.\n(C) Yes, I replaced the battery.',
    translationVi:
      'Hỏi: Bàn phím thay thế vẫn chưa giao tới sao?\n(A) Chúng được hẹn giao vào chiều nay.\n(B) Đặt bàn phím lên kệ đi.\n(C) Vâng, tôi đã thay pin rồi.',
  },
  {
    groupId: 'p2-10',
    part: 2,
    skill: 'listening',
    title: 'Part 2 · Hỏi – Đáp 10',
    audioPath: '/audio/deep/p2-10.wav',
    transcriptEn:
      'Q: How often does the building backup generator get tested?\n(A) For about thirty minutes.\n(B) On the first Monday of every month.\n(C) The basement door is locked.',
    translationVi:
      'Hỏi: Máy phát điện dự phòng của tòa nhà được kiểm tra thường xuyên thế nào?\n(A) Trong khoảng ba mươi phút.\n(B) Vào thứ Hai đầu tiên của mỗi tháng.\n(C) Cửa tầng hầm đang khóa.',
  },
  {
    groupId: 'p2-11',
    part: 2,
    skill: 'listening',
    title: 'Part 2 · Hỏi – Đáp 11',
    audioPath: '/audio/deep/p2-11.wav',
    transcriptEn:
      'Q: Do we have enough printed brochures for the trade fair?\n(A) The fair is quite fair in price.\n(B) They were printed in dark blue ink.\n(C) Let me double-check with the print shop—we might be short.',
    translationVi:
      'Hỏi: Chúng ta có đủ tờ rơi in sẵn cho hội chợ thương mại không?\n(A) Hội chợ có mức giá khá hợp lý.\n(B) Chúng được in bằng mực xanh đậm.\n(C) Để tôi kiểm tra lại với nhà in—có thể chúng ta bị thiếu đấy.',
  },
  {
    groupId: 'p2-12',
    part: 2,
    skill: 'listening',
    title: 'Part 2 · Hỏi – Đáp 12',
    audioPath: '/audio/deep/p2-12.wav',
    transcriptEn:
      'Q: Isn’t Hannah supposed to attend the product launch in Singapore?\n(A) She had to stay back to finish the audit.\n(B) The launch lasted two hours.\n(C) Yes, the flight leaves from gate four.',
    translationVi:
      'Hỏi: Không phải Hannah dự kiến tham dự lễ ra mắt sản phẩm ở Singapore sao?\n(A) Cô ấy phải ở lại để hoàn thành đợt kiểm toán.\n(B) Buổi ra mắt kéo dài hai tiếng.\n(C) Vâng, chuyến bay khởi hành từ cổng số bốn.',
  },
  {
    groupId: 'p2-13',
    part: 2,
    skill: 'listening',
    title: 'Part 2 · Hỏi – Đáp 13',
    audioPath: '/audio/deep/p2-13.wav',
    transcriptEn:
      'Q: What did the IT team say about the slow Wi-Fi on the third floor?\n(A) They are installing an extra router after work hours.\n(B) Three floors above the lobby.\n(C) My laptop is fully charged.',
    translationVi:
      'Hỏi: Đội IT nói gì về tình trạng Wi-Fi chậm ở tầng ba?\n(A) Họ sẽ lắp thêm bộ phát sau giờ làm việc.\n(B) Cao hơn sảnh chính ba tầng.\n(C) Máy tính xách tay của tôi đã sạc đầy.',
  },
  {
    groupId: 'p2-14',
    part: 2,
    skill: 'listening',
    title: 'Part 2 · Hỏi – Đáp 14',
    audioPath: '/audio/deep/p2-14.wav',
    transcriptEn:
      'Q: Should I reserve a table for six or eight at the restaurant?\n(A) The menu is posted online.\n(B) Better make it eight—two guests from Hanoi might join.\n(C) We ate there last Friday.',
    translationVi:
      'Hỏi: Tôi nên đặt bàn cho sáu hay tám người ở nhà hàng?\n(A) Thực đơn đã được đăng trực tuyến.\n(B) Tốt hơn là đặt cho tám người—hai vị khách từ Hà Nội có thể sẽ tham gia.\n(C) Chúng tôi đã ăn ở đó thứ Sáu tuần trước.',
  },
  {
    groupId: 'p2-15',
    part: 2,
    skill: 'listening',
    title: 'Part 2 · Hỏi – Đáp 15',
    audioPath: '/audio/deep/p2-15.wav',
    transcriptEn:
      'Q: Can you remind me where the spare projector adapters are kept?\n(A) The presentation starts promptly at nine.\n(B) Ask Ken—he reorganized the supply closet yesterday.\n(C) Yes, I adapted the chart colors.',
    translationVi:
      'Hỏi: Bạn có thể nhắc tôi bộ chuyển đổi máy chiếu dự phòng để ở đâu không?\n(A) Bài thuyết trình bắt đầu đúng chín giờ.\n(B) Hỏi Ken đi—anh ấy vừa sắp xếp lại tủ vật tư hôm qua.\n(C) Vâng, tôi đã điều chỉnh màu biểu đồ.',
  },

  // ==================== PART 3: SHORT CONVERSATIONS (6 groups × 3 Qs = 18) ====================
  {
    groupId: 'p3-g01',
    part: 3,
    skill: 'listening',
    title: 'Part 3 · Hội thoại 01 · Dời lịch demo khách hàng',
    audioPath: '/audio/deep/p3-g01.wav',
    transcriptEn:
      'Woman: Hi Mark, did you see the email from Orion Logistics about tomorrow’s software demo?\nMan: Not yet. Are they asking to add more people to the call?\nWoman: Actually, their IT department is rolling out a firewall update tomorrow morning, so they asked to push the demo to Wednesday at three.\nMan: Wednesday at three works for me. Should we still send the draft proposal tonight?\nWoman: Yes, and let’s add a two-slide summary of their open security questions so we can address them right away.',
    translationVi:
      'Nữ: Chào Mark, anh xem email của Orion Logistics về buổi demo phần mềm ngày mai chưa?\nNam: Chưa. Họ muốn thêm người vào cuộc gọi à?\nNữ: Thực ra bộ phận IT của họ đang cập nhật tường lửa sáng mai, nên họ đề nghị dời buổi demo sang 3 giờ chiều thứ Tư.\nNam: 3 giờ chiều thứ Tư tôi rảnh. Chúng ta vẫn gửi bản đề xuất nháp tối nay chứ?\nNữ: Đúng rồi, và thêm bản tóm tắt hai slide về các câu hỏi bảo mật còn mở để xử lý ngay đầu buổi.',
  },
  {
    groupId: 'p3-g02',
    part: 3,
    skill: 'listening',
    title: 'Part 3 · Hội thoại 02 · Đặt phòng hội nghị khách sạn',
    audioPath: '/audio/deep/p3-g02.wav',
    transcriptEn:
      'Man: Good morning, Harborview Hotel events desk. How can I help you?\nWoman: Hello, I’m calling about our regional sales seminar booked for May twelfth. We originally reserved the Cedar Room for forty guests, but sixty people have now confirmed.\nMan: Let me check availability. The Cedar Room holds at most forty-five, so I can upgrade you to the Bayview Hall at no extra room fee if you keep the same catering package.\nWoman: That’s a relief! Could you also confirm whether wireless microphones are included?\nMan: Two handheld microphones are standard. I’ll email you the updated confirmation within ten minutes.',
    translationVi:
      'Nam: Chào buổi sáng, quầy sự kiện khách sạn Harborview xin nghe.\nNữ: Chào anh, tôi gọi về hội thảo bán hàng khu vực đặt ngày 12 tháng 5. Ban đầu chúng tôi đặt phòng Cedar cho 40 khách, nhưng nay đã có 60 người xác nhận.\nNam: Để tôi kiểm tra phòng trống. Phòng Cedar chỉ chứa tối đa 45 người, nên tôi có thể nâng cấp lên hội trường Bayview không tính thêm phí phòng nếu chị giữ nguyên gói tiệc.\nNữ: May quá! Anh xác nhận giúp có kèm micro không dây không?\nNam: Có sẵn hai micro cầm tay. Tôi sẽ gửi email xác nhận cập nhật trong vòng mười phút.',
  },
  {
    groupId: 'p3-g03',
    part: 3,
    skill: 'listening',
    title: 'Part 3 · Hội thoại 03 · Chậm lô hàng linh kiện',
    audioPath: '/audio/deep/p3-g03.wav',
    transcriptEn:
      'Woman: Kevin, the warehouse just called—our shipment of aluminum frames from Busan hasn’t cleared customs yet.\nMan: That’s tight. Production on the new bicycle line starts Thursday morning. Do they know what caused the hold-up?\nWoman: One of the supplier’s inspection certificates was missing a signature. They already sent the corrected paperwork, so customs expects release tomorrow afternoon.\nMan: Okay, I’ll notify the assembly supervisor to work on the wheel sets first on Thursday morning so the crew doesn’t lose half a shift.',
    translationVi:
      'Nữ: Kevin, bên kho vừa gọi—lô khung nhôm nhập từ Busan vẫn chưa thông quan.\nNam: Gấp rồi đấy. Dây chuyền sản xuất xe đạp mới khởi động sáng thứ Năm. Họ có biết nguyên nhân bị giữ lại không?\nNữ: Một giấy chứng nhận kiểm định của nhà cung cấp bị thiếu chữ ký. Họ đã gửi bản sửa, nên hải quan dự kiến thông quan chiều mai.\nNam: Được rồi, tôi sẽ báo quản đốc lắp ráp cho đội làm cụm bánh xe trước vào sáng thứ Năm để không bị lãng phí nửa ca.',
  },
  {
    groupId: 'p3-g04',
    part: 3,
    skill: 'listening',
    title: 'Part 3 · Hội thoại 04 · Đổi phòng workshop thiết kế',
    audioPath: '/audio/deep/p3-g04.wav',
    transcriptEn:
      'Man: Lisa, have you heard anything about the monthly UX workshop scheduled for tomorrow?\nWoman: Yes, we had to move it out of Room 204 because the ceiling projector is under repair.\nMan: Where are we meeting instead?\nWoman: In the Innovation Studio on the fifth floor, starting at nine-thirty. Since the studio has movable glass boards, everyone is asked to bring printed user feedback notes to post on the wall.\nMan: Great, I’ll print my interview highlights before I head home today.',
    translationVi:
      'Nam: Lisa, cô nghe tin gì về buổi workshop UX hằng tháng vào ngày mai chưa?\nNữ: Rồi, chúng ta phải chuyển khỏi phòng 204 vì máy chiếu gắn trần đang được sửa.\nNam: Vậy chúng ta họp ở đâu?\nNữ: Ở Innovation Studio tầng năm, bắt đầu lúc 9 giờ 30. Vì phòng đó có bảng kính di động, mọi người được nhờ mang bản in ghi chú phản hồi người dùng để dán lên tường.\nNam: Tuyệt, tôi sẽ in phần tóm tắt phỏng vấn trước khi về hôm nay.',
  },
  {
    groupId: 'p3-g05',
    part: 3,
    skill: 'listening',
    title: 'Part 3 · Hội thoại 05 · Lỗi in ấn tài liệu quảng bá',
    audioPath: '/audio/deep/p3-g05.wav',
    transcriptEn:
      'Woman: Excuse me, we just unpacked the five hundred brochures you delivered for Apex Clinic, and the phone number on the back cover is wrong.\nMan: I’m very sorry about that. Let me pull up the final proof you approved on Monday.\nWoman: Look here—the proof has 555-0194, which is correct, but the printed copies say 555-0149.\nMan: You’re completely right; that was our typesetting error. We’ll reprint the full batch tonight at our own expense and have a courier drop them off by nine tomorrow morning.',
    translationVi:
      'Nữ: Xin lỗi anh, chúng tôi vừa mở 500 cuốn tờ rơi bên anh giao cho phòng khám Apex, và số điện thoại ở bìa sau bị in sai.\nNam: Tôi rất xin lỗi về việc này. Để tôi mở lại bản duyệt cuối mà chị đã xác nhận hôm thứ Hai.\nNữ: Nhìn đây—bản duyệt ghi 555-0194 là đúng, nhưng bản in ra lại ghi 555-0149.\nNam: Chị nói hoàn toàn đúng; đó là lỗi dàn trang của bên tôi. Chúng tôi sẽ in lại toàn bộ lô hàng tối nay bằng chi phí của mình và cho giao tới trước 9 giờ sáng mai.',
  },
  {
    groupId: 'p3-g06',
    part: 3,
    skill: 'listening',
    title: 'Part 3 · Hội thoại 06 · Chia nhóm định hướng nhân sự mới',
    audioPath: '/audio/deep/p3-g06.wav',
    transcriptEn:
      'Man: Clara, we have twenty-four new hires starting Wednesday, and the main auditorium is closed for repainting.\nWoman: In that case, let’s split orientation into two smaller cohorts in the Training Lab—twelve people at nine in the morning and twelve at one-thirty in the afternoon.\nMan: Good idea. It’ll actually make the Q-and-A much more interactive. Should I prepare anything special for the mentors?\nWoman: Yes, please share the first-week tool checklist with them by Tuesday noon so every new hire gets laptop access before the afternoon wrap-up.',
    translationVi:
      'Nam: Clara, thứ Tư này có 24 nhân viên mới nhận việc mà hội trường chính đang đóng cửa để sơn lại.\nNữ: Vậy mình chia buổi định hướng thành hai nhóm nhỏ ở phòng Training Lab—12 người lúc 9 giờ sáng và 12 người lúc 1 giờ 30 chiều.\nNam: Ý hay đấy, phần hỏi đáp sẽ tương tác tốt hơn nhiều. Tôi có cần chuẩn bị gì riêng cho các mentor không?\nNữ: Có, nhờ anh gửi họ danh sách kiểm tra công cụ tuần đầu trước trưa thứ Ba để nhân sự mới đều có quyền truy cập laptop trước khi kết thúc buổi chiều.',
  },

  // ==================== PART 4: SHORT TALKS (6 groups × 3 Qs = 18) ====================
  {
    groupId: 'p4-g01',
    part: 4,
    skill: 'listening',
    title: 'Part 4 · Bài nói 01 · Thông báo đổi cổng tại sân bay',
    audioPath: '/audio/deep/p4-g01.wav',
    transcriptEn:
      'Attention passengers traveling on Pacific Air flight 418 to Osaka. Due to a brief maintenance inspection on the boarding bridge at Gate 12, boarding for this flight has been relocated to Gate 19 in the south concourse. Our scheduled departure time of eleven-fifteen remains unchanged. Passengers requiring priority boarding or wheelchair assistance are invited to check in with our gate agents at Gate 19 at least twenty-five minutes prior to departure. Thank you for your patience.',
    translationVi:
      'Xin lưu ý hành khách đi chuyến bay Pacific Air số hiệu 418 đến Osaka. Do việc kiểm tra bảo trì ngắn đối với cầu ống lồng tại Cổng 12, cửa lên máy bay của chuyến này được chuyển sang Cổng 19 tại khu sảnh phía nam. Giờ khởi hành dự kiến lúc 11 giờ 15 vẫn giữ nguyên. Hành khách cần ưu tiên lên máy bay hoặc hỗ trợ xe lăn vui lòng liên hệ nhân viên tại Cổng 19 ít nhất 25 phút trước giờ bay. Xin cảm ơn sự kiên nhẫn của quý khách.',
  },
  {
    groupId: 'p4-g02',
    part: 4,
    skill: 'listening',
    title: 'Part 4 · Bài nói 02 · Tin nhắn thoại phòng khám nha khoa',
    audioPath: '/audio/deep/p4-g02.wav',
    transcriptEn:
      'Hello Mr. Patel, this is Maya calling from Greenleaf Dental Clinic. I’m confirming your routine cleaning appointment with Dr. Lin this Thursday at ten-thirty in the morning. Because we recently upgraded our patient check-in system, please arrive ten minutes early and bring your updated insurance card so we can scan it at reception. If you need to reschedule, give our desk a call at 555-0182 before five o’clock tomorrow to avoid a late-change fee. Have a pleasant day.',
    translationVi:
      'Xin chào ông Patel, tôi là Maya gọi từ Phòng khám Nha khoa Greenleaf. Tôi gọi để xác nhận lịch lấy cao răng định kỳ với bác sĩ Lin vào 10 giờ 30 sáng thứ Năm tuần này. Vì chúng tôi mới nâng cấp hệ thống tiếp đón bệnh nhân, vui lòng đến sớm 10 phút và mang theo thẻ bảo hiểm cập nhật để lễ tân quét mã. Nếu cần đổi lịch, xin gọi quầy lễ tân số 555-0182 trước 5 giờ chiều mai để tránh phí đổi muộn. Chúc ông một ngày tốt lành.',
  },
  {
    groupId: 'p4-g03',
    part: 4,
    skill: 'listening',
    title: 'Part 4 · Bài nói 03 · Giới thiệu tham quan nhà máy cà phê',
    audioPath: '/audio/deep/p4-g03.wav',
    transcriptEn:
      'Welcome everyone to the Highland Coffee Roastery tour. Over the next forty-five minutes, we’ll walk through our green-bean storage area, observe a live small-batch roast, and finish in the tasting room where you can sample three seasonal single-origin blends. For safety reasons, please keep your visitor lanyard visible at all times and stay behind the yellow floor markings near the roasters. Flash photography is permitted in the tasting room, though we ask that you refrain from recording video in the production zone.',
    translationVi:
      'Chào mừng mọi người đến với chuyến tham quan xưởng rang cà phê Highland. Trong 45 phút tới, chúng ta sẽ đi qua khu lưu trữ hạt nhân xanh, quan sát một mẻ rang nhỏ trực tiếp và kết thúc tại phòng thử nếm nơi bạn có thể thử ba dòng cà phê đơn nguồn theo mùa. Vì lý do an toàn, vui lòng luôn đeo thẻ khách tham quan ở vị trí dễ thấy và đứng sau vạch vàng trên sàn gần máy rang. Được phép chụp ảnh có đèn flash trong phòng thử nếm, nhưng xin không quay video trong khu sản xuất.',
  },
  {
    groupId: 'p4-g04',
    part: 4,
    skill: 'listening',
    title: 'Part 4 · Bài nói 04 · Cập nhật chính sách làm việc linh hoạt',
    audioPath: '/audio/deep/p4-g04.wav',
    transcriptEn:
      'Good afternoon team, and thank you for joining this monthly town hall. Following feedback from our spring employee survey, leadership is expanding our hybrid work program beginning July first. Full-time staff in eligible departments may now work remotely up to three days per week, provided that teams maintain Tuesday and Thursday as shared in-office collaboration days. Department managers will distribute a short scheduling form this Friday so we can balance desk capacity and quiet meeting rooms ahead of the transition.',
    translationVi:
      'Chào buổi chiều cả đội ngũ và cảm ơn mọi người đã tham dự buổi họp toàn thể hằng tháng. Tiếp thu phản hồi từ khảo sát nhân viên mùa xuân, ban lãnh đạo sẽ mở rộng chương trình làm việc kết hợp từ ngày 1 tháng 7. Nhân viên toàn thời gian ở các phòng ban phù hợp nay có thể làm từ xa tối đa ba ngày mỗi tuần, với điều kiện các nhóm giữ thứ Ba và thứ Năm làm ngày phối hợp chung tại văn phòng. Trưởng phòng sẽ gửi biểu mẫu đăng ký lịch vào thứ Sáu này để cân đối chỗ ngồi và phòng họp yên tĩnh trước khi áp dụng.',
  },
  {
    groupId: 'p4-g05',
    part: 4,
    skill: 'listening',
    title: 'Part 4 · Bài nói 05 · Bản tin kinh doanh trên đài',
    audioPath: '/audio/deep/p4-g05.wav',
    transcriptEn:
      'You’re listening to Metro Business Brief. Regional commuter rail operator SunRail announced today that it will introduce contactless mobile ticketing across all thirty-two stations starting next month. Although the company initially considered raising peak-hour fares to offset the software upgrade, executives confirmed that ticket prices will remain frozen through the end of the year to encourage ridership growth. Analysts project that faster gate entry could shorten morning platform queues by nearly twenty percent.',
    translationVi:
      'Quý vị đang nghe bản tin Metro Business Brief. Hãng vận hành tàu ngoại ô khu vực SunRail hôm nay công bố sẽ triển khai vé di động không chạm trên toàn bộ 32 nhà ga từ tháng sau. Dù ban đầu công ty từng cân nhắc tăng giá vé giờ cao điểm để bù chi phí nâng cấp phần mềm, ban điều hành xác nhận giá vé sẽ giữ nguyên đến hết năm nhằm khuyến khích lượng hành khách tăng trưởng. Các nhà phân tích dự báo việc qua cổng nhanh hơn có thể rút ngắn gần 20% hàng chờ trên sân ga buổi sáng.',
  },
  {
    groupId: 'p4-g06',
    part: 4,
    skill: 'listening',
    title: 'Part 4 · Bài nói 06 · Mở đầu hội thảo trực tuyến về sản phẩm',
    audioPath: '/audio/deep/p4-g06.wav',
    transcriptEn:
      'Hello everyone and welcome to today’s webinar on automating monthly client invoices. I’m Elena Morales, lead product specialist at LedgerFlow. During the first twenty minutes, I’ll demonstrate how to link recurring billing templates with automated payment reminders. Afterward, we’ll open the floor for live questions. To keep audio clear for all three hundred attendees, microphones are muted by default—please type your questions into the Q-and-A panel at any time. A recording and slide deck will be sent to everyone who registered.',
    translationVi:
      'Xin chào mọi người và chào mừng đến với hội thảo trực tuyến hôm nay về tự động hóa hóa đơn khách hàng hằng tháng. Tôi là Elena Morales, chuyên viên sản phẩm chính tại LedgerFlow. Trong 20 phút đầu, tôi sẽ hướng dẫn cách liên kết mẫu hóa đơn định kỳ với nhắc thanh toán tự động. Sau đó chúng ta sẽ mở phần hỏi đáp trực tiếp. Để giữ âm thanh rõ cho tất cả 300 người tham dự, micro được tắt mặc định—vui lòng gõ câu hỏi vào khung Q&A bất cứ lúc nào. Bản ghi hình và bộ slide sẽ được gửi cho toàn bộ người đã đăng ký.',
  },
];

export const DEEP_LISTENING_QUESTIONS: readonly DeepQuestionRecord[] = [
  // ==================== PART 1 QUESTIONS (9) ====================
  {
    id: 'p1-01',
    part: 1,
    skill: 'listening',
    groupId: 'p1-01',
    cefr: 'A1',
    subskill: 'photo_lexical',
    prompt: 'Nghe 4 câu mô tả và chọn câu mô tả đúng nhất nội dung bức ảnh.',
    audioOnlyOptions: true,
    options: {
      a: 'A lamp is sitting on a shelf above some notebooks.',
      b: 'Someone is plugging a lamp into a wall outlet.',
      c: 'The notebooks have been scattered across the floor.',
      d: 'A chair is being pushed under the desk.',
    },
    correctAnswer: 'a',
    explanationVi:
      'Ảnh cho thấy chiếc đèn bàn đặt gọn trên kệ ngay phía trên chồng sổ; không có người hay ghế xuất hiện trong khung hình.',
  },
  {
    id: 'p1-02',
    part: 1,
    skill: 'listening',
    groupId: 'p1-02',
    cefr: 'A1',
    subskill: 'photo_lexical',
    prompt: 'Nghe 4 câu mô tả và chọn câu mô tả đúng nhất nội dung bức ảnh.',
    audioOnlyOptions: true,
    options: {
      a: 'A woman is packing a laptop into a backpack.',
      b: 'A woman is typing on a laptop at a desk.',
      c: 'A woman is pouring coffee from a glass pot.',
      d: 'A woman is speaking on a desk telephone.',
    },
    correctAnswer: 'b',
    explanationVi:
      'Đáp án (B) mô tả chính xác hành động đang diễn ra ("typing on a laptop at a desk"). Các đáp án khác nhắc đến đồ vật không đúng hành động (cốc cà phê có trên bàn nhưng cô không rót).',
  },
  {
    id: 'p1-03',
    part: 1,
    skill: 'listening',
    groupId: 'p1-03',
    cefr: 'A2',
    subskill: 'photo_lexical',
    prompt: 'Nghe 4 câu mô tả và chọn câu mô tả đúng nhất nội dung bức ảnh.',
    audioOnlyOptions: true,
    options: {
      a: 'Two people are shaking hands near a doorway.',
      b: 'A presenter is writing notes on a whiteboard.',
      c: 'Two colleagues are reviewing documents at a table.',
      d: 'All the chairs around the table are empty.',
    },
    correctAnswer: 'c',
    explanationVi:
      'Hai đồng nghiệp đang ngồi cạnh bàn họp và cùng xem tài liệu/biểu đồ giấy, khớp với "reviewing documents at a table".',
  },
  {
    id: 'p1-04',
    part: 1,
    skill: 'listening',
    groupId: 'p1-04',
    cefr: 'A2',
    subskill: 'photo_lexical',
    prompt: 'Nghe 4 câu mô tả và chọn câu mô tả đúng nhất nội dung bức ảnh.',
    audioOnlyOptions: true,
    options: {
      a: 'A customer is wiping down a dining table.',
      b: 'Pastries are being loaded into a delivery van.',
      c: 'Dishes are stacked in a kitchen sink.',
      d: 'A barista is pouring a beverage behind a counter.',
    },
    correctAnswer: 'd',
    explanationVi:
      'Đáp án (D) dùng từ khái quát chuẩn TOEIC ("pouring a beverage behind a counter") khớp đúng cảnh nhân viên pha chế rót cà phê sau quầy.',
  },
  {
    id: 'p1-05',
    part: 1,
    skill: 'listening',
    groupId: 'p1-05',
    cefr: 'A2',
    subskill: 'photo_lexical',
    prompt: 'Nghe 4 câu mô tả và chọn câu mô tả đúng nhất nội dung bức ảnh.',
    audioOnlyOptions: true,
    options: {
      a: 'A man is reaching for a book on a high shelf.',
      b: 'A man is seated at a reading table with headphones.',
      c: 'Library shelves are being painted white.',
      d: 'Boxes of magazines are blocking the aisle.',
    },
    correctAnswer: 'a',
    explanationVi:
      'Người đàn ông đang đứng cạnh kệ sách cao và đưa tay với lấy một cuốn sách ("reaching for a book on a high shelf").',
  },
  {
    id: 'p1-06',
    part: 1,
    skill: 'listening',
    groupId: 'p1-06',
    cefr: 'A1',
    subskill: 'photo_lexical',
    prompt: 'Nghe 4 câu mô tả và chọn câu mô tả đúng nhất nội dung bức ảnh.',
    audioOnlyOptions: true,
    options: {
      a: 'Travelers are boarding an airplane on the runway.',
      b: 'Passengers are waiting on a train platform.',
      c: 'Workers are repairing railway tracks with tools.',
      d: 'A conductor is collecting tickets inside a bus.',
    },
    correctAnswer: 'b',
    explanationVi:
      'Khung cảnh là sân ga tàu với hành khách đang đứng chờ gần bảng điện tử ("waiting on a train platform").',
  },
  {
    id: 'p1-07',
    part: 1,
    skill: 'listening',
    groupId: 'p1-07',
    cefr: 'A2',
    subskill: 'photo_lexical',
    prompt: 'Nghe 4 câu mô tả và chọn câu mô tả đúng nhất nội dung bức ảnh.',
    audioOnlyOptions: true,
    options: {
      a: 'A technician is carrying a monitor up some stairs.',
      b: 'An office printer is being moved onto a cart.',
      c: 'A technician is inspecting an open office printer.',
      d: 'Papers are being shredded beside a filing cabinet.',
    },
    correctAnswer: 'c',
    explanationVi:
      'Kỹ thuật viên đang cúi kiểm tra phần khay giấy/cửa mở của máy in văn phòng ("inspecting an open office printer").',
  },
  {
    id: 'p1-08',
    part: 1,
    skill: 'listening',
    groupId: 'p1-08',
    cefr: 'A2',
    subskill: 'photo_lexical',
    prompt: 'Nghe 4 câu mô tả và chọn câu mô tả đúng nhất nội dung bức ảnh.',
    audioOnlyOptions: true,
    options: {
      a: 'A visitor is unlocking a glass entrance door.',
      b: 'A receptionist is handing an item across the desk.',
      c: 'Potted plants are lined up along a balcony.',
      d: 'Several suitcases are resting on a sofa.',
    },
    correctAnswer: 'b',
    explanationVi:
      'Lễ tân đang đưa thẻ khách qua quầy tiếp đón, phù hợp với cách diễn đạt khái quát "handing an item across the desk".',
  },
  {
    id: 'p1-09',
    part: 1,
    skill: 'listening',
    groupId: 'p1-09',
    cefr: 'A2',
    subskill: 'photo_lexical',
    prompt: 'Nghe 4 câu mô tả và chọn câu mô tả đúng nhất nội dung bức ảnh.',
    audioOnlyOptions: true,
    options: {
      a: 'A worker is driving a forklift out of the building.',
      b: 'Cardboard boxes are being unfolded on the ground.',
      c: 'Shelves in the storage room are completely bare.',
      d: 'A worker in a safety vest is checking a clipboard near stacked boxes.',
    },
    correctAnswer: 'd',
    explanationVi:
      'Nhân viên kho mặc áo phản quang đang cầm bảng kẹp kiểm kê cạnh các thùng giấy xếp chồng ("checking a clipboard near stacked boxes").',
  },

  // ==================== PART 2 QUESTIONS (15) ====================
  {
    id: 'p2-01',
    part: 2,
    skill: 'listening',
    groupId: 'p2-01',
    cefr: 'A2',
    subskill: 'spoken_reflex',
    prompt: 'Nghe câu hỏi và 3 phương án phản hồi, sau đó chọn đáp án tự nhiên nhất.',
    audioOnlyOptions: true,
    options: {
      a: 'In the main conference room.',
      b: 'At two-thirty this afternoon.',
      c: 'Yes, the budget was approved.',
    },
    correctAnswer: 'b',
    explanationVi:
      'Câu hỏi "When..." hỏi thời điểm bắt đầu cuộc họp; chỉ (B) nêu giờ cụ thể ("At two-thirty this afternoon"). (C) là bẫy lặp từ "budget".',
  },
  {
    id: 'p2-02',
    part: 2,
    skill: 'listening',
    groupId: 'p2-02',
    cefr: 'A2',
    subskill: 'spoken_reflex',
    prompt: 'Nghe câu hỏi và 3 phương án phản hồi, sau đó chọn đáp án tự nhiên nhất.',
    audioOnlyOptions: true,
    options: {
      a: 'Put it in Ms. Tran’s inbox tray.',
      b: 'I signed it yesterday morning.',
      c: 'About fifteen pages long.',
    },
    correctAnswer: 'a',
    explanationVi:
      'Câu hỏi "Where should I leave..." hỏi vị trí đặt tài liệu; (A) chỉ rõ nơi đặt ("in Ms. Tran’s inbox tray").',
  },
  {
    id: 'p2-03',
    part: 2,
    skill: 'listening',
    groupId: 'p2-03',
    cefr: 'A2',
    subskill: 'spoken_reflex',
    prompt: 'Nghe câu hỏi và 3 phương án phản hồi, sau đó chọn đáp án tự nhiên nhất.',
    audioOnlyOptions: true,
    options: {
      a: 'No, the phone line is clear.',
      b: 'Next Tuesday morning.',
      c: 'Daniel from account management.',
    },
    correctAnswer: 'c',
    explanationVi:
      'Câu hỏi "Who..." yêu cầu tên người hoặc bộ phận phụ trách; (C) trả lời trực tiếp "Daniel from account management".',
  },
  {
    id: 'p2-04',
    part: 2,
    skill: 'listening',
    groupId: 'p2-04',
    cefr: 'A2',
    subskill: 'spoken_reflex',
    prompt: 'Nghe câu hỏi và 3 phương án phản hồi, sau đó chọn đáp án tự nhiên nhất.',
    audioOnlyOptions: true,
    options: {
      a: 'Roughly ten minutes at a steady pace.',
      b: 'Every fifteen minutes on weekdays.',
      c: 'Take the blue line northbound.',
    },
    correctAnswer: 'a',
    explanationVi:
      '"How long does it take..." hỏi khoảng thời gian di chuyển -> (A) "Roughly ten minutes". (B) trả lời tần suất ("How often").',
  },
  {
    id: 'p2-05',
    part: 2,
    skill: 'listening',
    groupId: 'p2-05',
    cefr: 'A2',
    subskill: 'spoken_reflex',
    prompt: 'Nghe câu hỏi và 3 phương án phản hồi, sau đó chọn đáp án tự nhiên nhất.',
    audioOnlyOptions: true,
    options: {
      a: 'By express air courier.',
      b: 'Yes, I forwarded it to accounting an hour ago.',
      c: 'The warehouse closes at six.',
    },
    correctAnswer: 'b',
    explanationVi:
      'Câu hỏi Yes/No "Did you receive..." được trả lời trực tiếp bằng (B) xác nhận đã nhận và chuyển cho kế toán.',
  },
  {
    id: 'p2-06',
    part: 2,
    skill: 'listening',
    groupId: 'p2-06',
    cefr: 'A2',
    subskill: 'spoken_reflex',
    prompt: 'Nghe câu hỏi và 3 phương án phản hồi, sau đó chọn đáp án tự nhiên nhất.',
    audioOnlyOptions: true,
    options: {
      a: 'Either works fine for me.',
      b: 'The projector needs a new cable.',
      c: 'Yes, I met her last month.',
    },
    correctAnswer: 'a',
    explanationVi:
      'Với câu hỏi lựa chọn "A or B?", câu trả lời "Either works fine for me" (cách nào cũng được) là phản hồi chuẩn tự nhiên.',
  },
  {
    id: 'p2-07',
    part: 2,
    skill: 'listening',
    groupId: 'p2-07',
    cefr: 'B1',
    subskill: 'spoken_reflex',
    prompt: 'Nghe câu hỏi và 3 phương án phản hồi, sau đó chọn đáp án tự nhiên nhất.',
    audioOnlyOptions: true,
    options: {
      a: 'On the fourth floor.',
      b: 'Only twelve people registered.',
      c: 'Our guest speaker’s flight was delayed.',
    },
    correctAnswer: 'c',
    explanationVi:
      'Câu hỏi "Why..." yêu cầu lý do dời lịch; (C) nêu nguyên nhân trực tiếp dù không có từ "Because".',
  },
  {
    id: 'p2-08',
    part: 2,
    skill: 'listening',
    groupId: 'p2-08',
    cefr: 'B1',
    subskill: 'spoken_reflex',
    prompt: 'Nghe câu hỏi và 3 phương án phản hồi, sau đó chọn đáp án tự nhiên nhất.',
    audioOnlyOptions: true,
    options: {
      a: 'I already had a sandwich.',
      b: 'Sure, send me the link and I will look right away.',
      c: 'The screen is quite bright.',
    },
    correctAnswer: 'b',
    explanationVi:
      'Lời nhờ vả "Could you help me..." được đồng ý tự nhiên ở (B). (A) là bẫy từ liên tưởng với "lunch".',
  },
  {
    id: 'p2-09',
    part: 2,
    skill: 'listening',
    groupId: 'p2-09',
    cefr: 'B1',
    subskill: 'spoken_reflex',
    prompt: 'Nghe câu hỏi và 3 phương án phản hồi, sau đó chọn đáp án tự nhiên nhất.',
    audioOnlyOptions: true,
    options: {
      a: 'They are scheduled for delivery this afternoon.',
      b: 'Place the keyboard on the shelf.',
      c: 'Yes, I replaced the battery.',
    },
    correctAnswer: 'a',
    explanationVi:
      'Câu hỏi phủ định "Haven’t ... arrived yet?" thường trả lời gián tiếp bằng trạng thái giao hàng -> (A). (B) và (C) lặp từ gây nhiễu ("keyboard", "replaced").',
  },
  {
    id: 'p2-10',
    part: 2,
    skill: 'listening',
    groupId: 'p2-10',
    cefr: 'B1',
    subskill: 'spoken_reflex',
    prompt: 'Nghe câu hỏi và 3 phương án phản hồi, sau đó chọn đáp án tự nhiên nhất.',
    audioOnlyOptions: true,
    options: {
      a: 'For about thirty minutes.',
      b: 'On the first Monday of every month.',
      c: 'The basement door is locked.',
    },
    correctAnswer: 'b',
    explanationVi:
      '"How often..." hỏi tần suất định kỳ -> (B) "On the first Monday of every month". (A) chỉ thời lượng ("How long").',
  },
  {
    id: 'p2-11',
    part: 2,
    skill: 'listening',
    groupId: 'p2-11',
    cefr: 'B1',
    subskill: 'spoken_reflex',
    prompt: 'Nghe câu hỏi và 3 phương án phản hồi, sau đó chọn đáp án tự nhiên nhất.',
    audioOnlyOptions: true,
    options: {
      a: 'The fair is quite fair in price.',
      b: 'They were printed in dark blue ink.',
      c: 'Let me double-check with the print shop—we might be short.',
    },
    correctAnswer: 'c',
    explanationVi:
      'Khi chưa chắc số lượng đủ hay không, phản hồi thực tế là kiểm tra lại với nhà in ("Let me double-check..."). (A) là bẫy đồng âm "fair" và (B) là bẫy lặp từ "printed".',
  },
  {
    id: 'p2-12',
    part: 2,
    skill: 'listening',
    groupId: 'p2-12',
    cefr: 'B1',
    subskill: 'spoken_reflex',
    prompt: 'Nghe câu hỏi và 3 phương án phản hồi, sau đó chọn đáp án tự nhiên nhất.',
    audioOnlyOptions: true,
    options: {
      a: 'She had to stay back to finish the audit.',
      b: 'The launch lasted two hours.',
      c: 'Yes, the flight leaves from gate four.',
    },
    correctAnswer: 'a',
    explanationVi:
      'Câu trả lời gián tiếp (A) giải thích lý do Hannah không thể đi Singapore ("stay back to finish the audit").',
  },
  {
    id: 'p2-13',
    part: 2,
    skill: 'listening',
    groupId: 'p2-13',
    cefr: 'B1',
    subskill: 'spoken_reflex',
    prompt: 'Nghe câu hỏi và 3 phương án phản hồi, sau đó chọn đáp án tự nhiên nhất.',
    audioOnlyOptions: true,
    options: {
      a: 'They are installing an extra router after work hours.',
      b: 'Three floors above the lobby.',
      c: 'My laptop is fully charged.',
    },
    correctAnswer: 'a',
    explanationVi:
      '"What did the IT team say..." hỏi phương án xử lý của đội IT -> (A) nêu rõ giải pháp lắp thêm bộ phát Wi-Fi.',
  },
  {
    id: 'p2-14',
    part: 2,
    skill: 'listening',
    groupId: 'p2-14',
    cefr: 'B1',
    subskill: 'spoken_reflex',
    prompt: 'Nghe câu hỏi và 3 phương án phản hồi, sau đó chọn đáp án tự nhiên nhất.',
    audioOnlyOptions: true,
    options: {
      a: 'The menu is posted online.',
      b: 'Better make it eight—two guests from Hanoi might join.',
      c: 'We ate there last Friday.',
    },
    correctAnswer: 'b',
    explanationVi:
      'Câu hỏi lựa chọn "six or eight" được quyết định rõ ở (B) kèm lý do thêm hai khách từ Hà Nội.',
  },
  {
    id: 'p2-15',
    part: 2,
    skill: 'listening',
    groupId: 'p2-15',
    cefr: 'B1',
    subskill: 'spoken_reflex',
    prompt: 'Nghe câu hỏi và 3 phương án phản hồi, sau đó chọn đáp án tự nhiên nhất.',
    audioOnlyOptions: true,
    options: {
      a: 'The presentation starts promptly at nine.',
      b: 'Ask Ken—he reorganized the supply closet yesterday.',
      c: 'Yes, I adapted the chart colors.',
    },
    correctAnswer: 'b',
    explanationVi:
      'Phản hồi gián tiếp dạng chỉ người biết câu trả lời ("Ask Ken...") rất phổ biến trong Part 2 trình độ B1. (C) là bẫy từ gần âm "adapters / adapted".',
  },

  // ==================== PART 3 QUESTIONS (6 × 3 = 18) ====================
  {
    id: 'p3-g01-q1',
    part: 3,
    skill: 'listening',
    groupId: 'p3-g01',
    cefr: 'B1',
    subskill: 'dialogue_gist',
    prompt: 'Why did Orion Logistics contact the speakers?',
    audioOnlyOptions: false,
    options: {
      a: 'To request extra user licenses',
      b: 'To reschedule a product demonstration',
      c: 'To cancel a signed contract',
      d: 'To report a billing error',
    },
    correctAnswer: 'b',
    explanationVi:
      'Người phụ nữ nói khách hàng đề nghị dời buổi demo phần mềm ("asked to push the demo to Wednesday at three").',
  },
  {
    id: 'p3-g01-q2',
    part: 3,
    skill: 'listening',
    groupId: 'p3-g01',
    cefr: 'B1',
    subskill: 'dialogue_detail',
    prompt: 'What is happening at Orion Logistics tomorrow morning?',
    audioOnlyOptions: false,
    options: {
      a: 'A firewall update by their IT team',
      b: 'An executive board election',
      c: 'A warehouse relocation',
      d: 'A new-hire training session',
    },
    correctAnswer: 'a',
    explanationVi:
      'Lý do đổi lịch được nêu trực tiếp: "their IT department is rolling out a firewall update tomorrow morning".',
  },
  {
    id: 'p3-g01-q3',
    part: 3,
    skill: 'listening',
    groupId: 'p3-g01',
    cefr: 'B2',
    subskill: 'dialogue_inference',
    prompt: 'What will the speakers include with tonight’s draft proposal?',
    audioOnlyOptions: false,
    options: {
      a: 'A revised pricing discount table',
      b: 'A recording of an earlier webinar',
      c: 'A short slide summary of open security questions',
      d: 'Contact details for a third-party auditor',
    },
    correctAnswer: 'c',
    explanationVi:
      'Cuối hội thoại, người phụ nữ đề xuất bổ sung "a two-slide summary of their open security questions".',
  },

  {
    id: 'p3-g02-q1',
    part: 3,
    skill: 'listening',
    groupId: 'p3-g02',
    cefr: 'B1',
    subskill: 'dialogue_gist',
    prompt: 'Why is the woman calling the hotel?',
    audioOnlyOptions: false,
    options: {
      a: 'To cancel a May banquet reservation',
      b: 'To arrange airport shuttle pickups',
      c: 'To adjust a seminar booking for more attendees',
      d: 'To request a vegetarian lunch menu',
    },
    correctAnswer: 'c',
    explanationVi:
      'Số khách xác nhận tăng từ 40 lên 60 người nên cô gọi để điều chỉnh phòng cho hội thảo ngày 12/5.',
  },
  {
    id: 'p3-g02-q2',
    part: 3,
    skill: 'listening',
    groupId: 'p3-g02',
    cefr: 'B2',
    subskill: 'dialogue_detail',
    prompt: 'Under what condition will the room upgrade be free of charge?',
    audioOnlyOptions: false,
    options: {
      a: 'The group pays the full balance today',
      b: 'The event keeps the same catering package',
      c: 'The seminar is shortened by one hour',
      d: 'At least seventy guests attend',
    },
    correctAnswer: 'b',
    explanationVi:
      'Nhân viên khách sạn nêu rõ: "at no extra room fee if you keep the same catering package".',
  },
  {
    id: 'p3-g02-q3',
    part: 3,
    skill: 'listening',
    groupId: 'p3-g02',
    cefr: 'B1',
    subskill: 'dialogue_detail',
    prompt: 'What does the man say he will do within ten minutes?',
    audioOnlyOptions: false,
    options: {
      a: 'Test the wireless audio system',
      b: 'Transfer her to the billing manager',
      c: 'Send an updated email confirmation',
      d: 'Reserve extra guest bedrooms',
    },
    correctAnswer: 'c',
    explanationVi:
      'Câu kết của người đàn ông: "I’ll email you the updated confirmation within ten minutes."',
  },

  {
    id: 'p3-g03-q1',
    part: 3,
    skill: 'listening',
    groupId: 'p3-g03',
    cefr: 'B1',
    subskill: 'dialogue_gist',
    prompt: 'What problem are the speakers discussing?',
    audioOnlyOptions: false,
    options: {
      a: 'A shipment of bicycle frames is delayed at customs',
      b: 'Several factory machines broke down overnight',
      c: 'A warehouse roof leak damaged finished bicycles',
      d: 'Two assembly technicians called in sick',
    },
    correctAnswer: 'a',
    explanationVi:
      'Người phụ nữ báo lô khung nhôm từ Busan chưa thông quan ("hasn’t cleared customs yet").',
  },
  {
    id: 'p3-g03-q2',
    part: 3,
    skill: 'listening',
    groupId: 'p3-g03',
    cefr: 'B1',
    subskill: 'dialogue_detail',
    prompt: 'What caused the shipment delay?',
    audioOnlyOptions: false,
    options: {
      a: 'Severe port weather in Busan',
      b: 'An unsigned inspection certificate',
      c: 'An incorrect delivery address',
      d: 'A shortage of shipping containers',
    },
    correctAnswer: 'b',
    explanationVi:
      'Nguyên nhân được nêu rõ: "One of the supplier’s inspection certificates was missing a signature."',
  },
  {
    id: 'p3-g03-q3',
    part: 3,
    skill: 'listening',
    groupId: 'p3-g03',
    cefr: 'B2',
    subskill: 'dialogue_inference',
    prompt: 'How does the man plan to keep the crew productive on Thursday morning?',
    audioOnlyOptions: false,
    options: {
      a: 'By scheduling an equipment safety class',
      b: 'By ordering backup frames from a local vendor',
      c: 'By having them assemble wheel sets first',
      d: 'By shifting their workday to Friday',
    },
    correctAnswer: 'c',
    explanationVi:
      'Người đàn ông sẽ báo quản đốc cho đội làm cụm bánh xe trước ("work on the wheel sets first on Thursday morning").',
  },

  {
    id: 'p3-g04-q1',
    part: 3,
    skill: 'listening',
    groupId: 'p3-g04',
    cefr: 'B1',
    subskill: 'dialogue_detail',
    prompt: 'Why was the UX workshop relocated?',
    audioOnlyOptions: false,
    options: {
      a: 'Room 204 was too small for the team',
      b: 'The projector in Room 204 is being repaired',
      c: 'Another department booked Room 204 first',
      d: 'The air conditioning stopped working',
    },
    correctAnswer: 'b',
    explanationVi:
      'Người phụ nữ giải thích phải rời phòng 204 vì "the ceiling projector is under repair".',
  },
  {
    id: 'p3-g04-q2',
    part: 3,
    skill: 'listening',
    groupId: 'p3-g04',
    cefr: 'B1',
    subskill: 'dialogue_detail',
    prompt: 'Where will the workshop take place?',
    audioOnlyOptions: false,
    options: {
      a: 'In the first-floor lobby lounge',
      b: 'In the fifth-floor Innovation Studio',
      c: 'In Room 204 after lunch',
      d: 'At an off-site design agency',
    },
    correctAnswer: 'b',
    explanationVi: 'Địa điểm mới là "the Innovation Studio on the fifth floor".',
  },
  {
    id: 'p3-g04-q3',
    part: 3,
    skill: 'listening',
    groupId: 'p3-g04',
    cefr: 'B2',
    subskill: 'dialogue_inference',
    prompt: 'What will the man probably do before leaving work today?',
    audioOnlyOptions: false,
    options: {
      a: 'Reserve a portable projector',
      b: 'Email invitations to outside clients',
      c: 'Print his user interview notes',
      d: 'Move chairs into the studio',
    },
    correctAnswer: 'c',
    explanationVi:
      'Câu cuối của người đàn ông: "I’ll print my interview highlights before I head home today."',
  },

  {
    id: 'p3-g05-q1',
    part: 3,
    skill: 'listening',
    groupId: 'p3-g05',
    cefr: 'B1',
    subskill: 'dialogue_gist',
    prompt: 'What is the woman complaining about?',
    audioOnlyOptions: false,
    options: {
      a: 'A brochure order arrived two days late',
      b: 'The wrong phone number was printed on brochures',
      c: 'The paper quality was thinner than ordered',
      d: 'Only half of the brochures were delivered',
    },
    correctAnswer: 'b',
    explanationVi:
      'Số điện thoại ở bìa sau bị in sai thành 555-0149 thay vì 555-0194 như bản duyệt.',
  },
  {
    id: 'p3-g05-q2',
    part: 3,
    skill: 'listening',
    groupId: 'p3-g05',
    cefr: 'B2',
    subskill: 'dialogue_detail',
    prompt: 'What does checking the Monday proof confirm?',
    audioOnlyOptions: false,
    options: {
      a: 'The clinic approved an outdated number',
      b: 'The mistake occurred during typesetting at the print shop',
      c: 'The cover colors were printed in reverse',
      d: 'The delivery driver dropped off another client’s boxes',
    },
    correctAnswer: 'b',
    explanationVi:
      'Bản duyệt hôm thứ Hai có số đúng, nên người đàn ông thừa nhận "that was our typesetting error".',
  },
  {
    id: 'p3-g05-q3',
    part: 3,
    skill: 'listening',
    groupId: 'p3-g05',
    cefr: 'B1',
    subskill: 'dialogue_detail',
    prompt: 'How will the man resolve the issue?',
    audioOnlyOptions: false,
    options: {
      a: 'By issuing a partial refund only',
      b: 'By placing correction stickers over the cover',
      c: 'By reprinting and delivering the batch by 9:00 A.M. tomorrow',
      d: 'By shipping digital PDF files instead',
    },
    correctAnswer: 'c',
    explanationVi:
      'Nhà in sẽ in lại miễn phí tối nay và giao trước 9 giờ sáng mai ("reprint the full batch tonight... drop them off by nine tomorrow morning").',
  },

  {
    id: 'p3-g06-q1',
    part: 3,
    skill: 'listening',
    groupId: 'p3-g06',
    cefr: 'B1',
    subskill: 'dialogue_gist',
    prompt: 'Why can’t the company use the main auditorium on Wednesday?',
    audioOnlyOptions: false,
    options: {
      a: 'It is being repainted',
      b: 'It is booked for a shareholder meeting',
      c: 'Its sound system is out of order',
      d: 'It is undergoing electrical rewiring',
    },
    correctAnswer: 'a',
    explanationVi:
      'Người đàn ông nói ngay câu đầu: "the main auditorium is closed for repainting".',
  },
  {
    id: 'p3-g06-q2',
    part: 3,
    skill: 'listening',
    groupId: 'p3-g06',
    cefr: 'B1',
    subskill: 'dialogue_detail',
    prompt: 'How do the speakers decide to organize the new hires?',
    audioOnlyOptions: false,
    options: {
      a: 'Move orientation to next week',
      b: 'Host an all-remote webinar',
      c: 'Divide them into a morning group and an afternoon group',
      d: 'Assign each hire directly to a branch office',
    },
    correctAnswer: 'c',
    explanationVi:
      'Họ chia 24 nhân viên thành 2 nhóm nhỏ 12 người (9:00 sáng và 1:30 chiều) ở phòng Training Lab.',
  },
  {
    id: 'p3-g06-q3',
    part: 3,
    skill: 'listening',
    groupId: 'p3-g06',
    cefr: 'B2',
    subskill: 'dialogue_inference',
    prompt: 'Why should mentors receive the checklist by Tuesday noon?',
    audioOnlyOptions: false,
    options: {
      a: 'To book lunch tables for their teams',
      b: 'To ensure new hires get laptop access on Wednesday',
      c: 'To grade pre-employment skill tests',
      d: 'To collect signed payroll forms early',
    },
    correctAnswer: 'b',
    explanationVi:
      'Mục đích gửi checklist trước trưa thứ Ba là "so every new hire gets laptop access before the afternoon wrap-up".',
  },

  // ==================== PART 4 QUESTIONS (6 × 3 = 18) ====================
  {
    id: 'p4-g01-q1',
    part: 4,
    skill: 'listening',
    groupId: 'p4-g01',
    cefr: 'B1',
    subskill: 'talk_gist',
    prompt: 'What is the main purpose of the announcement?',
    audioOnlyOptions: false,
    options: {
      a: 'To announce a flight cancellation to Osaka',
      b: 'To inform passengers of a boarding gate change',
      c: 'To request volunteers for a later flight',
      d: 'To explain new carry-on luggage fees',
    },
    correctAnswer: 'b',
    explanationVi: 'Thông báo báo đổi cửa lên máy bay chuyến 418 đi Osaka từ Cổng 12 sang Cổng 19.',
  },
  {
    id: 'p4-g01-q2',
    part: 4,
    skill: 'listening',
    groupId: 'p4-g01',
    cefr: 'B2',
    subskill: 'talk_detail',
    prompt: 'What is stated about the flight’s departure time?',
    audioOnlyOptions: false,
    options: {
      a: 'It has been delayed by twenty-five minutes',
      b: 'It has been moved earlier to ten-fifteen',
      c: 'It remains unchanged at eleven-fifteen',
      d: 'It will be confirmed after maintenance ends',
    },
    correctAnswer: 'c',
    explanationVi:
      'Người thông báo nói rõ: "Our scheduled departure time of eleven-fifteen remains unchanged." (25 phút là mốc làm thủ tục ưu tiên, không phải thời gian trễ).',
  },
  {
    id: 'p4-g01-q3',
    part: 4,
    skill: 'listening',
    groupId: 'p4-g01',
    cefr: 'B2',
    subskill: 'talk_detail',
    prompt: 'Who is asked to check in at Gate 19 at least 25 minutes early?',
    audioOnlyOptions: false,
    options: {
      a: 'Passengers with connecting international flights',
      b: 'Passengers traveling with musical instruments',
      c: 'Passengers needing priority boarding or wheelchair help',
      d: 'Passengers who checked in online',
    },
    correctAnswer: 'c',
    explanationVi:
      'Yêu cầu áp dụng cho "Passengers requiring priority boarding or wheelchair assistance".',
  },

  {
    id: 'p4-g02-q1',
    part: 4,
    skill: 'listening',
    groupId: 'p4-g02',
    cefr: 'B1',
    subskill: 'talk_gist',
    prompt: 'Who left this voicemail message?',
    audioOnlyOptions: false,
    options: {
      a: 'A health insurance representative',
      b: 'A staff member at a dental clinic',
      c: 'A pharmacy delivery coordinator',
      d: 'An optical store receptionist',
    },
    correctAnswer: 'b',
    explanationVi: 'Người gọi tự giới thiệu: "this is Maya calling from Greenleaf Dental Clinic".',
  },
  {
    id: 'p4-g02-q2',
    part: 4,
    skill: 'listening',
    groupId: 'p4-g02',
    cefr: 'B2',
    subskill: 'talk_detail',
    prompt: 'Why is Mr. Patel asked to arrive ten minutes early?',
    audioOnlyOptions: false,
    options: {
      a: 'To complete an X-ray before the cleaning',
      b: 'To scan his insurance card in an upgraded check-in system',
      c: 'To meet a new dentist replacing Dr. Lin',
      d: 'To verify parking garage validation',
    },
    correctAnswer: 'b',
    explanationVi:
      'Phòng khám mới nâng cấp hệ thống check-in nên nhờ ông đến sớm 10 phút mang thẻ bảo hiểm để quét tại lễ tân.',
  },
  {
    id: 'p4-g02-q3',
    part: 4,
    skill: 'listening',
    groupId: 'p4-g02',
    cefr: 'B2',
    subskill: 'talk_detail',
    prompt: 'What must Mr. Patel do to avoid a late-change fee?',
    audioOnlyOptions: false,
    options: {
      a: 'Call the front desk before 5:00 P.M. tomorrow',
      b: 'Submit a form on the clinic portal tonight',
      c: 'Pay a small deposit in advance',
      d: 'Confirm his attendance by text message',
    },
    correctAnswer: 'a',
    explanationVi:
      'Câu gần cuối nêu rõ điều kiện tránh phí: "give our desk a call at 555-0182 before five o’clock tomorrow".',
  },

  {
    id: 'p4-g03-q1',
    part: 4,
    skill: 'listening',
    groupId: 'p4-g03',
    cefr: 'B1',
    subskill: 'talk_gist',
    prompt: 'Where is this talk taking place?',
    audioOnlyOptions: false,
    options: {
      a: 'At a culinary school kitchen',
      b: 'At a coffee roastery facility',
      c: 'At a botanical greenhouse',
      d: 'At a specialty bakery expo',
    },
    correctAnswer: 'b',
    explanationVi:
      'Người dẫn đoàn mở lời: "Welcome everyone to the Highland Coffee Roastery tour."',
  },
  {
    id: 'p4-g03-q2',
    part: 4,
    skill: 'listening',
    groupId: 'p4-g03',
    cefr: 'B2',
    subskill: 'talk_detail',
    prompt: 'What will visitors do at the end of the tour?',
    audioOnlyOptions: false,
    options: {
      a: 'Pack their own bag of green coffee beans',
      b: 'Taste three seasonal single-origin coffee blends',
      c: 'Watch a documentary about coffee farming',
      d: 'Receive a discount coupon for the cafe',
    },
    correctAnswer: 'b',
    explanationVi:
      'Điểm dừng cuối cùng là phòng thử nếm: "sample three seasonal single-origin blends".',
  },
  {
    id: 'p4-g03-q3',
    part: 4,
    skill: 'listening',
    groupId: 'p4-g03',
    cefr: 'C1',
    subskill: 'talk_detail',
    prompt: 'Which activity is prohibited during the tour?',
    audioOnlyOptions: false,
    options: {
      a: 'Taking flash photos in the tasting room',
      b: 'Wearing a visitor lanyard in storage areas',
      c: 'Recording video inside the production zone',
      d: 'Asking questions during the live roast',
    },
    correctAnswer: 'c',
    explanationVi:
      'Cần phân biệt bẫy đảo nghĩa: chụp flash trong phòng thử nếm ĐƯỢC PHÉP, còn quay video trong khu sản xuất bị yêu cầu tránh ("refrain from recording video in the production zone").',
  },

  {
    id: 'p4-g04-q1',
    part: 4,
    skill: 'listening',
    groupId: 'p4-g04',
    cefr: 'B1',
    subskill: 'talk_gist',
    prompt: 'What policy change is being announced?',
    audioOnlyOptions: false,
    options: {
      a: 'Adding an extra week of paid vacation',
      b: 'Expanding remote work options up to three days a week',
      c: 'Closing the headquarters on Fridays',
      d: 'Relocating two departments to a new building',
    },
    correctAnswer: 'b',
    explanationVi:
      'Ban lãnh đạo mở rộng chương trình làm việc kết hợp từ 1/7, cho phép làm từ xa tối đa 3 ngày/tuần.',
  },
  {
    id: 'p4-g04-q2',
    part: 4,
    skill: 'listening',
    groupId: 'p4-g04',
    cefr: 'B2',
    subskill: 'talk_detail',
    prompt: 'Which days must teams continue working together at the office?',
    audioOnlyOptions: false,
    options: {
      a: 'Monday and Wednesday',
      b: 'Tuesday and Thursday',
      c: 'Wednesday and Friday',
      d: 'Monday and Friday',
    },
    correctAnswer: 'b',
    explanationVi:
      'Điều kiện đi kèm nêu rõ: "maintain Tuesday and Thursday as shared in-office collaboration days".',
  },
  {
    id: 'p4-g04-q3',
    part: 4,
    skill: 'listening',
    groupId: 'p4-g04',
    cefr: 'B2',
    subskill: 'talk_detail',
    prompt: 'Why will managers send out a scheduling form on Friday?',
    audioOnlyOptions: false,
    options: {
      a: 'To plan desk capacity and meeting room availability',
      b: 'To calculate commuter parking reimbursements',
      c: 'To assign home-office equipment budgets',
      d: 'To schedule annual performance reviews',
    },
    correctAnswer: 'a',
    explanationVi:
      'Biểu mẫu đăng ký lịch nhằm mục đích "balance desk capacity and quiet meeting rooms ahead of the transition".',
  },

  {
    id: 'p4-g05-q1',
    part: 4,
    skill: 'listening',
    groupId: 'p4-g05',
    cefr: 'B1',
    subskill: 'talk_gist',
    prompt: 'What is SunRail launching next month?',
    audioOnlyOptions: false,
    options: {
      a: 'High-speed express trains to the airport',
      b: 'Contactless mobile ticketing across all stations',
      c: 'Free weekend shuttle buses for students',
      d: 'An overnight freight delivery service',
    },
    correctAnswer: 'b',
    explanationVi:
      'SunRail công bố triển khai vé di động không chạm trên toàn bộ 32 nhà ga từ tháng sau.',
  },
  {
    id: 'p4-g05-q2',
    part: 4,
    skill: 'listening',
    groupId: 'p4-g05',
    cefr: 'C1',
    subskill: 'talk_detail',
    prompt: 'What did SunRail executives decide regarding peak-hour fares?',
    audioOnlyOptions: false,
    options: {
      a: 'They will rise by twenty percent next month',
      b: 'They will remain unchanged through the end of the year',
      c: 'They will only increase for paper ticket buyers',
      d: 'They will be discounted for mobile app subscribers',
    },
    correctAnswer: 'b',
    explanationVi:
      'Cần nghe kỹ cấu trúc tương phản "Although the company initially considered raising... executives confirmed that ticket prices will remain frozen through the end of the year".',
  },
  {
    id: 'p4-g05-q3',
    part: 4,
    skill: 'listening',
    groupId: 'p4-g05',
    cefr: 'B2',
    subskill: 'talk_detail',
    prompt: 'What benefit do analysts expect from the upgrade?',
    audioOnlyOptions: false,
    options: {
      a: 'Lower train electricity consumption',
      b: 'A nearly twenty percent drop in morning platform queues',
      c: 'Fewer track maintenance closures',
      d: 'Higher retail sales inside stations',
    },
    correctAnswer: 'b',
    explanationVi:
      'Các nhà phân tích dự báo việc qua cổng nhanh hơn giúp rút ngắn gần 20% hàng chờ buổi sáng ("shorten morning platform queues by nearly twenty percent").',
  },

  {
    id: 'p4-g06-q1',
    part: 4,
    skill: 'listening',
    groupId: 'p4-g06',
    cefr: 'B1',
    subskill: 'talk_gist',
    prompt: 'What topic will Elena Morales demonstrate first?',
    audioOnlyOptions: false,
    options: {
      a: 'Designing custom company logos',
      b: 'Linking recurring invoice templates with payment reminders',
      c: 'Filing international corporate taxes',
      d: 'Exporting payroll spreadsheets to banks',
    },
    correctAnswer: 'b',
    explanationVi:
      'Trong 20 phút đầu, diễn giả hướng dẫn "how to link recurring billing templates with automated payment reminders".',
  },
  {
    id: 'p4-g06-q2',
    part: 4,
    skill: 'listening',
    groupId: 'p4-g06',
    cefr: 'B2',
    subskill: 'talk_detail',
    prompt: 'How should attendees ask questions during the webinar?',
    audioOnlyOptions: false,
    options: {
      a: 'By unmuting their microphones during the demo',
      b: 'By typing into the Q-and-A panel',
      c: 'By emailing Elena Morales before the session ends',
      d: 'By calling the support hotline',
    },
    correctAnswer: 'b',
    explanationVi:
      'Micro tắt mặc định cho 300 người dự, nên người nghe được hướng dẫn "type your questions into the Q-and-A panel".',
  },
  {
    id: 'p4-g06-q3',
    part: 4,
    skill: 'listening',
    groupId: 'p4-g06',
    cefr: 'C1',
    subskill: 'talk_detail',
    prompt: 'What will registered participants receive after the session?',
    audioOnlyOptions: false,
    options: {
      a: 'A free one-year LedgerFlow subscription',
      b: 'A printed training manual by mail',
      c: 'A recording and the presentation slide deck',
      d: 'A private consultation slot with engineering',
    },
    correctAnswer: 'c',
    explanationVi:
      'Câu kết xác nhận: "A recording and slide deck will be sent to everyone who registered."',
  },
];
