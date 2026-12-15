import {
  VIDEO_DRILL_MODES,
  type StudioCefrLevel,
  type VideoDrillMode,
  type VideoDrillQuestion,
  type VideoDrillSegment,
} from '../ai-practice.dto';

export { VIDEO_DRILL_MODES };

export interface CuratedVideoDrill {
  video_key: string;
  title: string;
  title_vi: string;
  cefr_level: StudioCefrLevel;
  topic: string;
  duration_seconds: number;
  speaker_accent: 'US' | 'UK';
  source_url: string | null;
  segments: readonly VideoDrillSegment[];
  questions: readonly VideoDrillQuestion[];
}

const CURATED_VIDEO_DRILLS: readonly CuratedVideoDrill[] = [
  {
    video_key: 'a2-coffee-shop-order',
    title: 'Ordering a Custom Coffee Politely',
    title_vi: 'Gọi đồ uống tùy chỉnh lịch sự tại quán cà phê',
    cefr_level: 'A2',
    topic: 'Giao tiếp đời sống',
    duration_seconds: 68,
    speaker_accent: 'US',
    source_url: null,
    segments: [
      {
        start_sec: 0,
        end_sec: 12,
        text_en: 'Good morning! Could I have a medium iced latte with oat milk, please?',
        text_vi: 'Chào buổi sáng! Cho tôi một ly latte đá cỡ vừa dùng sữa yến mạch nhé?',
        focus_words: ['medium', 'oat milk'],
      },
      {
        start_sec: 12,
        end_sec: 25,
        text_en: 'Sure thing. Would you like that lightly sweetened or without any syrup?',
        text_vi: 'Được ngay ạ. Bạn muốn pha ít ngọt hay không thêm si-rô?',
        focus_words: ['lightly sweetened', 'syrup'],
      },
      {
        start_sec: 25,
        end_sec: 38,
        text_en: 'Just half the usual sweetness, please, and less ice if possible.',
        text_vi: 'Chỉ một nửa độ ngọt bình thường thôi, và ít đá nếu được nhé.',
        focus_words: ['usual sweetness', 'if possible'],
      },
      {
        start_sec: 38,
        end_sec: 52,
        text_en: 'No problem. Is this order for here, or would you like it to go?',
        text_vi: 'Không vấn đề gì ạ. Bạn dùng tại quán hay mang đi?',
        focus_words: ['for here', 'to go'],
      },
      {
        start_sec: 52,
        end_sec: 68,
        text_en: 'To go, please. I will pay by card and wait by the pickup counter.',
        text_vi: 'Cho tôi mang đi nhé. Tôi trả bằng thẻ và đợi ở quầy lấy đồ.',
        focus_words: ['pay by card', 'pickup counter'],
      },
    ],
    questions: [
      {
        id: 'q1',
        prompt_en: 'What kind of milk did the customer ask for?',
        prompt_vi: 'Khách hàng đã yêu cầu loại sữa nào?',
        options: ['Whole milk', 'Oat milk', 'Almond milk', 'Soy milk'],
        correct_index: 1,
        explanation_vi: 'Ở đoạn đầu khách gọi "a medium iced latte with oat milk".',
      },
      {
        id: 'q2',
        prompt_en: 'How sweet does the customer want the drink?',
        prompt_vi: 'Khách muốn độ ngọt như thế nào?',
        options: [
          'No sugar at all',
          'Extra sweet',
          'Half the usual sweetness',
          'Regular sweetness',
        ],
        correct_index: 2,
        explanation_vi: 'Khách chọn "Just half the usual sweetness, please".',
      },
      {
        id: 'q3',
        prompt_en: 'Where will the customer drink the coffee?',
        prompt_vi: 'Khách sẽ uống cà phê ở đâu?',
        options: [
          'At the café window',
          'Takeaway (to go)',
          'On the patio',
          'At the pickup counter',
        ],
        correct_index: 1,
        explanation_vi: 'Khách nói "To go, please" (mang đi).',
      },
    ],
  },
  {
    video_key: 'a2-airport-checkin',
    title: 'Smooth Airport Check-In & Seat Request',
    title_vi: 'Làm thủ tục sân bay và xin chỗ ngồi gần lối đi',
    cefr_level: 'A2',
    topic: 'Du lịch',
    duration_seconds: 74,
    speaker_accent: 'UK',
    source_url: null,
    segments: [
      {
        start_sec: 0,
        end_sec: 14,
        text_en: 'Hello, I am checking in for the afternoon flight to Singapore.',
        text_vi: 'Xin chào, tôi muốn làm thủ tục cho chuyến bay buổi chiều đi Singapore.',
        focus_words: ['checking in', 'afternoon flight'],
      },
      {
        start_sec: 14,
        end_sec: 28,
        text_en: 'May I see your passport and booking confirmation, please?',
        text_vi: 'Vui lòng cho tôi xem hộ chiếu và xác nhận đặt vé của bạn nhé?',
        focus_words: ['passport', 'booking confirmation'],
      },
      {
        start_sec: 28,
        end_sec: 44,
        text_en: 'Here they are. I only have one carry-on bag and no checked luggage.',
        text_vi: 'Đây ạ. Tôi chỉ có một túi hành lý xách tay và không có hành lý ký gửi.',
        focus_words: ['carry-on bag', 'checked luggage'],
      },
      {
        start_sec: 44,
        end_sec: 58,
        text_en: 'If there is an aisle seat available, I would really appreciate it.',
        text_vi: 'Nếu còn ghế sát lối đi, tôi sẽ rất cảm kích.',
        focus_words: ['aisle seat', 'available'],
      },
      {
        start_sec: 58,
        end_sec: 74,
        text_en: 'You are all set in seat 14C. Boarding starts at gate twelve at three fifteen.',
        text_vi: 'Xong rồi ạ, ghế của bạn là 14C. Cửa số 12 bắt đầu lên máy bay lúc 3 giờ 15.',
        focus_words: ['boarding', 'gate'],
      },
    ],
    questions: [
      {
        id: 'q1',
        prompt_en: 'How many bags is the traveler checking in?',
        prompt_vi: 'Hành khách ký gửi bao nhiêu kiện hành lý?',
        options: [
          'None (carry-on only)',
          'One suitcase',
          'Two suitcases',
          'One backpack and one box',
        ],
        correct_index: 0,
        explanation_vi: 'Hành khách nói rõ "only have one carry-on bag and no checked luggage".',
      },
      {
        id: 'q2',
        prompt_en: 'Which seat preference did the traveler mention?',
        prompt_vi: 'Hành khách muốn loại ghế nào?',
        options: ['Window seat', 'Middle seat', 'Aisle seat', 'Front row'],
        correct_index: 2,
        explanation_vi: 'Hành khách xin "an aisle seat" (ghế sát lối đi).',
      },
      {
        id: 'q3',
        prompt_en: 'At which gate does boarding begin?',
        prompt_vi: 'Chuyến bay lên máy bay ở cửa nào?',
        options: ['Gate 14', 'Gate 12', 'Gate 3', 'Gate 15'],
        correct_index: 1,
        explanation_vi: 'Nhân viên thông báo "Boarding starts at gate twelve".',
      },
    ],
  },
  {
    video_key: 'b1-remote-work-standup',
    title: 'Giving a Crisp Daily Standup Update',
    title_vi: 'Báo cáo tiến độ 60 giây súc tích trong buổi họp Daily Standup',
    cefr_level: 'B1',
    topic: 'Công sở',
    duration_seconds: 82,
    speaker_accent: 'US',
    source_url: null,
    segments: [
      {
        start_sec: 0,
        end_sec: 16,
        text_en:
          'Morning everyone! Yesterday I wrapped up the mobile navigation fixes and pushed them to staging.',
        text_vi:
          'Chào buổi sáng mọi người! Hôm qua mình đã hoàn tất sửa lỗi điều hướng di động và đẩy lên staging.',
        focus_words: ['wrapped up', 'staging'],
      },
      {
        start_sec: 16,
        end_sec: 32,
        text_en: 'Today my top priority is reviewing the onboarding copy with the design team.',
        text_vi:
          'Hôm nay ưu tiên hàng đầu của mình là rà soát nội dung hướng dẫn cùng đội thiết kế.',
        focus_words: ['top priority', 'onboarding'],
      },
      {
        start_sec: 32,
        end_sec: 48,
        text_en:
          'One small blocker: I am waiting for final confirmation on the email reminder timing.',
        text_vi:
          'Có một điểm vướng nhỏ: mình đang chờ xác nhận cuối về khung giờ gửi email nhắc học.',
        focus_words: ['blocker', 'confirmation'],
      },
      {
        start_sec: 48,
        end_sec: 65,
        text_en:
          'If we align on that before lunch, we are still on track to meet Friday’s release deadline.',
        text_vi:
          'Nếu chúng ta chốt xong trước giờ trưa, cả nhóm vẫn đúng tiến độ kịp hạn phát hành thứ Sáu.',
        focus_words: ['align on', 'on track', 'deadline'],
      },
      {
        start_sec: 65,
        end_sec: 82,
        text_en: 'I will keep everyone in the loop in the project channel once testing finishes.',
        text_vi: 'Mình sẽ cập nhật cho mọi người trên kênh dự án ngay khi kiểm thử xong.',
        focus_words: ['keep in the loop', 'testing'],
      },
    ],
    questions: [
      {
        id: 'q1',
        prompt_en: 'What did the speaker finish yesterday?',
        prompt_vi: 'Người nói đã hoàn thành việc gì hôm qua?',
        options: [
          'Onboarding copy review',
          'Mobile navigation fixes',
          'Email reminder setup',
          'Friday production release',
        ],
        correct_index: 1,
        explanation_vi: 'Đoạn đầu nêu "Yesterday I wrapped up the mobile navigation fixes".',
      },
      {
        id: 'q2',
        prompt_en: 'What is currently blocking the speaker?',
        prompt_vi: 'Điều gì đang làm vướng tiến độ của người nói?',
        options: [
          'Missing staging server',
          'Waiting for email reminder timing confirmation',
          'Design team is on leave',
          'Audio recording failure',
        ],
        correct_index: 1,
        explanation_vi:
          'Người nói nêu blocker là "waiting for final confirmation on the email reminder timing".',
      },
      {
        id: 'q3',
        prompt_en: 'When is the target release deadline?',
        prompt_vi: 'Hạn phát hành dự kiến vào ngày nào?',
        options: ['Monday', 'Wednesday', 'Thursday', 'Friday'],
        correct_index: 3,
        explanation_vi: 'Câu thứ tư nhắc "meet Friday’s release deadline".',
      },
    ],
  },
  {
    video_key: 'b1-hotel-issue-handling',
    title: 'Handling a Hotel Room Issue Calmly',
    title_vi: 'Trao đổi bình tĩnh khi phòng khách sạn gặp sự cố điều hòa',
    cefr_level: 'B1',
    topic: 'Du lịch & Dịch vụ',
    duration_seconds: 85,
    speaker_accent: 'UK',
    source_url: null,
    segments: [
      {
        start_sec: 0,
        end_sec: 16,
        text_en:
          'Excuse me, I checked into room 508 an hour ago, and I noticed the air conditioning is not cooling.',
        text_vi:
          'Xin lỗi, tôi vừa nhận phòng 508 cách đây một tiếng và thấy điều hòa không làm mát.',
        focus_words: ['checked into', 'air conditioning'],
      },
      {
        start_sec: 16,
        end_sec: 34,
        text_en:
          'I am very sorry for the inconvenience. Have you tried resetting the thermostat near the door?',
        text_vi:
          'Tôi rất xin lỗi vì sự bất tiện này. Bạn đã thử đặt lại bộ chỉnh nhiệt gần cửa chưa ạ?',
        focus_words: ['inconvenience', 'thermostat'],
      },
      {
        start_sec: 34,
        end_sec: 50,
        text_en: 'Yes, I lowered it to twenty degrees, yet the fan only blows warm air.',
        text_vi: 'Rồi ạ, tôi đã hạ xuống 20 độ nhưng quạt chỉ thổi ra hơi ấm.',
        focus_words: ['lowered', 'warm air'],
      },
      {
        start_sec: 50,
        end_sec: 68,
        text_en:
          'Let me send a technician right away, or we can move you to a quiet room on the seventh floor.',
        text_vi:
          'Để tôi cử kỹ thuật viên lên ngay, hoặc chúng tôi có thể đổi cho bạn sang phòng yên tĩnh ở tầng 7.',
        focus_words: ['technician', 'right away'],
      },
      {
        start_sec: 68,
        end_sec: 85,
        text_en:
          'Moving to the seventh floor sounds great, since I have an early call tomorrow morning.',
        text_vi: 'Đổi lên tầng 7 thì tuyệt quá, vì sáng mai tôi có cuộc gọi sớm.',
        focus_words: ['sounds great', 'early call'],
      },
    ],
    questions: [
      {
        id: 'q1',
        prompt_en: 'What is the problem in room 508?',
        prompt_vi: 'Phòng 508 gặp vấn đề gì?',
        options: [
          'Wi-Fi is disconnected',
          'Air conditioning blows warm air',
          'Hot water is missing',
          'Door key card stopped working',
        ],
        correct_index: 1,
        explanation_vi: 'Khách báo "the air conditioning is not cooling" và "only blows warm air".',
      },
      {
        id: 'q2',
        prompt_en: 'Which solution does the guest choose?',
        prompt_vi: 'Khách chọn phương án giải quyết nào?',
        options: [
          'Waiting for a technician overnight',
          'Moving to a room on the seventh floor',
          'Requesting a full refund',
          'Opening the window',
        ],
        correct_index: 1,
        explanation_vi:
          'Khách đồng ý chuyển sang phòng tầng 7 ("Moving to the seventh floor sounds great").',
      },
      {
        id: 'q3',
        prompt_en: 'Why does the guest prefer a quick room change?',
        prompt_vi: 'Vì sao khách muốn đổi phòng nhanh?',
        options: [
          'They have an early morning call',
          'They are checking out tonight',
          'Their friends stay on floor seven',
          'They want a larger desk',
        ],
        correct_index: 0,
        explanation_vi: 'Khách giải thích "since I have an early call tomorrow morning".',
      },
    ],
  },
  {
    video_key: 'b2-sustainable-cities-talk',
    title: 'How Urban Trees Cool Overheated Cities',
    title_vi: 'Cây xanh đô thị giúp hạ nhiệt thành phố như thế nào (IELTS Listening)',
    cefr_level: 'B2',
    topic: 'IELTS / Môi trường',
    duration_seconds: 96,
    speaker_accent: 'UK',
    source_url: null,
    segments: [
      {
        start_sec: 0,
        end_sec: 19,
        text_en:
          'As megacities expand, dark concrete roads absorb sunlight and trap heat long after sunset.',
        text_vi:
          'Khi các siêu đô thị mở rộng, mặt đường bê tông tối màu hấp thụ nắng và giữ nhiệt rất lâu sau hoàng hôn.',
        focus_words: ['expand', 'absorb', 'trap heat'],
      },
      {
        start_sec: 19,
        end_sec: 38,
        text_en:
          'Urban planners call this the heat island effect, which can raise downtown temperatures by four degrees.',
        text_vi:
          'Các nhà quy hoạch gọi đây là hiệu ứng đảo nhiệt, có thể làm nhiệt độ trung tâm tăng thêm bốn độ.',
        focus_words: ['heat island effect', 'raise'],
      },
      {
        start_sec: 38,
        end_sec: 58,
        text_en:
          'Planting dense street canopies offers an economical way to mitigate extreme summer heatwaves.',
        text_vi:
          'Trồng tán cây xanh dày dọc tuyến phố là cách tiết kiệm để giảm thiểu các đợt nắng nóng cực đoan mùa hè.',
        focus_words: ['economical', 'mitigate', 'heatwaves'],
      },
      {
        start_sec: 58,
        end_sec: 77,
        text_en:
          'Besides providing shade, trees cool surrounding air through natural evaporation from their leaves.',
        text_vi:
          'Bên cạnh việc tạo bóng mát, cây còn làm mát không khí xung quanh nhờ quá trình bay hơi tự nhiên từ lá.',
        focus_words: ['besides', 'evaporation'],
      },
      {
        start_sec: 77,
        end_sec: 96,
        text_en:
          'Cities that allocate funding to green corridors often see lower electricity demand during peak afternoons.',
        text_vi:
          'Những thành phố phân bổ ngân sách cho hành lang xanh thường ghi nhận nhu cầu điện giảm vào giờ cao điểm buổi chiều.',
        focus_words: ['allocate', 'corridors', 'peak'],
      },
    ],
    questions: [
      {
        id: 'q1',
        prompt_en: 'By how much can the heat island effect increase downtown temperatures?',
        prompt_vi: 'Hiệu ứng đảo nhiệt có thể làm nhiệt độ trung tâm tăng thêm bao nhiêu?',
        options: ['One degree', 'Two degrees', 'Four degrees', 'Ten degrees'],
        correct_index: 2,
        explanation_vi: 'Đoạn 2 nêu rõ "raise downtown temperatures by four degrees".',
      },
      {
        id: 'q2',
        prompt_en: 'Besides shade, how else do trees cool city air?',
        prompt_vi: 'Ngoài bóng mát, cây còn làm mát không khí bằng cơ chế nào?',
        options: [
          'Reflecting moonlight',
          'Natural evaporation from leaves',
          'Blocking ocean winds',
          'Warming asphalt surfaces',
        ],
        correct_index: 1,
        explanation_vi: 'Đoạn 4 giải thích "through natural evaporation from their leaves".',
      },
      {
        id: 'q3',
        prompt_en: 'What economic benefit do green corridors bring during peak afternoons?',
        prompt_vi: 'Hành lang xanh mang lại lợi ích nào vào buổi chiều cao điểm?',
        options: [
          'Higher bus ticket prices',
          'Lower electricity demand',
          'Faster road construction',
          'Longer office hours',
        ],
        correct_index: 1,
        explanation_vi:
          'Đoạn cuối nêu "often see lower electricity demand during peak afternoons".',
      },
    ],
  },
  {
    video_key: 'b2-client-negotiation-brief',
    title: 'Negotiating Scope & Timeline with a Client',
    title_vi: 'Đàm phán phạm vi công việc và thời gian giao hàng với khách hàng',
    cefr_level: 'B2',
    topic: 'Kinh doanh & Đàm phán',
    duration_seconds: 92,
    speaker_accent: 'US',
    source_url: null,
    segments: [
      {
        start_sec: 0,
        end_sec: 18,
        text_en:
          'Thank you for sharing the additional reporting requirements—we completely understand why they matter.',
        text_vi:
          'Cảm ơn anh đã chia sẻ thêm các yêu cầu báo cáo—chúng tôi hoàn toàn hiểu vì sao chúng quan trọng.',
        focus_words: ['additional', 'requirements'],
      },
      {
        start_sec: 18,
        end_sec: 36,
        text_en:
          'Having said that, adding custom analytics right now would affect our original launch date.',
        text_vi:
          'Tuy nói vậy nhưng việc thêm bảng phân tích tùy chỉnh lúc này sẽ ảnh hưởng ngày ra mắt ban đầu.',
        focus_words: ['having said that', 'affect'],
      },
      {
        start_sec: 36,
        end_sec: 55,
        text_en:
          'From our perspective, a sensible compromise is delivering the core dashboard on schedule in phase one.',
        text_vi:
          'Theo góc nhìn của chúng tôi, phương án dung hòa hợp lý là giao bảng điều khiển lõi đúng hẹn ở giai đoạn một.',
        focus_words: ['sensible', 'compromise', 'on schedule'],
      },
      {
        start_sec: 55,
        end_sec: 74,
        text_en:
          'We can then roll out the export filters two weeks later without sacrificing reliability.',
        text_vi:
          'Sau đó chúng tôi triển khai bộ lọc xuất dữ liệu hai tuần kế tiếp mà không đánh đổi độ ổn định.',
        focus_words: ['roll out', 'sacrificing reliability'],
      },
      {
        start_sec: 74,
        end_sec: 92,
        text_en: 'Does that phased approach align with your internal stakeholder review?',
        text_vi:
          'Cách triển khai theo giai đoạn đó có khớp với lịch rà soát nội bộ bên anh không ạ?',
        focus_words: ['phased approach', 'align with', 'stakeholder'],
      },
    ],
    questions: [
      {
        id: 'q1',
        prompt_en: 'What risk does adding custom analytics immediately create?',
        prompt_vi: 'Việc thêm tính năng phân tích ngay lập tức gây ra rủi ro gì?',
        options: [
          'It doubles server storage',
          'It affects the original launch date',
          'It removes user accounts',
          'It cancels phase two',
        ],
        correct_index: 1,
        explanation_vi: 'Đoạn 2 chỉ rõ "would affect our original launch date".',
      },
      {
        id: 'q2',
        prompt_en: 'When would the export filters be rolled out under the proposal?',
        prompt_vi: 'Bộ lọc xuất dữ liệu sẽ ra mắt khi nào theo đề xuất?',
        options: ['The same afternoon', 'Two weeks later', 'Next quarter', 'In six months'],
        correct_index: 1,
        explanation_vi: 'Đoạn 4 nêu "roll out the export filters two weeks later".',
      },
      {
        id: 'q3',
        prompt_en: 'What quality does the speaker refuse to compromise?',
        prompt_vi: 'Người nói không muốn đánh đổi yếu tố nào?',
        options: ['Reliability', 'Color palette', 'Marketing budget', 'Meeting length'],
        correct_index: 0,
        explanation_vi: 'Đoạn 4 nhấn mạnh "without sacrificing reliability".',
      },
    ],
  },
  {
    video_key: 'c1-ai-education-debate',
    title: 'Will AI Tutors Replace or Amplify Human Mentors?',
    title_vi: 'Tranh luận học thuật: Gia sư AI thay thế hay khuếch đại vai trò giáo viên?',
    cefr_level: 'C1',
    topic: 'IELTS / Giáo dục & Công nghệ',
    duration_seconds: 105,
    speaker_accent: 'UK',
    source_url: null,
    segments: [
      {
        start_sec: 0,
        end_sec: 21,
        text_en:
          'While automated tools excel at rapid drills, genuine language mastery still hinges on human nuance.',
        text_vi:
          'Dù các công cụ tự động xuất sắc ở bài luyện tốc độ cao, làm chủ ngôn ngữ thực thụ vẫn dựa vào sắc thái con người.',
        focus_words: ['excel at', 'hinges on', 'nuance'],
      },
      {
        start_sec: 21,
        end_sec: 42,
        text_en:
          'A prime example of this is tone calibration: knowing when a phrase sounds blunt rather than concise.',
        text_vi:
          'Ví dụ điển hình là điều chỉnh sắc thái: biết khi nào một câu nghe cộc lốc thay vì súc tích.',
        focus_words: ['calibration', 'blunt', 'concise'],
      },
      {
        start_sec: 42,
        end_sec: 63,
        text_en:
          'On the other hand, dismissing AI altogether overlooks its capacity to provide judgment-free daily rehearsal.',
        text_vi:
          'Mặt khác, bác bỏ hoàn toàn AI sẽ bỏ lỡ khả năng giúp người học tập nói hằng ngày không áp lực bị đánh giá.',
        focus_words: ['dismissing', 'overlooks', 'judgment-free'],
      },
      {
        start_sec: 63,
        end_sec: 84,
        text_en:
          'When software handles spaced repetition and error logging, human mentors can focus on deeper discourse.',
        text_vi:
          'Khi phần mềm lo việc ôn tập ngắt quãng và ghi nhận lỗi, giáo viên có thể tập trung vào lập luận sâu hơn.',
        focus_words: ['error logging', 'discourse'],
      },
      {
        start_sec: 84,
        end_sec: 105,
        text_en:
          'In practical terms, the strongest classrooms strike a deliberate balance between instant practice and personal coaching.',
        text_vi:
          'Trên thực tế, mô hình học hiệu quả nhất đạt cân bằng chủ đích giữa luyện tập tức thì và kèm cặp cá nhân.',
        focus_words: ['deliberate balance', 'personal coaching'],
      },
    ],
    questions: [
      {
        id: 'q1',
        prompt_en: 'What example does the speaker give for human nuance?',
        prompt_vi: 'Người nói nêu ví dụ nào cho sắc thái giao tiếp con người?',
        options: [
          'Spelling irregular verbs',
          'Distinguishing blunt vs concise tone',
          'Memorizing dictionary IPA',
          'Timing a multiple-choice quiz',
        ],
        correct_index: 1,
        explanation_vi:
          'Đoạn 2 nhắc "tone calibration: knowing when a phrase sounds blunt rather than concise".',
      },
      {
        id: 'q2',
        prompt_en: 'What advantage of AI practice does the speaker acknowledge?',
        prompt_vi: 'Người nói ghi nhận lợi thế nào của luyện tập cùng AI?',
        options: [
          'Judgment-free daily rehearsal',
          'Eliminating all homework',
          'Replacing exam rubrics',
          'Shorter course semesters',
        ],
        correct_index: 0,
        explanation_vi: 'Đoạn 3 nêu "provide judgment-free daily rehearsal".',
      },
      {
        id: 'q3',
        prompt_en: 'What is the speaker’s main conclusion?',
        prompt_vi: 'Kết luận chính của người nói là gì?',
        options: [
          'AI will replace teachers completely',
          'Schools should ban digital drills',
          'Combine instant AI practice with personal human coaching',
          'Only advanced learners benefit from mentors',
        ],
        correct_index: 2,
        explanation_vi:
          'Đoạn cuối kết luận cần "strike a deliberate balance between instant practice and personal coaching".',
      },
    ],
  },
  {
    video_key: 'c1-bias-talk',
    title: 'Recognizing Confirmation Bias in Everyday Decisions',
    title_vi: 'Nhận diện thiên kiến xác nhận khi đưa ra quyết định hằng ngày',
    cefr_level: 'C1',
    topic: 'Tâm lý & Tư duy phản biện',
    duration_seconds: 100,
    speaker_accent: 'US',
    source_url: null,
    segments: [
      {
        start_sec: 0,
        end_sec: 20,
        text_en:
          'Even analytical thinkers tend to seek out evidence that confirms what they already believe.',
        text_vi:
          'Ngay cả những người tư duy phân tích cũng có xu hướng tìm kiếm bằng chứng củng cố điều họ vốn tin.',
        focus_words: ['seek out', 'confirms'],
      },
      {
        start_sec: 20,
        end_sec: 40,
        text_en:
          'Psychologists refer to this mental shortcut as confirmation bias, and it subtly shapes hiring and investing.',
        text_vi:
          'Các nhà tâm lý gọi lối tắt tư duy này là thiên kiến xác nhận, thứ âm thầm chi phối cả tuyển dụng lẫn đầu tư.',
        focus_words: ['mental shortcut', 'confirmation bias', 'subtly'],
      },
      {
        start_sec: 40,
        end_sec: 60,
        text_en:
          'Rather than questioning our assumptions, we often scrutinize opposing viewpoints far more harshly.',
        text_vi:
          'Thay vì chất vấn giả định của chính mình, ta thường soi xét các quan điểm trái chiều khắt khe hơn nhiều.',
        focus_words: ['assumptions', 'scrutinize', 'harshly'],
      },
      {
        start_sec: 60,
        end_sec: 80,
        text_en:
          'One practical safeguard is inviting a colleague to argue the strongest counter-case before finalizing a plan.',
        text_vi:
          'Một biện pháp phòng ngừa thực tế là mời đồng nghiệp phản biện mạnh nhất trước khi chốt kế hoạch.',
        focus_words: ['safeguard', 'counter-case'],
      },
      {
        start_sec: 80,
        end_sec: 100,
        text_en:
          'Over time, deliberately testing blind spots leads to more resilient strategies and clearer judgment.',
        text_vi:
          'Theo thời gian, chủ động kiểm tra điểm mù giúp tạo ra chiến lược vững vàng và phán đoán sáng suốt hơn.',
        focus_words: ['blind spots', 'resilient', 'judgment'],
      },
    ],
    questions: [
      {
        id: 'q1',
        prompt_en: 'How does the speaker describe confirmation bias?',
        prompt_vi: 'Người nói mô tả thiên kiến xác nhận là gì?',
        options: [
          'A memory lapse under stress',
          'A mental shortcut seeking confirming evidence',
          'A lack of quantitative training',
          'An emotional reaction to deadlines',
        ],
        correct_index: 1,
        explanation_vi:
          'Đoạn 1–2 định nghĩa đây là "mental shortcut" khiến ta tìm bằng chứng củng cố niềm tin sẵn có.',
      },
      {
        id: 'q2',
        prompt_en: 'What safeguard does the speaker recommend before finalizing a plan?',
        prompt_vi: 'Người nói gợi ý biện pháp phòng ngừa nào trước khi chốt kế hoạch?',
        options: [
          'Delaying the launch by a month',
          'Inviting a colleague to present the strongest counter-case',
          'Running an anonymous vote only',
          'Avoiding written documentation',
        ],
        correct_index: 1,
        explanation_vi: 'Đoạn 4 nêu "inviting a colleague to argue the strongest counter-case".',
      },
      {
        id: 'q3',
        prompt_en: 'What is the long-term benefit of testing blind spots?',
        prompt_vi: 'Lợi ích lâu dài của việc kiểm tra điểm mù là gì?',
        options: [
          'More resilient strategies and clearer judgment',
          'Shorter daily meetings',
          'Fewer team members needed',
          'Guaranteed zero errors',
        ],
        correct_index: 0,
        explanation_vi:
          'Đoạn 5 kết luận "leads to more resilient strategies and clearer judgment".',
      },
    ],
  },
];

const CURATED_VIDEO_DRILL_MAP = new Map<string, CuratedVideoDrill>(
  CURATED_VIDEO_DRILLS.map((clip) => [clip.video_key, clip]),
);

export function listCuratedVideoDrills(cefrLevel?: StudioCefrLevel): readonly CuratedVideoDrill[] {
  if (!cefrLevel) return CURATED_VIDEO_DRILLS;
  return CURATED_VIDEO_DRILLS.filter((clip) => clip.cefr_level === cefrLevel);
}

export function findCuratedVideoDrill(videoKey: string): CuratedVideoDrill | null {
  return CURATED_VIDEO_DRILL_MAP.get(videoKey.trim()) ?? null;
}

function normalizeWordsForShadowing(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0);
}

export function computeShadowingWordSimilarity(
  expectedEn: string,
  spokenEn: string,
): {
  match_pct: number;
  matched_words: string[];
  missed_words: string[];
} {
  const expectedWords = normalizeWordsForShadowing(expectedEn);
  const spokenCounts = new Map<string, number>();
  for (const w of normalizeWordsForShadowing(spokenEn)) {
    spokenCounts.set(w, (spokenCounts.get(w) ?? 0) + 1);
  }

  if (expectedWords.length === 0) {
    return { match_pct: 100, matched_words: [], missed_words: [] };
  }

  const matched: string[] = [];
  const missed: string[] = [];
  for (const word of expectedWords) {
    const remaining = spokenCounts.get(word) ?? 0;
    if (remaining > 0) {
      spokenCounts.set(word, remaining - 1);
      matched.push(word);
    } else {
      missed.push(word);
    }
  }

  return {
    match_pct: Math.round((matched.length / expectedWords.length) * 100),
    matched_words: matched,
    missed_words: missed,
  };
}

export function isValidVideoMode(value: string): value is VideoDrillMode {
  return (VIDEO_DRILL_MODES as readonly string[]).includes(value);
}
