import type { DeepQuestionRecord, DeepStimulusGroupRecord } from '../deep-assessment.types';

export const DEEP_READING_GROUPS: readonly DeepStimulusGroupRecord[] = [
  // ==================== PART 5: SINGLETON STIMULI (24) ====================
  ...Array.from({ length: 24 }, (_, idx): DeepStimulusGroupRecord => {
    const num = String(idx + 1).padStart(2, '0');
    return {
      groupId: `p5-${num}`,
      part: 5,
      skill: 'reading',
      title: `Part 5 · Hoàn thành câu ${num}`,
    };
  }),

  // ==================== PART 6: TEXT COMPLETION (4 × 4 = 16) ====================
  {
    groupId: 'p6-g01',
    part: 6,
    skill: 'reading',
    title: 'Part 6 · Điền đoạn văn 01 · Thông báo bảo trì bãi xe',
    passages: [
      {
        label: 'Thông báo nội bộ',
        heading: 'NOTICE: Underground Parking Garage Maintenance',
        body:
          'To All Building Tenants,\n\n' +
          'Please be advised that Level B2 of the underground garage will be closed for surface sealing from Friday, May 16, at 8:00 P.M. until Sunday, May 18, at 6:00 P.M. All vehicles parked on Level B2 must be {{1}} before the closure begins.\n\n' +
          'During this maintenance window, permit holders may park on Level B1 at no {{2}} charge. Security staff will be stationed at the entrance ramp to direct traffic and assist drivers.\n\n' +
          '{{3}} We appreciate your cooperation in keeping our facility safe and well maintained. {{4}} you have any questions about temporary access passes, please contact Property Management at extension 410.',
      },
    ],
    translationVi:
      'Kính gửi toàn thể khách thuê tòa nhà,\n\nXin thông báo tầng hầm B2 sẽ đóng cửa để phủ chống thấm bề mặt từ 20:00 thứ Sáu 16/5 đến 18:00 Chủ nhật 18/5. Tất cả phương tiện đỗ tại tầng B2 phải được di dời trước khi đóng cửa.\n\nTrong thời gian bảo trì, người có thẻ tháng được đỗ tại tầng B1 mà không mất thêm phí. Nhân viên bảo vệ sẽ túc trực tại dốc vào để điều tiết giao thông.\n\nNếu không gian tại B1 đầy, có thêm chỗ đỗ dự phòng ở bãi mở phía đông. Chúng tôi trân trọng sự hợp tác của quý vị. Nếu bạn có câu hỏi về thẻ ra vào tạm thời, vui lòng liên hệ Ban Quản lý Tòa nhà theo máy lẻ 410.',
  },
  {
    groupId: 'p6-g02',
    part: 6,
    skill: 'reading',
    title: 'Part 6 · Điền đoạn văn 02 · Thư phản hồi khách hàng',
    passages: [
      {
        label: 'Email chăm sóc khách hàng',
        heading: 'Subject: Update on Your Order #NF-8842',
        body:
          'Dear Ms. Delgado,\n\n' +
          'Thank you for ordering the NordicFold ergonomic standing desk from our online store. Because demand for the walnut-finish model has been {{1}} high this month, our fulfillment center needs two extra business days to complete quality checks.\n\n' +
          'Your package is now scheduled to leave our depot on Wednesday morning and arrive by Friday afternoon. {{2}} You will receive an automated text message with live tracking details as soon as the carrier scans your shipment.\n\n' +
          'As an apology for the slight delay, we have {{3}} a 15% discount code to your account for any future accessory order. Please feel free to reply directly to this email if you would {{4}} to change the delivery address before dispatch.',
      },
    ],
    translationVi:
      'Kính gửi cô Delgado,\n\nCảm ơn cô đã đặt mua bàn đứng công thái học NordicFold tại cửa hàng trực tuyến của chúng tôi. Vì nhu cầu cho mẫu vân gỗ óc chó cao bất thường trong tháng này, trung tâm xử lý đơn cần thêm hai ngày làm việc để hoàn tất kiểm định chất lượng.\n\nKiện hàng của cô hiện dự kiến rời kho sáng thứ Tư và giao tới chiều thứ Sáu. Chúng tôi chân thành xin lỗi vì bất kỳ sự bất tiện nào gây ra cho kế hoạch sắp xếp phòng làm việc của cô. Cô sẽ nhận được tin nhắn tự động kèm mã theo dõi trực tiếp ngay khi đơn vị vận chuyển quét kiện hàng.\n\nĐể xin lỗi về sự chậm trễ nhẹ này, chúng tôi đã cộng mã giảm 15% vào tài khoản của cô cho đơn phụ kiện sau. Vui lòng phản hồi trực tiếp email này nếu cô muốn thay đổi địa chỉ giao trước khi xuất kho.',
  },
  {
    groupId: 'p6-g03',
    part: 6,
    skill: 'reading',
    title: 'Part 6 · Điền đoạn văn 03 · Tuyển dụng điều phối viên sự kiện',
    passages: [
      {
        label: 'Thông báo tuyển dụng',
        heading: 'Now Hiring: Junior Event Coordinator (Hybrid)',
        body:
          'Veridian Media is seeking an organized and {{1}} Junior Event Coordinator to support our growing calendar of executive forums and client roundtables.\n\n' +
          'Working closely with the Marketing Director, the successful candidate will negotiate venue contracts, manage guest registration lists, and coordinate audio-visual suppliers. Candidates should possess at least two years of relevant experience {{2}} strong proficiency in spreadsheet software.\n\n' +
          '{{3}} Travel to regional cities is required roughly once per quarter, with all transportation and lodging expenses fully reimbursed. To apply, submit your résumé and a brief cover letter {{4}} the careers portal by October 25.',
      },
    ],
    translationVi:
      'Veridian Media đang tìm kiếm Điều phối viên Sự kiện Trẻ có tổ chức và giàu sáng kiến để hỗ trợ lịch diễn đàn điều hành và tọa đàm khách hàng ngày càng mở rộng.\n\nLàm việc chặt chẽ với Giám đốc Tiếp thị, ứng viên trúng tuyển sẽ đàm phán hợp đồng địa điểm, quản lý danh sách đăng ký khách và điều phối nhà cung cấp âm thanh – hình ảnh. Ứng viên cần có ít nhất hai năm kinh nghiệm liên quan cũng như thành thạo phần mềm bảng tính.\n\nKhả năng giữ bình tĩnh trước những thay đổi lịch đột xuất là yếu tố thiết yếu cho vị trí này. Việc đi công tác tới các thành phố trong khu vực diễn ra khoảng mỗi quý một lần và được hoàn toàn bộ chi phí di chuyển, lưu trú. Để ứng tuyển, hãy nộp CV và thư ứng tuyển ngắn qua cổng tuyển dụng trước ngày 25/10.',
  },
  {
    groupId: 'p6-g04',
    part: 6,
    skill: 'reading',
    title: 'Part 6 · Điền đoạn văn 04 · Đề xuất cải tiến quy trình báo cáo',
    passages: [
      {
        label: 'Bản ghi nhớ nội bộ',
        heading: 'MEMO: Streamlining Monthly Project Dashboards',
        body:
          'From: Operations Lead\nTo: Project Managers\n\n' +
          'Over the past quarter, several client teams noted that compiling separate slide decks for every weekly check-in consumes {{1}} hours of engineering time. Starting next Monday, we will pilot a single shared dashboard template across all active accounts.\n\n' +
          'Each project manager should update milestone statuses and risk flags every Thursday by 4:00 P.M. {{2}}, stakeholders will always view the most current delivery metrics without waiting for email attachments.\n\n' +
          '{{3}} Training clinics lasting twenty minutes will run on Tuesday and Wednesday mornings. Please register for one session so you feel {{4}} using the new filters before the full rollout.',
      },
    ],
    translationVi:
      'Từ: Trưởng bộ phận Vận hành — Gửi: Quản lý dự án\n\nTrong quý vừa qua, nhiều nhóm khách hàng nhận xét rằng việc lập riêng các bộ slide cho từng buổi họp tuần tiêu tốn quá nhiều giờ làm việc của đội kỹ sư. Từ thứ Hai tới, chúng ta sẽ thí điểm một mẫu bảng điều khiển dùng chung cho toàn bộ tài khoản đang triển khai.\n\nMỗi quản lý dự án cần cập nhật trạng thái cột mốc và cảnh báo rủi ro vào 16:00 mỗi thứ Năm. Nhờ vậy, các bên liên quan luôn xem được chỉ số mới nhất mà không cần chờ tệp đính kèm email.\n\nNhững nhóm cần chỉ số riêng có thể đề nghị bổ sung một thẻ tóm tắt tùy chỉnh ở trang đầu. Các buổi hướng dẫn 20 phút sẽ diễn ra sáng thứ Ba và thứ Tư. Vui lòng đăng ký một buổi để sử dụng thành thạo bộ lọc mới trước khi áp dụng diện rộng.',
  },

  // ==================== PART 7 SINGLE PASSAGES (4 × 3 = 12) ====================
  {
    groupId: 'p7-s01',
    part: 7,
    skill: 'reading',
    title: 'Part 7 · Bài đọc đơn 01 · Thông báo thẻ ăn trưa văn phòng',
    passages: [
      {
        label: 'Thông báo nhân sự',
        heading: 'Updated Office Cafeteria Hours & Meal Card Policy',
        body:
          'Effective June 2, the fourth-floor cafeteria at Oakridge Plaza will extend breakfast service by thirty minutes, opening at 7:30 A.M. instead of 8:00 A.M. Hot lunch will continue to be served from 11:45 A.M. to 2:15 P.M., Monday through Friday.\n\n' +
          'In addition, paper meal vouchers will be phased out at the end of June. Employees who still hold unused paper vouchers may exchange them for digital credit on their staff ID badges at the Human Resources desk between June 9 and June 27. Please note that unredeemed vouchers will no longer be accepted after June 30.\n\n' +
          'Staff with dietary restrictions can now pre-order gluten-free or plant-based lunches through the intranet menu before 10:00 A.M. each day.',
      },
    ],
    translationVi:
      'Từ ngày 2/6, căng-tin tầng 4 tại Oakridge Plaza sẽ mở phục vụ bữa sáng sớm hơn 30 phút, từ 7:30 thay vì 8:00. Bữa trưa nóng vẫn phục vụ từ 11:45 đến 14:15 từ thứ Hai đến thứ Sáu.\n\nNgoài ra, phiếu ăn giấy sẽ ngừng sử dụng vào cuối tháng 6. Nhân viên còn phiếu giấy chưa dùng có thể đổi sang số dư điện tử trên thẻ nhân viên tại bàn Nhân sự từ 9/6 đến 27/6. Phiếu chưa đổi sẽ không còn giá trị sau ngày 30/6.\n\nNhân viên có chế độ ăn kiêng nay có thể đặt trước suất ăn không gluten hoặc thuần thực vật trên thực đơn nội bộ trước 10:00 sáng mỗi ngày.',
  },
  {
    groupId: 'p7-s02',
    part: 7,
    skill: 'reading',
    title: 'Part 7 · Bài đọc đơn 02 · Tờ rơi hội thảo thư viện thành phố',
    passages: [
      {
        label: 'Tờ rơi sự kiện',
        heading: 'Central Public Library · Free Digital Skills Series',
        body:
          'Looking to sharpen your workplace computer skills? Join Central Public Library’s Saturday morning workshops held in Computer Lab B throughout July.\n\n' +
          '• July 5 (10:00 A.M. – 11:30 A.M.): Spreadsheet Formulas for Small Businesses\n' +
          '• July 12 (10:00 A.M. – 11:30 A.M.): Designing Clear Presentation Slides\n' +
          '• July 19 (10:00 A.M. – 11:30 A.M.): Safe Cloud Storage & Password Habits\n\n' +
          'All sessions are free of charge for city library cardholders, and desktop computers are provided on site. Seating is limited to 18 participants per session, so advance registration online or at the reference desk is required. Walk-in guests will only be seated if registered attendees fail to arrive within ten minutes of the start time.',
      },
    ],
    translationVi:
      'Bạn muốn nâng cao kỹ năng máy tính công sở? Hãy tham gia chuỗi hội thảo sáng thứ Bảy của Thư viện Công cộng Trung tâm tại Phòng máy B suốt tháng 7.\n• 5/7: Công thức bảng tính cho doanh nghiệp nhỏ\n• 12/7: Thiết kế slide thuyết trình rõ ràng\n• 19/7: Lưu trữ đám mây an toàn & thói quen mật khẩu\n\nMọi buổi đều miễn phí cho người có thẻ thư viện thành phố và có sẵn máy tính để bàn. Chỗ ngồi giới hạn 18 người/buổi nên bắt buộc đăng ký trước trực tuyến hoặc tại quầy tra cứu. Khách đến trực tiếp chỉ được sắp chỗ nếu người đã đăng ký không đến trong vòng 10 phút sau giờ bắt đầu.',
  },
  {
    groupId: 'p7-s03',
    part: 7,
    skill: 'reading',
    title: 'Part 7 · Bài đọc đơn 03 · Thông báo nâng cấp gói Coworking',
    passages: [
      {
        label: 'Email thành viên',
        heading: 'Subject: New Quiet Pods & Extended Access at LoomSpace',
        body:
          'Hello LoomSpace Members,\n\n' +
          'Thanks to your spring suggestions, we have installed four soundproof call booths on the mezzanine level. Any member may reserve a booth for up to ninety minutes per day through the LoomSpace app at no extra fee.\n\n' +
          'We are also piloting 24-hour keycard access for Dedicated Desk and Private Office members starting August 1. Flex Pass holders will continue to enjoy weekday hours from 7:00 A.M. to 9:00 P.M. If you currently hold a Flex Pass and wish to upgrade before August 1, mention code SUMMER-DESK at reception to waive the one-time setup fee.',
      },
    ],
    translationVi:
      'Xin chào các thành viên LoomSpace,\n\nNhờ góp ý mùa xuân của bạn, chúng tôi đã lắp bốn buồng gọi điện cách âm ở tầng lửng. Mọi thành viên có thể đặt buồng tối đa 90 phút/ngày qua ứng dụng LoomSpace miễn phí.\n\nChúng tôi cũng thí điểm quyền ra vào bằng thẻ từ 24 giờ cho thành viên gói Dedicated Desk và Private Office từ ngày 1/8. Người dùng gói Flex Pass vẫn sử dụng khung giờ ngày thường từ 7:00 đến 21:00. Nếu đang dùng Flex Pass và muốn nâng cấp trước 1/8, hãy đọc mã SUMMER-DESK tại lễ tân để miễn phí thiết lập một lần.',
  },
  {
    groupId: 'p7-s04',
    part: 7,
    skill: 'reading',
    title: 'Part 7 · Bài đọc đơn 04 · Thông báo hoàn trả sản phẩm điện tử',
    passages: [
      {
        label: 'Chính sách đổi trả',
        heading: 'BrightAudio · 30-Day Return & Exchange Guide',
        body:
          'Customers who purchase headphones or speakers directly from brightaudio.example may return unopened items for a full refund within 30 calendar days of delivery. Opened electronics in like-new condition with all original cables and manuals are eligible for an exchange or store credit within 30 days, or a refund minus a 10% restocking fee.\n\n' +
          'Defective units covered under our two-year hardware warranty are replaced free of charge, including prepaid return shipping labels. Note that clearance accessories marked "Final Sale" cannot be returned unless damaged on arrival. To begin a return, enter your order number on our Returns Portal before mailing the package.',
      },
    ],
    translationVi:
      'Khách hàng mua tai nghe hoặc loa trực tiếp từ brightaudio.example có thể trả sản phẩm chưa mở hộp để hoàn tiền 100% trong vòng 30 ngày lịch kể từ ngày giao. Thiết bị đã mở còn như mới đủ cáp và sách hướng dẫn được đổi sản phẩm hoặc nhận tín dụng mua hàng trong 30 ngày, hoặc hoàn tiền trừ 10% phí nhập kho.\n\nSản phẩm lỗi thuộc bảo hành phần cứng hai năm được thay mới miễn phí, bao gồm nhãn gửi trả trả trước. Lưu ý phụ kiện xả kho ghi "Final Sale" không được trả lại trừ khi hư hại khi nhận. Để bắt đầu trả hàng, hãy nhập mã đơn trên Cổng Đổi Trả trước khi gửi kiện.',
  },

  // ==================== PART 7 DOUBLE PASSAGES (4 × 5 = 20) ====================
  {
    groupId: 'p7-d01',
    part: 7,
    skill: 'reading',
    title: 'Part 7 · Bài đọc kép 01 · Lịch hội nghị & Email thay đổi diễn giả',
    passages: [
      {
        label: 'Văn bản 1 · Lịch trình hội nghị',
        heading: 'AsiaFin Tech Summit — Morning Schedule (October 14)',
        body:
          '08:30 – 09:00 | Registration & Coffee | Grand Foyer\n' +
          '09:00 – 09:45 | Opening Keynote: Real-Time Cross-Border Payments (Dr. Linh Pham) | Main Hall A\n' +
          '10:00 – 10:50 | Track 1: Fraud Detection with Compact Models (Rajesh Nair) | Room B2\n' +
          '10:00 – 10:50 | Track 2: Designing Accessible Mobile Wallets (Sofia Lindqvist) | Room C4\n' +
          '11:00 – 11:45 | Panel: Open Banking Regulation in Southeast Asia | Main Hall A\n' +
          '11:45 – 13:00 | Networking Lunch (Vegetarian & Halal stations available) | Terrace Garden',
      },
      {
        label: 'Văn bản 2 · Email ban tổ chức',
        heading: 'Subject: Urgent Schedule Update — AsiaFin Tech Summit',
        body:
          'Dear Registered Attendee,\n\n' +
          'We are writing to share two updates ahead of tomorrow’s summit. First, due to an unexpected travel disruption in Stockholm, Sofia Lindqvist will present her session remotely via live video stream; however, the start time and room assignment remain unchanged, and an on-site moderator will collect audience questions.\n\n' +
          'Second, because more than 120 delegates pre-selected Rajesh Nair’s session—exceeding Room B2’s 85-seat limit—his talk has been moved to Main Hall A. All attendees who signed up for Track 1 will keep their reserved seats automatically. Finally, please note that afternoon rain is forecast, so the Networking Lunch will take place in the Pavilion Ballroom on Level 2 instead of the Terrace Garden.\n\n' +
          'Warm regards,\nSummit Operations Team',
      },
    ],
    translationVi:
      'Văn bản 1: Lịch buổi sáng Hội nghị AsiaFin Tech (14/10) gồm Đăng ký (8:30), Bài phát biểu khai mạc của TS. Linh Phạm (9:00, Main Hall A), Nhánh 1 của Rajesh Nair (10:00, Phòng B2), Nhánh 2 của Sofia Lindqvist (10:00, Phòng C4), Tọa đàm Ngân hàng mở (11:00, Main Hall A) và Tiệc trưa giao lưu (11:45, Terrace Garden).\n\nVăn bản 2: Ban tổ chức cập nhật: (1) Do trục trặc đi lại tại Stockholm, Sofia Lindqvist sẽ thuyết trình trực tuyến nhưng giờ và phòng C4 giữ nguyên, có điều phối viên tại chỗ nhận câu hỏi; (2) Vì hơn 120 người đăng ký phiên của Rajesh Nair vượt sức chứa 85 ghế của Phòng B2, phiên này chuyển sang Main Hall A; (3) Do dự báo mưa buổi chiều, tiệc trưa giao lưu chuyển sang sảnh Pavilion Ballroom tầng 2 thay vì Terrace Garden.',
  },
  {
    groupId: 'p7-d02',
    part: 7,
    skill: 'reading',
    title: 'Part 7 · Bài đọc kép 02 · Hóa đơn thuê thiết bị & Email khiếu nại',
    passages: [
      {
        label: 'Văn bản 1 · Hóa đơn',
        heading: 'Apex AV Rentals — Invoice #AV-5091 (Issued April 8)',
        body:
          'Client: Riverbend Design Studio (Attn: Min-Jae Park)\n' +
          'Event Date: April 6 | Venue: Civic Arts Loft\n\n' +
          '1. 4K Laser Projector (1 unit × 1 day): $220.00\n' +
          '2. Wireless Lapel Microphone Set (2 units × 1 day): $90.00\n' +
          '3. Portable PA Speaker Pair (1 set × 1 day): $140.00\n' +
          '4. On-Site Setup & Teardown Labor: $110.00\n' +
          '5. Same-Day Rush Delivery Surcharge: $65.00\n' +
          '-------------------------------------------\n' +
          'Total Due: $625.00 (Payment terms: Net 15 days)',
      },
      {
        label: 'Văn bản 2 · Email khách hàng',
        heading: 'Subject: Billing Question on Invoice #AV-5091',
        body:
          'Hi Billing Team,\n\n' +
          'Thank you for supporting our showcase at Civic Arts Loft last Sunday—the projector and speakers performed flawlessly. Before I forward Invoice #AV-5091 to our finance department, could you please check two line items?\n\n' +
          'First, we submitted our confirmed booking on March 24, nearly two weeks ahead of the event, so the rush delivery surcharge appears to have been added by mistake. Second, while we originally requested two lapel microphones, your technician informed us on site that one receiver had a faulty battery clip and left us with only a single working unit (which was fine for our single keynote speaker, so we didn’t ask for a replacement).\n\n' +
          'Could you issue a revised invoice removing the rush fee and charging for only one microphone unit? Once received, we will settle the balance well before the April 23 due date.\n\n' +
          'Best,\nMin-Jae Park',
      },
    ],
    translationVi:
      'Văn bản 1: Hóa đơn #AV-5091 ngày 8/4 của Apex AV Rentals cho Riverbend Design Studio (sự kiện 6/4): Máy chiếu 4K ($220), 2 bộ micro cài áo ($90 -> $45/bộ), 1 cặp loa PA ($140), Công lắp đặt/tháo dỡ ($110), Phụ phí giao gấp trong ngày ($65). Tổng $625, hạn thanh toán 15 ngày.\n\nVăn bản 2: Min-Jae Park khen máy chiếu và loa hoạt động tốt nhưng yêu cầu rà soát 2 mục: (1) Đơn đã chốt từ 24/3 (gần 2 tuần trước sự kiện) nên phụ phí giao gấp $65 bị tính nhầm; (2) Một bộ thu micro cài áo bị hỏng kẹp pin nên chỉ dùng 1 bộ thực tế. Anh đề nghị xuất lại hóa đơn bỏ phí giao gấp và chỉ tính tiền 1 micro, sau đó công ty sẽ thanh toán trước hạn 23/4.',
  },
  {
    groupId: 'p7-d03',
    part: 7,
    skill: 'reading',
    title: 'Part 7 · Bài đọc kép 03 · Chính sách công tác & Email hỏi hoàn phí',
    passages: [
      {
        label: 'Văn bản 1 · Trích dẫn sổ tay nhân sự',
        heading: 'Kestrel BioLabs — Revised Travel Reimbursement Policy (Effective Jan 1)',
        body:
          '• Airfare: Economy class tickets must be booked at least 14 days before domestic travel through the corporate portal. Last-minute bookings (<14 days) require written VP approval.\n' +
          '• Lodging: Up to $190/night in standard cities and up to $250/night in Tier-1 cities (Tokyo, London, New York, Singapore).\n' +
          '• Meals: Daily allowance of $65/day (itemized receipts required for any single meal over $25; alcohol is non-reimbursable).\n' +
          '• Ground Transit: Public transit, airport rail, and standard ride-hailing trips are reimbursed with digital receipts. Rental cars require prior manager sign-off.\n' +
          '• Filing Deadline: Expense reports must be submitted within 10 business days of returning from travel.',
      },
      {
        label: 'Văn bản 2 · Email nhân viên gửi kế toán',
        heading: 'Subject: Clarifying Receipts for My Singapore Lab Visit',
        body:
          'Hello Finance Support,\n\n' +
          'I just returned yesterday (March 12) from a three-day partner visit in Singapore and am preparing my expense report. I want to confirm three items before clicking submit:\n\n' +
          '1. My hotel near the research park cost $235 per night, which I believe falls within the Tier-1 city limit.\n' +
          '2. On Tuesday evening I hosted two partner engineers for a working dinner totaling $78, including $14 for two glasses of wine. I have the full itemized restaurant receipt.\n' +
          '3. Because the client requested the visit only six days in advance, VP Andrea Gomez approved my economy flight by email—should I attach a PDF of her approval message?\n\n' +
          'Thanks for your guidance!\nDavid Cho, Field Engineer',
      },
    ],
    translationVi:
      'Văn bản 1: Chính sách hoàn phí công tác mới của Kestrel BioLabs: Vé máy bay phổ thông phải đặt trước ít nhất 14 ngày (dưới 14 ngày cần phê duyệt bằng văn bản của VP); Khách sạn tối đa $190/đêm (thành phố hạng 1 như Singapore tối đa $250/đêm); Ăn uống $65/ngày (hóa đơn chi tiết nếu bữa trên $25; KHÔNG hoàn tiền đồ uống có cồn); Di chuyển mặt đất có hóa đơn điện tử; Hạn nộp báo cáo trong 10 ngày làm việc sau khi về.\n\nVăn bản 2: Kỹ sư David Cho vừa về từ chuyến đi 3 ngày ở Singapore ngày 12/3 hỏi 3 điểm: khách sạn $235/đêm (hợp lệ mức Tier-1 $250), bữa tối làm việc $78 trong đó có $14 rượu vang (rượu không được hoàn), và vé bay đặt trước 6 ngày đã được VP Andrea Gomez duyệt qua email.',
  },
  {
    groupId: 'p7-d04',
    part: 7,
    skill: 'reading',
    title: 'Part 7 · Bài đọc kép 04 · Thông cáo ra mắt sản phẩm & Email đặt hàng đại lý',
    passages: [
      {
        label: 'Văn bản 1 · Thông cáo báo chí',
        heading: 'Solis Home Unveils AeroPure Mini Air Purifier',
        body:
          'SEATTLE (August 4) — Solis Home today announced the AeroPure Mini, a whisper-quiet desktop air purifier built for compact bedrooms and home offices up to 22 square meters. Weighing just 1.4 kilograms, the unit runs for up to 12 months on a single HEPA-13 cartridge and consumes 35% less power than its predecessor, the AeroPure S1.\n\n' +
          'Direct online pre-orders open August 18 at a suggested retail price of $129, with retail partner shipments beginning September 1. Authorized dealers ordering 50 or more units before August 25 receive an introductory 8% wholesale rebate plus two complimentary floor display stands.',
      },
      {
        label: 'Văn bản 2 · Email từ chuỗi bán lẻ',
        heading: 'Subject: Pre-Order & Display Inquiry — AeroPure Mini',
        body:
          'Dear Solis Home Wholesale Team,\n\n' +
          'We read your August 4 announcement with great interest. Our chain, UrbanNest Living, operates six home-goods boutiques across Oregon and carried your AeroPure S1 successfully last winter.\n\n' +
          'We would like to place an initial order of 60 AeroPure Mini units (40 in matte sand and 20 in charcoal) along with 100 spare HEPA-13 cartridges. If we finalize our purchase order by August 20, please confirm that the 8% wholesale rebate applies to the purifier units and whether we may purchase four additional floor display stands so every one of our boutiques has a dedicated demo unit for the September launch.\n\n' +
          'Sincerely,\nTessa Alvarez, Head Buyer, UrbanNest Living',
      },
    ],
    translationVi:
      'Văn bản 1: Ngày 4/8, Solis Home ra mắt máy lọc không khí để bàn AeroPure Mini cho phòng đến 22 m², nặng 1,4 kg, lõi HEPA-13 dùng đến 12 tháng, tiết kiệm 35% điện so với đời trước AeroPure S1. Đặt trước trực tuyến mở ngày 18/8 giá $129; giao hàng cho đại lý từ 1/9. Đại lý đặt từ 50 chiếc trở lên trước 25/8 được chiết khấu sỉ 8% và tặng 2 kệ trưng bày.\n\nVăn bản 2: Tessa Alvarez (UrbanNest Living, có 6 cửa hàng ở Oregon từng bán chạy AeroPure S1) muốn đặt 60 máy AeroPure Mini và 100 lõi lọc dự phòng, chốt đơn trước 20/8 để hưởng chiết khấu 8%, đồng thời hỏi mua thêm 4 kệ trưng bày để đủ mỗi cửa hàng (2 kệ tặng + 4 kệ mua = 6) đều có 1 kệ mẫu vào đợt mở bán tháng 9.',
  },
];

export const DEEP_READING_QUESTIONS: readonly DeepQuestionRecord[] = [
  // ==================== PART 5: 24 ITEMS (9 A1/A2, 6 B1, 6 B2, 3 C1) ====================
  // --- A1 / A2 (9 items) ---
  {
    id: 'p5-01',
    part: 5,
    skill: 'reading',
    groupId: 'p5-01',
    cefr: 'A1',
    subskill: 'grammar',
    prompt: 'Ms. Sato usually ______ to the office by train every morning.',
    audioOnlyOptions: false,
    options: { a: 'commute', b: 'commutes', c: 'commuting', d: 'commuted' },
    correctAnswer: 'b',
    explanationVi:
      'Chủ ngữ ngôi thứ ba số ít ("Ms. Sato") đi với trạng từ tần suất "usually" và "every morning" nên chia hiện tại đơn thêm -s -> "commutes".',
  },
  {
    id: 'p5-02',
    part: 5,
    skill: 'reading',
    groupId: 'p5-02',
    cefr: 'A1',
    subskill: 'grammar',
    prompt: 'The marketing team will present ______ new campaign ideas on Friday.',
    audioOnlyOptions: false,
    options: { a: 'they', b: 'them', c: 'their', d: 'theirs' },
    correctAnswer: 'c',
    explanationVi: 'Trước cụm danh từ "new campaign ideas" cần tính từ sở hữu -> "their".',
  },
  {
    id: 'p5-03',
    part: 5,
    skill: 'reading',
    groupId: 'p5-03',
    cefr: 'A1',
    subskill: 'grammar',
    prompt: 'All visitors must sign in ______ the reception desk before entering the lab.',
    audioOnlyOptions: false,
    options: { a: 'at', b: 'between', c: 'into', d: 'during' },
    correctAnswer: 'a',
    explanationVi:
      'Chỉ một điểm/quầy cụ thể trong tòa nhà dùng giới từ "at" ("at the reception desk").',
  },
  {
    id: 'p5-04',
    part: 5,
    skill: 'reading',
    groupId: 'p5-04',
    cefr: 'A2',
    subskill: 'vocabulary',
    prompt: 'Please keep your receipt in case you need to ______ the item later.',
    audioOnlyOptions: false,
    options: { a: 'return', b: 'arrive', c: 'attend', d: 'belong' },
    correctAnswer: 'a',
    explanationVi:
      'Giữ hóa đơn ("receipt") để có thể trả lại hàng ("return the item"). Các động từ khác không hợp ngữ nghĩa.',
  },
  {
    id: 'p5-05',
    part: 5,
    skill: 'reading',
    groupId: 'p5-05',
    cefr: 'A2',
    subskill: 'grammar',
    prompt:
      'Our branch office stayed open late ______ customers could pick up their orders after work.',
    audioOnlyOptions: false,
    options: { a: 'so that', b: 'because of', c: 'instead of', d: 'during' },
    correctAnswer: 'a',
    explanationVi:
      'Mệnh đề phía sau chỉ mục đích ("customers could pick up...") nên dùng liên từ "so that".',
  },
  {
    id: 'p5-06',
    part: 5,
    skill: 'reading',
    groupId: 'p5-06',
    cefr: 'A2',
    subskill: 'grammar',
    prompt: 'The revised seating chart is much ______ to read than the previous version.',
    audioOnlyOptions: false,
    options: { a: 'easy', b: 'easily', c: 'easier', d: 'easiest' },
    correctAnswer: 'c',
    explanationVi: 'Có "much ... than" biểu thị so sánh hơn với tính từ ngắn -> "easier".',
  },

  {
    id: 'p5-07',
    part: 5,
    skill: 'reading',
    groupId: 'p5-07',
    cefr: 'A2',
    subskill: 'grammar',
    prompt: 'The team finished the weekly report ______ yesterday afternoon.',
    audioOnlyOptions: false,
    options: { a: 'quick', b: 'quickly', c: 'quicker', d: 'quickness' },
    correctAnswer: 'b',
    explanationVi:
      'Cần trạng từ bổ nghĩa cho động từ hành động "finished" -> "quickly" (nhanh chóng).',
  },
  {
    id: 'p5-08',
    part: 5,
    skill: 'reading',
    groupId: 'p5-08',
    cefr: 'A2',
    subskill: 'grammar',
    prompt: 'Mr. Chen ______ three new clients during his trip to Da Nang last week.',
    audioOnlyOptions: false,
    options: { a: 'meet', b: 'meets', c: 'met', d: 'meeting' },
    correctAnswer: 'c',
    explanationVi:
      'Có mốc thời gian quá khứ xác định "last week" nên chia thì quá khứ đơn -> "met".',
  },
  {
    id: 'p5-09',
    part: 5,
    skill: 'reading',
    groupId: 'p5-09',
    cefr: 'A2',
    subskill: 'vocabulary',
    prompt: 'Please check the meeting ______ on the wall before entering Room 302.',
    audioOnlyOptions: false,
    options: { a: 'schedule', b: 'weather', c: 'recipe', d: 'luggage' },
    correctAnswer: 'a',
    explanationVi:
      'Trước khi vào phòng họp cần xem lịch phòng họp ("meeting schedule") gắn trên tường.',
  },

  // --- B1 (6 items) ---
  {
    id: 'p5-10',
    part: 5,
    skill: 'reading',
    groupId: 'p5-10',
    cefr: 'B1',
    subskill: 'grammar',
    prompt:
      'If the courier ______ before noon, please store the temperature-sensitive samples in Cooler B.',
    audioOnlyOptions: false,
    options: { a: 'arrives', b: 'arrived', c: 'will arrive', d: 'would arrive' },
    correctAnswer: 'a',
    explanationVi:
      'Câu điều kiện loại 1 diễn tả chỉ dẫn thực tế: mệnh đề "If" chia hiện tại đơn ("arrives"), không dùng "will".',
  },
  {
    id: 'p5-11',
    part: 5,
    skill: 'reading',
    groupId: 'p5-11',
    cefr: 'B1',
    subskill: 'grammar',
    prompt: 'The software team apologized for ______ the release notes later than promised.',
    audioOnlyOptions: false,
    options: { a: 'publish', b: 'published', c: 'publishing', d: 'publication' },
    correctAnswer: 'c',
    explanationVi:
      'Sau giới từ "for" cần danh động từ V-ing mang tân ngữ "the release notes" -> "publishing".',
  },
  {
    id: 'p5-12',
    part: 5,
    skill: 'reading',
    groupId: 'p5-12',
    cefr: 'B1',
    subskill: 'vocabulary',
    prompt:
      'Clear hallway signage has a direct impact ______ how quickly new visitors find meeting rooms.',
    audioOnlyOptions: false,
    options: { a: 'on', b: 'with', c: 'for', d: 'from' },
    correctAnswer: 'a',
    explanationVi:
      'Cụm cố định (collocation) chuẩn là "have an impact on + N/wh-clause" (có tác động lên điều gì).',
  },
  {
    id: 'p5-13',
    part: 5,
    skill: 'reading',
    groupId: 'p5-13',
    cefr: 'B1',
    subskill: 'grammar',
    prompt: 'All damaged laptops ______ by the IT department before replacement units are issued.',
    audioOnlyOptions: false,
    options: { a: 'inspect', b: 'are inspecting', c: 'must be inspected', d: 'have inspected' },
    correctAnswer: 'c',
    explanationVi:
      'Chủ ngữ chỉ vật ("All damaged laptops") đi kèm "by the IT department" -> thể bị động "must be inspected".',
  },
  {
    id: 'p5-14',
    part: 5,
    skill: 'reading',
    groupId: 'p5-14',
    cefr: 'B1',
    subskill: 'vocabulary',
    prompt:
      'Due to rising fuel prices, the logistics team is looking for ways to ______ delivery routes.',
    audioOnlyOptions: false,
    options: { a: 'optimize', b: 'hesitate', c: 'persuade', d: 'complain' },
    correctAnswer: 'a',
    explanationVi:
      'Để ứng phó giá nhiên liệu tăng, đội hậu cần tìm cách tối ưu hóa tuyến giao hàng -> "optimize delivery routes".',
  },
  {
    id: 'p5-15',
    part: 5,
    skill: 'reading',
    groupId: 'p5-15',
    cefr: 'B1',
    subskill: 'grammar',
    prompt: 'The quarterly newsletter was delayed; ______, readers received a special bonus guide.',
    audioOnlyOptions: false,
    options: { a: 'however', b: 'although', c: 'despite', d: 'unless' },
    correctAnswer: 'a',
    explanationVi:
      'Đứng giữa dấu chấm phẩy và dấu phẩy nối hai mệnh đề độc lập mang nghĩa tương phản chỉ có trạng từ liên kết "however".',
  },

  // --- B2 (6 items) ---
  {
    id: 'p5-16',
    part: 5,
    skill: 'reading',
    groupId: 'p5-16',
    cefr: 'B2',
    subskill: 'grammar',
    prompt:
      '______ the tight production deadline, the engineering crew refused to skip final safety testing.',
    audioOnlyOptions: false,
    options: { a: 'Although', b: 'Despite', c: 'Whereas', d: 'Even though' },
    correctAnswer: 'b',
    explanationVi:
      'Theo sau chỗ trống là cụm danh từ ("the tight production deadline"), không phải mệnh đề, nên dùng giới từ "Despite".',
  },
  {
    id: 'p5-17',
    part: 5,
    skill: 'reading',
    groupId: 'p5-17',
    cefr: 'B2',
    subskill: 'grammar',
    prompt:
      '______ thoroughly by three external specialists, the white paper was approved for publication.',
    audioOnlyOptions: false,
    options: { a: 'Reviewing', b: 'Having reviewed', c: 'Reviewed', d: 'To review' },
    correctAnswer: 'c',
    explanationVi:
      'Chủ ngữ mệnh đề chính là "the white paper" (bị động: được thẩm định bởi ba chuyên gia) nên dùng phân từ quá khứ "Reviewed".',
  },
  {
    id: 'p5-18',
    part: 5,
    skill: 'reading',
    groupId: 'p5-18',
    cefr: 'B2',
    subskill: 'vocabulary',
    prompt:
      'The board requested a more ______ forecast that accounts for seasonal swings in tourist arrivals.',
    audioOnlyOptions: false,
    options: { a: 'comprehensive', b: 'portable', c: 'fragrant', d: 'reluctant' },
    correctAnswer: 'a',
    explanationVi:
      '"comprehensive forecast" (dự báo toàn diện, bao quát cả biến động theo mùa) là kết hợp từ học thuật/doanh nghiệp chính xác.',
  },
  {
    id: 'p5-19',
    part: 5,
    skill: 'reading',
    groupId: 'p5-19',
    cefr: 'B2',
    subskill: 'grammar',
    prompt:
      'The compliance officer recommended that every regional branch ______ its backup logs weekly.',
    audioOnlyOptions: false,
    options: { a: 'audits', b: 'audit', c: 'audited', d: 'auditing' },
    correctAnswer: 'b',
    explanationVi:
      'Cấu trúc giả định (subjunctive) sau "recommend that + S + V(nguyên thể không to)" -> "audit".',
  },
  {
    id: 'p5-20',
    part: 5,
    skill: 'reading',
    groupId: 'p5-20',
    cefr: 'B2',
    subskill: 'vocabulary',
    prompt:
      'By the time the new accounting platform goes live, the legacy database will have been ______ retired.',
    audioOnlyOptions: false,
    options: { a: 'gradually', b: 'scarcely', c: 'barely', d: 'narrowly' },
    correctAnswer: 'a',
    explanationVi:
      '"gradually retired" (được ngừng sử dụng dần dần) hợp ngữ cảnh chuyển đổi hệ thống; các từ còn lại mang nghĩa phủ định/suýt soát.',
  },
  {
    id: 'p5-21',
    part: 5,
    skill: 'reading',
    groupId: 'p5-21',
    cefr: 'B2',
    subskill: 'grammar',
    prompt:
      'Online inquiries rose by 18% this quarter, ______ in-store foot traffic stayed largely flat.',
    audioOnlyOptions: false,
    options: { a: 'therefore', b: 'whereas', c: 'provided', d: 'moreover' },
    correctAnswer: 'b',
    explanationVi:
      'Hai vế đối chiếu trực tiếp hai xu hướng trái ngược nhau (online tăng 18% so với cửa hàng giữ nguyên) -> liên từ "whereas".',
  },

  // --- C1 (3 items) ---
  {
    id: 'p5-22',
    part: 5,
    skill: 'reading',
    groupId: 'p5-22',
    cefr: 'C1',
    subskill: 'grammar',
    prompt:
      'Not only ______ the supply chain bottleneck, but the redesign also cut packaging waste by a third.',
    audioOnlyOptions: false,
    options: {
      a: 'the team resolved',
      b: 'did the team resolve',
      c: 'resolved the team',
      d: 'the team did resolve',
    },
    correctAnswer: 'b',
    explanationVi:
      'Đảo ngữ với "Not only" đứng đầu câu: "Not only + trợ động từ (did) + chủ ngữ (the team) + V nguyên thể (resolve)".',
  },
  {
    id: 'p5-23',
    part: 5,
    skill: 'reading',
    groupId: 'p5-23',
    cefr: 'C1',
    subskill: 'vocabulary',
    prompt:
      'Initial user feedback on the voice assistant was encouraging, ______ with minor complaints about latency.',
    audioOnlyOptions: false,
    options: { a: 'albeit', b: 'unless', c: 'whereby', d: 'lest' },
    correctAnswer: 'a',
    explanationVi:
      '"albeit" (= although / mặc dù) có thể đi trực tiếp với cụm giới từ ("albeit with minor complaints...") ở văn phong C1.',
  },
  {
    id: 'p5-24',
    part: 5,
    skill: 'reading',
    groupId: 'p5-24',
    cefr: 'C1',
    subskill: 'vocabulary',
    prompt:
      'The revised contract stipulates that reimbursement is ______ upon submission of certified customs receipts.',
    audioOnlyOptions: false,
    options: { a: 'contingent', b: 'adjacent', c: 'redundant', d: 'lenient' },
    correctAnswer: 'a',
    explanationVi:
      'Cụm pháp lý – thương mại C1: "be contingent upon + N" (phụ thuộc vào điều kiện gì).',
  },

  // ==================== PART 6: 4 GROUPS × 4 BLANKS = 16 ITEMS ====================
  // Group 1 (p6-g01)
  {
    id: 'p6-g01-q1',
    part: 6,
    skill: 'reading',
    groupId: 'p6-g01',
    cefr: 'B1',
    subskill: 'grammar',
    prompt: 'Choose the best word for blank {{1}}.',
    audioOnlyOptions: false,
    options: { a: 'remove', b: 'removed', c: 'removing', d: 'removal' },
    correctAnswer: 'b',
    explanationVi:
      'Cấu trúc bị động "must be + V3/ed": tất cả xe phải được di dời -> "must be removed".',
  },
  {
    id: 'p6-g01-q2',
    part: 6,
    skill: 'reading',
    groupId: 'p6-g01',
    cefr: 'B1',
    subskill: 'vocabulary',
    prompt: 'Choose the best word for blank {{2}}.',
    audioOnlyOptions: false,
    options: { a: 'additional', b: 'crowded', c: 'annual', d: 'identical' },
    correctAnswer: 'a',
    explanationVi:
      'Cụm quen thuộc trong thông báo dịch vụ: "at no additional charge" (không tính thêm phụ phí).',
  },
  {
    id: 'p6-g01-q3',
    part: 6,
    skill: 'reading',
    groupId: 'p6-g01',
    cefr: 'B2',
    subskill: 'cohesion',
    prompt: 'Choose the best sentence to insert at {{3}}.',
    audioOnlyOptions: false,
    options: {
      a: 'Should Level B1 reach capacity, overflow spaces are available in the East Surface Lot.',
      b: 'The cafeteria on the mezzanine will introduce a new summer salad menu next week.',
      c: 'Parking rates were last adjusted three years ago during a citywide survey.',
      d: 'Please remember to turn off office lights before leaving on Friday.',
    },
    correctAnswer: 'a',
    explanationVi:
      'Câu ngay trước nói về việc đỗ tạm ở tầng B1; câu (A) tiếp mạch tự nhiên bằng phương án dự phòng nếu tầng B1 kín chỗ.',
  },
  {
    id: 'p6-g01-q4',
    part: 6,
    skill: 'reading',
    groupId: 'p6-g01',
    cefr: 'B2',
    subskill: 'grammar',
    prompt: 'Choose the best word for blank {{4}}.',
    audioOnlyOptions: false,
    options: { a: 'Should', b: 'Whether', c: 'Despite', d: 'Unless' },
    correctAnswer: 'a',
    explanationVi:
      'Đảo ngữ điều kiện loại 1 trang trọng: "Should you have any questions..." (= If you have any questions...).',
  },

  // Group 2 (p6-g02)
  {
    id: 'p6-g02-q1',
    part: 6,
    skill: 'reading',
    groupId: 'p6-g02',
    cefr: 'B1',
    subskill: 'grammar',
    prompt: 'Choose the best word for blank {{1}}.',
    audioOnlyOptions: false,
    options: { a: 'unusual', b: 'unusually', c: 'unusualness', d: 'more unusual' },
    correctAnswer: 'b',
    explanationVi: 'Bổ nghĩa cho tính từ "high" cần trạng từ -> "unusually high" (cao bất thường).',
  },
  {
    id: 'p6-g02-q2',
    part: 6,
    skill: 'reading',
    groupId: 'p6-g02',
    cefr: 'B2',
    subskill: 'cohesion',
    prompt: 'Choose the best sentence to insert at {{2}}.',
    audioOnlyOptions: false,
    options: {
      a: 'We sincerely regret any inconvenience this causes to your workspace plans.',
      b: 'Walnut trees grow primarily across temperate regions of North America.',
      c: 'All employees must complete annual fire safety drills by December.',
      d: 'Our showroom closed permanently last autumn after ten years.',
    },
    correctAnswer: 'a',
    explanationVi:
      'Đoạn thư đang báo chậm giao 2 ngày cho chiếc bàn làm việc; câu (A) nối mạch xin lỗi tự nhiên trước khi báo tin nhắn theo dõi đơn.',
  },
  {
    id: 'p6-g02-q3',
    part: 6,
    skill: 'reading',
    groupId: 'p6-g02',
    cefr: 'B1',
    subskill: 'vocabulary',
    prompt: 'Choose the best word for blank {{3}}.',
    audioOnlyOptions: false,
    options: { a: 'applied', b: 'repaired', c: 'borrowed', d: 'folded' },
    correctAnswer: 'a',
    explanationVi:
      'Cụm chuẩn trong thương mại điện tử: "apply a discount code to your account" (áp dụng/cộng mã giảm giá vào tài khoản).',
  },
  {
    id: 'p6-g02-q4',
    part: 6,
    skill: 'reading',
    groupId: 'p6-g02',
    cefr: 'B2',
    subskill: 'vocabulary',
    prompt: 'Choose the best word for blank {{4}}.',
    audioOnlyOptions: false,
    options: { a: 'prefer', b: 'insist', c: 'avoid', d: 'mind' },
    correctAnswer: 'a',
    explanationVi:
      'Cấu trúc lịch sự "would prefer to + V" (nếu cô muốn thay đổi địa chỉ); "mind" và "avoid" đi với V-ing.',
  },

  // Group 3 (p6-g03)
  {
    id: 'p6-g03-q1',
    part: 6,
    skill: 'reading',
    groupId: 'p6-g03',
    cefr: 'B1',
    subskill: 'vocabulary',
    prompt: 'Choose the best word for blank {{1}}.',
    audioOnlyOptions: false,
    options: { a: 'resourceful', b: 'fragile', c: 'vacant', d: 'optional' },
    correctAnswer: 'a',
    explanationVi:
      'Song song với "organized" mô tả phẩm chất ứng viên điều phối sự kiện -> "resourceful" (tháo vát, giỏi xoay xở).',
  },
  {
    id: 'p6-g03-q2',
    part: 6,
    skill: 'reading',
    groupId: 'p6-g03',
    cefr: 'B1',
    subskill: 'grammar',
    prompt: 'Choose the best phrase for blank {{2}}.',
    audioOnlyOptions: false,
    options: { a: 'as well as', b: 'rather than', c: 'even if', d: 'in spite of' },
    correctAnswer: 'a',
    explanationVi:
      'Bổ sung yêu cầu thứ hai ngang hàng với "two years of relevant experience" -> "as well as" (cũng như).',
  },
  {
    id: 'p6-g03-q3',
    part: 6,
    skill: 'reading',
    groupId: 'p6-g03',
    cefr: 'B2',
    subskill: 'cohesion',
    prompt: 'Choose the best sentence to insert at {{3}}.',
    audioOnlyOptions: false,
    options: {
      a: 'The ability to stay calm during last-minute schedule changes is essential for this role.',
      b: 'Tickets for last year’s autumn gala sold out within forty-eight hours.',
      c: 'Parking permits are distributed every January by building security.',
      d: 'The payroll software will undergo routine maintenance this Sunday.',
    },
    correctAnswer: 'a',
    explanationVi:
      'Đoạn văn đang liệt kê yêu cầu phẩm chất & điều kiện làm việc cho vị trí Event Coordinator -> (A) liên kết chặt chẽ nhất.',
  },
  {
    id: 'p6-g03-q4',
    part: 6,
    skill: 'reading',
    groupId: 'p6-g03',
    cefr: 'B2',
    subskill: 'grammar',
    prompt: 'Choose the best word for blank {{4}}.',
    audioOnlyOptions: false,
    options: { a: 'through', b: 'among', c: 'above', d: 'against' },
    correctAnswer: 'a',
    explanationVi:
      'Nộp hồ sơ qua một hệ thống/cổng trực tuyến dùng giới từ "through" ("submit ... through the careers portal").',
  },

  // Group 4 (p6-g04)
  {
    id: 'p6-g04-q1',
    part: 6,
    skill: 'reading',
    groupId: 'p6-g04',
    cefr: 'B2',
    subskill: 'vocabulary',
    prompt: 'Choose the best word for blank {{1}}.',
    audioOnlyOptions: false,
    options: { a: 'excessive', b: 'grateful', c: 'punctual', d: 'eligible' },
    correctAnswer: 'a',
    explanationVi:
      'Lập slide riêng mỗi tuần tốn quá nhiều giờ kỹ thuật -> "excessive hours" (số giờ quá mức).',
  },
  {
    id: 'p6-g04-q2',
    part: 6,
    skill: 'reading',
    groupId: 'p6-g04',
    cefr: 'B1',
    subskill: 'cohesion',
    prompt: 'Choose the best transition for blank {{2}}.',
    audioOnlyOptions: false,
    options: { a: 'Consequently', b: 'Otherwise', c: 'Nevertheless', d: 'Meanwhile' },
    correctAnswer: 'a',
    explanationVi:
      'Cập nhật bảng điều khiển mỗi thứ Năm dẫn tới hệ quả tích cực là các bên xem được số liệu mới nhất -> "Consequently" (Nhờ vậy / Do đó).',
  },
  {
    id: 'p6-g04-q3',
    part: 6,
    skill: 'reading',
    groupId: 'p6-g04',
    cefr: 'B2',
    subskill: 'cohesion',
    prompt: 'Choose the best sentence to insert at {{3}}.',
    audioOnlyOptions: false,
    options: {
      a: 'Teams requiring account-specific metrics may request one custom summary card on the top row.',
      b: 'The office kitchen will replace disposable paper cups with ceramic mugs next month.',
      c: 'Annual holiday schedules are published on the employee intranet every November.',
      d: 'Several printers on the third floor have been upgraded to duplex models.',
    },
    correctAnswer: 'a',
    explanationVi:
      'Câu (A) bổ sung tính linh hoạt trực tiếp cho mẫu bảng điều khiển chung vừa nêu ở đoạn trên.',
  },
  {
    id: 'p6-g04-q4',
    part: 6,
    skill: 'reading',
    groupId: 'p6-g04',
    cefr: 'B1',
    subskill: 'grammar',
    prompt: 'Choose the best word for blank {{4}}.',
    audioOnlyOptions: false,
    options: { a: 'comfort', b: 'comfortable', c: 'comfortably', d: 'comforting' },
    correctAnswer: 'b',
    explanationVi:
      'Động từ liên kết "feel" đi với tính từ mô tả cảm giác của người học -> "feel comfortable using...".',
  },

  // ==================== PART 7 SINGLE PASSAGES: 4 × 3 = 12 ITEMS (A2–B1) ====================
  // p7-s01
  {
    id: 'p7-s01-q1',
    part: 7,
    skill: 'reading',
    groupId: 'p7-s01',
    cefr: 'A2',
    subskill: 'reading_detail',
    prompt: 'What time will breakfast service start beginning June 2?',
    audioOnlyOptions: false,
    options: { a: '7:00 A.M.', b: '7:30 A.M.', c: '8:00 A.M.', d: '10:00 A.M.' },
    correctAnswer: 'b',
    explanationVi: 'Đoạn 1 nêu rõ: "opening at 7:30 A.M. instead of 8:00 A.M.".',
  },
  {
    id: 'p7-s01-q2',
    part: 7,
    skill: 'reading',
    groupId: 'p7-s01',
    cefr: 'A2',
    subskill: 'reading_detail',
    prompt: 'Where can employees convert unused paper meal vouchers into digital credit?',
    audioOnlyOptions: false,
    options: {
      a: 'At the fourth-floor cafeteria cashier',
      b: 'At the Human Resources desk',
      c: 'Through the mobile banking app',
      d: 'At the lobby security counter',
    },
    correctAnswer: 'b',
    explanationVi:
      'Đoạn 2 chỉ rõ địa điểm đổi phiếu giấy sang tín dụng điện tử là "at the Human Resources desk between June 9 and June 27".',
  },
  {
    id: 'p7-s01-q3',
    part: 7,
    skill: 'reading',
    groupId: 'p7-s01',
    cefr: 'B1',
    subskill: 'reading_detail',
    prompt: 'What must staff do to receive a gluten-free or plant-based lunch?',
    audioOnlyOptions: false,
    options: {
      a: 'Submit a doctor’s note to Human Resources',
      b: 'Pre-order on the intranet menu before 10:00 A.M.',
      c: 'Pick up their meal after 2:15 P.M.',
      d: 'Pay an extra fee with their staff badge',
    },
    correctAnswer: 'b',
    explanationVi:
      'Câu cuối đoạn văn nêu: "pre-order gluten-free or plant-based lunches through the intranet menu before 10:00 A.M. each day".',
  },

  // p7-s02
  {
    id: 'p7-s02-q1',
    part: 7,
    skill: 'reading',
    groupId: 'p7-s02',
    cefr: 'A2',
    subskill: 'reading_detail',
    prompt: 'Which topic is covered on July 12?',
    audioOnlyOptions: false,
    options: {
      a: 'Spreadsheet formulas for small businesses',
      b: 'Designing clear presentation slides',
      c: 'Safe cloud storage and password habits',
      d: 'Building personal portfolio websites',
    },
    correctAnswer: 'b',
    explanationVi:
      'Mục thứ hai trong lịch ghi rõ: "July 12 ... Designing Clear Presentation Slides".',
  },
  {
    id: 'p7-s02-q2',
    part: 7,
    skill: 'reading',
    groupId: 'p7-s02',
    cefr: 'A2',
    subskill: 'reading_detail',
    prompt: 'What is stated about equipment for the workshops?',
    audioOnlyOptions: false,
    options: {
      a: 'Participants must bring personal laptops',
      b: 'Desktop computers are provided in Lab B',
      c: 'Tablets can be rented for a small fee',
      d: 'Printed workbooks cost five dollars each',
    },
    correctAnswer: 'b',
    explanationVi: 'Đoạn cuối xác nhận: "desktop computers are provided on site".',
  },
  {
    id: 'p7-s02-q3',
    part: 7,
    skill: 'reading',
    groupId: 'p7-s02',
    cefr: 'B1',
    subskill: 'reading_inference',
    prompt: 'When may a walk-in visitor take a seat in a workshop?',
    audioOnlyOptions: false,
    options: {
      a: 'Whenever they show a valid city library card',
      b: 'If a registered participant is more than ten minutes late',
      c: 'Only during the final July 19 session',
      d: 'If they pay a drop-in registration fee',
    },
    correctAnswer: 'b',
    explanationVi:
      'Câu cuối nêu điều kiện cho khách walk-in: "if registered attendees fail to arrive within ten minutes of the start time".',
  },

  // p7-s03
  {
    id: 'p7-s03-q1',
    part: 7,
    skill: 'reading',
    groupId: 'p7-s03',
    cefr: 'A2',
    subskill: 'reading_detail',
    prompt: 'How long may a member reserve a soundproof call booth each day?',
    audioOnlyOptions: false,
    options: {
      a: 'Up to 30 minutes',
      b: 'Up to 60 minutes',
      c: 'Up to 90 minutes',
      d: 'Up to 2 hours',
    },
    correctAnswer: 'c',
    explanationVi:
      'Đoạn 1 ghi: "reserve a booth for up to ninety minutes per day through the LoomSpace app".',
  },
  {
    id: 'p7-s03-q2',
    part: 7,
    skill: 'reading',
    groupId: 'p7-s03',
    cefr: 'A2',
    subskill: 'reading_detail',
    prompt: 'Who is eligible for the 24-hour keycard access pilot starting August 1?',
    audioOnlyOptions: false,
    options: {
      a: 'All LoomSpace members including Flex Pass holders',
      b: 'Dedicated Desk and Private Office members',
      c: 'Only members who joined during spring',
      d: 'Weekend day-pass visitors',
    },
    correctAnswer: 'b',
    explanationVi:
      'Đoạn 2 chỉ rõ quyền vào 24 giờ thí điểm dành cho "Dedicated Desk and Private Office members".',
  },
  {
    id: 'p7-s03-q3',
    part: 7,
    skill: 'reading',
    groupId: 'p7-s03',
    cefr: 'B1',
    subskill: 'reading_detail',
    prompt: 'What benefit does code SUMMER-DESK provide?',
    audioOnlyOptions: false,
    options: {
      a: 'A free month of Private Office rent',
      b: 'Waiving the one-time setup fee when upgrading from Flex Pass',
      c: 'Unlimited call booth reservations',
      d: 'Complimentary printing credits',
    },
    correctAnswer: 'b',
    explanationVi:
      'Câu cuối ghi rõ: "mention code SUMMER-DESK at reception to waive the one-time setup fee".',
  },

  // p7-s04
  {
    id: 'p7-s04-q1',
    part: 7,
    skill: 'reading',
    groupId: 'p7-s04',
    cefr: 'A2',
    subskill: 'reading_detail',
    prompt: 'Which returned item qualifies for a full refund without any deduction?',
    audioOnlyOptions: false,
    options: {
      a: 'An unopened speaker returned within 30 days of delivery',
      b: 'An opened headphone set returned for a refund after 20 days',
      c: 'A Final Sale cable returned in good condition',
      d: 'An unopened item returned 45 days after purchase',
    },
    correctAnswer: 'a',
    explanationVi:
      'Câu đầu nêu rõ hàng chưa mở hộp ("unopened items") trả trong 30 ngày được hoàn 100%; hàng đã mở hộp hoàn tiền sẽ bị trừ 10% phí nhập kho.',
  },
  {
    id: 'p7-s04-q2',
    part: 7,
    skill: 'reading',
    groupId: 'p7-s04',
    cefr: 'A2',
    subskill: 'reading_detail',
    prompt: 'How are defective units under the two-year warranty handled?',
    audioOnlyOptions: false,
    options: {
      a: 'Customers pay return postage for a replacement',
      b: 'They are replaced free of charge with prepaid return shipping',
      c: 'They are refunded minus a 10% restocking fee',
      d: 'They must be repaired at a local retail store',
    },
    correctAnswer: 'b',
    explanationVi:
      'Đoạn 2 khẳng định: "replaced free of charge, including prepaid return shipping labels".',
  },
  {
    id: 'p7-s04-q3',
    part: 7,
    skill: 'reading',
    groupId: 'p7-s04',
    cefr: 'B1',
    subskill: 'reading_inference',
    prompt: 'Under what condition can a "Final Sale" accessory be returned?',
    audioOnlyOptions: false,
    options: {
      a: 'If the customer exchanges it for store credit',
      b: 'If it is still sealed inside its box',
      c: 'If it arrived damaged',
      d: 'If it was bought with a speaker bundle',
    },
    correctAnswer: 'c',
    explanationVi: 'Lưu ý ngoại lệ duy nhất: "cannot be returned unless damaged on arrival".',
  },

  // ==================== PART 7 DOUBLE PASSAGES: 4 × 5 = 20 ITEMS (B2–C1) ====================
  // p7-d01
  {
    id: 'p7-d01-q1',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d01',
    cefr: 'B2',
    subskill: 'reading_detail',
    prompt: 'Who is delivering the opening keynote at 9:00 A.M.?',
    audioOnlyOptions: false,
    options: {
      a: 'Rajesh Nair',
      b: 'Sofia Lindqvist',
      c: 'Dr. Linh Pham',
      d: 'Summit Operations Lead',
    },
    correctAnswer: 'c',
    explanationVi:
      'Theo Văn bản 1, phiên Opening Keynote lúc 09:00–09:45 do Dr. Linh Pham trình bày.',
  },
  {
    id: 'p7-d01-q2',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d01',
    cefr: 'C1',
    subskill: 'cross_document',
    prompt:
      'Where should attendees go at 10:00 A.M. to hear the session on accessible mobile wallets?',
    audioOnlyOptions: false,
    options: { a: 'Main Hall A', b: 'Room B2', c: 'Room C4', d: 'Pavilion Ballroom' },
    correctAnswer: 'c',
    explanationVi:
      'Đối chiếu 2 văn bản: Văn bản 1 xếp phiên "Designing Accessible Mobile Wallets" (Sofia Lindqvist) ở Room C4; Văn bản 2 xác nhận cô trình bày trực tuyến nhưng phòng và giờ vẫn giữ nguyên ("room assignment remain unchanged").',
  },
  {
    id: 'p7-d01-q3',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d01',
    cefr: 'C1',
    subskill: 'cross_document',
    prompt: 'Why was the "Fraud Detection with Compact Models" talk moved to Main Hall A?',
    audioOnlyOptions: false,
    options: {
      a: 'The projector in Room B2 malfunctioned',
      b: 'More than 120 delegates signed up, exceeding Room B2’s 85-seat capacity',
      c: 'Rajesh Nair requested a live video hookup',
      d: 'The Panel on Open Banking was canceled',
    },
    correctAnswer: 'b',
    explanationVi:
      'Văn bản 1 xác định Rajesh Nair phụ trách "Fraud Detection with Compact Models" ở Room B2; Văn bản 2 giải thích có hơn 120 người đăng ký vượt quá sức chứa 85 ghế của Room B2 nên chuyển sang Main Hall A.',
  },
  {
    id: 'p7-d01-q4',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d01',
    cefr: 'C1',
    subskill: 'cross_document',
    prompt: 'How many sessions are now scheduled in Main Hall A before lunch?',
    audioOnlyOptions: false,
    options: { a: 'One', b: 'Two', c: 'Three', d: 'Four' },
    correctAnswer: 'c',
    explanationVi:
      'Tổng hợp cả 2 văn bản: Main Hall A vốn có 2 phiên (09:00 Keynote và 11:00 Panel) + thêm phiên 10:00 của Rajesh Nair mới chuyển sang = 3 phiên trước bữa trưa.',
  },
  {
    id: 'p7-d01-q5',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d01',
    cefr: 'B2',
    subskill: 'reading_detail',
    prompt: 'Why has the location of the Networking Lunch changed?',
    audioOnlyOptions: false,
    options: {
      a: 'Terrace Garden is under renovation',
      b: 'Afternoon rain is predicted',
      c: 'Halal catering requires an indoor kitchen',
      d: 'Attendance doubled overnight',
    },
    correctAnswer: 'b',
    explanationVi:
      'Đoạn cuối Văn bản 2 nêu rõ: "afternoon rain is forecast, so the Networking Lunch will take place in the Pavilion Ballroom".',
  },

  // p7-d02
  {
    id: 'p7-d02-q1',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d02',
    cefr: 'B2',
    subskill: 'reading_detail',
    prompt: 'What is the purpose of Min-Jae Park’s email?',
    audioOnlyOptions: false,
    options: {
      a: 'To book AV gear for a second showcase',
      b: 'To request corrections to an invoice before payment',
      c: 'To complain about poor speaker audio quality',
      d: 'To extend the payment deadline past April 23',
    },
    correctAnswer: 'b',
    explanationVi:
      'Min-Jae Park yêu cầu điều chỉnh hai khoản bị tính sai trên hóa đơn #AV-5091 trước khi chuyển bộ phận tài chính thanh toán.',
  },
  {
    id: 'p7-d02-q2',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d02',
    cefr: 'B2',
    subskill: 'reading_detail',
    prompt: 'Why does Min-Jae Park dispute the $65.00 surcharge?',
    audioOnlyOptions: false,
    options: {
      a: 'The delivery arrived a day late',
      b: 'Riverbend Design Studio picked up the gear themselves',
      c: 'The booking was confirmed almost two weeks in advance',
      d: 'Repeat clients are exempt from delivery charges',
    },
    correctAnswer: 'c',
    explanationVi:
      'Anh nêu rõ đơn đã chốt từ ngày 24/3 (gần 2 tuần trước ngày sự kiện 6/4) nên không thể tính phí giao gấp trong ngày.',
  },
  {
    id: 'p7-d02-q3',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d02',
    cefr: 'C1',
    subskill: 'cross_document',
    prompt:
      'If Apex AV Rentals approves both requested adjustments, what will the revised invoice total be?',
    audioOnlyOptions: false,
    options: { a: '$515.00', b: '$535.00', c: '$560.00', d: '$470.00' },
    correctAnswer: 'a',
    explanationVi:
      'Đối chiếu phép tính: Tổng cũ $625.00 trừ $65.00 phí giao gấp trừ $45.00 (1 nửa của 2 bộ micro giá $90.00) = $515.00.',
  },
  {
    id: 'p7-d02-q4',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d02',
    cefr: 'C1',
    subskill: 'reading_inference',
    prompt: 'Why didn’t the studio ask for a replacement microphone during the event?',
    audioOnlyOptions: false,
    options: {
      a: 'They had only one keynote speaker',
      b: 'The venue already provided backup microphones',
      c: 'The keynote presentation was canceled',
      d: 'The technician left before testing the gear',
    },
    correctAnswer: 'a',
    explanationVi:
      'Trong ngoặc đơn ở đoạn 2: "(which was fine for our single keynote speaker, so we didn’t ask for a replacement)".',
  },
  {
    id: 'p7-d02-q5',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d02',
    cefr: 'C1',
    subskill: 'cross_document',
    prompt: 'How do the invoice payment terms align with the April 23 date mentioned in the email?',
    audioOnlyOptions: false,
    options: {
      a: 'April 23 is 15 days after the April 8 invoice issue date',
      b: 'April 23 is 30 days after the March 24 booking date',
      c: 'April 23 is the rescheduled date of the showcase',
      d: 'April 23 is an early-bird discount cutoff',
    },
    correctAnswer: 'a',
    explanationVi:
      'Hóa đơn phát hành ngày 8/4 với điều khoản "Net 15 days" -> 8 + 15 = hạn thanh toán 23/4.',
  },

  // p7-d03
  {
    id: 'p7-d03-q1',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d03',
    cefr: 'B2',
    subskill: 'cross_document',
    prompt: 'Does David Cho’s Singapore hotel rate comply with company policy?',
    audioOnlyOptions: false,
    options: {
      a: 'No, because it exceeds the $190/night limit',
      b: 'Yes, because Singapore is a Tier-1 city with a $250/night cap',
      c: 'Only if VP Andrea Gomez signs an exception',
      d: 'No, because partner visits are capped at two nights',
    },
    correctAnswer: 'b',
    explanationVi:
      'Văn bản 1 liệt kê Singapore thuộc nhóm Tier-1 với trần $250/đêm; phòng của David giá $235/đêm nên hoàn toàn hợp lệ.',
  },
  {
    id: 'p7-d03-q2',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d03',
    cefr: 'C1',
    subskill: 'cross_document',
    prompt:
      'Based on the policy, how much of Tuesday’s $78 working dinner is eligible for reimbursement?',
    audioOnlyOptions: false,
    options: { a: '$78', b: '$64', c: '$65', d: '$25' },
    correctAnswer: 'b',
    explanationVi:
      'Tổng hóa đơn $78 trừ $14 rượu vang (chính sách quy định "alcohol is non-reimbursable") còn $64, nằm trong hạn mức ngày $65/ngày và đã có hóa đơn chi tiết.',
  },
  {
    id: 'p7-d03-q3',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d03',
    cefr: 'C1',
    subskill: 'cross_document',
    prompt: 'Why did David Cho need VP Andrea Gomez’s email approval for his flight?',
    audioOnlyOptions: false,
    options: {
      a: 'He flew business class instead of economy',
      b: 'He booked the ticket fewer than 14 days before departure',
      c: 'He used a personal credit card outside the portal',
      d: 'He extended his stay for personal sightseeing',
    },
    correctAnswer: 'b',
    explanationVi:
      'Khách hàng yêu cầu chuyến đi chỉ 6 ngày trước đó (< 14 ngày), và Văn bản 1 quy định đặt vé dưới 14 ngày cần phê duyệt bằng văn bản của VP.',
  },
  {
    id: 'p7-d03-q4',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d03',
    cefr: 'B2',
    subskill: 'reading_detail',
    prompt: 'Which ground transportation expense requires prior manager sign-off?',
    audioOnlyOptions: false,
    options: {
      a: 'Airport rail',
      b: 'Public bus transit',
      c: 'Standard ride-hailing',
      d: 'Rental cars',
    },
    correctAnswer: 'd',
    explanationVi:
      'Mục Ground Transit trong Văn bản 1 ghi rõ: "Rental cars require prior manager sign-off."',
  },
  {
    id: 'p7-d03-q5',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d03',
    cefr: 'C1',
    subskill: 'cross_document',
    prompt: 'Within what timeframe after March 12 must David Cho submit his expense report?',
    audioOnlyOptions: false,
    options: {
      a: 'Within 6 calendar days',
      b: 'Within 10 business days',
      c: 'Within 14 calendar days',
      d: 'Before the end of the quarter',
    },
    correctAnswer: 'b',
    explanationVi:
      'David về ngày 12/3; mục Filing Deadline quy định nộp báo cáo chi phí "within 10 business days of returning from travel".',
  },

  // p7-d04
  {
    id: 'p7-d04-q1',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d04',
    cefr: 'B2',
    subskill: 'reading_detail',
    prompt: 'How does the AeroPure Mini improve upon the AeroPure S1?',
    audioOnlyOptions: false,
    options: {
      a: 'It uses 35% less electricity',
      b: 'It covers rooms up to 60 square meters',
      c: 'It includes a built-in humidifier',
      d: 'It comes with two free replacement filters',
    },
    correctAnswer: 'a',
    explanationVi:
      'Văn bản 1 nêu rõ: "consumes 35% less power than its predecessor, the AeroPure S1".',
  },
  {
    id: 'p7-d04-q2',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d04',
    cefr: 'C1',
    subskill: 'cross_document',
    prompt: 'Why will UrbanNest Living qualify for the introductory 8% wholesale rebate?',
    audioOnlyOptions: false,
    options: {
      a: 'Because they are ordering 100 spare HEPA-13 cartridges',
      b: 'Because they are ordering 60 units before the August 25 deadline',
      c: 'Because they sold the AeroPure S1 last winter',
      d: 'Because they operate stores in Oregon',
    },
    correctAnswer: 'b',
    explanationVi:
      'Điều kiện chiết khấu 8% là đặt ≥ 50 máy trước 25/8; UrbanNest đặt 60 máy và chốt đơn trước 20/8 -> đáp ứng cả hai điều kiện.',
  },
  {
    id: 'p7-d04-q3',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d04',
    cefr: 'C1',
    subskill: 'cross_document',
    prompt: 'Why did Tessa Alvarez ask to buy exactly four additional floor display stands?',
    audioOnlyOptions: false,
    options: {
      a: 'UrbanNest has six boutiques and already gets two stands free with its order',
      b: 'Two of their six boutiques are too small for display stands',
      c: 'Each boutique requires two stands for matte sand and charcoal units',
      d: 'Solis Home limits dealers to four purchased stands',
    },
    correctAnswer: 'a',
    explanationVi:
      'Suy luận liên văn bản: UrbanNest có 6 cửa hàng (Văn bản 2), đơn ≥ 50 máy đã được tặng 2 kệ (Văn bản 1), nên cần mua thêm đúng 4 kệ (2 + 4 = 6) để mỗi cửa hàng có 1 kệ mẫu.',
  },
  {
    id: 'p7-d04-q4',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d04',
    cefr: 'B2',
    subskill: 'reading_detail',
    prompt: 'When will Solis Home begin shipping the AeroPure Mini to retail partners?',
    audioOnlyOptions: false,
    options: { a: 'August 4', b: 'August 18', c: 'August 25', d: 'September 1' },
    correctAnswer: 'd',
    explanationVi:
      'Đoạn 2 Văn bản 1 phân biệt rõ: đặt trước trực tuyến 18/8, giao hàng cho đối tác bán lẻ ("retail partner shipments") bắt đầu 1/9.',
  },
  {
    id: 'p7-d04-q5',
    part: 7,
    skill: 'reading',
    groupId: 'p7-d04',
    cefr: 'C1',
    subskill: 'reading_inference',
    prompt: 'What can be inferred about UrbanNest Living’s previous relationship with Solis Home?',
    audioOnlyOptions: false,
    options: {
      a: 'They are a returning retail partner that previously sold an earlier purifier model',
      b: 'They helped manufacture the HEPA-13 cartridge',
      c: 'They are opening their first store in Seattle in September',
      d: 'They experienced delivery delays with the AeroPure S1',
    },
    correctAnswer: 'a',
    explanationVi:
      'Văn bản 2 cho biết UrbanNest Living "carried your AeroPure S1 successfully last winter", chứng tỏ đây là đối tác bán lẻ cũ quay lại nhập mẫu kế nhiệm.',
  },
];
