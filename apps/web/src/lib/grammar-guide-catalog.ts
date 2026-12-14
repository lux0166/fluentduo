import type { Input } from '../api';

export type ReviewCardCreateBody = Input<'/api/v1/ai-practice/review-cards', 'post'>;

export const COMMON_ERROR_TAGS = [
  'Thì động từ',
  'Mạo từ (a/an/the)',
  'Giới từ',
  'Cấu trúc câu',
  'Từ vựng',
  'Phát âm',
  'Mạch lạc & liên kết',
] as const;

export interface GrammarPitfall {
  readonly wrong: string;
  readonly right: string;
  readonly reason_vi: string;
}

export interface GrammarExample {
  readonly en: string;
  readonly vi: string;
  readonly focus?: string;
}

export interface GrammarGuide {
  readonly id: string;
  readonly title: string;
  readonly shortLabel: string;
  readonly cefrRange: string;
  readonly primaryTag: string;
  readonly aliases: readonly string[];
  readonly skill: ReviewCardCreateBody['skill'];
  readonly summary: string;
  readonly formula: readonly string[];
  readonly usagePoints: readonly string[];
  readonly vietnamesePitfalls: readonly GrammarPitfall[];
  readonly examples: readonly GrammarExample[];
  readonly quickCheckTip: string;
}

export const GRAMMAR_GUIDES: readonly GrammarGuide[] = [
  {
    id: 'verb-tenses',
    title: 'Thì động từ (Quá khứ đơn & Hiện tại hoàn thành)',
    shortLabel: 'Thì động từ',
    cefrRange: 'A2–B2',
    primaryTag: 'Thì động từ',
    aliases: [
      'thì động từ',
      'thi dong tu',
      'thì',
      'verb tense',
      'verb tenses',
      'tense',
      'tenses',
      'past simple',
      'present perfect',
      'quá khứ đơn',
      'hiện tại hoàn thành',
      'chia động từ',
    ],
    skill: 'writing',
    summary:
      'Phân biệt hành động đã chấm dứt ở mốc thời gian cụ thể và hành động còn liên quan hiện tại.',
    formula: [
      'Quá khứ đơn: S + V2/V-ed (+ yesterday / last week / in 2024)',
      'Hiện tại hoàn thành: S + have/has + V3/V-ed (+ since / for / already / yet)',
    ],
    usagePoints: [
      'Dùng Quá khứ đơn khi câu có mốc thời gian đã khép lại (yesterday, last month, two years ago).',
      'Dùng Hiện tại hoàn thành cho trải nghiệm, kết quả còn ảnh hưởng hiện tại, hoặc việc kéo dài tới bây giờ.',
      'Giữ thống nhất thì trong cùng một đoạn kể chuyện trừ khi có mốc chuyển thời gian rõ ràng.',
    ],
    vietnamesePitfalls: [
      {
        wrong: 'I have graduated from university in 2022.',
        right: 'I graduated from university in 2022.',
        reason_vi:
          'Tiếng Việt dùng "đã tốt nghiệp" chung cho cả hai, nhưng có mốc "in 2022" bắt buộc dùng Quá khứ đơn.',
      },
      {
        wrong: 'I work at this company since 2023.',
        right: 'I have worked at this company since 2023.',
        reason_vi: 'Có "since + mốc thời gian" cần Hiện tại hoàn thành thay vì Hiện tại đơn.',
      },
    ],
    examples: [
      {
        en: 'We revised the proposal yesterday and sent it to the client.',
        vi: 'Chúng tôi đã chỉnh lại đề xuất hôm qua và gửi cho khách hàng.',
        focus: 'revised / sent',
      },
      {
        en: 'She has practiced speaking for twenty minutes every day since May.',
        vi: 'Cô ấy đã luyện nói hai mươi phút mỗi ngày từ tháng Năm tới nay.',
        focus: 'has practiced ... since',
      },
    ],
    quickCheckTip:
      'Gặp từ chỉ mốc đã qua (yesterday, ago, in 2021) thì dùng V2/V-ed; gặp since/for tới hiện tại thì dùng have/has + V3.',
  },
  {
    id: 'articles',
    title: 'Mạo từ (a / an / the)',
    shortLabel: 'Mạo từ (a/an/the)',
    cefrRange: 'A2–B2',
    primaryTag: 'Mạo từ (a/an/the)',
    aliases: [
      'mạo từ (a/an/the)',
      'mạo từ',
      'mao tu',
      'article',
      'articles',
      'a/an/the',
      'a an the',
      'countable noun',
      'danh từ đếm được',
    ],
    skill: 'writing',
    summary:
      'Chọn đúng a/an cho danh từ đếm được số ít lần đầu nhắc tới, the cho đối tượng đã xác định.',
    formula: [
      'a + danh từ đếm được số ít bắt đầu bằng phụ âm phát âm (a university, a meeting)',
      'an + danh từ đếm được số ít bắt đầu bằng nguyên âm phát âm (an hour, an email)',
      'the + danh từ đã xác định với cả người nói và người nghe (the report you sent)',
      'Không mạo từ + danh từ số nhiều hoặc không đếm được khi nói chung (advice, information)',
    ],
    usagePoints: [
      'Danh từ đếm được số ít không đứng trần một mình; luôn cần a/an, the, hoặc từ hạn định (my, this, every).',
      'Dùng "the" cho vật duy nhất, so sánh nhất (the best), hoặc khi danh từ đã được nhắc ở câu trước.',
      'Không thêm "a/an" trước danh từ không đếm được hay gặp: advice, information, equipment, feedback.',
    ],
    vietnamesePitfalls: [
      {
        wrong: 'Teacher gave me a good advice after class.',
        right: 'The teacher gave me some good advice after class.',
        reason_vi:
          '"Teacher" số ít cần mạo từ xác định, còn "advice" không đếm được nên không đi với "a".',
      },
      {
        wrong: 'I have meeting with client at office.',
        right: 'I have a meeting with a client at the office.',
        reason_vi:
          'Tiếng Việt bỏ qua mạo từ trước danh từ số ít, nhưng tiếng Anh bắt buộc có từ hạn định.',
      },
    ],
    examples: [
      {
        en: 'I booked an online session to review the essay from Monday.',
        vi: 'Tôi đã đặt một buổi học trực tuyến để chữa bài viết từ thứ Hai.',
        focus: 'an online session / the essay',
      },
      {
        en: 'Clear feedback helps learners fix recurring mistakes faster.',
        vi: 'Nhận xét rõ ràng giúp người học sửa lỗi lặp lại nhanh hơn.',
        focus: 'feedback (không mạo từ)',
      },
    ],
    quickCheckTip:
      'Đọc lại từng danh từ số ít trong câu: nếu trước nó chưa có a/an/the/my/this/one thì kiểm tra xem có thiếu mạo từ không.',
  },
  {
    id: 'prepositions',
    title: 'Giới từ (in / on / at & cụm cố định)',
    shortLabel: 'Giới từ',
    cefrRange: 'A2–B2',
    primaryTag: 'Giới từ',
    aliases: [
      'giới từ',
      'gioi tu',
      'preposition',
      'prepositions',
      'in/on/at',
      'in on at',
      'dependent preposition',
    ],
    skill: 'writing',
    summary:
      'Dùng đúng giới từ chỉ thời gian, nơi chốn và giới từ cố định theo động từ hoặc tính từ.',
    formula: [
      'Thời gian: at (giờ) · on (ngày, thứ) · in (tháng, năm, buổi)',
      'Động từ + giới từ: focus on · depend on · listen to · wait for · apologize for',
      'Không thêm giới từ sau: discuss, explain (something), enter, reach, marry',
    ],
    usagePoints: [
      'Học giới từ theo cả cụm động từ hoặc tính từ (interested in, responsible for, familiar with).',
      'Tránh dịch từng chữ từ tiếng Việt sang "discuss about" hay "listen music".',
      'Sau giới từ, động từ luôn ở dạng V-ing (look forward to hearing, good at explaining).',
    ],
    vietnamesePitfalls: [
      {
        wrong: 'We will discuss about the quarterly plan on Monday morning in 9 AM.',
        right: 'We will discuss the quarterly plan on Monday morning at 9 AM.',
        reason_vi: '"Discuss" không đi kèm "about", và giờ cụ thể đi với "at" chứ không dùng "in".',
      },
      {
        wrong: 'I am looking forward to meet you next week.',
        right: 'I am looking forward to meeting you next week.',
        reason_vi: '"To" trong "look forward to" là giới từ nên động từ theo sau phải thêm -ing.',
      },
    ],
    examples: [
      {
        en: 'The class starts at 8 PM on Thursday in our online room.',
        vi: 'Buổi học bắt đầu lúc 8 giờ tối thứ Năm trong phòng học trực tuyến.',
        focus: 'at 8 PM / on Thursday / in',
      },
      {
        en: 'She is responsible for preparing the weekly summary.',
        vi: 'Cô ấy phụ trách chuẩn bị bản tóm tắt hằng tuần.',
        focus: 'responsible for + V-ing',
      },
    ],
    quickCheckTip:
      'Kiểm tra nhóm động từ hay bị thêm thừa giới từ: discuss, emphasize, attend, reach, enter đều đi thẳng với tân ngữ.',
  },
  {
    id: 'subject-verb-agreement',
    title: 'Hòa hợp chủ ngữ và động từ',
    shortLabel: 'Hòa hợp chủ vị',
    cefrRange: 'A2–B1',
    primaryTag: 'Hòa hợp chủ vị',
    aliases: [
      'hòa hợp chủ vị',
      'hoa hop chu vi',
      'hòa hợp chủ ngữ',
      'subject-verb',
      'subject verb',
      'subject_verb',
      'subject-verb agreement',
      'sva',
      'chia động từ số ít',
      'số ít số nhiều',
    ],
    skill: 'speaking',
    summary:
      'Chia động từ khớp với chủ ngữ chính, kể cả khi giữa chủ ngữ và động từ có cụm giới từ.',
    formula: [
      'Chủ ngữ số ít (he/she/it, danh từ không đếm được, V-ing) + V-s/es / is / has',
      'Chủ ngữ số nhiều (they, A and B) + V nguyên mẫu / are / have',
      'The number of + N số nhiều + V số ít · A number of + N số nhiều + V số nhiều',
    ],
    usagePoints: [
      'Xác định đúng danh từ làm chủ ngữ chính trước khi chia động từ (bỏ qua cụm "of ...", "with ...").',
      'Mọi đại từ bất định everyone, someone, each, neither luôn chia động từ số ít.',
      'Chủ ngữ là cụm V-ing (Learning new words) luôn đi với động từ số ít.',
    ],
    vietnamesePitfalls: [
      {
        wrong: 'One of my colleagues work remotely from Da Nang.',
        right: 'One of my colleagues works remotely from Da Nang.',
        reason_vi:
          'Chủ ngữ chính là "One" (số ít), không phải "colleagues", nên động từ phải thêm -s.',
      },
      {
        wrong: 'Everyone in the group have their own study plan.',
        right: 'Everyone in the group has their own study plan.',
        reason_vi: '"Everyone" luôn chia số ít (has), dù nghĩa tiếng Việt là "mọi người".',
      },
    ],
    examples: [
      {
        en: 'Practicing five sentences every morning builds steady confidence.',
        vi: 'Luyện năm câu mỗi sáng tạo nên sự tự tin ổn định.',
        focus: 'Practicing ... builds',
      },
      {
        en: 'The list of key topics is updated after each 1-on-1 lesson.',
        vi: 'Danh sách chủ đề trọng tâm được cập nhật sau mỗi buổi học 1-1.',
        focus: 'The list ... is',
      },
    ],
    quickCheckTip:
      'Gạch nhẩm cụm "of / with / in ..." sau chủ ngữ để nhìn rõ danh từ lõi số ít hay số nhiều.',
  },
  {
    id: 'sentence-structure',
    title: 'Cấu trúc câu & mệnh đề',
    shortLabel: 'Cấu trúc câu',
    cefrRange: 'B1–B2',
    primaryTag: 'Cấu trúc câu',
    aliases: [
      'cấu trúc câu',
      'cau truc cau',
      'sentence structure',
      'word order',
      'trật tự từ',
      'relative clause',
      'mệnh đề quan hệ',
      'run-on',
      'comma splice',
      'fragment',
      'ngữ pháp',
      'grammar',
    ],
    skill: 'writing',
    summary: 'Đảm bảo mỗi câu có đủ chủ ngữ, động từ chính và nối hai mệnh đề đúng liên từ.',
    formula: [
      'Câu đơn chuẩn: S + V (+ O) + Manner + Place + Time',
      'Nối 2 mệnh đề độc lập: Mệnh đề 1, and/but/so + Mệnh đề 2 (hoặc tách dấu chấm)',
      'Mệnh đề quan hệ: N (người) + who/that + V · N (vật) + which/that + (S) + V',
    ],
    usagePoints: [
      'Không nối hai mệnh đề độc lập chỉ bằng dấu phẩy (lỗi comma splice); hãy dùng liên từ hoặc chấm câu.',
      'Tránh câu thiếu động từ chính ("be") trước tính từ như "I very busy".',
      'Đặt trạng ngữ theo thứ tự tự nhiên: cách thức -> nơi chốn -> thời gian.',
    ],
    vietnamesePitfalls: [
      {
        wrong: 'This topic very useful, I want to practice it again.',
        right: 'This topic is very useful, so I want to practice it again.',
        reason_vi:
          'Thiếu động từ "is" trước tính từ và thiếu liên từ "so" giữa hai mệnh đề độc lập.',
      },
      {
        wrong: 'I very like the feedback which my teacher gave it to me.',
        right: 'I really like the feedback which my teacher gave me.',
        reason_vi:
          'Không dùng "very" trực tiếp trước động từ "like", và không lặp lại tân ngữ "it" trong mệnh đề quan hệ.',
      },
    ],
    examples: [
      {
        en: 'The schedule that we agreed on works well for my evening routine.',
        vi: 'Lịch học mà chúng ta thống nhất rất hợp với thói quen buổi tối của tôi.',
        focus: 'that we agreed on',
      },
      {
        en: 'He reviewed the notes carefully at home before the meeting.',
        vi: 'Anh ấy xem lại ghi chú cẩn thận ở nhà trước buổi họp.',
        focus: 'carefully (cách thức) + at home (nơi chốn) + before (thời gian)',
      },
    ],
    quickCheckTip:
      'Đếm số động từ chính trong câu: nếu có 2 mệnh đề đầy đủ S+V mà chỉ ngăn bằng dấu phẩy thì cần thêm liên từ hoặc tách câu.',
  },
  {
    id: 'verb-patterns',
    title: 'Động từ theo sau (V-ing / to V)',
    shortLabel: 'Verb Patterns',
    cefrRange: 'B1–B2',
    primaryTag: 'Verb Patterns',
    aliases: [
      'verb pattern',
      'verb patterns',
      'gerund',
      'infinitive',
      'v-ing',
      'to v',
      'to-v',
      'động từ theo sau',
      'động từ nguyên mẫu',
    ],
    skill: 'writing',
    summary: 'Chọn đúng dạng V-ing, to V hay động từ nguyên mẫu sau động từ chính.',
    formula: [
      'V + V-ing: avoid, enjoy, finish, suggest, mind, practice, consider',
      'V + to V: decide, plan, expect, manage, offer, promise, refuse',
      'V + O + V (không to): make, let, help (có thể bỏ to)',
    ],
    usagePoints: [
      'Ghi nhớ nhóm động từ hay gặp trong giao tiếp công việc và IELTS như suggest + V-ing, avoid + V-ing.',
      'Sau "suggest" không dùng "suggest someone to do"; hãy dùng "suggest + V-ing" hoặc "suggest that S + V".',
      'Phân biệt cặp đổi nghĩa: remember/stop/try + V-ing khác với + to V.',
    ],
    vietnamesePitfalls: [
      {
        wrong: 'My teacher suggested me to read one short article daily.',
        right: 'My teacher suggested reading one short article daily.',
        reason_vi:
          '"Suggest" không đi theo mẫu suggest + O + to V; dùng suggest + V-ing hoặc suggest that I read.',
      },
      {
        wrong: 'I avoid to translate word by word when speaking.',
        right: 'I avoid translating word by word when speaking.',
        reason_vi: 'Sau "avoid" luôn dùng V-ing.',
      },
    ],
    examples: [
      {
        en: 'We decided to focus on pronunciation before the next mock test.',
        vi: 'Chúng tôi quyết định tập trung vào phát âm trước bài thi thử tới.',
        focus: 'decided to focus',
      },
      {
        en: 'Short daily drills make me speak more naturally.',
        vi: 'Bài luyện ngắn hằng ngày giúp tôi nói tự nhiên hơn.',
        focus: 'make me speak',
      },
    ],
    quickCheckTip:
      'Hễ thấy "suggest / recommend / avoid / finish / enjoy" thì kiểm tra ngay động từ sau nó đã thêm -ing chưa.',
  },
  {
    id: 'conditionals-passive',
    title: 'Câu điều kiện & Câu bị động',
    shortLabel: 'Điều kiện & Bị động',
    cefrRange: 'B1–C1',
    primaryTag: 'Câu điều kiện & Bị động',
    aliases: [
      'câu điều kiện',
      'cau dieu kien',
      'conditional',
      'conditionals',
      'câu bị động',
      'cau bi dong',
      'passive',
      'passive voice',
    ],
    skill: 'writing',
    summary:
      'Diễn đạt giả định theo đúng mức độ thực tế và dùng bị động khi nhấn mạnh đối tượng chịu tác động.',
    formula: [
      'Điều kiện loại 1 (có thể xảy ra): If + S + V (hiện tại đơn), S + will/can + V',
      'Điều kiện loại 2 (giả định hiện tại): If + S + V2/were, S + would/could + V',
      'Bị động: S + be (chia theo thì) + V3/V-ed (+ by O)',
    ],
    usagePoints: [
      'Trong mệnh đề "If" của câu điều kiện loại 1 không dùng "will" (viết "If it rains", không viết "If it will rain").',
      'Chỉ dùng bị động với ngoại động từ có tân ngữ; các động từ như happen, occur, appear, belong không có dạng bị động.',
      'Dùng bị động trong báo cáo hoặc Task 1 để giữ văn phong khách quan.',
    ],
    vietnamesePitfalls: [
      {
        wrong: 'The problem was happened during the live call.',
        right: 'The problem happened during the live call.',
        reason_vi: '"Happen" là nội động từ, không chia bị động "was happened".',
      },
      {
        wrong: 'If I will have more time tonight, I will finish the homework.',
        right: 'If I have more time tonight, I will finish the homework.',
        reason_vi: 'Mệnh đề If loại 1 chia Hiện tại đơn, chỉ dùng "will" ở mệnh đề chính.',
      },
    ],
    examples: [
      {
        en: 'If you record your answer, you will notice missed ending sounds.',
        vi: 'Nếu bạn ghi âm câu trả lời, bạn sẽ nhận ra các âm cuối bị bỏ sót.',
        focus: 'If ... record, ... will notice',
      },
      {
        en: 'All lesson notes are saved automatically after the session ends.',
        vi: 'Mọi ghi chú buổi học được lưu tự động sau khi buổi học kết thúc.',
        focus: 'are saved',
      },
    ],
    quickCheckTip:
      'Kiểm tra hai dấu hiệu: không đặt "will" ngay sau "If", và luôn có đủ "be + V3" khi chia bị động.',
  },
  {
    id: 'vocabulary-collocations',
    title: 'Chọn từ & cụm từ tự nhiên (Collocations)',
    shortLabel: 'Từ vựng',
    cefrRange: 'B1–C1',
    primaryTag: 'Từ vựng',
    aliases: [
      'từ vựng',
      'tu vung',
      'vocabulary',
      'word choice',
      'collocation',
      'collocations',
      'phrasal verb',
      'cụm từ',
      'dùng từ',
      'lexical',
      'lexical resource',
    ],
    skill: 'speaking',
    summary:
      'Ghép động từ và danh từ theo cụm tự nhiên của người bản xứ thay vì dịch từng từ tiếng Việt.',
    formula: [
      'make + a mistake / a decision / progress / an effort',
      'do + homework / research / exercise / a favor',
      'take + notes / responsibility / a break · pay + attention',
    ],
    usagePoints: [
      'Học từ mới cùng động từ hoặc tính từ hay đi kèm và một câu ngữ cảnh thực tế.',
      'Phân biệt cặp từ dễ nhầm do dịch từ tiếng Việt: do/make, say/tell/speak, borrow/lend, bring/take.',
      'Ưu tiên cụm chính xác, tự nhiên hơn là từ khó nhưng dùng sai ngữ cảnh.',
    ],
    vietnamesePitfalls: [
      {
        wrong: 'I want to do progress and open my knowledge.',
        right: 'I want to make progress and broaden my knowledge.',
        reason_vi:
          'Dịch sát "mở rộng kiến thức" thành "open" không tự nhiên; tiếng Anh dùng "make progress" và "broaden/expand knowledge".',
      },
      {
        wrong: 'Please tell with me if the schedule changes.',
        right: 'Please let me know if the schedule changes.',
        reason_vi: '"Tell" đi trực tiếp với tân ngữ (tell me), không dùng "tell with me".',
      },
    ],
    examples: [
      {
        en: 'She made steady progress after taking detailed notes in class.',
        vi: 'Cô ấy tiến bộ đều đặn sau khi ghi chú chi tiết trên lớp.',
        focus: 'made steady progress / taking notes',
      },
      {
        en: 'Could you pay closer attention to word stress in longer nouns?',
        vi: 'Bạn chú ý hơn vào trọng âm của các danh từ dài nhé?',
        focus: 'pay closer attention to',
      },
    ],
    quickCheckTip:
      'Khi tra một danh từ mới, luôn đọc thêm mục cụm từ đi kèm (collocations) để biết nó ghép với make, do hay take.',
  },
  {
    id: 'coherence-linking',
    title: 'Mạch lạc & từ nối (Linking Devices)',
    shortLabel: 'Mạch lạc & liên kết',
    cefrRange: 'B1–C1',
    primaryTag: 'Mạch lạc & liên kết',
    aliases: [
      'mạch lạc & liên kết',
      'mach lac & lien ket',
      'mạch lạc',
      'liên kết',
      'coherence',
      'cohesion',
      'fluency',
      'trôi chảy',
      'linking',
      'linking words',
      'từ nối',
      'transition',
      'although',
      'because',
    ],
    skill: 'writing',
    summary: 'Kết nối ý mạch lạc bằng đúng một từ nối cho mỗi quan hệ nguyên nhân hoặc tương phản.',
    formula: [
      'Tương phản: Although / Even though + S + V, S + V (KHÔNG thêm "but")',
      'Tương phản + cụm danh từ: Despite / In spite of + N/V-ing, S + V',
      'Nguyên nhân: Because + S + V, S + V (KHÔNG thêm "so") · Because of + N/V-ing',
    ],
    usagePoints: [
      'Mỗi cặp mệnh đề chỉ dùng một liên từ phụ thuộc (Although hoặc but, Because hoặc so), không ghép đôi cả hai.',
      'Phân biệt từ nối đi với mệnh đề (although, because) và giới từ nối đi với cụm danh từ (despite, because of).',
      'Dùng từ nối đúng quan hệ logic: However (chuyển ý), Therefore (hệ quả), For instance (ví dụ).',
    ],
    vietnamesePitfalls: [
      {
        wrong: 'Although the article was long, but I understood the main idea.',
        right: 'Although the article was long, I understood the main idea.',
        reason_vi:
          'Tiếng Việt có cặp "Tuy... nhưng...", nhưng tiếng Anh chỉ giữ "Although" hoặc "but", không dùng cả hai trong một câu.',
      },
      {
        wrong: 'Because of the traffic was heavy, I arrived ten minutes late.',
        right: 'Because the traffic was heavy, I arrived ten minutes late.',
        reason_vi:
          'Trước một mệnh đề đủ S+V dùng "Because"; chỉ dùng "Because of" trước cụm danh từ ("Because of the heavy traffic").',
      },
    ],
    examples: [
      {
        en: 'Although my schedule is tight, I still review ten cards each evening.',
        vi: 'Dù lịch trình bận rộn, tôi vẫn ôn mười thẻ mỗi tối.',
        focus: 'Although ... (không có but)',
      },
      {
        en: 'Despite the difficult vocabulary, she completed the reading on time.',
        vi: 'Bất chấp từ vựng khó, cô ấy vẫn hoàn thành bài đọc đúng giờ.',
        focus: 'Despite + cụm danh từ',
      },
    ],
    quickCheckTip:
      'Quét nhanh bài viết xem có câu nào chứa cả "Although... but" hoặc "Because... so" không; nếu có hãy bỏ một từ.',
  },
  {
    id: 'pronunciation-endings',
    title: 'Phát âm âm cuối & trọng âm',
    shortLabel: 'Phát âm',
    cefrRange: 'A2–B2',
    primaryTag: 'Phát âm',
    aliases: [
      'phát âm',
      'phat am',
      'pronunciation',
      'ending sound',
      'ending sounds',
      'âm cuối',
      'am cuoi',
      'trọng âm',
      'stress',
      'intonation',
      'ngữ điệu',
      '-ed',
      '-s/-es',
    ],
    skill: 'speaking',
    summary:
      'Giữ rõ âm cuối (-s/-es, -ed, phụ âm cuối) và nhấn đúng trọng âm từ để người nghe hiểu ngay.',
    formula: [
      'Đuôi -ed: /ɪd/ sau /t, d/ (wanted) · /t/ sau âm vô thanh (worked) · /d/ còn lại (played)',
      'Đuôi -s/-es: /ɪz/ sau /s, z, ʃ, tʃ, dʒ/ (watches) · /s/ sau vô thanh (books) · /z/ còn lại (days)',
      'Danh từ 2 âm tiết thường nhấn âm 1 (REcord, PROject); động từ 2 âm tiết thường nhấn âm 2 (reCORD, proJECT)',
    ],
    usagePoints: [
      'Không nuốt âm cuối /s/, /t/, /d/, /k/ vì dễ làm đổi nghĩa từ (life / like / light) hoặc mất dấu hiệu thì quá khứ.',
      'Nối âm nhẹ khi âm cuối của từ trước là phụ âm và từ sau bắt đầu bằng nguyên âm (check it -> /tʃekɪt/).',
      'Nhấn mạnh vào từ mang nội dung (danh từ, động từ chính, tính từ) thay vì đọc đều tất cả các từ.',
    ],
    vietnamesePitfalls: [
      {
        wrong: 'Đọc "worked" thành /wɜːk-ɪd/ (hai âm tiết) hoặc bỏ hẳn âm /t/.',
        right: 'Đọc "worked" một âm tiết /wɜːrkt/ với âm gió /t/ gọn ở cuối.',
        reason_vi:
          'Chỉ thêm âm tiết /ɪd/ khi động từ gốc kết thúc bằng âm /t/ hoặc /d/ (needed, decided).',
      },
      {
        wrong: 'Đọc "five minutes" thiếu âm /s/ ở cuối "minutes".',
        right: 'Giữ rõ âm /s/ cuối từ "minutes" (/ˈmɪnɪts/) khi đi với số nhiều.',
        reason_vi:
          'Tiếng Việt không có phụ âm cuối bật hơi nên rất dễ bỏ sót đuôi số nhiều khi nói nhanh.',
      },
    ],
    examples: [
      {
        en: 'She finished three tasks and checked the details carefully.',
        vi: 'Cô ấy hoàn thành ba đầu việc và kiểm tra kỹ các chi tiết.',
        focus: 'finished /t/ · tasks /s/ · checked /t/',
      },
      {
        en: 'We need to record a short summary of the project.',
        vi: 'Chúng ta cần ghi âm một bản tóm tắt ngắn về dự án.',
        focus: 'reCORD (V) · PROject (N)',
      },
    ],
    quickCheckTip:
      'Khi luyện nói, giảm tốc độ xuống 80% ở lượt đầu để đọc rõ từng âm cuối -s/-ed rồi mới tăng tốc tự nhiên.',
  },
];

export function normalizeGrammarTag(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9/\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getGrammarGuideById(id: string | null | undefined): GrammarGuide | null {
  if (!id) return null;
  return GRAMMAR_GUIDES.find((guide) => guide.id === id) ?? null;
}

export function findGrammarGuideForTag(tag: string | null | undefined): GrammarGuide | null {
  if (!tag) return null;
  const rawLower = tag.trim().toLowerCase();
  const normalized = normalizeGrammarTag(tag);
  if (!normalized) return null;

  for (const guide of GRAMMAR_GUIDES) {
    if (
      guide.id === normalized ||
      guide.primaryTag.toLowerCase() === rawLower ||
      normalizeGrammarTag(guide.primaryTag) === normalized ||
      guide.aliases.some(
        (alias) => alias.toLowerCase() === rawLower || normalizeGrammarTag(alias) === normalized,
      )
    ) {
      return guide;
    }
  }

  let bestGuide: GrammarGuide | null = null;
  let bestScore = 0;

  for (const guide of GRAMMAR_GUIDES) {
    const candidates = [guide.primaryTag, guide.shortLabel, ...guide.aliases];
    let score = 0;
    for (const candidate of candidates) {
      const normCandidate = normalizeGrammarTag(candidate);
      if (!normCandidate || normCandidate.length < 2) continue;
      if (normalized.includes(normCandidate)) {
        score = Math.max(score, 100 + normCandidate.length);
      } else if (normCandidate.includes(normalized) && normalized.length >= 4) {
        score = Math.max(score, 60 + normalized.length);
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestGuide = guide;
    }
  }

  return bestScore > 0 ? bestGuide : null;
}

export function buildReviewCardPayloadFromGuide(
  guide: GrammarGuide,
  enrollmentId: string,
  sourceTag?: string | null,
): ReviewCardCreateBody {
  const firstPitfall = guide.vietnamesePitfalls[0];
  const firstExample = guide.examples[0];
  const tagPrefix =
    sourceTag &&
    sourceTag.trim() &&
    sourceTag.trim().toLowerCase() !== guide.shortLabel.toLowerCase()
      ? `[${sourceTag.trim()}] `
      : '';
  const promptFront = `${tagPrefix}${guide.title}`.slice(0, 500);
  const answerParts = [
    guide.formula[0] ? `Công thức: ${guide.formula[0]}` : '',
    firstPitfall ? `Tránh: ${firstPitfall.wrong} -> Đúng: ${firstPitfall.right}` : '',
    guide.quickCheckTip,
  ].filter(Boolean);

  return {
    enrollment_id: enrollmentId,
    skill: guide.skill,
    category: 'grammar',
    prompt_front: promptFront,
    answer_back: answerParts.join(' | ').slice(0, 1000),
    ...(firstExample ? { example_sentence: firstExample.en.slice(0, 500) } : {}),
  };
}
