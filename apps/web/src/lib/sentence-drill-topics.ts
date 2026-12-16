import type { SentenceDrillItem, SentenceDrillMode } from '../sentence-drill-studio';
import { extractSentenceOrderTokens } from './sentence-drill-utils';

export type SentenceTopicLevel = 'beginner' | 'intermediate' | 'advanced';

export interface SentenceTopicLevelMeta {
  readonly id: SentenceTopicLevel;
  readonly label: string;
  readonly cefr: string;
  readonly description: string;
}

const LEVEL_META_BY_ID: Record<SentenceTopicLevel, SentenceTopicLevelMeta> = {
  beginner: {
    id: 'beginner',
    label: 'Làm quen',
    cefr: 'A1–A2',
    description: 'Câu ngắn 4–7 từ, tập nghe tách từ và phản xạ cơ bản.',
  },
  intermediate: {
    id: 'intermediate',
    label: 'Trung cấp',
    cefr: 'B1',
    description: 'Câu 8–12 từ, ghép cụm tự nhiên trong giao tiếp hằng ngày.',
  },
  advanced: {
    id: 'advanced',
    label: 'Nâng cao',
    cefr: 'B2+',
    description: 'Câu 12–18 từ, diễn đạt mạch lạc và tự nhiên theo ngữ cảnh.',
  },
};

export const SENTENCE_TOPIC_LEVELS: readonly SentenceTopicLevelMeta[] = [
  LEVEL_META_BY_ID.beginner,
  LEVEL_META_BY_ID.intermediate,
  LEVEL_META_BY_ID.advanced,
];

export interface CuratedTopicSentence {
  readonly id: string;
  readonly english: string;
  readonly vietnamese: string;
  readonly focusTag:
    | 'Thì động từ'
    | 'Mạo từ (a/an/the)'
    | 'Giới từ'
    | 'Cấu trúc câu'
    | 'Từ vựng'
    | 'Phát âm'
    | 'Mạch lạc & liên kết';
  readonly hint: string;
}

export interface SentenceDrillTopic {
  readonly id: string;
  readonly number: string;
  readonly titleEn: string;
  readonly titleVi: string;
  readonly descriptionVi: string;
  readonly levels: Record<SentenceTopicLevel, readonly CuratedTopicSentence[]>;
}

type RawSentenceTuple = readonly [
  english: string,
  vietnamese: string,
  focusTag: CuratedTopicSentence['focusTag'],
  hint: string,
];

function buildTier(
  topicId: string,
  level: SentenceTopicLevel,
  rows: readonly RawSentenceTuple[],
): readonly CuratedTopicSentence[] {
  return rows.map(([english, vietnamese, focusTag, hint], idx) => ({
    id: `${topicId}:${level}:${idx + 1}`,
    english,
    vietnamese,
    focusTag,
    hint,
  }));
}

export const SENTENCE_DRILL_TOPICS: readonly SentenceDrillTopic[] = [
  {
    id: 'everyday-questions',
    number: '01',
    titleEn: 'Everyday Questions',
    titleVi: 'Câu hỏi thường gặp',
    descriptionVi:
      'Luyện câu hỏi thông dụng, câu hỏi đuôi, hỏi lại cho rõ và cách trả lời tự nhiên trong đời sống.',
    levels: {
      beginner: buildTier('everyday-questions', 'beginner', [
        [
          'Where do you live now?',
          'Bây giờ bạn sống ở đâu?',
          'Cấu trúc câu',
          'Dùng trợ động từ do trước chủ ngữ you.',
        ],
        [
          'What time does the bus leave?',
          'Xe buýt khởi hành lúc mấy giờ?',
          'Thì động từ',
          'Chủ ngữ số ít the bus đi với does.',
        ],
        [
          'How far is the train station?',
          'Ga tàu cách đây bao xa?',
          'Cấu trúc câu',
          'How far dùng để hỏi khoảng cách.',
        ],
        [
          'Do you have any brothers?',
          'Bạn có anh hoặc em trai không?',
          'Từ vựng',
          'Dùng any trong câu hỏi số nhiều.',
        ],
        [
          'Can you speak a little slower?',
          'Bạn nói chậm hơn một chút được không?',
          'Cấu trúc câu',
          'Sau Can là động từ nguyên mẫu.',
        ],
        [
          'How much does this ticket cost?',
          'Vé này giá bao nhiêu tiền?',
          'Thì động từ',
          'How much + does + danh từ số ít + cost.',
        ],
        [
          'Which floor is the office on?',
          'Văn phòng nằm ở tầng nào vậy?',
          'Giới từ',
          'Tầng lầu đi với giới từ on.',
        ],
        [
          'Are you free this afternoon?',
          'Chiều nay bạn có rảnh không?',
          'Cấu trúc câu',
          'Đảo Are lên đầu câu với tính từ free.',
        ],
        [
          'Who is waiting at the door?',
          'Ai đang chờ ở ngoài cửa vậy?',
          'Thì động từ',
          'Who làm chủ ngữ chia động từ số ít is.',
        ],
        [
          'Why did you leave so early?',
          'Sao bạn rời đi sớm thế?',
          'Thì động từ',
          'Quá khứ đơn dùng did + nguyên mẫu leave.',
        ],
      ]),
      intermediate: buildTier('everyday-questions', 'intermediate', [
        [
          'Could you tell me where the nearest pharmacy is?',
          'Bạn có thể chỉ giúp mình hiệu thuốc gần nhất ở đâu không?',
          'Cấu trúc câu',
          'Câu hỏi gián tiếp giữ trật tự chủ ngữ trước động từ (pharmacy is).',
        ],
        [
          'How long have you been working in this city?',
          'Bạn đã làm việc ở thành phố này được bao lâu rồi?',
          'Thì động từ',
          'How long + have been + V-ing cho hành động kéo dài tới hiện tại.',
        ],
        [
          'You have met our new manager before, haven’t you?',
          'Bạn từng gặp quản lý mới của chúng ta rồi đúng không?',
          'Cấu trúc câu',
          'Câu hỏi đuôi lấy ngược lại trợ động từ have → haven’t you.',
        ],
        [
          'What made you decide to switch to remote work?',
          'Điều gì khiến bạn quyết định chuyển sang làm việc từ xa?',
          'Cấu trúc câu',
          'make someone + V nguyên mẫu (decide).',
        ],
        [
          'Do you happen to know when the cafe opens?',
          'Bạn có tình cờ biết quán cà phê mở cửa lúc mấy giờ không?',
          'Cấu trúc câu',
          'Do you happen to know giúp hỏi lịch sự hơn.',
        ],
        [
          'How often do you usually visit your hometown?',
          'Bạn thường về thăm quê bao lâu một lần?',
          'Thì động từ',
          'How often hỏi tần suất với thì hiện tại đơn.',
        ],
        [
          'Would you mind explaining that last point again?',
          'Bạn có phiền giải thích lại ý cuối cùng đó không?',
          'Cấu trúc câu',
          'Sau Would you mind dùng V-ing (explaining).',
        ],
        [
          'Which route takes less time during rush hour?',
          'Tuyến đường nào mất ít thời gian hơn vào giờ cao điểm?',
          'Giới từ',
          'during rush hour nghĩa là trong khung giờ cao điểm.',
        ],
        [
          'Have you had a chance to read my message yet?',
          'Bạn đã kịp đọc tin nhắn của mình chưa?',
          'Thì động từ',
          'Hiện tại hoàn thành đi với yet ở cuối câu hỏi.',
        ],
        [
          'What kind of music helps you focus while studying?',
          'Thể loại nhạc nào giúp bạn tập trung khi học?',
          'Mạch lạc & liên kết',
          'while + V-ing rút gọn mệnh đề cùng chủ ngữ.',
        ],
      ]),
      advanced: buildTier('everyday-questions', 'advanced', [
        [
          'Would you happen to know whether the deadline has been pushed back?',
          'Bạn có tình cờ biết liệu hạn chót đã bị lùi lại chưa?',
          'Cấu trúc câu',
          'Câu hỏi gián tiếp dạng có/không dùng whether + bị động has been pushed back.',
        ],
        [
          'What factors should we weigh carefully before committing to a long-term lease?',
          'Chúng ta nên cân nhắc kỹ những yếu tố nào trước khi ký hợp đồng thuê dài hạn?',
          'Giới từ',
          'commit to + danh từ/V-ing nghĩa là cam kết gắn bó.',
        ],
        [
          'How do you usually double-check whether someone truly understood your instructions?',
          'Bạn thường kiểm tra lại bằng cách nào để biết ai đó thực sự hiểu hướng dẫn của mình?',
          'Mạch lạc & liên kết',
          'double-check whether mở mệnh đề nghi vấn gián tiếp.',
        ],
        [
          'Could you clarify what you meant by adjusting the scope after launch?',
          'Bạn có thể làm rõ ý của bạn khi nói về việc điều chỉnh phạm vi sau khi ra mắt không?',
          'Cấu trúc câu',
          'clarify what you meant by + V-ing.',
        ],
        [
          'Why do people tend to underestimate how long routine tasks actually take?',
          'Tại sao mọi người hay đánh giá thấp thời gian thực tế của những việc thường ngày?',
          'Cấu trúc câu',
          'tend to + V và mệnh đề phụ how long + S + V.',
        ],
        [
          'How would you handle a situation where two teammates strongly disagree on priorities?',
          'Bạn sẽ xử lý ra sao trong tình huống hai đồng đội bất đồng mạnh về thứ tự ưu tiên?',
          'Giới từ',
          'disagree on + vấn đề đang tranh luận.',
        ],
        [
          'To what extent has flexible scheduling improved your work-life balance this year?',
          'Lịch làm việc linh hoạt đã cải thiện cân bằng cuộc sống của bạn năm nay tới mức nào?',
          'Mạch lạc & liên kết',
          'To what extent dùng để hỏi mức độ trang trọng.',
        ],
        [
          'Wouldn’t it be more practical to test the prototype with five real users first?',
          'Chẳng phải thử bản mẫu với năm người dùng thật trước sẽ thực tế hơn sao?',
          'Cấu trúc câu',
          'Câu hỏi phủ định Wouldn’t it be... dùng để gợi ý lịch sự.',
        ],
        [
          'What gave you the impression that the client was hesitant about our proposal?',
          'Điều gì khiến bạn có cảm giác khách hàng đang do dự về đề xuất của chúng ta?',
          'Giới từ',
          'hesitant about + danh từ/V-ing.',
        ],
        [
          'If you could redesign your morning schedule from scratch, what would you change first?',
          'Nếu bạn có thể thiết kế lại lịch buổi sáng từ đầu, bạn sẽ đổi điều gì trước tiên?',
          'Thì động từ',
          'Câu điều kiện loại 2: If + V2/could, would + V.',
        ],
      ]),
    },
  },
  {
    id: 'invitations-plans',
    number: '02',
    titleEn: 'Invitations & Plans',
    titleVi: 'Mời & lên kế hoạch',
    descriptionVi:
      'Rủ đi chơi, mời dự tiệc, nhận lời, từ chối lịch sự, chốt thời gian và đổi lịch hẹn.',
    levels: {
      beginner: buildTier('invitations-plans', 'beginner', [
        [
          'Would you like to grab coffee?',
          'Bạn có muốn đi uống cà phê không?',
          'Cấu trúc câu',
          'Would you like to + V là cách mời lịch sự.',
        ],
        [
          'Let’s meet at six o’clock.',
          'Hãy gặp nhau lúc sáu giờ nhé.',
          'Giới từ',
          'Giờ cụ thể luôn đi với giới từ at.',
        ],
        [
          'I would love to join you.',
          'Mình rất muốn tham gia cùng bạn.',
          'Cấu trúc câu',
          'would love to + V để nhận lời nhiệt tình.',
        ],
        [
          'Sorry, I have plans tonight.',
          'Xin lỗi, tối nay mình có kế hoạch rồi.',
          'Từ vựng',
          'have plans nghĩa là đã có lịch hẹn trước.',
        ],
        [
          'Are you free on Saturday morning?',
          'Sáng thứ Bảy bạn có rảnh không?',
          'Giới từ',
          'Thứ trong tuần + buổi dùng giới từ on.',
        ],
        [
          'Shall we try the new restaurant?',
          'Chúng ta thử nhà hàng mới nhé?',
          'Cấu trúc câu',
          'Shall we + V dùng để rủ rê nhẹ nhàng.',
        ],
        [
          'Let’s watch a movie after work.',
          'Tan làm rồi mình đi xem phim nhé.',
          'Mạo từ (a/an/the)',
          'a movie dùng mạo từ a cho danh từ đếm được số ít.',
        ],
        [
          'Can we move it to Sunday?',
          'Mình dời sang Chủ nhật được không?',
          'Giới từ',
          'move something to + mốc thời gian mới.',
        ],
        [
          'I will text you the address.',
          'Mình sẽ nhắn địa chỉ cho bạn nhé.',
          'Thì động từ',
          'will + V diễn tả lời hứa ngay lúc nói.',
        ],
        [
          'See you outside the main gate.',
          'Hẹn gặp bạn bên ngoài cổng chính nhé.',
          'Mạo từ (a/an/the)',
          'the main gate xác định cổng chính cụ thể.',
        ],
      ]),
      intermediate: buildTier('invitations-plans', 'intermediate', [
        [
          'We are planning a small dinner this Friday if you want to come.',
          'Bọn mình định ăn tối nhẹ thứ Sáu này, bạn muốn qua cùng không?',
          'Thì động từ',
          'Hiện tại tiếp diễn diễn tả kế hoạch đã lên lịch sẵn.',
        ],
        [
          'I would love to make it, but I have a family commitment.',
          'Mình rất muốn tới nhưng tối đó mình có việc gia đình rồi.',
          'Mạch lạc & liên kết',
          'make it trong văn nói nghĩa là sắp xếp đến dự được.',
        ],
        [
          'How about meeting halfway so neither of us has to drive far?',
          'Hay mình hẹn ở điểm giữa để cả hai khỏi phải lái xe xa nhé?',
          'Cấu trúc câu',
          'How about + V-ing dùng để đề xuất phương án.',
        ],
        [
          'Something came up at work, so could we reschedule for next week?',
          'Ở chỗ làm có việc đột xuất, mình dời sang tuần sau được không?',
          'Từ vựng',
          'Something came up là cụm tự nhiên chỉ việc phát sinh bất ngờ.',
        ],
        [
          'Let’s book the table early before the weekend rush starts.',
          'Mình đặt bàn sớm trước khi cuối tuần đông khách nhé.',
          'Mạch lạc & liên kết',
          'before + mệnh đề hiện tại đơn chỉ mốc thời gian tương lai.',
        ],
        [
          'Feel free to bring a friend along if you do not want to go alone.',
          'Cứ thoải mái rủ thêm một người bạn đi cùng nếu bạn không muốn đi một mình.',
          'Cấu trúc câu',
          'Feel free to + V thể hiện sự cởi mở.',
        ],
        [
          'I can pick you up around seven right in front of your building.',
          'Mình có thể đón bạn khoảng bảy giờ ngay trước tòa nhà của bạn.',
          'Giới từ',
          'in front of chỉ vị trí phía trước.',
        ],
        [
          'Let me check my calendar and get back to you before noon.',
          'Để mình kiểm tra lịch rồi báo lại bạn trước buổi trưa nhé.',
          'Từ vựng',
          'get back to someone nghĩa là phản hồi lại sau.',
        ],
        [
          'If the weather clears up, we could go hiking near the lake.',
          'Nếu trời quang đãng hơn, mình có thể đi leo núi gần hồ.',
          'Thì động từ',
          'Câu điều kiện kết hợp hiện tại đơn và could gợi ý linh hoạt.',
        ],
        [
          'Count me in for Saturday, just tell me what snacks to bring.',
          'Cho mình đăng ký suất thứ Bảy nhé, cứ bảo mình cần mang đồ ăn vặt gì.',
          'Từ vựng',
          'Count me in nghĩa là tính thêm phần mình với.',
        ],
      ]),
      advanced: buildTier('invitations-plans', 'advanced', [
        [
          'I really appreciate the invitation, though I am already double-booked for Thursday evening.',
          'Mình rất cảm ơn lời mời, nhưng tối thứ Năm mình lỡ trùng hai lịch mất rồi.',
          'Mạch lạc & liên kết',
          'though nối hai vế tương phản mềm mại hơn but.',
        ],
        [
          'Rather than rushing after work, why don’t we set aside Sunday afternoon to catch up properly?',
          'Thay vì vội vã sau giờ làm, sao mình không dành hẳn chiều Chủ nhật để trò chuyện cho thoải mái?',
          'Cấu trúc câu',
          'Rather than + V-ing, why don’t we + V.',
        ],
        [
          'If we lock in the flights by Friday, we can still grab decent seats together.',
          'Nếu chốt vé máy bay trước thứ Sáu, bọn mình vẫn chọn được chỗ ngồi gần nhau ổn áp.',
          'Từ vựng',
          'lock in nghĩa là chốt chắc kế hoạch hoặc giá vé.',
        ],
        [
          'Let’s pencil in three o’clock for now and confirm once everyone checks their schedule.',
          'Tạm ghi lịch ba giờ trước rồi xác nhận lại sau khi mọi người xem lịch xong nhé.',
          'Từ vựng',
          'pencil in nghĩa là đặt lịch tạm có thể điều chỉnh.',
        ],
        [
          'I hate to bail at the last minute, yet I have come down with a bad cold.',
          'Mình ngại hủy phút chót lắm, nhưng mình vừa bị cảm nặng mất rồi.',
          'Thì động từ',
          'come down with + bệnh nghĩa là bắt đầu mắc bệnh.',
        ],
        [
          'Would it suit you better if we kept the gathering casual instead of booking a formal venue?',
          'Sẽ tiện hơn cho bạn không nếu mình tổ chức buổi gặp gọn nhẹ thay vì đặt nhà hàng trang trọng?',
          'Cấu trúc câu',
          'Would it suit you better if + quá khứ đơn.',
        ],
        [
          'Before we finalize the itinerary, let’s make sure everyone has enough downtime between stops.',
          'Trước khi chốt lịch trình, hãy chắc rằng ai cũng có đủ thời gian nghỉ giữa các chặng.',
          'Mạch lạc & liên kết',
          'finalize the itinerary nghĩa là chốt lịch trình chuyến đi.',
        ],
        [
          'Thanks for thinking of me, and I would definitely love to take a rain check next month.',
          'Cảm ơn đã nhớ tới mình, cho mình hẹn dịp khác vào tháng sau nhé.',
          'Từ vựng',
          'take a rain check dùng khi từ chối lịch sự và hẹn bù lần sau.',
        ],
        [
          'Since traffic gets unpredictable on Friday nights, meeting near the metro station makes more sense.',
          'Vì tối thứ Sáu đường hay kẹt khó lường, hẹn gần ga tàu điện hợp lý hơn nhiều.',
          'Mạch lạc & liên kết',
          'Since ở đầu câu mang nghĩa vì/bởi vì.',
        ],
        [
          'Let’s split the planning so you handle the hotel while I look into local transport options.',
          'Mình chia nhau chuẩn bị nhé: bạn lo khách sạn còn mình tìm hiểu phương tiện đi lại tại chỗ.',
          'Mạch lạc & liên kết',
          'while nối hai nhiệm vụ thực hiện song song.',
        ],
      ]),
    },
  },
  {
    id: 'requests-apologies',
    number: '03',
    titleEn: 'Requests & Apologies',
    titleVi: 'Nhờ vả & xin lỗi',
    descriptionVi:
      'Nhờ giúp, xin phép, từ chối khéo, cảm ơn, nhận lỗi và đề nghị cách khắc phục trong đời sống.',
    levels: {
      beginner: buildTier('requests-apologies', 'beginner', [
        [
          'Could you help me with this bag?',
          'Bạn giúp mình xách túi này được không?',
          'Giới từ',
          'help someone with + vật/việc cần giúp.',
        ],
        [
          'I am really sorry for being late.',
          'Mình thực sự xin lỗi vì đến muộn.',
          'Giới từ',
          'sorry for + V-ing (being late).',
        ],
        [
          'May I open the window a bit?',
          'Mình mở cửa sổ một chút được không?',
          'Cấu trúc câu',
          'May I + V dùng để xin phép lịch sự.',
        ],
        [
          'Please send me the file today.',
          'Làm ơn gửi tệp đó cho mình hôm nay nhé.',
          'Cấu trúc câu',
          'send + người nhận + vật cần gửi.',
        ],
        [
          'No problem, it happens to everyone.',
          'Không sao đâu, ai cũng có lúc như vậy mà.',
          'Giới từ',
          'happen to someone nghĩa là xảy ra với ai.',
        ],
        [
          'Thank you so much for your help.',
          'Cảm ơn bạn rất nhiều vì đã giúp đỡ.',
          'Giới từ',
          'Thank you for + danh từ/V-ing.',
        ],
        [
          'Sorry, I forgot to call you back.',
          'Xin lỗi, mình quên gọi lại cho bạn mất.',
          'Cấu trúc câu',
          'forget to + V nghĩa là quên làm một việc cần làm.',
        ],
        [
          'Can I borrow your charger briefly?',
          'Mình mượn sạc của bạn một lát được không?',
          'Từ vựng',
          'borrow là mượn từ ai, khác với lend là cho mượn.',
        ],
        [
          'Excuse me, is this seat taken?',
          'Xin lỗi cho hỏi, ghế này có người ngồi chưa?',
          'Cấu trúc câu',
          'is this seat taken là cách hỏi chỗ lịch sự.',
        ],
        [
          'My mistake, I will fix it now.',
          'Lỗi của mình, mình sẽ sửa ngay bây giờ.',
          'Thì động từ',
          'will + V thể hiện quyết định sửa lỗi tức thì.',
        ],
      ]),
      intermediate: buildTier('requests-apologies', 'intermediate', [
        [
          'Would it be possible for you to review my draft before five?',
          'Bạn có thể xem giúp mình bản nháp trước năm giờ không?',
          'Cấu trúc câu',
          'Would it be possible for you to + V rất lịch sự trong công việc.',
        ],
        [
          'I owe you a huge apology for missing your call yesterday afternoon.',
          'Mình nợ bạn một lời xin lỗi lớn vì đã lỡ cuộc gọi chiều qua.',
          'Giới từ',
          'apology for + V-ing (missing).',
        ],
        [
          'Do you mind if I turn down the music while I take this call?',
          'Bạn có phiền nếu mình vặn nhỏ nhạc trong lúc nghe cuộc gọi này không?',
          'Cấu trúc câu',
          'Do you mind if I + V hiện tại đơn.',
        ],
        [
          'I hate to bother you, but could you double-check these numbers?',
          'Ngại làm phiền bạn quá, nhưng bạn kiểm tra lại giúp mình mấy con số này được không?',
          'Từ vựng',
          'I hate to bother you mở đầu lời nhờ lịch sự.',
        ],
        [
          'Please accept my apologies for the delay in getting back to you.',
          'Xin lỗi bạn rất nhiều vì sự chậm trễ trong việc phản hồi.',
          'Giới từ',
          'delay in + V-ing (getting back).',
        ],
        [
          'I should have let you know earlier instead of waiting until today.',
          'Lẽ ra mình nên báo bạn sớm hơn thay vì đợi đến hôm nay.',
          'Thì động từ',
          'should have + V3 diễn tả điều lẽ ra nên làm trong quá khứ.',
        ],
        [
          'Could you possibly cover for me for ten minutes while I step out?',
          'Bạn có thể trực giúp mình mười phút trong lúc mình ra ngoài chút không?',
          'Từ vựng',
          'cover for someone nghĩa là làm thay tạm thời.',
        ],
        [
          'Thanks for being so patient while we sorted out the billing issue.',
          'Cảm ơn bạn đã rất kiên nhẫn trong lúc bên mình xử lý lỗi thanh toán.',
          'Từ vựng',
          'sort out nghĩa là giải quyết ổn thỏa một vấn đề.',
        ],
        [
          'I did not mean to interrupt you, please go ahead with your idea.',
          'Mình không cố ý ngắt lời bạn đâu, bạn cứ trình bày tiếp ý tưởng đi.',
          'Cấu trúc câu',
          'not mean to + V nghĩa là không cố ý làm gì.',
        ],
        [
          'Let me make it up to you by treating you to lunch tomorrow.',
          'Để mình chuộc lỗi bằng cách mời bạn ăn trưa ngày mai nhé.',
          'Từ vựng',
          'make it up to someone nghĩa là đền bù/chuộc lỗi.',
        ],
      ]),
      advanced: buildTier('requests-apologies', 'advanced', [
        [
          'I sincerely apologize for the confusion my earlier email may have caused your team.',
          'Mình thành thật xin lỗi vì sự nhầm lẫn mà email trước có thể đã gây ra cho nhóm bạn.',
          'Thì động từ',
          'may have + V3 nói về tác động có thể đã xảy ra.',
        ],
        [
          'If it is not too much trouble, could you share the updated slides before tomorrow’s briefing?',
          'Nếu không quá phiền, bạn có thể gửi bản slide mới trước buổi họp ngắn ngày mai không?',
          'Cấu trúc câu',
          'If it is not too much trouble là cụm đệm nhờ vả rất trang nhã.',
        ],
        [
          'I take full responsibility for overlooking that detail and have already put a fix in place.',
          'Mình xin nhận hoàn toàn trách nhiệm vì đã sót chi tiết đó và đã triển khai bản sửa rồi.',
          'Giới từ',
          'responsibility for + V-ing (overlooking).',
        ],
        [
          'I really appreciate you going out of your way to help us meet such a tight deadline.',
          'Mình rất trân trọng việc bạn đã nỗ lực hết mình giúp nhóm kịp hạn chót gấp như vậy.',
          'Từ vựng',
          'go out of one’s way to + V nghĩa là cố gắng giúp vượt ngoài bổn phận.',
        ],
        [
          'Would you be open to swapping shifts this Friday if I cover your Monday morning?',
          'Bạn có sẵn lòng đổi ca thứ Sáu này nếu mình trực bù sáng thứ Hai cho bạn không?',
          'Giới từ',
          'open to + V-ing (swapping).',
        ],
        [
          'In hindsight, I ought to have flagged the risk much sooner so we could prepare a backup.',
          'Nhìn lại thì lẽ ra mình phải báo rủi ro sớm hơn nhiều để cả nhóm chuẩn bị phương án dự phòng.',
          'Thì động từ',
          'ought to have + V3 tương đương should have + V3 mang sắc thái trang trọng.',
        ],
        [
          'I completely understand if your plate is full right now, so please feel free to say no.',
          'Mình hoàn toàn hiểu nếu lúc này bạn đang quá tải, nên cứ thoải mái từ chối nhé.',
          'Từ vựng',
          'one’s plate is full nghĩa là đang rất bận nhiều việc.',
        ],
        [
          'Could we pause for a moment to make sure we are aligned on who owns each follow-up?',
          'Mình dừng lại một chút để thống nhất rõ ai phụ trách từng đầu việc tiếp theo được không?',
          'Giới từ',
          'aligned on + vấn đề cần thống nhất.',
        ],
        [
          'Sorry to spring this on you with so little notice, yet the client requested an urgent change.',
          'Xin lỗi vì báo gấp với bạn thế này, nhưng khách hàng vừa yêu cầu chỉnh sửa khẩn.',
          'Từ vựng',
          'spring something on someone nghĩa là đưa tin bất ngờ sát giờ.',
        ],
        [
          'To prevent this from happening again, I have added a final checklist before every release.',
          'Để tránh việc này lặp lại lần nữa, mình đã thêm danh sách kiểm tra cuối cùng trước mỗi đợt phát hành.',
          'Giới từ',
          'prevent something from + V-ing.',
        ],
      ]),
    },
  },
  {
    id: 'social-media-news',
    number: '04',
    titleEn: 'Social Media & News',
    titleVi: 'Mạng xã hội & tin tức',
    descriptionVi:
      'Đăng bài, bình luận, chia sẻ tin, kiểm chứng nguồn tin và giữ thói quen dùng mạng lành mạnh.',
    levels: {
      beginner: buildTier('social-media-news', 'beginner', [
        [
          'Did you see the news today?',
          'Hôm nay bạn đã xem tin tức chưa?',
          'Mạo từ (a/an/the)',
          'news là danh từ không đếm được, không dùng a news.',
        ],
        [
          'She posted a photo from Dalat.',
          'Cô ấy vừa đăng một tấm ảnh chụp ở Đà Lạt.',
          'Thì động từ',
          'Quá khứ đơn posted cho việc vừa đăng.',
        ],
        [
          'Please do not share fake news.',
          'Làm ơn đừng chia sẻ tin giả nhé.',
          'Từ vựng',
          'fake news là cụm thông dụng chỉ tin giả.',
        ],
        [
          'I turned off my phone notifications.',
          'Mình đã tắt thông báo trên điện thoại rồi.',
          'Từ vựng',
          'turn off nghĩa là tắt thiết bị hoặc thông báo.',
        ],
        [
          'This video has over ten thousand views.',
          'Video này có hơn mười nghìn lượt xem.',
          'Từ vựng',
          'views là lượt xem trên mạng xã hội.',
        ],
        [
          'He left a kind comment below.',
          'Anh ấy để lại một bình luận dễ thương bên dưới.',
          'Mạo từ (a/an/the)',
          'a kind comment đi với mạo từ a.',
        ],
        [
          'I follow several English learning channels.',
          'Mình theo dõi vài kênh học tiếng Anh.',
          'Từ vựng',
          'several + danh từ đếm được số nhiều (channels).',
        ],
        [
          'Keep your account password strictly private.',
          'Hãy giữ mật khẩu tài khoản của bạn thật kín đáo.',
          'Cấu trúc câu',
          'keep + tân ngữ + tính từ (private).',
        ],
        [
          'That headline sounds a bit strange.',
          'Tiêu đề đó nghe có vẻ hơi lạ.',
          'Thì động từ',
          'sound + tính từ (strange), không dùng trạng từ.',
        ],
        [
          'I read headlines during breakfast every day.',
          'Mình đọc điểm tin trong lúc ăn sáng mỗi ngày.',
          'Giới từ',
          'during + danh từ chỉ khoảng thời gian/hoạt động.',
        ],
      ]),
      intermediate: buildTier('social-media-news', 'intermediate', [
        [
          'Always check the original source before reposting a shocking headline.',
          'Luôn kiểm tra nguồn gốc ban đầu trước khi chia sẻ lại một tiêu đề gây sốc.',
          'Mạch lạc & liên kết',
          'before + V-ing (reposting).',
        ],
        [
          'I decided to mute noisy group chats so I can focus at work.',
          'Mình quyết định tắt tiếng mấy nhóm chat ồn ào để tập trung làm việc.',
          'Mạch lạc & liên kết',
          'so + mệnh đề chỉ mục đích/kết quả.',
        ],
        [
          'Short clips are fun to watch, yet they easily eat up an entire hour.',
          'Các đoạn video ngắn xem thì vui, nhưng rất dễ ngốn mất cả tiếng đồng hồ.',
          'Từ vựng',
          'eat up time nghĩa là ngốn mất nhiều thời gian.',
        ],
        [
          'She set a daily limit of thirty minutes for social media apps.',
          'Cô ấy đặt giới hạn ba mươi phút mỗi ngày cho các ứng dụng mạng xã hội.',
          'Giới từ',
          'limit of + con số + for + đối tượng.',
        ],
        [
          'A single screenshot rarely tells the full story behind an online debate.',
          'Một tấm ảnh chụp màn hình hiếm khi kể hết câu chuyện đằng sau một cuộc tranh luận trên mạng.',
          'Thì động từ',
          'Chủ ngữ số ít screenshot đi với tells.',
        ],
        [
          'You can adjust your privacy settings so only close friends see your posts.',
          'Bạn có thể chỉnh cài đặt quyền riêng tư để chỉ bạn thân thấy bài đăng.',
          'Từ vựng',
          'privacy settings nghĩa là cài đặt quyền riêng tư.',
        ],
        [
          'That podcast breaks down complex tech news into simple daily episodes.',
          'Podcast đó giải thích tin công nghệ phức tạp thành các tập ngắn dễ hiểu mỗi ngày.',
          'Từ vựng',
          'break down nghĩa là chia nhỏ để dễ hiểu.',
        ],
        [
          'Try not to argue with strangers in the comment section late at night.',
          'Đừng cố tranh cãi với người lạ trong mục bình luận vào đêm khuya nhé.',
          'Giới từ',
          'argue with someone nghĩa là tranh cãi với ai.',
        ],
        [
          'The article went viral overnight because thousands of readers related to it.',
          'Bài viết lan truyền chỉ sau một đêm vì hàng nghìn độc giả thấy đồng cảm.',
          'Từ vựng',
          'go viral nghĩa là lan truyền mạnh trên mạng.',
        ],
        [
          'I prefer reading in-depth newsletters over scrolling through endless feeds.',
          'Mình thích đọc bản tin phân tích sâu hơn là lướt bảng tin bất tận.',
          'Cấu trúc câu',
          'prefer V-ing over V-ing.',
        ],
      ]),
      advanced: buildTier('social-media-news', 'advanced', [
        [
          'Algorithms tend to amplify posts that trigger outrage rather than balanced, well-researched reporting.',
          'Thuật toán thường đẩy mạnh những bài gây phẫn nộ hơn là tin tức cân bằng và được kiểm chứng kỹ.',
          'Mạch lạc & liên kết',
          'rather than nối hai cụm danh từ tương phản rõ nét.',
        ],
        [
          'Before forming a strong opinion, it helps to cross-check how at least two independent outlets cover the story.',
          'Trước khi đưa ra nhận định chắc nịch, nên đối chiếu xem ít nhất hai cơ quan báo chí độc lập đưa tin thế nào.',
          'Cấu trúc câu',
          'it helps to + V là cấu trúc khuyên tự nhiên.',
        ],
        [
          'Constant exposure to curated highlight reels can quietly distort how we judge our own progress.',
          'Việc tiếp xúc liên tục với những khoảnh khắc hào nhoáng được chọn lọc có thể âm thầm làm méo mó cách ta tự đánh giá bản thân.',
          'Giới từ',
          'exposure to + danh từ.',
        ],
        [
          'Many readers skim sensational headlines and forward links without ever opening the underlying article.',
          'Nhiều độc giả chỉ lướt tiêu đề giật gân rồi chuyển tiếp đường link mà chẳng mở bài gốc ra đọc.',
          'Giới từ',
          'without + V-ing (opening).',
        ],
        [
          'Taking a weekend digital detox often reveals how automatically we reach for our phones during quiet moments.',
          'Tạm rời màn hình một dịp cuối tuần thường cho thấy ta với tay lấy điện thoại theo quán tính nhiều thế nào.',
          'Cấu trúc câu',
          'Danh động từ Taking... làm chủ ngữ chia động từ số ít reveals.',
        ],
        [
          'With AI-generated images becoming harder to spot, verifying context and metadata matters more than ever.',
          'Khi ảnh do AI tạo ra ngày càng khó nhận diện, việc xác minh bối cảnh và dữ liệu gốc quan trọng hơn bao giờ hết.',
          'Mạch lạc & liên kết',
          'With + N + V-ing mở mệnh đề nêu bối cảnh.',
        ],
        [
          'Healthy online communities rely on clear moderation guidelines rather than reactive comment bans.',
          'Những cộng đồng trực tuyến lành mạnh dựa vào quy tắc kiểm duyệt rõ ràng thay vì chặn bình luận đối phó.',
          'Giới từ',
          'rely on + danh từ.',
        ],
        [
          'Turning off autoplay is a surprisingly effective way to reclaim focus and cut down mindless scrolling.',
          'Tắt chế độ tự phát là cách hiệu quả đến bất ngờ để lấy lại sự tập trung và giảm lướt mạng vô thức.',
          'Từ vựng',
          'cut down nghĩa là cắt giảm thói quen xấu.',
        ],
        [
          'Journalists face mounting pressure to publish breaking updates quickly without sacrificing factual accuracy.',
          'Các nhà báo chịu áp lực ngày càng lớn khi phải đăng tin nóng thật nhanh mà không hy sinh độ chính xác.',
          'Từ vựng',
          'factual accuracy nghĩa là độ chính xác về mặt sự thật.',
        ],
        [
          'If a post sounds too outrageous to be true, pausing for ten seconds usually prevents an embarrassing share.',
          'Nếu một bài đăng nghe quá phi lý để là sự thật, dừng lại mười giây thường giúp bạn tránh chia sẻ hớ.',
          'Cấu trúc câu',
          'too + adj + to + V (quá... để có thể...).',
        ],
      ]),
    },
  },
  {
    id: 'greetings-small-talk',
    number: '05',
    titleEn: 'Greetings & Small Talk',
    titleVi: 'Chào hỏi & làm quen',
    descriptionVi:
      'Chào hỏi, tự giới thiệu, bắt chuyện tự nhiên, hỏi thăm và tạm biệt trong giao tiếp hằng ngày.',
    levels: {
      beginner: buildTier('greetings-small-talk', 'beginner', [
        [
          'Hi, nice to finally meet you.',
          'Chào bạn, rất vui cuối cùng cũng được gặp bạn.',
          'Cấu trúc câu',
          'Nice to + V nguyên mẫu.',
        ],
        [
          'How has your week been going?',
          'Tuần này của bạn trôi qua thế nào?',
          'Thì động từ',
          'Hiện tại hoàn thành tiếp diễn hỏi thăm khoảng thời gian gần đây.',
        ],
        [
          'It has been a long time!',
          'Lâu lắm rồi mới gặp lại bạn!',
          'Thì động từ',
          'It has been + khoảng thời gian.',
        ],
        [
          'Where are you originally from?',
          'Quê gốc của bạn ở đâu vậy?',
          'Giới từ',
          'be from + địa danh.',
        ],
        [
          'What do you do for work?',
          'Bạn làm công việc gì vậy?',
          'Cấu trúc câu',
          'Cách hỏi nghề nghiệp tự nhiên trong giao tiếp.',
        ],
        [
          'The weather is really pleasant today.',
          'Thời tiết hôm nay thật dễ chịu.',
          'Mạo từ (a/an/the)',
          'The weather xác định thời tiết hôm nay.',
        ],
        [
          'How was your weekend trip?',
          'Chuyến đi chơi cuối tuần của bạn thế nào?',
          'Thì động từ',
          'Chuyến đi đã xong nên dùng quá khứ đơn was.',
        ],
        [
          'Please say hello to your family.',
          'Cho mình gửi lời hỏi thăm gia đình bạn nhé.',
          'Giới từ',
          'say hello to someone.',
        ],
        [
          'It was great talking with you.',
          'Nói chuyện với bạn thật sự rất vui.',
          'Thì động từ',
          'Dùng quá khứ was khi chuẩn bị chào tạm biệt.',
        ],
        [
          'Take care and get home safely.',
          'Giữ gìn sức khỏe và về nhà an toàn nhé.',
          'Từ vựng',
          'Take care là lời chào tạm biệt ấm áp.',
        ],
      ]),
      intermediate: buildTier('greetings-small-talk', 'intermediate', [
        [
          'I think we met briefly at the design workshop last month.',
          'Mình nghĩ tụi mình từng gặp thoáng qua ở buổi hội thảo thiết kế tháng trước.',
          'Thì động từ',
          'last month đi với quá khứ đơn met.',
        ],
        [
          'How are you settling into the new neighborhood so far?',
          'Tới giờ bạn thấy quen với khu phố mới chưa?',
          'Từ vựng',
          'settle into nghĩa là bắt đầu quen với môi trường mới.',
        ],
        [
          'I could not help noticing your camera—do you shoot portraits often?',
          'Mình vô tình để ý chiếc máy ảnh của bạn—bạn hay chụp chân dung lắm à?',
          'Cấu trúc câu',
          'could not help + V-ing nghĩa là không nhịn được việc gì.',
        ],
        [
          'Things have been pretty hectic lately, though I am enjoying the challenge.',
          'Dạo này mọi thứ khá bận rộn, nhưng mình vẫn thích thử thách này.',
          'Từ vựng',
          'hectic nghĩa là bận rộn, tất bật.',
        ],
        [
          'How did you first get interested in learning foreign languages?',
          'Ban đầu làm sao bạn bắt đầu hứng thú với việc học ngoại ngữ vậy?',
          'Giới từ',
          'get interested in + V-ing.',
        ],
        [
          'It looks like the rain is finally letting up outside.',
          'Trông có vẻ ngoài trời cuối cùng cũng sắp tạnh mưa rồi.',
          'Từ vựng',
          'let up nghĩa là dịu xuống, ngớt mưa.',
        ],
        [
          'Have you discovered any good lunch spots around this office yet?',
          'Bạn đã tìm ra quán ăn trưa nào ngon quanh văn phòng này chưa?',
          'Thì động từ',
          'Hiện tại hoàn thành + yet trong câu hỏi.',
        ],
        [
          'I will let you get back to your work—let’s catch up soon.',
          'Thôi mình để bạn làm việc tiếp nhé—hôm nào gặp trò chuyện sau.',
          'Từ vựng',
          'catch up nghĩa là gặp lại hàn huyên.',
        ],
        [
          'That sounds like a really rewarding project to be part of.',
          'Nghe có vẻ là một dự án rất đáng giá để tham gia đó.',
          'Giới từ',
          'be part of + danh từ.',
        ],
        [
          'Do you commute by motorbike, or do you take the bus here?',
          'Bạn đi làm bằng xe máy hay bắt xe buýt tới đây?',
          'Giới từ',
          'by + phương tiện (không có mạo từ), take the bus.',
        ],
      ]),
      advanced: buildTier('greetings-small-talk', 'advanced', [
        [
          'It is always refreshing to run into someone who shares the same enthusiasm for good books.',
          'Lúc nào cũng thấy thú vị khi tình cờ gặp được người có chung niềm đam mê đọc sách hay.',
          'Từ vựng',
          'run into someone nghĩa là tình cờ bắt gặp ai.',
        ],
        [
          'Even though we have only exchanged emails until now, it feels like we already know each other.',
          'Dù từ trước tới nay mới chỉ trao đổi qua email, cảm giác như mình đã quen nhau sẵn rồi.',
          'Mạch lạc & liên kết',
          'Even though + mệnh đề diễn tả sự tương phản.',
        ],
        [
          'What has been the highlight of your year so far, either at work or outside of it?',
          'Điểm nhấn đáng nhớ nhất trong năm nay của bạn tới giờ là gì, trong công việc hay đời sống đều được?',
          'Thì động từ',
          'so far đi với thì hiện tại hoàn thành.',
        ],
        [
          'I must admit I am terrible with names at first, so please forgive me if I ask again.',
          'Mình phải thú nhận là ban đầu mình hay quên tên lắm, nên bạn thông cảm nếu mình hỏi lại nhé.',
          'Giới từ',
          'terrible with + đối tượng.',
        ],
        [
          'Breaking the ice at networking events gets much easier once you ask open-ended questions.',
          'Phá băng ở các buổi giao lưu dễ hơn nhiều một khi bạn đặt những câu hỏi mở.',
          'Từ vựng',
          'break the ice nghĩa là phá vỡ sự ngại ngùng ban đầu.',
        ],
        [
          'I have heard wonderful things about your hometown, especially the street food near the river.',
          'Mình nghe kể rất nhiều điều tuyệt vời về quê bạn, đặc biệt là ẩm thực đường phố ven sông.',
          'Giới từ',
          'hear about + địa điểm/chủ đề.',
        ],
        [
          'Before I dash off to my next meeting, could we swap contact details so we stay in touch?',
          'Trước khi mình chạy vội sang cuộc họp kế tiếp, mình trao đổi liên hệ để giữ kết nối nhé?',
          'Từ vựng',
          'dash off nghĩa là rời đi vội vàng.',
        ],
        [
          'You must be exhausted after such a long flight—did you manage to get any rest on board?',
          'Hẳn là bạn mệt lắm sau chuyến bay dài thế—lên máy bay bạn có chợp mắt được chút nào không?',
          'Cấu trúc câu',
          'must be + tính từ dùng để suy đoán đồng cảm.',
        ],
        [
          'Funny enough, my cousin actually attended the exact same university a couple of years ahead of you.',
          'Trùng hợp ghê, anh họ mình thực ra cũng học đúng trường đại học đó trước bạn vài khóa.',
          'Mạch lạc & liên kết',
          'Funny enough mở câu chuyện trùng hợp rất tự nhiên.',
        ],
        [
          'Thank you for making me feel so welcome on my very first day with the team.',
          'Cảm ơn bạn đã khiến mình cảm thấy rất được chào đón ngay trong ngày đầu tiên vào nhóm.',
          'Cấu trúc câu',
          'make + tân ngữ + V nguyên mẫu (feel).',
        ],
      ]),
    },
  },
  {
    id: 'daily-routine',
    number: '06',
    titleEn: 'Daily Routine',
    titleVi: 'Sinh hoạt hằng ngày',
    descriptionVi:
      'Kể về thói quen từ lúc thức dậy, ăn sáng, đi làm, việc nhà, thư giãn và giờ đi ngủ.',
    levels: {
      beginner: buildTier('daily-routine', 'beginner', [
        [
          'I usually wake up at six thirty.',
          'Mình thường thức dậy lúc sáu giờ rưỡi.',
          'Thì động từ',
          'Thói quen lặp lại dùng hiện tại đơn với usually.',
        ],
        [
          'First, I drink a glass of warm water.',
          'Đầu tiên, mình uống một ly nước ấm.',
          'Mạo từ (a/an/the)',
          'a glass of + danh từ không đếm được.',
        ],
        [
          'She makes breakfast before leaving home.',
          'Cô ấy tự làm bữa sáng trước khi ra khỏi nhà.',
          'Mạch lạc & liên kết',
          'before + V-ing (leaving).',
        ],
        [
          'It takes twenty minutes to reach work.',
          'Mất hai mươi phút để đi tới chỗ làm.',
          'Cấu trúc câu',
          'It takes + thời gian + to V.',
        ],
        [
          'I check my emails at nine o’clock.',
          'Mình kiểm tra email lúc chín giờ.',
          'Giới từ',
          'at + giờ cụ thể.',
        ],
        [
          'We often eat lunch with our coworkers.',
          'Chúng mình hay ăn trưa cùng đồng nghiệp.',
          'Giới từ',
          'eat with someone.',
        ],
        [
          'After work, I go for a short walk.',
          'Tan làm xong, mình đi dạo một vòng ngắn.',
          'Từ vựng',
          'go for a walk là cụm cố định.',
        ],
        [
          'He cooks dinner while listening to podcasts.',
          'Anh ấy nấu bữa tối trong lúc nghe podcast.',
          'Mạch lạc & liên kết',
          'while + V-ing cho hai việc làm cùng lúc.',
        ],
        [
          'I try to read before going to sleep.',
          'Mình cố gắng đọc sách trước khi đi ngủ.',
          'Cấu trúc câu',
          'try to + V nghĩa là cố gắng làm gì.',
        ],
        [
          'On Sundays, I clean my room thoroughly.',
          'Vào các ngày Chủ nhật, mình dọn phòng thật kỹ.',
          'Giới từ',
          'On + thứ số nhiều chỉ thói quen lặp mỗi tuần.',
        ],
      ]),
      intermediate: buildTier('daily-routine', 'intermediate', [
        [
          'I prefer preparing my lunch the night before so mornings feel less rushed.',
          'Mình thích chuẩn bị bữa trưa từ tối hôm trước để buổi sáng đỡ vội vàng.',
          'Mạch lạc & liên kết',
          'so + mệnh đề chỉ kết quả.',
        ],
        [
          'As soon as I get home, I change into comfortable clothes and stretch for ten minutes.',
          'Vừa về tới nhà là mình thay đồ thoải mái rồi giãn cơ mười phút.',
          'Mạch lạc & liên kết',
          'As soon as nghĩa là ngay khi.',
        ],
        [
          'Taking a quick walk after lunch really keeps me from feeling sleepy at my desk.',
          'Đi bộ nhanh sau bữa trưa thực sự giúp mình đỡ buồn ngủ ở bàn làm việc.',
          'Giới từ',
          'keep someone from + V-ing nghĩa là ngăn ai khỏi việc gì.',
        ],
        [
          'I usually set aside thirty minutes every evening to practice speaking English aloud.',
          'Mình thường dành riêng ba mươi phút mỗi tối để luyện nói tiếng Anh thành tiếng.',
          'Từ vựng',
          'set aside + thời gian nghĩa là để dành thời gian cho việc gì.',
        ],
        [
          'Whenever traffic is heavy, I listen to an audiobook instead of stressing out.',
          'Mỗi khi đường đông, mình nghe sách nói thay vì bực bội căng thẳng.',
          'Mạch lạc & liên kết',
          'Whenever nghĩa là bất cứ khi nào.',
        ],
        [
          'Doing the dishes right after dinner saves me from waking up to a messy kitchen.',
          'Rửa bát ngay sau bữa tối giúp mình không phải thức dậy với căn bếp bừa bộn.',
          'Cấu trúc câu',
          'Danh động từ Doing... làm chủ ngữ chia động từ saves.',
        ],
        [
          'I try not to drink coffee after two in the afternoon so I can sleep well.',
          'Mình cố tránh uống cà phê sau hai giờ chiều để tối ngủ ngon giấc.',
          'Cấu trúc câu',
          'try not to + V là dạng phủ định của try to.',
        ],
        [
          'Every Saturday morning, I run errands and pick up fresh groceries for the week.',
          'Mỗi sáng thứ Bảy, mình đi làm mấy việc vặt và mua đồ tươi cho cả tuần.',
          'Từ vựng',
          'run errands nghĩa là đi làm các việc lặt vặt ngoài phố.',
        ],
        [
          'Putting my phone across the room forces me to get out of bed right away.',
          'Để điện thoại ở đầu bên kia phòng buộc mình phải bước ra khỏi giường ngay lập tức.',
          'Cấu trúc câu',
          'force someone to + V.',
        ],
        [
          'A quiet cup of herbal tea helps me wind down at the end of a busy day.',
          'Một tách trà thảo mộc yên tĩnh giúp mình thư giãn vào cuối ngày bận rộn.',
          'Từ vựng',
          'wind down nghĩa là thả lỏng, hạ nhịp sau ngày dài.',
        ],
      ]),
      advanced: buildTier('daily-routine', 'advanced', [
        [
          'Blocking off the first ninety minutes of my morning for deep work has completely transformed my productivity.',
          'Dành trọn chín mươi phút đầu sáng cho công việc tập trung sâu đã thay đổi hoàn toàn năng suất của mình.',
          'Thì động từ',
          'Hiện tại hoàn thành nhấn mạnh kết quả kéo dài tới hiện tại.',
        ],
        [
          'Rather than relying on willpower alone, I stack new study habits onto routines I already perform automatically.',
          'Thay vì chỉ dựa vào ý chí, mình gắn thói quen học mới vào những nếp sinh hoạt mình vốn làm tự động.',
          'Mạch lạc & liên kết',
          'Rather than + V-ing diễn tả sự lựa chọn tốt hơn.',
        ],
        [
          'Even on days when my schedule falls apart, keeping a ten-minute review streak maintains my momentum.',
          'Ngay cả vào những ngày lịch trình bị xáo trộn, giữ chuỗi ôn tập mười phút vẫn giúp mình không mất đà.',
          'Từ vựng',
          'fall apart nghĩa là đổ bể, xáo trộn.',
        ],
        [
          'Stepping away from screens an hour before bedtime noticeably improves both how quickly I fall asleep and how rested I feel.',
          'Rời màn hình một tiếng trước giờ ngủ cải thiện rõ rệt cả tốc độ vào giấc lẫn cảm giác tỉnh táo sáng hôm sau.',
          'Mạch lạc & liên kết',
          'both A and B giúp câu cân đối mạch lạc.',
        ],
        [
          'I batch routine chores like laundry and meal prep on Sunday afternoons so weekdays remain uncluttered.',
          'Mình gom các việc nhà định kỳ như giặt giũ và sơ chế đồ ăn vào chiều Chủ nhật để các ngày trong tuần được gọn gàng.',
          'Từ vựng',
          'batch + danh từ nghĩa là gom nhóm xử lý một lượt.',
        ],
        [
          'Tracking how I actually spend my evenings showed me how much time was quietly slipping away.',
          'Ghi chép lại cách mình thực sự dùng buổi tối cho thấy biết bao thời gian đã âm thầm trôi mất.',
          'Từ vựng',
          'slip away nghĩa là trôi qua lúc nào không hay.',
        ],
        [
          'Whenever I hit an afternoon energy slump, a brisk walk outdoors works far better than another espresso.',
          'Mỗi khi bị tụt năng lượng buổi chiều, đi bộ nhanh ngoài trời hiệu quả hơn nhiều so với thêm một ly espresso.',
          'Cấu trúc câu',
          'far better than nhấn mạnh so sánh hơn.',
        ],
        [
          'Having a predictable evening shutdown ritual makes it much easier to mentally disconnect from work.',
          'Có một thói quen khép lại ngày làm việc đều đặn giúp đầu óc dễ tách khỏi công việc hơn nhiều.',
          'Cấu trúc câu',
          'make it + tính từ + to V.',
        ],
        [
          'Over the past few months, waking up thirty minutes earlier has given me calm space before the household stirs.',
          'Vài tháng gần đây, dậy sớm hơn ba mươi phút mang lại cho mình khoảng lặng dễ chịu trước khi cả nhà thức giấc.',
          'Thì động từ',
          'Over the past few months đi với hiện tại hoàn thành.',
        ],
        [
          'Consistency matters far more than perfection when you are trying to sustain a daily language habit.',
          'Sự đều đặn quan trọng hơn sự hoàn hảo rất nhiều khi bạn muốn duy trì thói quen học ngoại ngữ mỗi ngày.',
          'Mạch lạc & liên kết',
          'far more than nhấn mạnh sự tương phản.',
        ],
      ]),
    },
  },
  {
    id: 'family-friends',
    number: '07',
    titleEn: 'Family & Friends',
    titleVi: 'Gia đình & bạn bè',
    descriptionVi:
      'Giới thiệu người thân, kể chuyện bạn bè, hỏi thăm sức khỏe và hẹn gặp trong đời sống.',
    levels: {
      beginner: buildTier('family-friends', 'beginner', [
        [
          'There are four people in my family.',
          'Nhà mình có bốn người.',
          'Cấu trúc câu',
          'There are + danh từ số nhiều.',
        ],
        [
          'My older sister lives in Hanoi.',
          'Chị gái mình sống ở Hà Nội.',
          'Thì động từ',
          'Chủ ngữ ngôi thứ 3 số ít thêm -s (lives).',
        ],
        [
          'We have dinner together every Sunday.',
          'Cả nhà mình ăn tối cùng nhau mỗi Chủ nhật.',
          'Từ vựng',
          'have dinner (không dùng mạo từ a/the trước bữa ăn chung).',
        ],
        [
          'He is my closest childhood friend.',
          'Cậu ấy là người bạn thân nhất từ hồi nhỏ của mình.',
          'Mạo từ (a/an/the)',
          'So sánh nhất đi với tính từ sở hữu my không thêm the.',
        ],
        [
          'My parents love cooking traditional dishes.',
          'Bố mẹ mình rất thích nấu các món truyền thống.',
          'Cấu trúc câu',
          'love + V-ing diễn tả sở thích.',
        ],
        [
          'How is your grandmother feeling lately?',
          'Dạo này bà của bạn thấy trong người thế nào?',
          'Thì động từ',
          'lately hỏi tình trạng sức khỏe gần đây.',
        ],
        [
          'My little brother plays football well.',
          'Em trai mình đá bóng khá giỏi.',
          'Cấu trúc câu',
          'well là trạng từ bổ nghĩa cho động từ plays.',
        ],
        [
          'We grew up on the same street.',
          'Tụi mình lớn lên trên cùng một con phố.',
          'Giới từ',
          'on the same street dùng giới từ on.',
        ],
        [
          'She always remembers everyone’s birthday.',
          'Cô ấy lúc nào cũng nhớ sinh nhật của mọi người.',
          'Thì động từ',
          'everyone’s là sở hữu cách số ít.',
        ],
        [
          'I miss hanging out with my friends.',
          'Mình nhớ những lúc tụ tập đi chơi với bạn bè.',
          'Cấu trúc câu',
          'miss + V-ing (hanging out).',
        ],
      ]),
      intermediate: buildTier('family-friends', 'intermediate', [
        [
          'Even though my brother and I have opposite personalities, we get along really well.',
          'Dù mình và anh trai có tính cách trái ngược nhau, hai anh em lại rất hợp nhau.',
          'Từ vựng',
          'get along well nghĩa là hòa thuận, hợp tính.',
        ],
        [
          'My parents always encouraged me to stay curious and learn from my mistakes.',
          'Bố mẹ luôn khuyến khích mình giữ sự tò mò và học từ những sai lầm của chính mình.',
          'Cấu trúc câu',
          'encourage someone to + V.',
        ],
        [
          'We have known each other since high school and still meet up every month.',
          'Tụi mình quen nhau từ hồi cấp ba và tới giờ vẫn gặp nhau mỗi tháng.',
          'Thì động từ',
          'since + mốc thời gian dùng hiện tại hoàn thành.',
        ],
        [
          'Whenever I feel overwhelmed, talking to my mom instantly calms me down.',
          'Mỗi khi thấy quá tải, nói chuyện với mẹ luôn giúp mình bình tĩnh lại ngay.',
          'Từ vựng',
          'calm someone down nghĩa là làm ai đó dịu lại.',
        ],
        [
          'My best friend just moved abroad for graduate school, so we video chat on weekends.',
          'Bạn thân nhất của mình vừa sang nước ngoài học cao học nên tụi mình gọi video cuối tuần.',
          'Giới từ',
          'on weekends nói về các dịp cuối tuần nói chung.',
        ],
        [
          'Family meals during Tet are the one time everyone puts their phones away.',
          'Bữa cơm gia đình dịp Tết là lúc duy nhất mọi người cất hết điện thoại sang một bên.',
          'Từ vựng',
          'put something away nghĩa là cất gọn đi.',
        ],
        [
          'I look up to my uncle because he stays calm under pressure.',
          'Mình rất ngưỡng mộ chú mình vì chú luôn giữ được bình tĩnh trước áp lực.',
          'Từ vựng',
          'look up to someone nghĩa là kính trọng, ngưỡng mộ ai.',
        ],
        [
          'It is easy to drift apart when everyone gets busy with careers and kids.',
          'Rất dễ dần xa cách nhau khi ai cũng bận rộn với sự nghiệp và con cái.',
          'Từ vựng',
          'drift apart nghĩa là dần mất kết nối theo thời gian.',
        ],
        [
          'My roommate and I split the groceries and take turns cooking dinner on weekdays.',
          'Mình và bạn cùng phòng chia tiền đi chợ rồi thay phiên nhau nấu bữa tối các ngày trong tuần.',
          'Từ vựng',
          'take turns + V-ing nghĩa là thay phiên nhau làm gì.',
        ],
        [
          'She is the kind of friend who tells you the honest truth gently.',
          'Cô ấy là kiểu bạn luôn nói thật lòng một cách nhẹ nhàng.',
          'Cấu trúc câu',
          'Mệnh đề quan hệ who bổ nghĩa cho friend.',
        ],
      ]),
      advanced: buildTier('family-friends', 'advanced', [
        [
          'As we get older, maintaining close friendships requires deliberate effort rather than relying on coincidence.',
          'Càng lớn tuổi, giữ gìn tình bạn thân càng đòi hỏi sự chủ động chứ không thể trông chờ vào tình cờ.',
          'Mạch lạc & liên kết',
          'As + mệnh đề diễn tả sự thay đổi song song.',
        ],
        [
          'Looking back, I realize how many quiet sacrifices my parents made so we could focus on our education.',
          'Nhìn lại mới thấy bố mẹ đã âm thầm hy sinh biết bao nhiêu để tụi mình có thể chuyên tâm học hành.',
          'Từ vựng',
          'make sacrifices nghĩa là hy sinh.',
        ],
        [
          'True friends are not necessarily the ones you text daily, but the ones who pick up right where you left off.',
          'Bạn thật sự không nhất thiết là người nhắn tin mỗi ngày, mà là người gặp lại vẫn nói chuyện tự nhiên như chưa từng xa.',
          'Từ vựng',
          'pick up where you left off nghĩa là nối tiếp mạch trò chuyện tự nhiên.',
        ],
        [
          'Living far from home has taught me not to take ordinary phone calls with my family for granted.',
          'Sống xa nhà dạy mình không được xem nhẹ những cuộc gọi bình thường với gia đình.',
          'Từ vựng',
          'take something for granted nghĩa là coi điều gì là hiển nhiên.',
        ],
        [
          'Even when our family disagrees strongly on major decisions, we try to listen without cutting each other off.',
          'Ngay cả khi cả nhà bất đồng lớn trong các quyết định quan trọng, mọi người vẫn cố lắng nghe mà không ngắt lời nhau.',
          'Từ vựng',
          'cut someone off nghĩa là cắt ngang lời nói của ai.',
        ],
        [
          'Nothing brings old classmates closer faster than laughing over embarrassing stories from freshman year.',
          'Chẳng gì kéo bạn học cũ xích lại gần nhanh bằng việc cùng cười về những kỷ niệm ngại ngùng hồi năm nhất.',
          'Cấu trúc câu',
          'Nothing + V số ít + so sánh hơn + than.',
        ],
        [
          'My grandfather has a remarkable knack for turning simple family dinners into unforgettable storytelling nights.',
          'Ông ngoại mình có tài đặc biệt là biến những bữa cơm đơn giản thành những buổi kể chuyện khó quên.',
          'Giới từ',
          'knack for + V-ing nghĩa là có khiếu làm gì.',
        ],
        [
          'Setting healthy boundaries with people you care about actually strengthens trust over the long run.',
          'Đặt ra ranh giới lành mạnh với người mình yêu quý thực ra lại giúp niềm tin bền chặt hơn về lâu dài.',
          'Cấu trúc câu',
          'Danh động từ Setting... làm chủ ngữ chia động từ số ít strengthens.',
        ],
        [
          'I was deeply touched when my friends organized a surprise farewell dinner before my relocation.',
          'Mình thực sự xúc động khi nhóm bạn tổ chức bữa tiệc chia tay bất ngờ trước lúc mình chuyển đi nơi khác.',
          'Thì động từ',
          'be touched nghĩa là cảm động (dùng tính từ -ed cho cảm xúc con người).',
        ],
        [
          'No matter how hectic life becomes, checking in on loved ones takes less than two minutes.',
          'Dù cuộc sống có tất bật đến đâu, hỏi thăm người thân cũng chỉ tốn chưa đầy hai phút.',
          'Mạch lạc & liên kết',
          'No matter how + tính từ + S + V.',
        ],
      ]),
    },
  },
  {
    id: 'shopping',
    number: '08',
    titleEn: 'Shopping',
    titleVi: 'Mua sắm',
    descriptionVi:
      'Hỏi giá, chọn size, thử đồ, so sánh chất liệu, thanh toán và đổi trả khi đi mua sắm.',
    levels: {
      beginner: buildTier('shopping', 'beginner', [
        [
          'How much is this cotton shirt?',
          'Chiếc áo sơ mi cotton này giá bao nhiêu?',
          'Cấu trúc câu',
          'How much is + danh từ số ít.',
        ],
        [
          'Do you have this in medium?',
          'Cửa hàng có mẫu này cỡ M không?',
          'Giới từ',
          'in + kích cỡ / màu sắc (in medium, in blue).',
        ],
        [
          'Where is the fitting room, please?',
          'Cho mình hỏi phòng thử đồ ở đâu ạ?',
          'Mạo từ (a/an/the)',
          'the fitting room xác định phòng thử đồ của cửa hàng.',
        ],
        [
          'Can I pay by bank card?',
          'Mình thanh toán bằng thẻ ngân hàng được không?',
          'Giới từ',
          'pay by card / pay in cash.',
        ],
        [
          'These shoes feel a bit tight.',
          'Đôi giày này mang thấy hơi chật một chút.',
          'Thì động từ',
          'These shoes số nhiều nên dùng feel không thêm s.',
        ],
        [
          'I am just looking around, thanks.',
          'Mình chỉ đang xem qua thôi, cảm ơn nhé.',
          'Từ vựng',
          'look around nghĩa là dạo xem hàng chưa cần tư vấn.',
        ],
        [
          'Is this jacket on sale today?',
          'Chiếc áo khoác này hôm nay có giảm giá không?',
          'Giới từ',
          'on sale nghĩa là đang giảm giá.',
        ],
        [
          'Could I get a paper receipt?',
          'Cho mình xin hóa đơn giấy được không?',
          'Phát âm',
          'Chữ p trong receipt là âm câm (/rɪˈsiːt/).',
        ],
        [
          'That color suits you really well.',
          'Màu đó rất hợp với bạn luôn.',
          'Thì động từ',
          'suit someone nghĩa là hợp dáng/hợp màu với ai.',
        ],
        [
          'I will take two packs, please.',
          'Cho mình lấy hai gói nhé.',
          'Thì động từ',
          'I will take... dùng khi chốt mua ngay tại quầy.',
        ],
      ]),
      intermediate: buildTier('shopping', 'intermediate', [
        [
          'Could you check if you have a smaller size in the back?',
          'Bạn kiểm tra giúp mình xem trong kho còn cỡ nhỏ hơn không?',
          'Cấu trúc câu',
          'check if + mệnh đề tường thuật.',
        ],
        [
          'What is your return policy if the gift does not fit properly?',
          'Chính sách đổi trả bên mình thế nào nếu món quà không vừa?',
          'Từ vựng',
          'return policy nghĩa là chính sách đổi trả hàng.',
        ],
        [
          'I like the design, though the fabric feels slightly thinner than I expected.',
          'Mình thích kiểu dáng này, nhưng chất vải có vẻ hơi mỏng hơn mình nghĩ.',
          'Mạch lạc & liên kết',
          'thinner than I expected so sánh với kỳ vọng.',
        ],
        [
          'Does this price already include tax, or is it added at checkout?',
          'Giá này đã bao gồm thuế chưa, hay tính thêm lúc thanh toán?',
          'Giới từ',
          'at checkout nghĩa là tại quầy/bước thanh toán.',
        ],
        [
          'I usually compare reviews online before buying any expensive electronics.',
          'Mình thường so sánh đánh giá trên mạng trước khi mua đồ điện tử đắt tiền.',
          'Mạch lạc & liên kết',
          'before + V-ing (buying).',
        ],
        [
          'If you buy two items today, you get twenty percent off the second one.',
          'Nếu bạn mua hai món hôm nay, bạn được giảm hai mươi phần trăm cho món thứ hai.',
          'Giới từ',
          'percent off + sản phẩm.',
        ],
        [
          'Could you wrap this separately because it is a birthday present?',
          'Bạn gói riêng món này giúp mình được không vì đây là quà sinh nhật?',
          'Mạch lạc & liên kết',
          'because nối lý do rõ ràng.',
        ],
        [
          'I noticed a small stain near the collar—do you have another piece?',
          'Mình thấy có vết bẩn nhỏ gần cổ áo—bạn còn chiếc khác không?',
          'Mạo từ (a/an/the)',
          'another + danh từ đếm được số ít (piece).',
        ],
        [
          'This backpack is surprisingly lightweight yet roomy enough for a laptop.',
          'Chiếc balo này nhẹ đến bất ngờ nhưng vẫn đủ rộng để đựng máy tính xách tay.',
          'Cấu trúc câu',
          'tính từ + enough + for + danh từ.',
        ],
        [
          'Let me think it over for a few minutes before deciding at the counter.',
          'Để mình cân nhắc vài phút trước khi quyết định ở quầy nhé.',
          'Từ vựng',
          'think something over nghĩa là suy nghĩ kỹ thêm.',
        ],
      ]),
      advanced: buildTier('shopping', 'advanced', [
        [
          'Rather than chasing seasonal discounts, I would rather invest in fewer pieces that actually last for years.',
          'Thay vì chạy theo đợt giảm giá theo mùa, mình thà đầu tư vào ít món hơn nhưng bền nhiều năm.',
          'Cấu trúc câu',
          'would rather + V nguyên mẫu diễn tả ưu tiên cá nhân.',
        ],
        [
          'I ordered this coat online last week, yet the shade looks noticeably darker than the product photos.',
          'Mình đặt chiếc áo khoác này trên mạng tuần trước, nhưng tông màu thực tế đậm hơn rõ rệt so với ảnh sản phẩm.',
          'Mạch lạc & liên kết',
          'noticeably darker than nhấn mạnh mức độ khác biệt.',
        ],
        [
          'Would you be able to issue a store credit or process a refund back to my original card?',
          'Cửa hàng có thể cấp phiếu mua hàng hoặc hoàn tiền về đúng thẻ ban đầu của mình không?',
          'Từ vựng',
          'process a refund nghĩa là xử lý hoàn tiền.',
        ],
        [
          'Waiting twenty-four hours before checking out has saved me from countless impulse purchases this year.',
          'Đợi hai mươi bốn giờ trước khi bấm thanh toán đã cứu mình khỏi vô số lần mua sắm bốc đồng năm nay.',
          'Từ vựng',
          'impulse purchase nghĩa là mua hàng theo cảm hứng nhất thời.',
        ],
        [
          'Even though the cheaper model looks nearly identical, the warranty and build quality make the upgrade worthwhile.',
          'Dù mẫu rẻ hơn trông gần như giống hệt, chế độ bảo hành và độ hoàn thiện khiến việc nâng cấp rất đáng tiền.',
          'Mạch lạc & liên kết',
          'make + N + worthwhile (đáng giá).',
        ],
        [
          'Could you double-check whether the promotional voucher applies to items that are already discounted?',
          'Bạn kiểm tra giúp mình xem mã khuyến mãi có áp dụng cho các mặt hàng đang giảm giá sẵn không?',
          'Giới từ',
          'apply to + danh từ.',
        ],
        [
          'I prefer supporting local craft shops whenever possible, especially when the craftsmanship speaks for itself.',
          'Mình thích ủng hộ các cửa tiệm thủ công địa phương mỗi khi có thể, nhất là khi độ tinh xảo tự nó đã nói lên chất lượng.',
          'Từ vựng',
          'speak for itself nghĩa là tự chứng minh giá trị rõ ràng.',
        ],
        [
          'Before signing for a fragile parcel, always inspect the outer box in case anything was damaged in transit.',
          'Trước khi ký nhận bưu kiện dễ vỡ, hãy luôn kiểm tra vỏ hộp phòng trường hợp hàng bị hỏng lúc vận chuyển.',
          'Từ vựng',
          'in transit nghĩa là trong quá trình vận chuyển.',
        ],
        [
          'Reading the care label carefully can double the lifespan of wool sweaters and linen shirts.',
          'Đọc kỹ nhãn hướng dẫn giặt bảo quản có thể nhân đôi tuổi thọ của áo len và áo sơ mi vải lanh.',
          'Cấu trúc câu',
          'Danh động từ Reading... làm chủ ngữ.',
        ],
        [
          'The salesperson gave genuinely helpful advice without ever pressuring me into buying something I did not need.',
          'Nhân viên bán hàng tư vấn rất tận tâm mà không hề ép mình mua món đồ mình không cần.',
          'Giới từ',
          'pressure someone into + V-ing.',
        ],
      ]),
    },
  },
];

export interface SentenceTopicProgressStore {
  dictation: Record<string, true>;
  order: Record<string, true>;
  translate: Record<string, true>;
}

const EMPTY_PROGRESS: SentenceTopicProgressStore = {
  dictation: {},
  order: {},
  translate: {},
};

function storageKey(enrollmentId: string): string {
  return `fluentduo:sentence-topic-progress:${enrollmentId}`;
}

export function loadSentenceTopicProgress(enrollmentId: string): SentenceTopicProgressStore {
  if (typeof window === 'undefined' || !enrollmentId) {
    return { dictation: {}, order: {}, translate: {} };
  }
  try {
    const raw = window.localStorage.getItem(storageKey(enrollmentId));
    if (!raw) return { dictation: {}, order: {}, translate: {} };
    const parsed = JSON.parse(raw) as Partial<SentenceTopicProgressStore>;
    return {
      dictation: parsed.dictation && typeof parsed.dictation === 'object' ? parsed.dictation : {},
      order: parsed.order && typeof parsed.order === 'object' ? parsed.order : {},
      translate: parsed.translate && typeof parsed.translate === 'object' ? parsed.translate : {},
    };
  } catch {
    return { dictation: {}, order: {}, translate: {} };
  }
}

export function saveSentenceTopicProgress(
  enrollmentId: string,
  store: SentenceTopicProgressStore,
): void {
  if (typeof window === 'undefined' || !enrollmentId) return;
  try {
    window.localStorage.setItem(storageKey(enrollmentId), JSON.stringify(store));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function markSentenceTopicDone(
  store: SentenceTopicProgressStore,
  mode: SentenceDrillMode,
  sentenceId: string,
): SentenceTopicProgressStore {
  if (store[mode][sentenceId]) return store;
  return {
    ...store,
    [mode]: {
      ...store[mode],
      [sentenceId]: true,
    },
  };
}

export function getTopicTotalCount(topic: SentenceDrillTopic): number {
  return (
    topic.levels.beginner.length + topic.levels.intermediate.length + topic.levels.advanced.length
  );
}

export function countDoneInTopic(
  topic: SentenceDrillTopic,
  store: SentenceTopicProgressStore,
  mode: SentenceDrillMode,
  level?: SentenceTopicLevel,
): { done: number; total: number } {
  const sentences = level
    ? topic.levels[level]
    : [...topic.levels.beginner, ...topic.levels.intermediate, ...topic.levels.advanced];
  const bucket = store[mode] ?? EMPTY_PROGRESS[mode];
  let done = 0;
  for (const s of sentences) {
    if (bucket[s.id]) done += 1;
  }
  return { done, total: sentences.length };
}

export function getLevelMeta(level: SentenceTopicLevel): SentenceTopicLevelMeta {
  return LEVEL_META_BY_ID[level];
}

export function toTopicDrillItems(
  topic: SentenceDrillTopic,
  level: SentenceTopicLevel,
): SentenceDrillItem[] {
  const meta = getLevelMeta(level);
  return topic.levels[level].map((sentence) => ({
    id: sentence.id,
    english: sentence.english,
    vietnamese: sentence.vietnamese,
    tokens: extractSentenceOrderTokens(sentence.english),
    source_kind: 'starter',
    source_label: `${topic.titleVi} · ${meta.label} (${meta.cefr})`,
    focus_tag: sentence.focusTag,
    hint: sentence.hint,
  }));
}
