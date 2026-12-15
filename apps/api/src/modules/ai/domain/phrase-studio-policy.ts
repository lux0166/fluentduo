import {
  PHRASE_MODULE_GROUPS,
  type PhraseContrastPair,
  type PhraseItem,
  type PhraseModuleGroup,
  type PhrasePracticeQuestion,
  type PhraseUsePrompt,
  type StudioCefrLevel,
} from '../ai-practice.dto';

export { PHRASE_MODULE_GROUPS };

export interface CuratedPhraseModule {
  module_key: string;
  group: PhraseModuleGroup;
  group_label_vi: string;
  title_vi: string;
  subtitle_vi: string;
  cefr_level: StudioCefrLevel;
  estimated_minutes: number;
  contrast_pair: PhraseContrastPair;
  rules_vi: readonly string[];
  phrases: readonly PhraseItem[];
  practice_questions: readonly PhrasePracticeQuestion[];
  use_prompt: PhraseUsePrompt;
}

export interface PhraseGroupMetadata {
  key: PhraseModuleGroup;
  label_vi: string;
  description_vi: string;
  contrast_pair: PhraseContrastPair;
}

export const PHRASE_GROUP_METADATA: Readonly<Record<PhraseModuleGroup, PhraseGroupMetadata>> = {
  collocations: {
    key: 'collocations',
    label_vi: 'Collocations & Idioms',
    description_vi: 'Cụm từ cố định giúp diễn đạt tự nhiên thay vì dịch từng chữ từ tiếng Việt.',
    contrast_pair: {
      wrong_en: 'I did a lot of mistakes in my presentation.',
      right_en: 'I made a lot of mistakes in my presentation.',
      note_vi: 'Người Việt hay dịch "làm" thành "do", nhưng tiếng Anh chuẩn dùng "make a mistake".',
    },
  },
  phrasal_verbs: {
    key: 'phrasal_verbs',
    label_vi: 'Phrasal Verbs',
    description_vi: 'Cụm động từ dùng hằng ngày trong giao tiếp, công việc và bài nói IELTS.',
    contrast_pair: {
      wrong_en: 'Please return back the form before Friday.',
      right_en: 'Please hand in the form before Friday.',
      note_vi: 'Dùng "hand in" (nộp) hoặc "send back" (gửi trả), không ghép thừa "return back".',
    },
  },
  verb_patterns: {
    key: 'verb_patterns',
    label_vi: 'Verb Patterns',
    description_vi: 'Mẫu động từ đi với V-ing, to-V và giới từ đúng để tránh lỗi ngữ pháp lặp lại.',
    contrast_pair: {
      wrong_en: 'I look forward to meet you next Monday.',
      right_en: 'I look forward to meeting you next Monday.',
      note_vi: 'Trong "look forward to", "to" là giới từ nên động từ phía sau bắt buộc chia V-ing.',
    },
  },
  sentence_starters: {
    key: 'sentence_starters',
    label_vi: 'Sentence Starters',
    description_vi:
      'Khung mở đầu câu mạch lạc cho thuyết trình, tranh luận và IELTS Speaking/Writing.',
    contrast_pair: {
      wrong_en: 'According to me, remote work saves commuting time.',
      right_en: 'From my perspective, remote work saves commuting time.',
      note_vi: 'Không dùng "According to me"; hãy dùng "In my view" hoặc "From my perspective".',
    },
  },
};

const CURATED_PHRASE_MODULES: readonly CuratedPhraseModule[] = [
  // =========================================================================
  // GROUP 1: COLLOCATIONS & IDIOMS (3 modules)
  // =========================================================================
  {
    module_key: 'collocations-make-vs-do',
    group: 'collocations',
    group_label_vi: PHRASE_GROUP_METADATA.collocations.label_vi,
    title_vi: 'Phân biệt Make & Do trong giao tiếp hằng ngày',
    subtitle_vi: 'Sửa triệt để lỗi dịch thẳng từ "làm" khi nói về quyết định, lỗi sai và nỗ lực.',
    cefr_level: 'A2',
    estimated_minutes: 8,
    contrast_pair: {
      wrong_en: 'I did a lot of mistakes when speaking fast.',
      right_en: 'I made a lot of mistakes when speaking fast.',
      note_vi:
        '"Make" đi với kết quả/quyết định/lỗi sai; "Do" đi với đầu việc, nhiệm vụ hoặc bài tập.',
    },
    rules_vi: [
      'Dùng MAKE khi tạo ra kết quả mới, lựa chọn hoặc phản ứng: make a mistake, make a decision, make progress.',
      'Dùng DO khi thực hiện công việc chung, bài tập hoặc nghiên cứu: do research, do homework, do business.',
      'Không dịch chữ "làm" trong tiếng Việt sang một động từ duy nhất — hãy học theo cả cụm danh từ đi kèm.',
    ],
    phrases: [
      {
        id: 'mk-1',
        phrase_en: 'make a mistake',
        meaning_vi: 'mắc lỗi, phạm sai lầm',
        ipa: '/meɪk ə mɪˈsteɪk/',
        example_en: 'Do not worry if you make a mistake during speaking practice.',
        example_vi: 'Đừng lo nếu bạn mắc lỗi trong lúc luyện nói.',
        vietnamese_trap_vi: 'Không nói "do a mistake".',
      },
      {
        id: 'mk-2',
        phrase_en: 'make steady progress',
        meaning_vi: 'tiến bộ đều đặn',
        ipa: '/meɪk ˈstedi ˈprɒɡres/',
        example_en: 'Studying twenty minutes a day helps you make steady progress.',
        example_vi: 'Học hai mươi phút mỗi ngày giúp bạn tiến bộ đều đặn.',
        vietnamese_trap_vi: 'Progress là danh từ không đếm được, không thêm "a".',
      },
      {
        id: 'mk-3',
        phrase_en: 'make up your mind',
        meaning_vi: 'đưa ra quyết định cuối cùng',
        ipa: '/meɪk ʌp jɔː maɪnd/',
        example_en: 'She finally made up her mind to take the IELTS exam in June.',
        example_vi: 'Cô ấy cuối cùng đã quyết định thi IELTS vào tháng Sáu.',
        vietnamese_trap_vi: 'Thay đổi tính từ sở hữu theo chủ ngữ (my/your/her mind).',
      },
      {
        id: 'mk-4',
        phrase_en: 'do thorough research',
        meaning_vi: 'nghiên cứu kỹ lưỡng',
        ipa: '/duː ˈθʌrə rɪˈsɜːtʃ/',
        example_en: 'We should do thorough research before launching the new feature.',
        example_vi: 'Chúng ta nên nghiên cứu kỹ trước khi ra mắt tính năng mới.',
        vietnamese_trap_vi: 'Không nói "make research".',
      },
      {
        id: 'mk-5',
        phrase_en: 'do someone a favor',
        meaning_vi: 'giúp ai đó một việc',
        ipa: '/duː ˈsʌmwʌn ə ˈfeɪvər/',
        example_en: 'Could you do me a favor and check my pronunciation?',
        example_vi: 'Bạn có thể giúp mình kiểm tra phát âm được không?',
        vietnamese_trap_vi: 'Không nói "make me a favor".',
      },
      {
        id: 'mk-6',
        phrase_en: 'make an effort',
        meaning_vi: 'nỗ lực, cố gắng',
        ipa: '/meɪk ən ˈefət/',
        example_en: 'He always makes an effort to speak English during team standups.',
        example_vi: 'Anh ấy luôn cố gắng nói tiếng Anh trong buổi họp nhanh của nhóm.',
        vietnamese_trap_vi: 'Dùng "make an effort to V", không dùng "do effort".',
      },
    ],
    practice_questions: [
      {
        id: 'q1',
        prompt_vi: 'Chọn động từ tự nhiên nhất với "progress":',
        sentence_with_blank:
          'After two months of 1-on-1 lessons, Minh ___ clear progress in listening.',
        options: ['did', 'made', 'took', 'worked'],
        correct_option: 'made',
        explanation_vi: 'Cụm cố định là "make progress" (tiến bộ), không dùng "do progress".',
      },
      {
        id: 'q2',
        prompt_vi: 'Chọn cụm đúng khi muốn nhờ ai đó giúp một việc:',
        sentence_with_blank: 'Could you ___ me a favor and review these two paragraphs?',
        options: ['make', 'give', 'do', 'bring'],
        correct_option: 'do',
        explanation_vi: 'Luôn dùng "do someone a favor" khi nhờ vả lịch sự.',
      },
      {
        id: 'q3',
        prompt_vi: 'Hoàn thiện câu về việc nghiên cứu thị trường:',
        sentence_with_blank: 'Our team needs to ___ more research before quoting the client.',
        options: ['do', 'make', 'create', 'build'],
        correct_option: 'do',
        explanation_vi:
          '"Research" là hoạt động tìm hiểu nên đi với động từ "do" (hoặc "conduct").',
      },
    ],
    use_prompt: {
      prompt_vi:
        'Viết 2 câu tiếng Anh kể về quá trình học tiếng Anh gần đây của bạn, sử dụng ít nhất 2 cụm: "make steady progress", "make a mistake", hoặc "make an effort".',
      target_phrases: ['make steady progress', 'make a mistake', 'make an effort'],
      model_sentences: [
        'I make an effort to shadow one short clip every evening so I can make steady progress.',
        'I still make a mistake with articles sometimes, but my teacher helps me fix it right away.',
      ],
    },
  },
  {
    module_key: 'collocations-workplace-impact',
    group: 'collocations',
    group_label_vi: PHRASE_GROUP_METADATA.collocations.label_vi,
    title_vi: 'Cụm từ công sở: Tiến độ, cuộc họp & hiệu quả',
    subtitle_vi: 'Diễn đạt chuyên nghiệp khi trao đổi deadline, ưu tiên và phối hợp nhóm.',
    cefr_level: 'B1',
    estimated_minutes: 10,
    contrast_pair: {
      wrong_en: 'We must finish before the deadline strictly on time.',
      right_en: 'We need to meet the deadline without compromising quality.',
      note_vi: 'Trong công việc, "meet a deadline" (kịp hạn chót) tự nhiên và súc tích hơn nhiều.',
    },
    rules_vi: [
      'Dùng động từ mạnh đi đúng cặp: meet a deadline, chair a meeting, reach a consensus.',
      'Thay cụm chung chung "big problem / good solution" bằng "pressing issue / viable solution".',
      'Ghi nhớ giới từ đi kèm cụm để không ngắc ngứ khi nói trong cuộc họp trực tuyến.',
    ],
    phrases: [
      {
        id: 'wp-1',
        phrase_en: 'meet a deadline',
        meaning_vi: 'hoàn thành kịp hạn chót',
        ipa: '/miːt ə ˈdedlaɪn/',
        example_en: 'The engineering team stayed focused to meet the Friday deadline.',
        example_vi: 'Đội kỹ sư tập trung cao độ để hoàn thành kịp hạn thứ Sáu.',
        vietnamese_trap_vi: 'Không dịch "kịp hạn" thành "catch a deadline".',
      },
      {
        id: 'wp-2',
        phrase_en: 'set clear priorities',
        meaning_vi: 'xác định rõ thứ tự ưu tiên',
        ipa: '/set klɪə praɪˈɒrətiz/',
        example_en: 'Let us set clear priorities before assigning tasks for this sprint.',
        example_vi: 'Hãy xác định rõ các ưu tiên trước khi chia việc cho sprint này.',
        vietnamese_trap_vi: 'Thường dùng số nhiều "priorities".',
      },
      {
        id: 'wp-3',
        phrase_en: 'reach a consensus',
        meaning_vi: 'đạt được sự đồng thuận chung',
        ipa: '/riːtʃ ə kənˈsensəs/',
        example_en: 'After thirty minutes of discussion, both teams reached a consensus.',
        example_vi: 'Sau ba mươi phút thảo luận, cả hai nhóm đã đạt được đồng thuận.',
        vietnamese_trap_vi: 'Không dùng "arrive a consensus".',
      },
      {
        id: 'wp-4',
        phrase_en: 'keep someone in the loop',
        meaning_vi: 'cập nhật thông tin liên tục cho ai',
        ipa: '/kiːp ɪn ðə luːp/',
        example_en: 'Please keep me in the loop if the client changes the schedule.',
        example_vi: 'Nhớ cập nhật cho mình biết nếu khách hàng đổi lịch nhé.',
        vietnamese_trap_vi: 'Cụm thành ngữ rất phổ biến trong email và Slack.',
      },
      {
        id: 'wp-5',
        phrase_en: 'raise a concern',
        meaning_vi: 'nêu ra một mối lo ngại/vấn đề',
        ipa: '/reɪz ə kənˈsɜːn/',
        example_en: 'Several users raised concerns about the onboarding duration.',
        example_vi: 'Một số người dùng đã nêu lo ngại về thời lượng bước làm quen.',
        vietnamese_trap_vi: 'Dùng "raise" (có tân ngữ), không dùng "rise a concern".',
      },
      {
        id: 'wp-6',
        phrase_en: 'viable solution',
        meaning_vi: 'giải pháp khả thi',
        ipa: '/ˈvaɪəbəl səˈluːʃən/',
        example_en: 'Phased rollouts offer a viable solution for busy operations teams.',
        example_vi: 'Triển khai theo từng giai đoạn là giải pháp khả thi cho đội vận hành bận rộn.',
        vietnamese_trap_vi: 'Thay thế tốt cho "possible solution" trong ngữ cảnh trang trọng.',
      },
    ],
    practice_questions: [
      {
        id: 'q1',
        prompt_vi: 'Chọn động từ đi chuẩn với "a deadline":',
        sentence_with_blank: 'We reorganized our schedule so we could ___ the client deadline.',
        options: ['catch', 'meet', 'touch', 'arrive'],
        correct_option: 'meet',
        explanation_vi: 'Cụm chuẩn là "meet a deadline" (đáp ứng/kịp hạn chót).',
      },
      {
        id: 'q2',
        prompt_vi: 'Chọn thành ngữ có nghĩa "cập nhật thông tin cho ai nắm tình hình":',
        sentence_with_blank: 'Thanks for flagging the bug—please keep the product lead ___.',
        options: ['in the loop', 'in the ring', 'on the circle', 'at the line'],
        correct_option: 'in the loop',
        explanation_vi:
          '"Keep someone in the loop" là cụm cố định nghĩa là giữ cho ai luôn được cập nhật.',
      },
      {
        id: 'q3',
        prompt_vi: 'Chọn động từ đi với "concerns" khi muốn nêu ra vấn đề:',
        sentence_with_blank:
          'During the review, the QA engineer ___ a concern about mobile layout.',
        options: ['rose', 'lifted', 'raised', 'climbed'],
        correct_option: 'raised',
        explanation_vi: 'Cần ngoại động từ "raise" -> "raise a concern".',
      },
    ],
    use_prompt: {
      prompt_vi:
        'Viết 2 câu cập nhật công việc ngắn cho đồng nghiệp, dùng ít nhất 2 cụm: "meet a deadline", "keep someone in the loop", "set clear priorities".',
      target_phrases: ['meet a deadline', 'keep someone in the loop', 'set clear priorities'],
      model_sentences: [
        'We need to set clear priorities today so the whole team can meet the Friday deadline.',
        'I will keep you in the loop as soon as the test results come back.',
      ],
    },
  },
  {
    module_key: 'collocations-ielts-academic-precision',
    group: 'collocations',
    group_label_vi: PHRASE_GROUP_METADATA.collocations.label_vi,
    title_vi: 'Collocations học thuật: Tăng điểm Lexical Resource',
    subtitle_vi: 'Nâng cấp câu văn từ mức mô tả đơn giản lên diễn đạt học thuật sắc nét (B2–C1).',
    cefr_level: 'B2',
    estimated_minutes: 12,
    contrast_pair: {
      wrong_en: 'Heavy traffic gives a bad effect to city air quality.',
      right_en: 'Heavy traffic has a detrimental impact on urban air quality.',
      note_vi: 'Dùng "have an impact/effect on" thay cho "give an effect to".',
    },
    rules_vi: [
      'Tránh ghép "very + tính từ yếu" (very big problem); dùng "pressing issue", "profound impact", "viable alternative".',
      'Ghi nhớ giới từ đi sau danh từ học thuật: impact ON, threat TO, investment IN, access TO.',
      'Trong IELTS Writing/Speaking, 2–3 collocations dùng đúng ngữ cảnh ăn điểm cao hơn nhiều từ hiếm dùng sai.',
    ],
    phrases: [
      {
        id: 'ac-1',
        phrase_en: 'pose a threat to',
        meaning_vi: 'gây ra mối đe dọa đối với',
        ipa: '/pəʊz ə θret tuː/',
        example_en: 'Rising sea levels pose a serious threat to coastal agriculture.',
        example_vi: 'Mực nước biển dâng gây ra mối đe dọa nghiêm trọng tới nông nghiệp ven biển.',
        vietnamese_trap_vi: 'Dùng động từ "pose", không dùng "make a threat to".',
      },
      {
        id: 'ac-2',
        phrase_en: 'bridge the gap',
        meaning_vi: 'thu hẹp khoảng cách (giữa hai nhóm/kỹ năng)',
        ipa: '/brɪdʒ ðə ɡæp/',
        example_en: 'Online mentoring helps bridge the gap between rural and urban learners.',
        example_vi:
          'Học kèm trực tuyến giúp thu hẹp khoảng cách giữa người học nông thôn và thành thị.',
        vietnamese_trap_vi: 'Không dịch "rút ngắn khoảng cách" thành "short the gap".',
      },
      {
        id: 'ac-3',
        phrase_en: 'play a pivotal role in',
        meaning_vi: 'đóng vai trò then chốt trong',
        ipa: '/pleɪ ə ˈpɪvətəl rəʊl ɪn/',
        example_en: 'Consistent feedback plays a pivotal role in building speaking confidence.',
        example_vi:
          'Phản hồi đều đặn đóng vai trò then chốt trong việc xây dựng sự tự tin khi nói.',
        vietnamese_trap_vi: 'Đi với giới từ "in + N/V-ing".',
      },
      {
        id: 'ac-4',
        phrase_en: 'alleviate traffic congestion',
        meaning_vi: 'giảm bớt tình trạng ùn tắc giao thông',
        ipa: '/əˈliːvieɪt ˈtræfɪk kənˈdʒestʃən/',
        example_en: 'Expanding metro lines can significantly alleviate traffic congestion.',
        example_vi: 'Mở rộng các tuyến metro có thể giảm đáng kể tình trạng ùn tắc giao thông.',
        vietnamese_trap_vi: 'Thay thế sắc nét hơn cho "reduce traffic jam".',
      },
      {
        id: 'ac-5',
        phrase_en: 'strike a balance between',
        meaning_vi: 'đạt sự cân bằng giữa',
        ipa: '/straɪk ə ˈbæləns bɪˈtwiːn/',
        example_en: 'Working parents often struggle to strike a balance between career and rest.',
        example_vi:
          'Các bậc phụ huynh đi làm thường chật vật tìm sự cân bằng giữa sự nghiệp và nghỉ ngơi.',
        vietnamese_trap_vi: 'Dùng "strike a balance between A and B".',
      },
      {
        id: 'ac-6',
        phrase_en: 'yield long-term benefits',
        meaning_vi: 'mang lại lợi ích lâu dài',
        ipa: '/jiːld lɒŋ tɜːm ˈbenɪfɪts/',
        example_en: 'Investing in preventive healthcare yields substantial long-term benefits.',
        example_vi: 'Đầu tư vào y tế dự phòng mang lại những lợi ích lâu dài đáng kể.',
        vietnamese_trap_vi: 'Động từ "yield" rất tự nhiên khi nói về kết quả/lợi ích.',
      },
    ],
    practice_questions: [
      {
        id: 'q1',
        prompt_vi: 'Chọn động từ học thuật chuẩn đi với "a threat to":',
        sentence_with_blank:
          'Unregulated plastic waste continues to ___ a threat to marine ecosystems.',
        options: ['do', 'pose', 'put', 'throw'],
        correct_option: 'pose',
        explanation_vi: 'Collocation chuẩn là "pose a threat to + N".',
      },
      {
        id: 'q2',
        prompt_vi: 'Chọn động từ đi với "a balance between":',
        sentence_with_blank:
          'Schools should ___ a healthy balance between screen time and outdoor play.',
        options: ['hit', 'strike', 'push', 'draw'],
        correct_option: 'strike',
        explanation_vi: 'Cụm cố định trong tiếng Anh là "strike a balance between A and B".',
      },
      {
        id: 'q3',
        prompt_vi: 'Chọn giới từ đúng sau "play a pivotal role":',
        sentence_with_blank: 'Public libraries play a pivotal role ___ promoting lifelong reading.',
        options: ['on', 'at', 'in', 'with'],
        correct_option: 'in',
        explanation_vi: '"Play a role in + N/V-ing" luôn dùng giới từ "in".',
      },
    ],
    use_prompt: {
      prompt_vi:
        'Viết 2 câu lập luận ngắn về giáo dục hoặc đô thị, áp dụng ít nhất 2 cụm: "bridge the gap", "strike a balance between", "play a pivotal role in".',
      target_phrases: ['bridge the gap', 'strike a balance between', 'play a pivotal role in'],
      model_sentences: [
        'Affordable internet access plays a pivotal role in helping schools bridge the gap in digital skills.',
        'Learners need to strike a balance between grammar accuracy and daily speaking fluency.',
      ],
    },
  },

  // =========================================================================
  // GROUP 2: PHRASAL VERBS (3 modules)
  // =========================================================================
  {
    module_key: 'phrasal-verbs-daily-routine',
    group: 'phrasal_verbs',
    group_label_vi: PHRASE_GROUP_METADATA.phrasal_verbs.label_vi,
    title_vi: 'Phrasal Verbs đời sống & thói quen hằng ngày',
    subtitle_vi: 'Nói chuyện tự nhiên như người bản xứ khi kể về lịch trình, mua sắm và hẹn gặp.',
    cefr_level: 'A2',
    estimated_minutes: 8,
    contrast_pair: {
      wrong_en: 'I want to reduce coffee this month.',
      right_en: 'I want to cut down on coffee this month.',
      note_vi:
        '"Cut down on" mang sắc thái tự nhiên và đời thường hơn khi nói về giảm thói quen ăn uống/chi tiêu.',
    },
    rules_vi: [
      'Với phrasal verb tách được (turn off, pick up), khi tân ngữ là đại từ (it/them) BẮT BUỘC đặt ở giữa: "pick it up", không nói "pick up it".',
      'Với phrasal verb 3 từ (cut down on, run out of, catch up with), KHÔNG tách tiểu từ.',
      'Học nghĩa theo bối cảnh câu chuyện để không bị nhầm các cụm chung động từ gốc (take off vs take up).',
    ],
    phrases: [
      {
        id: 'pv-d1',
        phrase_en: 'cut down on',
        meaning_vi: 'cắt giảm bớt (lượng tiêu thụ/thói quen)',
        ipa: '/kʌt daʊn ɒn/',
        example_en: 'I am trying to cut down on late-night scrolling before bed.',
        example_vi: 'Mình đang cố giảm lướt điện thoại khuya trước khi ngủ.',
        vietnamese_trap_vi: 'Nhớ đủ cả 2 tiểu từ "down on".',
      },
      {
        id: 'pv-d2',
        phrase_en: 'run out of',
        meaning_vi: 'hết sạch (thời gian, nguyên liệu, pin)',
        ipa: '/rʌn aʊt əv/',
        example_en: 'We ran out of milk, so I stopped by the corner store.',
        example_vi: 'Nhà hết sữa rồi nên mình ghé cửa hàng đầu ngõ mua.',
        vietnamese_trap_vi:
          'Chủ ngữ thường là người ("We ran out of time"), không nói "Time ran out of us".',
      },
      {
        id: 'pv-d3',
        phrase_en: 'pick up',
        meaning_vi: 'đón ai đó; mua nhanh; học lỏm được',
        ipa: '/pɪk ʌp/',
        example_en: 'I picked up a few useful idioms while watching short clips.',
        example_vi: 'Mình học thêm được vài thành ngữ hay khi xem các video ngắn.',
        vietnamese_trap_vi: 'Với đại từ: "pick her up at six", không nói "pick up her".',
      },
      {
        id: 'pv-d4',
        phrase_en: 'catch up with',
        meaning_vi: 'gặp gỡ hỏi thăm sau lâu ngày; bắt kịp',
        ipa: '/kætʃ ʌp wɪð/',
        example_en: 'Let us grab coffee this weekend to catch up with each other.',
        example_vi: 'Cuối tuần này đi cà phê hỏi thăm tình hình nhau nhé.',
        vietnamese_trap_vi: 'Cần "with" khi có người hoặc mục tiêu phía sau.',
      },
      {
        id: 'pv-d5',
        phrase_en: 'take up',
        meaning_vi: 'bắt đầu một sở thích/thói quen mới',
        ipa: '/teɪk ʌp/',
        example_en: 'She took up jogging last spring to boost her energy.',
        example_vi: 'Cô ấy bắt đầu tập chạy bộ mùa xuân năm ngoái để tăng năng lượng.',
        vietnamese_trap_vi: 'Không nhầm với "take off" (cất cánh/cởi đồ).',
      },
      {
        id: 'pv-d6',
        phrase_en: 'put off',
        meaning_vi: 'trì hoãn, dời lại',
        ipa: '/pʊt ɒf/',
        example_en: 'Do not put off reviewing your flashcards until the night before.',
        example_vi: 'Đừng trì hoãn việc ôn thẻ từ vựng đến tận đêm trước ngày thi.',
        vietnamese_trap_vi: 'Sau "put off" dùng V-ing (put off doing), không dùng to-V.',
      },
    ],
    practice_questions: [
      {
        id: 'q1',
        prompt_vi: 'Chọn cụm động từ có nghĩa "trì hoãn việc gì đó":',
        sentence_with_blank: 'We had to ___ the outdoor picnic because of the sudden rain.',
        options: ['put off', 'put up', 'take up', 'run out'],
        correct_option: 'put off',
        explanation_vi: '"Put off" = trì hoãn, dời lại sau.',
      },
      {
        id: 'q2',
        prompt_vi: 'Chọn vị trí đại từ đúng cho "pick up":',
        sentence_with_blank: 'Your notebook is on the desk—do not forget to ___.',
        options: ['pick up it', 'pick it up', 'pick on it', 'pick out it'],
        correct_option: 'pick it up',
        explanation_vi: 'Đại từ "it" phải đứng giữa động từ và tiểu từ: "pick it up".',
      },
      {
        id: 'q3',
        prompt_vi: 'Chọn cụm có nghĩa "bắt đầu một sở thích mới":',
        sentence_with_blank: 'During the summer break, Nam ___ cycling around West Lake.',
        options: ['took off', 'took up', 'cut down', 'picked out'],
        correct_option: 'took up',
        explanation_vi:
          '"Take up + hobby/sport" nghĩa là bắt đầu theo đuổi một thói quen/sở thích mới.',
      },
    ],
    use_prompt: {
      prompt_vi:
        'Viết 2 câu chia sẻ về thói quen tuần này của bạn, sử dụng ít nhất 2 cụm: "cut down on", "take up", "put off", hoặc "catch up with".',
      target_phrases: ['cut down on', 'take up', 'put off', 'catch up with'],
      model_sentences: [
        'I recently took up morning walking and tried to cut down on sugary drinks.',
        'I promised not to put off my English review before catching up with my friends on Sunday.',
      ],
    },
  },
  {
    module_key: 'phrasal-verbs-work-projects',
    group: 'phrasal_verbs',
    group_label_vi: PHRASE_GROUP_METADATA.phrasal_verbs.label_vi,
    title_vi: 'Phrasal Verbs điều phối dự án & giao tiếp công sở',
    subtitle_vi: 'Trao đổi email, theo sát đầu việc và xử lý sự cố công việc tự nhiên.',
    cefr_level: 'B1',
    estimated_minutes: 10,
    contrast_pair: {
      wrong_en: 'I will contact again with you tomorrow afternoon.',
      right_en: 'I will follow up with you tomorrow afternoon.',
      note_vi: '"Follow up with someone" là cụm chuẩn công sở cho việc hỏi lại/theo sát tiến độ.',
    },
    rules_vi: [
      'Trong email/meeting tiếng Anh, phrasal verbs như follow up, wrap up, bring up nghe tự nhiên hơn nhiều so với từ quá cứng.',
      'Chú ý tân ngữ đi kèm: follow up WITH (người) ON (vấn đề); carry out (kế hoạch/khảo sát).',
      'Không dịch ngược "nói ra vấn đề" thành "speak out a problem" — hãy dùng "bring up an issue".',
    ],
    phrases: [
      {
        id: 'pv-w1',
        phrase_en: 'follow up on',
        meaning_vi: 'theo sát, kiểm tra lại tiến độ việc gì',
        ipa: '/ˈfɒləʊ ʌp ɒn/',
        example_en: 'I am writing to follow up on the proposal I sent last Tuesday.',
        example_vi: 'Tôi viết email này để theo sát bản đề xuất đã gửi hôm thứ Ba tuần trước.',
        vietnamese_trap_vi: 'Follow up ON (sự việc) / follow up WITH (người).',
      },
      {
        id: 'pv-w2',
        phrase_en: 'wrap up',
        meaning_vi: 'kết thúc gọn gàng (cuộc họp, dự án)',
        ipa: '/ræp ʌp/',
        example_en: 'Let us wrap up the meeting by confirming our next two actions.',
        example_vi: 'Hãy chốt lại cuộc họp bằng việc xác nhận hai hành động tiếp theo.',
        vietnamese_trap_vi: 'Âm /w/ câm, đọc là /ræp ʌp/.',
      },
      {
        id: 'pv-w3',
        phrase_en: 'bring up',
        meaning_vi: 'đề cập, nêu ra một chủ đề trong thảo luận',
        ipa: '/brɪŋ ʌp/',
        example_en: 'Thanks for bringing up the timeline risk early.',
        example_vi: 'Cảm ơn bạn đã sớm nêu ra rủi ro về tiến độ.',
        vietnamese_trap_vi:
          'Khác với "raise" (có thể dùng cả hai: bring up a point / raise a point).',
      },
      {
        id: 'pv-w4',
        phrase_en: 'carry out',
        meaning_vi: 'tiến hành, thực hiện (kế hoạch, kiểm thử)',
        ipa: '/ˈkæri aʊt/',
        example_en: 'The QA team carried out three rounds of usability checks.',
        example_vi: 'Đội kiểm thử đã tiến hành ba vòng đánh giá mức độ dễ dùng.',
        vietnamese_trap_vi: 'Thường đi với survey, experiment, audit, plan.',
      },
      {
        id: 'pv-w5',
        phrase_en: 'figure out',
        meaning_vi: 'tìm ra nguyên nhân hoặc cách giải quyết',
        ipa: '/ˈfɪɡər aʊt/',
        example_en: 'We need ten minutes to figure out why the audio paused.',
        example_vi: 'Chúng ta cần mười phút để tìm ra lý do âm thanh bị dừng.',
        vietnamese_trap_vi: 'Tự nhiên hơn "find out the solution".',
      },
      {
        id: 'pv-w6',
        phrase_en: 'hand over',
        meaning_vi: 'bàn giao trách nhiệm hoặc tài liệu',
        ipa: '/hænd ˈəʊvər/',
        example_en: 'She handed over the client notes before going on leave.',
        example_vi: 'Cô ấy đã bàn giao ghi chú khách hàng trước khi nghỉ phép.',
        vietnamese_trap_vi: 'Hand over sth TO sb (bàn giao cái gì cho ai).',
      },
    ],
    practice_questions: [
      {
        id: 'q1',
        prompt_vi: 'Chọn cụm phù hợp để chốt cuối cuộc họp:',
        sentence_with_blank: 'We have five minutes left, so let us ___ with a quick summary.',
        options: ['wrap up', 'break down', 'hand in', 'look into'],
        correct_option: 'wrap up',
        explanation_vi: '"Wrap up" nghĩa là kết thúc gọn gàng cuộc họp hoặc công việc.',
      },
      {
        id: 'q2',
        prompt_vi: 'Chọn giới từ đi sau "follow up" khi nhắc đến đầu việc:',
        sentence_with_blank: 'Could you follow up ___ the vendor regarding invoice delivery?',
        options: ['with', 'at', 'for', 'into'],
        correct_option: 'with',
        explanation_vi: 'Theo sát với ai đó dùng "follow up with + người/đối tác".',
      },
      {
        id: 'q3',
        prompt_vi: 'Chọn cụm có nghĩa "tiến hành khảo sát":',
        sentence_with_blank: 'The school will ___ a short learner survey next Monday.',
        options: ['bring up', 'carry out', 'hand over', 'turn down'],
        correct_option: 'carry out',
        explanation_vi: '"Carry out a survey" là cụm chuẩn nghĩa là tiến hành khảo sát.',
      },
    ],
    use_prompt: {
      prompt_vi:
        'Viết 2 câu mô tả việc phối hợp trong nhóm của bạn, sử dụng ít nhất 2 cụm: "follow up on", "bring up", "figure out", hoặc "wrap up".',
      target_phrases: ['follow up on', 'bring up', 'figure out', 'wrap up'],
      model_sentences: [
        'I brought up the audio delay during standup so we could figure out a quick fix.',
        'After we wrap up testing, I will follow up on the deployment schedule with the lead.',
      ],
    },
  },
  {
    module_key: 'phrasal-verbs-problem-solving',
    group: 'phrasal_verbs',
    group_label_vi: PHRASE_GROUP_METADATA.phrasal_verbs.label_vi,
    title_vi: 'Phrasal Verbs phân tích & giải quyết vấn đề',
    subtitle_vi: 'Diễn giải nguyên nhân, so sánh giải pháp và thuyết phục người nghe (B2).',
    cefr_level: 'B2',
    estimated_minutes: 10,
    contrast_pair: {
      wrong_en: 'Let us divide the problem into small parts.',
      right_en: 'Let us break down the problem into manageable steps.',
      note_vi: '"Break down" diễn tả việc tách nhỏ vấn đề phức tạp để dễ phân tích rất tự nhiên.',
    },
    rules_vi: [
      'Các cụm như break down, rule out, come up with, account for cực kỳ hữu ích khi trả lời IELTS Part 3 và họp phân tích.',
      'Kiểm tra xem cụm có tách được không: "come up with an idea" và "account for 40%" KHÔNG tách.',
      'Kết hợp phrasal verb với từ nối nguyên nhân–kết quả để câu nói mạch lạc.',
    ],
    phrases: [
      {
        id: 'pv-p1',
        phrase_en: 'break down',
        meaning_vi: 'chia nhỏ để phân tích; (máy móc) bị hỏng',
        ipa: '/breɪk daʊn/',
        example_en: 'Breaking down a complex reading passage makes it much easier to grasp.',
        example_vi: 'Chia nhỏ một đoạn đọc phức tạp giúp dễ nắm bắt hơn nhiều.',
        vietnamese_trap_vi: 'Ngữ cảnh học tập/dữ liệu = phân tích nhỏ; xe cộ = hỏng hóc.',
      },
      {
        id: 'pv-p2',
        phrase_en: 'come up with',
        meaning_vi: 'nghĩ ra (ý tưởng, giải pháp, kế hoạch)',
        ipa: '/kʌm ʌp wɪð/',
        example_en: 'The learners came up with creative roleplay topics for class.',
        example_vi: 'Các học viên đã nghĩ ra nhiều chủ đề nhập vai sáng tạo cho lớp học.',
        vietnamese_trap_vi: 'Không bỏ quên "with" phía sau.',
      },
      {
        id: 'pv-p3',
        phrase_en: 'rule out',
        meaning_vi: 'loại trừ (khả năng, phương án)',
        ipa: '/ruːl aʊt/',
        example_en: 'We cannot rule out network latency as the root cause yet.',
        example_vi: 'Chúng ta chưa thể loại trừ độ trễ mạng là nguyên nhân gốc.',
        vietnamese_trap_vi: 'Sắc thái chính xác hơn "delete a possibility".',
      },
      {
        id: 'pv-p4',
        phrase_en: 'account for',
        meaning_vi: 'chiếm tỷ lệ; giải thích nguyên nhân cho',
        ipa: '/əˈkaʊnt fɔːr/',
        example_en: 'Mobile learners account for nearly sixty percent of daily review sessions.',
        example_vi: 'Người học trên điện thoại chiếm gần sáu mươi phần trăm lượt ôn tập hằng ngày.',
        vietnamese_trap_vi: 'Cực kỳ hay dùng trong IELTS Writing Task 1.',
      },
      {
        id: 'pv-p5',
        phrase_en: 'point out',
        meaning_vi: 'chỉ ra (chi tiết quan trọng, lỗi sai)',
        ipa: '/pɔɪnt aʊt/',
        example_en: 'My teacher pointed out a subtle difference between sensible and sensitive.',
        example_vi: 'Giáo viên đã chỉ ra điểm khác biệt tinh tế giữa sensible và sensitive.',
        vietnamese_trap_vi: 'Không viết "point out that..." thiếu mệnh đề rõ ràng.',
      },
      {
        id: 'pv-p6',
        phrase_en: 'make up for',
        meaning_vi: 'bù đắp cho',
        ipa: '/meɪk ʌp fɔːr/',
        example_en: 'Short daily drills can make up for missing a longer weekend study block.',
        example_vi: 'Các bài luyện ngắn mỗi ngày có thể bù đắp cho việc lỡ buổi học dài cuối tuần.',
        vietnamese_trap_vi: 'Luôn đi đủ 3 từ "make up for + N/V-ing".',
      },
    ],
    practice_questions: [
      {
        id: 'q1',
        prompt_vi: 'Chọn cụm có nghĩa "chiếm tỷ lệ" trong báo cáo số liệu:',
        sentence_with_blank: 'Renewable sources now ___ over a third of the city’s electricity.',
        options: ['account for', 'rule out', 'point out', 'make up'],
        correct_option: 'account for',
        explanation_vi: '"Account for + %" dùng để nêu tỷ trọng đóng góp.',
      },
      {
        id: 'q2',
        prompt_vi: 'Chọn cụm có nghĩa "nghĩ ra một giải pháp":',
        sentence_with_blank: 'After brainstorming, our group ___ a practical study checklist.',
        options: ['came up with', 'broke down', 'made up for', 'ruled out'],
        correct_option: 'came up with',
        explanation_vi: '"Come up with" = nảy ra/nghĩ ra ý tưởng hoặc giải pháp.',
      },
      {
        id: 'q3',
        prompt_vi: 'Chọn cụm có nghĩa "loại trừ một khả năng":',
        sentence_with_blank: 'Doctors ran two extra tests to ___ any allergic reaction.',
        options: ['point out', 'rule out', 'account for', 'come up'],
        correct_option: 'rule out',
        explanation_vi: '"Rule out" nghĩa là loại trừ một khả năng hoặc giả thuyết.',
      },
    ],
    use_prompt: {
      prompt_vi:
        'Viết 2 câu phân tích cách bạn giải quyết một khó khăn khi học tiếng Anh, dùng ít nhất 2 cụm: "break down", "come up with", "point out", hoặc "make up for".',
      target_phrases: ['break down', 'come up with', 'point out', 'make up for'],
      model_sentences: [
        'Whenever a listening clip feels fast, I break down each sentence and shadow it twice.',
        'My mentor pointed out my pacing habit, so I came up with a ten-minute evening drill.',
      ],
    },
  },

  // =========================================================================
  // GROUP 3: VERB PATTERNS (3 modules)
  // =========================================================================
  {
    module_key: 'verb-patterns-gerund-vs-infinitive',
    group: 'verb_patterns',
    group_label_vi: PHRASE_GROUP_METADATA.verb_patterns.label_vi,
    title_vi: 'Động từ đi với V-ing hay To-V không còn nhầm lẫn',
    subtitle_vi: 'Nắm chắc nhóm động từ quen thuộc mà người Việt hay chia nhầm giữa V-ing và to-V.',
    cefr_level: 'A2',
    estimated_minutes: 9,
    contrast_pair: {
      wrong_en: 'I enjoy to listen to English podcasts at night.',
      right_en: 'I enjoy listening to English podcasts at night.',
      note_vi: 'Sau enjoy, avoid, suggest, finish, mind luôn dùng V-ing, không dùng to-V.',
    },
    rules_vi: [
      'Nhóm thích/tránh/đề xuất (enjoy, avoid, suggest, finish, consider, mind) + V-ing.',
      'Nhóm kế hoạch/quyết định/hứa hẹn (decide, plan, promise, afford, manage, refuse) + to-V.',
      'Sau giới từ (in, on, about, without, before, after, look forward to) LUÔN dùng V-ing.',
    ],
    phrases: [
      {
        id: 'vp-g1',
        phrase_en: 'avoid + V-ing',
        meaning_vi: 'tránh làm việc gì đó',
        ipa: '/əˈvɔɪd/',
        example_en: 'Try to avoid translating every single word in your head.',
        example_vi: 'Hãy cố tránh dịch từng từ một trong đầu.',
        vietnamese_trap_vi: 'Không viết "avoid to translate".',
      },
      {
        id: 'vp-g2',
        phrase_en: 'suggest + V-ing',
        meaning_vi: 'gợi ý làm gì đó',
        ipa: '/səˈdʒest/',
        example_en: 'My teacher suggested recording a one-minute daily summary.',
        example_vi: 'Giáo viên gợi ý ghi âm bản tóm tắt dài một phút mỗi ngày.',
        vietnamese_trap_vi:
          'Không nói "suggest me to record"; dùng "suggest + V-ing" hoặc "suggest that I record".',
      },
      {
        id: 'vp-g3',
        phrase_en: 'look forward to + V-ing',
        meaning_vi: 'mong đợi làm việc gì',
        ipa: '/lʊk ˈfɔːwəd tuː/',
        example_en: 'I look forward to discussing the case study with you on Thursday.',
        example_vi: 'Tôi rất mong được thảo luận tình huống nghiên cứu với bạn vào thứ Năm.',
        vietnamese_trap_vi: '"To" ở đây là giới từ nên bắt buộc dùng V-ing.',
      },
      {
        id: 'vp-g4',
        phrase_en: 'manage to + V',
        meaning_vi: 'xoay xở làm được (dù có chút khó khăn)',
        ipa: '/ˈmænɪdʒ tuː/',
        example_en: 'Despite a busy week, she managed to complete all four drills.',
        example_vi: 'Dù tuần rất bận, cô ấy vẫn xoay xở hoàn thành cả bốn bài luyện.',
        vietnamese_trap_vi: 'Không dùng "manage completing".',
      },
      {
        id: 'vp-g5',
        phrase_en: 'be used to + V-ing',
        meaning_vi: 'đã quen với việc gì đó',
        ipa: '/biː juːst tuː/',
        example_en: 'After a month, he is used to speaking English on video calls.',
        example_vi: 'Sau một tháng, anh ấy đã quen nói tiếng Anh trong các cuộc gọi video.',
        vietnamese_trap_vi: 'Phân biệt với "used to + V" (đã từng làm trong quá khứ).',
      },
      {
        id: 'vp-g6',
        phrase_en: 'consider + V-ing',
        meaning_vi: 'cân nhắc làm việc gì',
        ipa: '/kənˈsɪdər/',
        example_en: 'Have you considered switching to shorter 15-minute review blocks?',
        example_vi: 'Bạn đã cân nhắc chuyển sang các khung ôn ngắn 15 phút chưa?',
        vietnamese_trap_vi: 'Không viết "consider to switch".',
      },
    ],
    practice_questions: [
      {
        id: 'q1',
        prompt_vi: 'Chọn dạng động từ đúng sau "suggest":',
        sentence_with_blank: 'Our mentor suggested ___ the transcript aloud twice.',
        options: ['to read', 'reading', 'read', 'to reading'],
        correct_option: 'reading',
        explanation_vi: 'Sau "suggest" dùng trực tiếp V-ing: "suggested reading".',
      },
      {
        id: 'q2',
        prompt_vi: 'Chọn dạng đúng cho "đã quen với việc dậy sớm":',
        sentence_with_blank: 'She is finally used to ___ before seven o’clock.',
        options: ['wake up', 'to wake up', 'waking up', 'woke up'],
        correct_option: 'waking up',
        explanation_vi: 'Cấu trúc "be used to + V-ing" diễn tả đã quen với một thói quen hiện tại.',
      },
      {
        id: 'q3',
        prompt_vi: 'Chọn dạng động từ sau "managed":',
        sentence_with_blank: 'Even with a tight schedule, he managed ___ his daily goal.',
        options: ['reaching', 'to reach', 'reach', 'reached'],
        correct_option: 'to reach',
        explanation_vi: '"Manage" luôn đi với to-V ("manage to reach").',
      },
    ],
    use_prompt: {
      prompt_vi:
        'Viết 2 câu về thói quen học tập của bạn bằng ít nhất 2 mẫu: "avoid + V-ing", "look forward to + V-ing", "manage to + V", hoặc "be used to + V-ing".',
      target_phrases: ['avoid + V-ing', 'look forward to + V-ing', 'manage to + V'],
      model_sentences: [
        'I try to avoid checking subtitles on the first listen so my ears adapt faster.',
        'Even on hectic days, I manage to review ten cards before dinner.',
      ],
    },
  },
  {
    module_key: 'verb-patterns-reporting-advice',
    group: 'verb_patterns',
    group_label_vi: PHRASE_GROUP_METADATA.verb_patterns.label_vi,
    title_vi: 'Mẫu động từ khuyên bảo, nhắc nhở & tường thuật',
    subtitle_vi: 'Phân biệt chính xác advise, remind, encourage, recommend và explain.',
    cefr_level: 'B1',
    estimated_minutes: 10,
    contrast_pair: {
      wrong_en: 'Can you explain me this grammar rule?',
      right_en: 'Can you explain this grammar rule to me?',
      note_vi:
        '"Explain" không đi trực tiếp với tân ngữ người — luôn nói "explain something to somebody".',
    },
    rules_vi: [
      'Nhóm tác động vào người khác (advise, remind, encourage, persuade, allow) + somebody + to-V.',
      'Động từ explain và suggest KHÔNG nhận "somebody" trực tiếp: dùng "explain sth to sb", "suggest sth to sb".',
      'Recommend có hai mẫu chuẩn: "recommend + V-ing" hoặc "recommend that sb (should) + V".',
    ],
    phrases: [
      {
        id: 'vp-r1',
        phrase_en: 'explain sth to sb',
        meaning_vi: 'giải thích điều gì cho ai',
        ipa: '/ɪkˈspleɪn/',
        example_en: 'Could you explain this phrase to me with another example?',
        example_vi: 'Bạn có thể giải thích cụm này cho mình bằng ví dụ khác không?',
        vietnamese_trap_vi: 'Không viết "explain me this phrase".',
      },
      {
        id: 'vp-r2',
        phrase_en: 'remind sb to V',
        meaning_vi: 'nhắc nhở ai làm gì',
        ipa: '/rɪˈmaɪnd/',
        example_en: 'Please remind me to book next week’s 1-on-1 lesson.',
        example_vi: 'Nhớ nhắc mình đặt lịch buổi học 1-1 tuần tới nhé.',
        vietnamese_trap_vi: 'Không nhầm sang "remember me to book".',
      },
      {
        id: 'vp-r3',
        phrase_en: 'encourage sb to V',
        meaning_vi: 'khuyến khích ai làm gì',
        ipa: '/ɪnˈkʌrɪdʒ/',
        example_en: 'The coach encouraged learners to speak in full sentences.',
        example_vi: 'Giáo viên khuyến khích học viên nói thành câu trọn vẹn.',
        vietnamese_trap_vi: 'Có tân ngữ người thì dùng to-V.',
      },
      {
        id: 'vp-r4',
        phrase_en: 'advise sb to V',
        meaning_vi: 'khuyên ai nên làm gì',
        ipa: '/ədˈvaɪz/',
        example_en: 'She advised me to slow down and stress the key words clearly.',
        example_vi: 'Cô ấy khuyên tôi nói chậm lại và nhấn rõ các từ khóa chính.',
        vietnamese_trap_vi: 'Động từ là advise (/z/), không phải danh từ advice (/s/).',
      },
      {
        id: 'vp-r5',
        phrase_en: 'recommend + V-ing',
        meaning_vi: 'đề xuất, giới thiệu nên làm gì',
        ipa: '/ˌrekəˈmend/',
        example_en: 'I strongly recommend shadowing short dialogues for ten minutes a day.',
        example_vi:
          'Mình rất khuyến nghị luyện Shadowing các đoạn hội thoại ngắn 10 phút mỗi ngày.',
        vietnamese_trap_vi:
          'Không nói "recommend you to shadow"; dùng "recommend shadowing" hoặc "recommend that you shadow".',
      },
      {
        id: 'vp-r6',
        phrase_en: 'prevent sb from + V-ing',
        meaning_vi: 'ngăn cản ai làm điều gì',
        ipa: '/prɪˈvent/',
        example_en: 'Fear of mistakes should not prevent you from joining the conversation.',
        example_vi: 'Nỗi sợ sai không nên ngăn cản bạn tham gia cuộc trò chuyện.',
        vietnamese_trap_vi: 'Luôn đi với giới từ "from + V-ing".',
      },
    ],
    practice_questions: [
      {
        id: 'q1',
        prompt_vi: 'Chọn câu viết đúng ngữ pháp với động từ "explain":',
        sentence_with_blank: 'Before the quiz, the teacher ___ clearly.',
        options: [
          'explained us the instructions',
          'explained the instructions to us',
          'explained to us about instructions',
          'explained we the instructions',
        ],
        correct_option: 'explained the instructions to us',
        explanation_vi: 'Cấu trúc chuẩn là "explain something to somebody".',
      },
      {
        id: 'q2',
        prompt_vi: 'Chọn giới từ đúng sau "prevent":',
        sentence_with_blank:
          'Noise-canceling headphones prevent background sounds ___ distracting me.',
        options: ['to', 'of', 'from', 'against'],
        correct_option: 'from',
        explanation_vi: 'Luôn dùng "prevent somebody/something from + V-ing".',
      },
      {
        id: 'q3',
        prompt_vi: 'Chọn cấu trúc tự nhiên nhất với "recommend":',
        sentence_with_blank: 'My teacher recommended ___ a notebook of personal collocations.',
        options: ['me to keep', 'keeping', 'to keep', 'kept'],
        correct_option: 'keeping',
        explanation_vi: '"Recommend + V-ing" là cấu trúc gọn và chuẩn ngữ pháp nhất.',
      },
    ],
    use_prompt: {
      prompt_vi:
        'Viết 2 câu tường thuật lại lời khuyên từ giáo viên hoặc đồng nghiệp của bạn, dùng ít nhất 2 mẫu: "remind sb to V", "explain sth to sb", "encourage sb to V", hoặc "recommend + V-ing".',
      target_phrases: ['remind sb to V', 'explain sth to sb', 'recommend + V-ing'],
      model_sentences: [
        'My teacher explained the difference between borrow and lend to me with clear examples.',
        'She also recommended shadowing short clips instead of memorizing isolated word lists.',
      ],
    },
  },
  {
    module_key: 'verb-patterns-preposition-traps',
    group: 'verb_patterns',
    group_label_vi: PHRASE_GROUP_METADATA.verb_patterns.label_vi,
    title_vi: 'Bẫy giới từ tiếng Việt hay thêm thừa hoặc chọn sai',
    subtitle_vi:
      'Loại bỏ ngay các lỗi kinh điển: discuss about, affect on, emphasize on, depend of.',
    cefr_level: 'B2',
    estimated_minutes: 9,
    contrast_pair: {
      wrong_en: 'Let us discuss about the new marketing plan.',
      right_en: 'Let us discuss the new marketing plan.',
      note_vi: '"Discuss" đã bao hàm nghĩa "thảo luận về" nên KHÔNG thêm "about" phía sau.',
    },
    rules_vi: [
      'Nhóm ngoại động từ KHÔNG thêm giới từ phía sau: discuss, affect, emphasize, enter, reach, approach, attend.',
      'Nhóm động từ đi với giới từ cố định khác tiếng Việt: depend ON, focus ON, insist ON, consist OF, participate IN, contribute TO.',
      'Khi chuyển động từ thành danh từ thì mới cần giới từ: "discuss the topic" nhưng "a discussion ABOUT the topic".',
    ],
    phrases: [
      {
        id: 'vp-p1',
        phrase_en: 'discuss + N (no "about")',
        meaning_vi: 'thảo luận về vấn đề gì',
        ipa: '/dɪˈskʌs/',
        example_en: 'We will discuss the budget priorities in Friday’s call.',
        example_vi: 'Chúng ta sẽ thảo luận các ưu tiên ngân sách trong cuộc gọi thứ Sáu.',
        vietnamese_trap_vi: 'Không viết "discuss about the budget".',
      },
      {
        id: 'vp-p2',
        phrase_en: 'emphasize + N (no "on")',
        meaning_vi: 'nhấn mạnh vào điều gì',
        ipa: '/ˈemfəsaɪz/',
        example_en: 'The course emphasizes practical speaking over rote memorization.',
        example_vi: 'Khóa học nhấn mạnh thực hành nói thực tế hơn là học thuộc lòng máy móc.',
        vietnamese_trap_vi:
          'Động từ emphasize KHÔNG đi với "on" (chỉ danh từ "put emphasis on" mới có "on").',
      },
      {
        id: 'vp-p3',
        phrase_en: 'contribute to + N/V-ing',
        meaning_vi: 'đóng góp vào, góp phần tạo nên',
        ipa: '/kənˈtrɪbjuːt tuː/',
        example_en: 'Daily reading contributes directly to stronger writing coherence.',
        example_vi: 'Đọc hằng ngày góp phần trực tiếp giúp bài viết mạch lạc hơn.',
        vietnamese_trap_vi: 'Đi với "to + N/V-ing", không dùng "contribute for".',
      },
      {
        id: 'vp-p4',
        phrase_en: 'consist of',
        meaning_vi: 'bao gồm các thành phần',
        ipa: '/kənˈsɪst əv/',
        example_en: 'Each phrase studio lesson consists of four guided steps.',
        example_vi: 'Mỗi bài học cụm từ gồm bốn bước có hướng dẫn.',
        vietnamese_trap_vi: 'Không chia bị động ("is consisted of" là sai).',
      },
      {
        id: 'vp-p5',
        phrase_en: 'rely on / depend on',
        meaning_vi: 'dựa vào, phụ thuộc vào',
        ipa: '/rɪˈlaɪ ɒn/',
        example_en: 'Your fluency depends on consistent speaking practice, not talent alone.',
        example_vi: 'Độ trôi chảy phụ thuộc vào luyện nói đều đặn chứ không chỉ năng khiếu.',
        vietnamese_trap_vi: 'Dùng giới từ "on", không dùng "depend in / of".',
      },
      {
        id: 'vp-p6',
        phrase_en: 'attend + N (no "to")',
        meaning_vi: 'tham dự (buổi học, hội thảo, cuộc họp)',
        ipa: '/əˈtend/',
        example_en: 'She attended every scheduled speaking session this month.',
        example_vi: 'Cô ấy đã tham dự đầy đủ mọi buổi luyện nói đã đặt lịch tháng này.',
        vietnamese_trap_vi: 'Không viết "attend to a meeting" (attend to = chăm lo/xử lý).',
      },
    ],
    practice_questions: [
      {
        id: 'q1',
        prompt_vi: 'Chọn cách điền đúng sau động từ "discuss":',
        sentence_with_blank: 'In today’s 1-on-1 lesson, we will ___ your IELTS writing feedback.',
        options: ['discuss about', 'discuss on', 'discuss', 'discuss with'],
        correct_option: 'discuss',
        explanation_vi: '"Discuss" là ngoại động từ trực tiếp, không dùng giới từ "about" đi kèm.',
      },
      {
        id: 'q2',
        prompt_vi: 'Chọn câu đúng với "consist of":',
        sentence_with_blank: 'The exam paper ___ three reading passages and forty questions.',
        options: ['is consisted of', 'consists of', 'consists from', 'consists with'],
        correct_option: 'consists of',
        explanation_vi: '"Consist of" luôn chia ở thể chủ động, không dùng dạng bị động.',
      },
      {
        id: 'q3',
        prompt_vi: 'Chọn phương án đúng với "emphasize":',
        sentence_with_blank: 'The report ___ the need for safer cycling lanes.',
        options: ['emphasizes on', 'emphasizes about', 'emphasizes', 'emphasizes at'],
        correct_option: 'emphasizes',
        explanation_vi: 'Động từ "emphasize" đi trực tiếp với tân ngữ (không có "on").',
      },
    ],
    use_prompt: {
      prompt_vi:
        'Viết 2 câu công việc hoặc học tập dùng đúng mẫu không thừa giới từ: "discuss", "emphasize", "contribute to", hoặc "consist of".',
      target_phrases: ['discuss', 'emphasize', 'contribute to', 'consist of'],
      model_sentences: [
        'We will discuss the Q2 roadmap tomorrow and emphasize customer onboarding speed.',
        'My evening study routine consists of flashcards and shadowing, which contribute to steady progress.',
      ],
    },
  },

  // =========================================================================
  // GROUP 4: SENTENCE STARTERS (3 modules)
  // =========================================================================
  {
    module_key: 'sentence-starters-opinions',
    group: 'sentence_starters',
    group_label_vi: PHRASE_GROUP_METADATA.sentence_starters.label_vi,
    title_vi: 'Mở đầu câu nêu quan điểm tự nhiên (Thay cho "I think")',
    subtitle_vi: 'Đa dạng hóa cách mở lời trong họp nhóm, phỏng vấn và IELTS Speaking.',
    cefr_level: 'B1',
    estimated_minutes: 8,
    contrast_pair: {
      wrong_en: 'According to me, learning with a 1-on-1 teacher is faster.',
      right_en: 'From my perspective, learning with a 1-on-1 teacher is faster.',
      note_vi:
        '"According to" chỉ dùng cho nguồn thứ ba (According to the report / According to researchers), không dùng với "me".',
    },
    rules_vi: [
      'Không lặp mãi "I think..." ở đầu mọi câu; xoay vòng giữa "From my perspective", "I tend to believe", "As far as I am concerned".',
      'Khi muốn nêu quan điểm mềm mỏng, lịch sự trong công việc, thêm "It seems to me that..." hoặc "I would argue that...".',
      'Luôn dừng nhẹ (dấu phẩy) sau cụm mở đầu trước khi vào mệnh đề chính.',
    ],
    phrases: [
      {
        id: 'ss-o1',
        phrase_en: 'From my perspective,',
        meaning_vi: 'Theo góc nhìn của tôi,',
        ipa: '/frɒm maɪ pəˈspektɪv/',
        example_en: 'From my perspective, short daily practice beats cramming on weekends.',
        example_vi: 'Theo góc nhìn của tôi, luyện ngắn mỗi ngày hiệu quả hơn học dồn cuối tuần.',
        vietnamese_trap_vi: 'Thay thế chuẩn mực cho lỗi "According to me".',
      },
      {
        id: 'ss-o2',
        phrase_en: 'I tend to believe that',
        meaning_vi: 'Tôi có xu hướng tin rằng',
        ipa: '/aɪ tend tuː bɪˈliːv ðæt/',
        example_en: 'I tend to believe that speaking out loud builds faster recall.',
        example_vi: 'Tôi có xu hướng tin rằng nói thành tiếng giúp gợi nhớ nhanh hơn.',
        vietnamese_trap_vi: 'Tạo sắc thái khách quan, chừng mực khi tranh luận.',
      },
      {
        id: 'ss-o3',
        phrase_en: 'As far as I am concerned,',
        meaning_vi: 'Về phần tôi / Theo tôi thấy thì,',
        ipa: '/æz fɑːr æz aɪ æm kənˈsɜːnd/',
        example_en:
          'As far as I am concerned, clear pronunciation matters more than a native accent.',
        example_vi: 'Theo tôi thấy thì phát âm rõ ràng quan trọng hơn việc bắt chước giọng bản xứ.',
        vietnamese_trap_vi: 'Nhớ đủ động từ to-be "am concerned".',
      },
      {
        id: 'ss-o4',
        phrase_en: 'I would argue that',
        meaning_vi: 'Tôi cho rằng / Tôi muốn lập luận rằng',
        ipa: '/aɪ wʊd ˈɑːɡjuː ðæt/',
        example_en: 'I would argue that public transport should remain affordable for students.',
        example_vi: 'Tôi cho rằng giao thông công cộng nên giữ mức giá hợp lý cho sinh viên.',
        vietnamese_trap_vi: 'Rất mạnh trong IELTS Speaking Part 3 và Writing Task 2.',
      },
      {
        id: 'ss-o5',
        phrase_en: 'To be honest,',
        meaning_vi: 'Thành thật mà nói,',
        ipa: '/tuː biː ˈɒnɪst/',
        example_en: 'To be honest, I used to feel nervous whenever someone spoke quickly.',
        example_vi: 'Thành thật mà nói, tôi từng thấy hồi hộp mỗi khi ai đó nói nhanh.',
        vietnamese_trap_vi:
          'Dùng tự nhiên cho văn nói (không nên lạm dụng trong bài luận học thuật).',
      },
      {
        id: 'ss-o6',
        phrase_en: 'On the whole,',
        meaning_vi: 'Nhìn chung thì,',
        ipa: '/ɒn ðə həʊl/',
        example_en: 'On the whole, hybrid work has improved our team’s work-life balance.',
        example_vi: 'Nhìn chung, làm việc linh hoạt đã cải thiện cân bằng cuộc sống của nhóm.',
        vietnamese_trap_vi: 'Giúp mở đầu câu tổng kết ý cực gọn.',
      },
    ],
    practice_questions: [
      {
        id: 'q1',
        prompt_vi: 'Chọn cụm mở đầu câu ĐÚNG ngữ pháp khi nêu ý kiến cá nhân:',
        sentence_with_blank: '___, small group discussions encourage shy learners to participate.',
        options: ['According to me', 'From my perspective', 'In my think', 'Follow my opinion'],
        correct_option: 'From my perspective',
        explanation_vi:
          'Không dùng "According to me"; dùng "From my perspective" hoặc "In my opinion".',
      },
      {
        id: 'q2',
        prompt_vi: 'Chọn cụm mang nghĩa "Nhìn chung thì":',
        sentence_with_blank: '___, the new onboarding workflow saved each student ten minutes.',
        options: ['On the whole', 'At the total', 'By all sum', 'In whole'],
        correct_option: 'On the whole',
        explanation_vi: '"On the whole," là cụm mở đầu chuẩn để khái quát đánh giá chung.',
      },
      {
        id: 'q3',
        prompt_vi: 'Hoàn thiện cụm "As far as I ___":',
        sentence_with_blank: 'As far as I ___, consistency matters more than study length.',
        options: ['concern', 'am concerned', 'concerning', 'was concern'],
        correct_option: 'am concerned',
        explanation_vi: 'Cụm cố định là "As far as I am concerned,".',
      },
    ],
    use_prompt: {
      prompt_vi:
        'Viết 2 câu nêu quan điểm của bạn về việc học online hoặc làm việc từ xa, mở đầu bằng 2 cụm khác nhau trong bài (không dùng "I think").',
      target_phrases: ['From my perspective,', 'I tend to believe that', 'On the whole,'],
      model_sentences: [
        'From my perspective, online 1-on-1 lessons save commuting time and keep my schedule flexible.',
        'On the whole, I tend to believe that personalized feedback speeds up fluency.',
      ],
    },
  },
  {
    module_key: 'sentence-starters-contrast-concession',
    group: 'sentence_starters',
    group_label_vi: PHRASE_GROUP_METADATA.sentence_starters.label_vi,
    title_vi: 'Chuyển ý tương phản & nhượng bộ chuẩn mạch lạc',
    subtitle_vi: 'Nối hai vế trái chiều mượt mà mà không mắc lỗi "Although ... but ...".',
    cefr_level: 'B2',
    estimated_minutes: 10,
    contrast_pair: {
      wrong_en: 'Although the article was long, but I understood the main idea.',
      right_en: 'Although the article was long, I still understood the main idea.',
      note_vi:
        'Tiếng Việt hay nói "Mặc dù ... nhưng ...", nhưng tiếng Anh CHỈ dùng một trong hai: hoặc "Although", hoặc "but".',
    },
    rules_vi: [
      'Tuyệt đối KHÔNG dùng song song "Although ... but ..." hay "Despite ... but ..." trong cùng một câu.',
      'Despite / In spite of + danh từ / V-ing; Although / Even though / While + mệnh đề (S + V).',
      'Dùng "Having said that," hoặc "On the other hand," ở đầu câu mới để lật lại vấn đề tự nhiên khi nói.',
    ],
    phrases: [
      {
        id: 'ss-c1',
        phrase_en: 'Having said that,',
        meaning_vi: 'Tuy nói vậy nhưng,',
        ipa: '/ˈhævɪŋ sed ðæt/',
        example_en:
          'AI drills are convenient. Having said that, live teacher feedback is irreplaceable.',
        example_vi:
          'Bài luyện AI rất tiện lợi. Tuy nói vậy nhưng phản hồi trực tiếp từ giáo viên vẫn không thể thay thế.',
        vietnamese_trap_vi: 'Rất tự nhiên trong văn nói và IELTS Speaking Band 7+.',
      },
      {
        id: 'ss-c2',
        phrase_en: 'Despite + N / V-ing,',
        meaning_vi: 'Mặc dù có / Bất chấp,',
        ipa: '/dɪˈspaɪt/',
        example_en: 'Despite working overtime, he completed his evening vocabulary review.',
        example_vi: 'Dù phải tăng ca, anh ấy vẫn hoàn thành bài ôn từ vựng buổi tối.',
        vietnamese_trap_vi: 'Không viết "Despite of" (chỉ có "In spite of").',
      },
      {
        id: 'ss-c3',
        phrase_en: 'While it is true that ...,',
        meaning_vi: 'Dù đúng là ..., nhưng ...',
        ipa: '/waɪl ɪt ɪz truː ðæt/',
        example_en: 'While it is true that grammar matters, fluency requires active speaking.',
        example_vi: 'Dù đúng là ngữ pháp quan trọng, độ trôi chảy đòi hỏi phải chủ động nói.',
        vietnamese_trap_vi: 'Tạo câu phức nhượng bộ cực mượt cho Writing Task 2.',
      },
      {
        id: 'ss-c4',
        phrase_en: 'On the flip side,',
        meaning_vi: 'Ở chiều ngược lại / Mặt khác,',
        ipa: '/ɒn ðə flɪp saɪd/',
        example_en: 'Freelancing offers freedom. On the flip side, income can fluctuate.',
        example_vi:
          'Làm việc tự do mang lại sự linh hoạt. Ở chiều ngược lại, thu nhập có thể dao động.',
        vietnamese_trap_vi: 'Sắc thái hiện đại, phù hợp thảo luận công việc và giao tiếp.',
      },
      {
        id: 'ss-c5',
        phrase_en: 'Nevertheless,',
        meaning_vi: 'Tuy nhiên, dù vậy,',
        ipa: '/ˌnevəðəˈles/',
        example_en: 'The initial setup took time; nevertheless, the team saved hours each week.',
        example_vi:
          'Khâu thiết lập ban đầu khá tốn thời gian; tuy nhiên, nhóm đã tiết kiệm hàng giờ mỗi tuần.',
        vietnamese_trap_vi: 'Đặt sau dấu chấm hoặc chấm phẩy, theo sau là dấu phẩy.',
      },
      {
        id: 'ss-c6',
        phrase_en: 'Even though + S + V,',
        meaning_vi: 'Ngay cả khi / Mặc dù,',
        ipa: '/ˈiːvən ðəʊ/',
        example_en: 'Even though the speaker talked fast, shadowing helped me catch the rhythm.',
        example_vi: 'Dù người nói khá nhanh, luyện Shadowing giúp mình bắt kịp nhịp điệu.',
        vietnamese_trap_vi: 'Không thêm "but" ở mệnh đề thứ hai.',
      },
    ],
    practice_questions: [
      {
        id: 'q1',
        prompt_vi: 'Chọn câu viết ĐÚNG ngữ pháp không thừa từ nối:',
        sentence_with_blank: '___ the schedule changed suddenly, everyone joined on time.',
        options: ['Although ... but', 'Despite', 'Even though', 'Despite of'],
        correct_option: 'Even though',
        explanation_vi:
          'Phía sau là mệnh đề đầy đủ (the schedule changed) nên dùng "Even though", không dùng "Despite".',
      },
      {
        id: 'q2',
        prompt_vi: 'Chọn cấu trúc đúng khi phía sau là V-ing:',
        sentence_with_blank:
          '___ feeling tired after work, Lan practiced shadowing for ten minutes.',
        options: ['Although', 'Despite', 'Despite of', 'Whereas'],
        correct_option: 'Despite',
        explanation_vi: '"Despite" đi trực tiếp với V-ing hoặc danh từ (không có "of").',
      },
      {
        id: 'q3',
        prompt_vi: 'Chọn cụm chuyển ý tự nhiên khi nói "Tuy nói vậy nhưng":',
        sentence_with_blank:
          'Self-study apps are helpful. ___, real conversation builds quicker reflexes.',
        options: ['Having said that', 'Having tell that', 'Said that', 'To say that'],
        correct_option: 'Having said that',
        explanation_vi: '"Having said that," là cụm chuyển ý tương phản rất tự nhiên.',
      },
    ],
    use_prompt: {
      prompt_vi:
        'Viết 2 câu có vế tương phản (ưu điểm vs hạn chế của công nghệ trong học tập), dùng "While it is true that ...," hoặc "Having said that," và KHÔNG mắc lỗi "Although ... but".',
      target_phrases: ['While it is true that', 'Having said that,', 'Despite'],
      model_sentences: [
        'While it is true that translation tools are fast, relying on them too often slows down memory.',
        'Studying late at night is quiet. Having said that, morning sessions keep my focus sharper.',
      ],
    },
  },
  {
    module_key: 'sentence-starters-examples-results',
    group: 'sentence_starters',
    group_label_vi: PHRASE_GROUP_METADATA.sentence_starters.label_vi,
    title_vi: 'Dẫn ví dụ, làm rõ ý & chốt hệ quả (C1 Cohesion)',
    subtitle_vi: 'Kéo dài câu trả lời có chiều sâu bằng các cụm dẫn chứng và kết luận tự nhiên.',
    cefr_level: 'C1',
    estimated_minutes: 10,
    contrast_pair: {
      wrong_en: 'For example, like when you forget new words quickly.',
      right_en: 'A good illustration of this is how quickly we forget words without context.',
      note_vi:
        'Không ghép thừa "For example, like..."; dùng khung dẫn chứng hoàn chỉnh để nâng mạch lạc.',
    },
    rules_vi: [
      'Sau khi nêu ý chính, hãy dùng ngay 1 cụm làm rõ ("In other words," / "What I mean is,") hoặc 1 cụm dẫn ví dụ ("A case in point is...").',
      'Tránh nối mọi kết quả bằng "So..."; dùng "As a consequence," hoặc "This leads to..." khi viết hoặc thuyết trình.',
      'Luôn giữ 1 mệnh đề hoàn chỉnh sau "For instance," hoặc "A prime example of this is...".',
    ],
    phrases: [
      {
        id: 'ss-e1',
        phrase_en: 'A prime example of this is',
        meaning_vi: 'Một ví dụ điển hình cho điều này là',
        ipa: '/ə praɪm ɪɡˈzɑːmpəl əv ðɪs ɪz/',
        example_en: 'A prime example of this is how spaced review cuts forgetting in half.',
        example_vi:
          'Một ví dụ điển hình cho điều này là cách ôn ngắt quãng giảm một nửa tốc độ quên.',
        vietnamese_trap_vi: 'Có thể nối với danh từ hoặc mệnh đề "how + S + V".',
      },
      {
        id: 'ss-e2',
        phrase_en: 'To put it simply,',
        meaning_vi: 'Nói một cách đơn giản thì,',
        ipa: '/tuː pʊt ɪt ˈsɪmpli/',
        example_en:
          'To put it simply, active recall forces your brain to retrieve rather than recognize.',
        example_vi:
          'Nói một cách đơn giản, chủ động gợi nhớ buộc não truy xuất thay vì chỉ nhìn quen mặt.',
        vietnamese_trap_vi: 'Cực kỳ hữu ích khi giải thích khái niệm khó trong thuyết trình.',
      },
      {
        id: 'ss-e3',
        phrase_en: 'As a direct consequence,',
        meaning_vi: 'Hệ quả trực tiếp là,',
        ipa: '/æz ə daɪˈrekt ˈkɒnsɪkwəns/',
        example_en:
          'Housing costs surged; as a direct consequence, younger workers moved farther out.',
        example_vi:
          'Giá nhà tăng vọt; hệ quả trực tiếp là người lao động trẻ chuyển ra xa trung tâm hơn.',
        vietnamese_trap_vi: 'Thay thế trang trọng hơn cho "So," ở đầu câu.',
      },
      {
        id: 'ss-e4',
        phrase_en: 'What stands out most is that',
        meaning_vi: 'Điều nổi bật nhất là',
        ipa: '/wɒt stændz aʊt məʊst ɪz ðæt/',
        example_en:
          'What stands out most is that learners retain phrases faster than isolated words.',
        example_vi: 'Điều nổi bật nhất là người học nhớ cụm từ nhanh hơn nhiều so với từ rời.',
        vietnamese_trap_vi: 'Cấu trúc mệnh đề nhấn mạnh (cleft sentence) giúp tăng điểm ngữ pháp.',
      },
      {
        id: 'ss-e5',
        phrase_en: 'In practical terms,',
        meaning_vi: 'Xét trên thực tế áp dụng,',
        ipa: '/ɪn ˈpræktɪkəl tɜːmz/',
        example_en:
          'In practical terms, that means spending ten minutes speaking instead of reading passively.',
        example_vi:
          'Xét trên thực tế áp dụng, điều đó nghĩa là dành mười phút nói thay vì chỉ đọc thụ động.',
        vietnamese_trap_vi: 'Dùng tốt cả trong công việc lẫn IELTS Part 3.',
      },
      {
        id: 'ss-e6',
        phrase_en: 'This explains why',
        meaning_vi: 'Điều này lý giải vì sao',
        ipa: '/ðɪs ɪkˈspleɪnz waɪ/',
        example_en:
          'This explains why shadowing improves both listening speed and natural intonation.',
        example_vi:
          'Điều này lý giải vì sao Shadowing cải thiện cả tốc độ nghe lẫn ngữ điệu tự nhiên.',
        vietnamese_trap_vi: 'Sau "why" giữ trật tự câu trần thuật (S + V), không đảo trợ động từ.',
      },
    ],
    practice_questions: [
      {
        id: 'q1',
        prompt_vi: 'Chọn cụm dẫn ví dụ đúng ngữ pháp và tự nhiên:',
        sentence_with_blank: '___ is the rise of electric buses across major Asian cities.',
        options: [
          'For example like',
          'A prime example of this',
          'Such as example',
          'Example of this',
        ],
        correct_option: 'A prime example of this',
        explanation_vi: 'Cần một cụm danh từ làm chủ ngữ đứng trước động từ "is".',
      },
      {
        id: 'q2',
        prompt_vi: 'Chọn trật tự đúng sau "This explains why":',
        sentence_with_blank: 'This explains why ___ faster when they practice aloud.',
        options: [
          'do learners improve',
          'learners improve',
          'improve learners',
          'are learners improving',
        ],
        correct_option: 'learners improve',
        explanation_vi:
          'Đây là mệnh đề danh từ (không phải câu hỏi trực tiếp) nên giữ trật tự S + V.',
      },
      {
        id: 'q3',
        prompt_vi: 'Chọn cụm mở đầu có nghĩa "Nói một cách đơn giản thì":',
        sentence_with_blank: '___, small habits compound into major fluency gains over six months.',
        options: ['To put it simply', 'To speak simple', 'Put simply it', 'In simply words'],
        correct_option: 'To put it simply',
        explanation_vi: '"To put it simply," là cụm cố định diễn giải ý ngắn gọn dễ hiểu.',
      },
    ],
    use_prompt: {
      prompt_vi:
        'Viết 2 câu giải thích một thói quen tốt và nêu ví dụ/hệ quả, sử dụng ít nhất 2 cụm: "A prime example of this is", "In practical terms,", hoặc "This explains why".',
      target_phrases: ['A prime example of this is', 'In practical terms,', 'This explains why'],
      model_sentences: [
        'In practical terms, reviewing errors right after class stops bad habits from sticking.',
        'This explains why students who keep a structured deck improve much faster.',
      ],
    },
  },
];

const CURATED_PHRASE_MODULE_MAP = new Map<string, CuratedPhraseModule>(
  CURATED_PHRASE_MODULES.map((m) => [m.module_key, m]),
);

export function listCuratedPhraseModules(
  group?: PhraseModuleGroup,
): readonly CuratedPhraseModule[] {
  if (!group) return CURATED_PHRASE_MODULES;
  return CURATED_PHRASE_MODULES.filter((m) => m.group === group);
}

export function findCuratedPhraseModule(moduleKey: string): CuratedPhraseModule | null {
  return CURATED_PHRASE_MODULE_MAP.get(moduleKey.trim()) ?? null;
}

export function getPhraseGroupMetadata(group: PhraseModuleGroup): PhraseGroupMetadata {
  return PHRASE_GROUP_METADATA[group];
}
