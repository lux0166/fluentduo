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
    video_key: 'a2-bbc-how-organised',
    title: 'How organised are you? — Real Easy English',
    title_vi: 'Bạn là người ngăn nắp tới mức nào?',
    cefr_level: 'A2',
    topic: 'BBC Learning English · Đời sống',
    duration_seconds: 400,
    speaker_accent: 'UK',
    source_url: 'https://www.youtube.com/watch?v=v8EZmbQTy8k',
    segments: [
      {
        start_sec: 0,
        end_sec: 2,
        text_en: 'Hi Becca. How are you feeling?',
        text_vi: 'Chào Becca. Hôm nay bạn thấy thế nào?',
        focus_words: ['feeling'],
      },
      {
        start_sec: 2,
        end_sec: 7,
        text_en:
          "Ooh, I'm feeling alright, Georgie, but I had a little bit of a stressful morning.",
        text_vi: 'Ồ, mình vẫn ổn Georgie ạ, nhưng sáng nay hơi căng thẳng một chút.',
        focus_words: ['alright', 'stressful morning'],
      },
      {
        start_sec: 7,
        end_sec: 13,
        text_en:
          "Oh no! Because when I got to work, I realised that I didn't have my work pass on me.",
        text_vi: 'Ôi không! Khi tới chỗ làm, mình mới nhận ra quên mang thẻ nhân viên.',
        focus_words: ['realised', 'work pass'],
      },
      {
        start_sec: 13,
        end_sec: 16,
        text_en: 'So, my work pass... you need to get into the building.',
        text_vi: 'Thẻ nhân viên là thứ bạn cần để vào được tòa nhà.',
        focus_words: ['get into', 'building'],
      },
      {
        start_sec: 16,
        end_sec: 22,
        text_en: 'Oh no! And, yeah, I think I might have left it in a different jacket.',
        text_vi: 'Ôi trời! Mình nghĩ có lẽ mình đã để quên nó trong chiếc áo khoác khác.',
        focus_words: ['might have left', 'different jacket'],
      },
      {
        start_sec: 22,
        end_sec: 24,
        text_en: 'Becca, are you a disorganised person?',
        text_vi: 'Becca, bạn có phải là người hay bừa bộn không?',
        focus_words: ['disorganised'],
      },
      {
        start_sec: 24,
        end_sec: 27,
        text_en: "I'm a little bit disorganised, Georgie.",
        text_vi: 'Mình hơi thiếu ngăn nắp một chút, Georgie ạ.',
        focus_words: ['a little bit', 'disorganised'],
      },
      {
        start_sec: 27,
        end_sec: 33,
        text_en:
          "Well, Becca, in this episode of Real Easy English, we're talking about organising.",
        text_vi: 'Vậy Becca, trong tập Real Easy English hôm nay, chúng ta sẽ nói về sự ngăn nắp.',
        focus_words: ['episode', 'organising'],
      },
      {
        start_sec: 33,
        end_sec: 41,
        text_en:
          'Yes, but before we get into that, we need to remind our viewers and listeners that they can get a free worksheet and a transcript',
        text_vi:
          'Đúng rồi, nhưng trước khi bắt đầu, hãy nhắc khán giả rằng mọi người có thể tải bài tập và bản chép lời miễn phí',
        focus_words: ['remind', 'worksheet', 'transcript'],
      },
      {
        start_sec: 41,
        end_sec: 45,
        text_en: 'for this episode over on our website, bbclearningenglish.com',
        text_vi: 'cho tập này ngay trên trang web bbclearningenglish.com.',
        focus_words: ['website'],
      },
      {
        start_sec: 50,
        end_sec: 56,
        text_en: "OK Becca. So, it seems like you're not a very organised person, maybe?",
        text_vi: 'Được rồi Becca. Có vẻ bạn không phải kiểu người quá ngăn nắp nhỉ?',
        focus_words: ['seems like', 'organised'],
      },
      {
        start_sec: 56,
        end_sec: 58,
        text_en: 'But what about your living space?',
        text_vi: 'Còn không gian sống của bạn thì sao?',
        focus_words: ['living space'],
      },
    ],
    questions: [
      {
        id: 'q1',
        prompt_en: 'Why did Becca have a stressful morning?',
        prompt_vi: 'Vì sao Becca có một buổi sáng căng thẳng?',
        options: [
          'She missed her morning train',
          'She forgot her work pass at home',
          'She lost her phone at work',
          'She woke up two hours late',
        ],
        correct_index: 1,
        explanation_vi: 'Becca nói cô nhận ra mình không mang thẻ nhân viên ("work pass").',
      },
      {
        id: 'q2',
        prompt_en: 'Where does Becca think she left her work pass?',
        prompt_vi: 'Becca nghĩ mình đã để quên thẻ ở đâu?',
        options: [
          'Inside her backpack',
          'On the kitchen table',
          'In a different jacket',
          'At the reception desk',
        ],
        correct_index: 2,
        explanation_vi: 'Cô nói "I think I might have left it in a different jacket".',
      },
      {
        id: 'q3',
        prompt_en: 'What is the main topic of this episode?',
        prompt_vi: 'Chủ đề chính của tập này là gì?',
        options: ['Commuting to work', 'Organising', 'Buying jackets', 'Office meetings'],
        correct_index: 1,
        explanation_vi: 'Georgie giới thiệu "we\'re talking about organising".',
      },
    ],
  },
  {
    video_key: 'a2-bbc-winter-words',
    title: 'How to talk about winter in English — Weather Words',
    title_vi: 'Từ vựng tiếng Anh mô tả thời tiết mùa đông',
    cefr_level: 'A2',
    topic: 'BBC Learning English · Từ vựng',
    duration_seconds: 120,
    speaker_accent: 'UK',
    source_url: 'https://www.youtube.com/watch?v=EJaCDXUKbWk',
    segments: [
      {
        start_sec: 0,
        end_sec: 6,
        text_en:
          "What do you think about winter? It's cold and some of the weather can be difficult.",
        text_vi: 'Bạn nghĩ sao về mùa đông? Trời lạnh và một số kiểu thời tiết khá khắc nghiệt.',
        focus_words: ['winter', 'difficult'],
      },
      {
        start_sec: 6,
        end_sec: 11,
        text_en: "Let's learn a bit more about it and some of the words we use to talk about it.",
        text_vi: 'Hãy cùng tìm hiểu thêm và học các từ vựng dùng để nói về mùa đông nhé.',
        focus_words: ['a bit more'],
      },
      {
        start_sec: 11,
        end_sec: 18,
        text_en:
          'I went to the weather studio to learn more from BBC weather presenter Elizabeth Rizzini.',
        text_vi:
          'Tôi đã tới trường quay thời tiết để hỏi thêm biên tập viên thời tiết BBC Elizabeth Rizzini.',
        focus_words: ['weather studio', 'presenter'],
      },
      {
        start_sec: 18,
        end_sec: 24,
        text_en:
          'Now, we talked about snow. Are there other kinds of weather that we often get in the winter?',
        text_vi:
          'Chúng ta vừa nói về tuyết. Còn những kiểu thời tiết nào khác thường gặp vào mùa đông không?',
        focus_words: ['kinds of weather'],
      },
      {
        start_sec: 24,
        end_sec: 35,
        text_en:
          "Well, we can get ice. That's when it rains and then everything freezes as we see a frost develop and temperatures drop below freezing by night.",
        text_vi:
          'Có băng giá nữa. Đó là khi trời mưa rồi mọi thứ đóng băng, sương giá xuất hiện và nhiệt độ ban đêm xuống dưới 0 độ.',
        focus_words: ['freezes', 'frost', 'below freezing'],
      },
      {
        start_sec: 35,
        end_sec: 46,
        text_en:
          "So, ice can be very dangerous. Sometimes when it snows, then the wind can blow the snow and that's what's known as a 'blizzard'.",
        text_vi:
          'Băng rất nguy hiểm. Đôi khi trời có tuyết kèm gió lớn thổi mạnh, hiện tượng đó gọi là bão tuyết (blizzard).',
        focus_words: ['dangerous', 'blizzard'],
      },
      {
        start_sec: 46,
        end_sec: 52,
        text_en: 'Blizzards can be very dangerous. So, you may have heard of sleet.',
        text_vi:
          'Bão tuyết có thể rất nguy hiểm. Ngoài ra có thể bạn đã nghe đến mưa tuyết (sleet).',
        focus_words: ['sleet'],
      },
      {
        start_sec: 52,
        end_sec: 58,
        text_en: "Sleet is like very wet snow. It's that rain before it properly turns to snow.",
        text_vi:
          'Mưa tuyết giống như tuyết rất ướt, là dạng mưa ngay trước khi chuyển hẳn thành tuyết.',
        focus_words: ['wet snow', 'turns to'],
      },
      {
        start_sec: 58,
        end_sec: 64,
        text_en: 'You might have heard of hail. Hail is formed in big clouds.',
        text_vi: 'Bạn cũng có thể nghe về mưa đá (hail). Mưa đá hình thành trong các đám mây lớn.',
        focus_words: ['hail', 'formed'],
      },
      {
        start_sec: 64,
        end_sec: 67,
        text_en: 'Sometimes you can see it in thunderstorms too.',
        text_vi: 'Đôi khi bạn cũng thấy mưa đá trong các cơn giông bão.',
        focus_words: ['thunderstorms'],
      },
      {
        start_sec: 67,
        end_sec: 72,
        text_en: "And it's these little pellets of ice that move up and down in the cloud",
        text_vi: 'Đó là những viên băng nhỏ di chuyển lên xuống bên trong đám mây',
        focus_words: ['pellets of ice'],
      },
      {
        start_sec: 72,
        end_sec: 79,
        text_en:
          'and then become so heavy that they fall out of the cloud, still as a little pellet.',
        text_vi: 'rồi trở nên quá nặng và rơi xuống đất vẫn giữ nguyên dạng viên băng nhỏ.',
        focus_words: ['heavy', 'fall out'],
      },
    ],
    questions: [
      {
        id: 'q1',
        prompt_en: 'What is a "blizzard" according to the presenter?',
        prompt_vi: 'Theo người dẫn chương trình, "blizzard" là gì?',
        options: [
          'Light rain before snow',
          'Snow blown strongly by the wind',
          'Little ice pellets from thunderstorms',
          'Morning frost on glass',
        ],
        correct_index: 1,
        explanation_vi: 'Đoạn 6 giải thích "when it snows, then the wind can blow the snow".',
      },
      {
        id: 'q2',
        prompt_en: 'How does the presenter describe "sleet"?',
        prompt_vi: 'Biên tập viên mô tả "sleet" như thế nào?',
        options: [
          'Very wet snow / rain before turning to snow',
          'Dry snow with strong wind',
          'Solid ice blocks on roads',
          'Warm rain in spring',
        ],
        correct_index: 0,
        explanation_vi: 'Đoạn 8 nêu "Sleet is like very wet snow".',
      },
      {
        id: 'q3',
        prompt_en: 'Where is hail formed?',
        prompt_vi: 'Mưa đá (hail) hình thành ở đâu?',
        options: ['On frozen lakes', 'In big clouds', 'Under tree branches', 'At sea level'],
        correct_index: 1,
        explanation_vi: 'Đoạn 9 nói rõ "Hail is formed in big clouds".',
      },
    ],
  },
  {
    video_key: 'b1-bbc-coffee-climate',
    title: 'Climate change might affect your coffee! — 6 Minute English',
    title_vi: 'Biến đổi khí hậu có thể ảnh hưởng tới cà phê Việt Nam?',
    cefr_level: 'B1',
    topic: 'BBC 6 Minute English · Môi trường',
    duration_seconds: 371,
    speaker_accent: 'UK',
    source_url: 'https://www.youtube.com/watch?v=AeaSvauKFAQ',
    segments: [
      {
        start_sec: 0,
        end_sec: 8,
        text_en:
          "Hi Neil. Hi Georgie. Neil, from our time in the office, I know you're a big coffee drinker, but could you live without it?",
        text_vi:
          'Chào Neil. Chào Georgie. Neil, làm chung văn phòng mình biết cậu rất thích uống cà phê, nhưng cậu có sống thiếu nó được không?',
        focus_words: ['coffee drinker', 'live without'],
      },
      {
        start_sec: 8,
        end_sec: 14,
        text_en: "Ooh, that's hard. I could of course live without it, but I don't want to.",
        text_vi: 'Ồ, khó đấy. Tất nhiên là sống được, nhưng mình chẳng muốn chút nào.',
        focus_words: ['of course'],
      },
      {
        start_sec: 14,
        end_sec: 16,
        text_en: 'My life would be worse.',
        text_vi: 'Cuộc sống của mình sẽ tệ hơn nhiều.',
        focus_words: ['worse'],
      },
      {
        start_sec: 16,
        end_sec: 18,
        text_en: 'I need two cups a day.',
        text_vi: 'Mình cần hai ly mỗi ngày.',
        focus_words: ['two cups a day'],
      },
      {
        start_sec: 18,
        end_sec: 20,
        text_en: 'Me too. Two cups a day...',
        text_vi: 'Mình cũng vậy. Hai ly mỗi ngày...',
        focus_words: ['me too'],
      },
      {
        start_sec: 20,
        end_sec: 22,
        text_en: 'sometimes three if I really need it.',
        text_vi: 'đôi khi ba ly nếu thật sự cần tỉnh táo.',
        focus_words: ['sometimes'],
      },
      {
        start_sec: 22,
        end_sec: 26,
        text_en: "Well, today on 6 Minute English, we're talking about Vietnamese coffee.",
        text_vi: 'Hôm nay trong 6 Minute English, chúng ta sẽ nói về cà phê Việt Nam.',
        focus_words: ['Vietnamese coffee'],
      },
      {
        start_sec: 26,
        end_sec: 32,
        text_en:
          'Vietnam is a nation that likes to drink coffee, and it also exports coffee around the world.',
        text_vi:
          'Việt Nam là quốc gia rất chuộng uống cà phê và cũng xuất khẩu cà phê đi khắp thế giới.',
        focus_words: ['nation', 'exports'],
      },
      {
        start_sec: 32,
        end_sec: 37,
        text_en:
          'But climate change is impacting coffee growers and could change the global coffee industry.',
        text_vi:
          'Nhưng biến đổi khí hậu đang tác động tới người trồng cà phê và có thể thay đổi ngành cà phê toàn cầu.',
        focus_words: ['climate change', 'impacting', 'coffee industry'],
      },
      {
        start_sec: 37,
        end_sec: 45,
        text_en:
          "Today on 6 Minute English, we'll be talking about this and asking, Will Vietnamese coffee beat climate change?",
        text_vi:
          'Hôm nay chúng ta sẽ bàn về vấn đề này với câu hỏi: Cà phê Việt Nam có vượt qua được biến đổi khí hậu không?',
        focus_words: ['beat climate change'],
      },
      {
        start_sec: 46,
        end_sec: 50,
        text_en: "OK. Neil, let's start with a quiz question.",
        text_vi: 'Được rồi Neil, hãy bắt đầu bằng một câu đố nhé.',
        focus_words: ['quiz question'],
      },
      {
        start_sec: 50,
        end_sec: 59,
        text_en:
          "Vietnam is a big exporter of coffee, as we've mentioned, but how many people in Vietnam are estimated to work in the coffee industry?",
        text_vi:
          'Việt Nam là nước xuất khẩu cà phê lớn, vậy ước tính có bao nhiêu người Việt Nam đang làm việc trong ngành cà phê?',
        focus_words: ['exporter', 'estimated'],
      },
    ],
    questions: [
      {
        id: 'q1',
        prompt_en: 'How many cups of coffee does Neil normally need each day?',
        prompt_vi: 'Neil thường cần bao nhiêu ly cà phê mỗi ngày?',
        options: ['One cup', 'Two cups', 'Four cups', 'None'],
        correct_index: 1,
        explanation_vi: 'Neil nói thẳng "I need two cups a day".',
      },
      {
        id: 'q2',
        prompt_en: 'Which country is the focus of this 6 Minute English episode?',
        prompt_vi: 'Quốc gia nào là trọng tâm của tập 6 Minute English này?',
        options: ['Brazil', 'Colombia', 'Vietnam', 'Ethiopia'],
        correct_index: 2,
        explanation_vi: 'Georgie giới thiệu "we\'re talking about Vietnamese coffee".',
      },
      {
        id: 'q3',
        prompt_en: 'What challenge is affecting coffee growers mentioned in the clip?',
        prompt_vi: 'Thách thức nào đang ảnh hưởng đến người trồng cà phê?',
        options: [
          'Climate change',
          'Lower coffee demand',
          'Shortage of coffee shops',
          'Higher shipping taxes',
        ],
        correct_index: 0,
        explanation_vi: 'Đoạn 9 nói rõ "climate change is impacting coffee growers".',
      },
    ],
  },
  {
    video_key: 'b1-teded-cavities',
    title: 'What causes cavities? — Mel Rosenberg',
    title_vi: 'Nguyên nhân nào gây ra sâu răng?',
    cefr_level: 'B1',
    topic: 'TED-Ed · Sức khỏe & Khoa học',
    duration_seconds: 300,
    speaker_accent: 'US',
    source_url: 'https://www.youtube.com/watch?v=zGoBFU1q4g0',
    segments: [
      {
        start_sec: 7,
        end_sec: 16,
        text_en:
          'When a team of archaeologists recently came across some 15,000 year-old human remains, they made an interesting discovery.',
        text_vi:
          'Khi một nhóm nhà khảo cổ học gần đây tìm thấy hài cốt người khoảng 15.000 năm tuổi, họ đã có một khám phá thú vị.',
        focus_words: ['archaeologists', 'came across', 'discovery'],
      },
      {
        start_sec: 16,
        end_sec: 20,
        text_en: 'The teeth of those ancient humans were riddled with holes.',
        text_vi: 'Răng của những người cổ đại này có rất nhiều lỗ sâu.',
        focus_words: ['ancient', 'riddled with'],
      },
      {
        start_sec: 20,
        end_sec: 29,
        text_en:
          'Their cavities were caused by the same thing that still plagues us today, specific tiny microbes that live in our mouths.',
        text_vi:
          'Lỗ sâu răng của họ bắt nguồn từ cùng nguyên nhân vẫn ám ảnh chúng ta ngày nay: các vi sinh vật nhỏ bé sống trong miệng.',
        focus_words: ['cavities', 'microbes'],
      },
      {
        start_sec: 29,
        end_sec: 31,
        text_en: 'These microbes are with us soon after birth.',
        text_vi: 'Những vi sinh vật này đã ở cùng ta ngay sau khi chào đời.',
        focus_words: ['soon after birth'],
      },
      {
        start_sec: 31,
        end_sec: 35,
        text_en: "We typically pick them up as babies from our mothers' mouths.",
        text_vi: 'Chúng ta thường nhận chúng từ miệng của mẹ khi còn sơ sinh.',
        focus_words: ['typically', 'pick them up'],
      },
      {
        start_sec: 35,
        end_sec: 40,
        text_en:
          'And as our teeth erupt, they naturally begin to accumulate communities of bacteria.',
        text_vi: 'Khi răng bắt đầu mọc, chúng tự nhiên tích tụ các quần thể vi khuẩn.',
        focus_words: ['erupt', 'accumulate', 'bacteria'],
      },
      {
        start_sec: 40,
        end_sec: 49,
        text_en:
          'Depending on what we eat, and specifically how much sugar we consume, certain microbes can overpopulate and cause cavities.',
        text_vi:
          'Tùy vào thực phẩm ta ăn, đặc biệt là lượng đường tiêu thụ, một số vi khuẩn sẽ sinh sôi quá mức và gây sâu răng.',
        focus_words: ['consume', 'overpopulate'],
      },
      {
        start_sec: 49,
        end_sec: 56,
        text_en:
          'Diets high in sugary foods cause an explosion of bacteria called mutans streptococci in our mouths.',
        text_vi:
          'Chế độ ăn nhiều đường khiến vi khuẩn mutans streptococci bùng nổ trong khoang miệng.',
        focus_words: ['sugary foods', 'explosion'],
      },
      {
        start_sec: 56,
        end_sec: 64,
        text_en:
          'Like humans, these microorganisms love sugar, using it as a molecular building block and energy source.',
        text_vi:
          'Giống con người, nhóm vi sinh vật này rất thích đường, dùng nó làm nguyên liệu cấu tạo và nguồn năng lượng.',
        focus_words: ['microorganisms', 'energy source'],
      },
      {
        start_sec: 64,
        end_sec: 70,
        text_en:
          'As they consume it, the bacteria generate byproducts in the form of acids, such as lactic acid.',
        text_vi:
          'Khi tiêu thụ đường, vi khuẩn tạo ra sản phẩm phụ dạng axit, chẳng hạn như axit lactic.',
        focus_words: ['byproducts', 'lactic acid'],
      },
      {
        start_sec: 70,
        end_sec: 77,
        text_en:
          "Mutans streptococci are resistant to this acid, but unfortunately, our teeth aren't.",
        text_vi:
          'Vi khuẩn mutans streptococci chịu được loại axit này, nhưng tiếc là răng chúng ta thì không.',
        focus_words: ['resistant to', 'unfortunately'],
      },
      {
        start_sec: 77,
        end_sec: 83,
        text_en:
          "While each human tooth is coated in a hardy, protective layer of enamel, it's no match for acid.",
        text_vi:
          'Dù mỗi chiếc răng được phủ lớp men bảo vệ bền chắc, men răng vẫn không chống nổi axit.',
        focus_words: ['protective layer', 'enamel', 'no match for'],
      },
    ],
    questions: [
      {
        id: 'q1',
        prompt_en: 'What did archaeologists find in the 15,000-year-old human remains?',
        prompt_vi: 'Các nhà khảo cổ phát hiện điều gì ở hài cốt 15.000 năm tuổi?',
        options: [
          'Their teeth had many cavities',
          'They had no molars',
          'They used stone toothbrushes',
          'Their enamel was thicker',
        ],
        correct_index: 0,
        explanation_vi:
          'Đoạn 2 nêu rõ "The teeth of those ancient humans were riddled with holes".',
      },
      {
        id: 'q2',
        prompt_en: 'What byproduct do mouth bacteria produce when consuming sugar?',
        prompt_vi: 'Vi khuẩn tạo ra sản phẩm phụ nào khi tiêu thụ đường?',
        options: ['Oxygen', 'Acids like lactic acid', 'Calcium', 'Enamel'],
        correct_index: 1,
        explanation_vi:
          'Đoạn 10 giải thích vi khuẩn sinh ra "byproducts in the form of acids, such as lactic acid".',
      },
      {
        id: 'q3',
        prompt_en: 'Can human tooth enamel easily withstand this bacterial acid?',
        prompt_vi: 'Lớp men răng con người có chống chịu dễ dàng trước loại axit này không?',
        options: [
          'Yes, enamel is completely immune',
          'No, it is no match for acid',
          'Only in adults',
          'Only when drinking water',
        ],
        correct_index: 1,
        explanation_vi: 'Đoạn 12 nhấn mạnh "it\'s no match for acid".',
      },
    ],
  },
  {
    video_key: 'b2-concussion',
    title: 'What happens when you have a concussion? — Clifford Robbins',
    title_vi: 'Điều gì xảy ra khi bạn bị chấn động não?',
    cefr_level: 'B2',
    topic: 'TED-Ed · Não bộ & Thể thao',
    duration_seconds: 375,
    speaker_accent: 'US',
    source_url: 'https://www.youtube.com/watch?v=xvjK-4NXRsM',
    segments: [
      {
        start_sec: 7,
        end_sec: 17,
        text_en:
          'Each year in the United States, players of sports and recreational activities receive between 2.5 and 4 million concussions.',
        text_vi:
          'Hằng năm tại Hoa Kỳ, những người chơi thể thao và hoạt động giải trí gặp khoảng 2,5 đến 4 triệu ca chấn động não.',
        focus_words: ['recreational activities', 'concussions'],
      },
      {
        start_sec: 17,
        end_sec: 20,
        text_en: 'How dangerous are all those concussions?',
        text_vi: 'Những chấn động não đó nguy hiểm tới mức nào?',
        focus_words: ['dangerous'],
      },
      {
        start_sec: 20,
        end_sec: 25,
        text_en:
          'The answer is complicated, and lies in how the brain responds when something strikes it.',
        text_vi:
          'Câu trả lời khá phức tạp và nằm ở cách bộ não phản ứng khi có lực va đập tác động.',
        focus_words: ['complicated', 'responds', 'strikes'],
      },
      {
        start_sec: 25,
        end_sec: 30,
        text_en: 'The brain is made of soft fatty tissue, with a consistency something like jello.',
        text_vi: 'Bộ não cấu tạo từ mô mỡ mềm với độ đặc gần giống như thạch.',
        focus_words: ['fatty tissue', 'consistency'],
      },
      {
        start_sec: 30,
        end_sec: 39,
        text_en:
          "Inside its protective membranes and the skull's hard casing, this delicate organ is usually well-shielded.",
        text_vi:
          'Nằm trong lớp màng bảo vệ và lớp vỏ cứng hộp sọ, cơ quan mong manh này thường được che chắn rất kỹ.',
        focus_words: ['membranes', 'delicate organ', 'well-shielded'],
      },
      {
        start_sec: 39,
        end_sec: 49,
        text_en:
          "But a sudden jolt can make the brain shift and bump against the skull's hard interior, and unlike jello, the brain's tissue isn't uniform.",
        text_vi:
          'Nhưng một cú xóc đột ngột có thể khiến não dịch chuyển và đập vào thành cứng hộp sọ; khác với thạch, mô não không đồng nhất.',
        focus_words: ['sudden jolt', 'interior', 'uniform'],
      },
      {
        start_sec: 49,
        end_sec: 61,
        text_en:
          "It's made of a vast network of 90 billion neurons, which relay signals through their long axons to communicate throughout the brain and control our bodies.",
        text_vi:
          'Não gồm mạng lưới khổng lồ 90 tỉ nơ-ron truyền tín hiệu qua các sợi trục dài để giao tiếp khắp não bộ và điều khiển cơ thể.',
        focus_words: ['vast network', 'neurons', 'relay signals'],
      },
      {
        start_sec: 61,
        end_sec: 69,
        text_en:
          'This spindly structure makes them very fragile so that when impacted, neurons will stretch and even tear.',
        text_vi:
          'Cấu trúc mảnh này khiến nơ-ron rất mong manh, nên khi bị va đập chúng sẽ bị kéo căng và thậm chí đứt gãy.',
        focus_words: ['fragile', 'stretch', 'tear'],
      },
      {
        start_sec: 69,
        end_sec: 81,
        text_en:
          'That not only disrupts their ability to communicate but as destroyed axons begin to degenerate, they also release toxins causing the death of other neurons, too.',
        text_vi:
          'Điều đó vừa làm gián đoạn khả năng truyền tín hiệu, vừa khiến sợi trục bị phá hủy thoái hóa và tiết độc tố làm chết các nơ-ron lân cận.',
        focus_words: ['disrupts', 'degenerate', 'release toxins'],
      },
      {
        start_sec: 81,
        end_sec: 85,
        text_en: 'This combination of events causes a concussion.',
        text_vi: 'Chuỗi hiện tượng kết hợp này chính là nguyên nhân gây ra chấn động não.',
        focus_words: ['combination'],
      },
      {
        start_sec: 85,
        end_sec: 97,
        text_en:
          'The damage can manifest in many different ways including blackout, headache, blurry vision, balance problems, altered mood and behavior, problems with memory, thinking, and sleeping,',
        text_vi:
          'Tổn thương có thể biểu hiện qua nhiều triệu chứng như ngất xỉu, đau đầu, mờ mắt, mất thăng bằng, thay đổi tâm trạng, suy giảm trí nhớ và giấc ngủ,',
        focus_words: ['manifest', 'blurry vision', 'balance problems'],
      },
      {
        start_sec: 97,
        end_sec: 101,
        text_en: 'and the onset of anxiety and depression.',
        text_vi: 'cũng như khởi phát tình trạng lo âu và trầm cảm.',
        focus_words: ['onset', 'anxiety', 'depression'],
      },
    ],
    questions: [
      {
        id: 'q1',
        prompt_en: 'Approximately how many neurons make up the human brain?',
        prompt_vi: 'Bộ não con người có khoảng bao nhiêu nơ-ron?',
        options: ['9 million', '900 million', '90 billion', '9 trillion'],
        correct_index: 2,
        explanation_vi: 'Đoạn 7 nêu rõ "a vast network of 90 billion neurons".',
      },
      {
        id: 'q2',
        prompt_en: 'What happens to destroyed axons as they begin to degenerate?',
        prompt_vi: 'Điều gì xảy ra khi các sợi trục bị hỏng bắt đầu thoái hóa?',
        options: [
          'They harden immediately',
          'They release toxins that can kill other neurons',
          'They turn into protective membranes',
          'They increase blood flow',
        ],
        correct_index: 1,
        explanation_vi:
          'Đoạn 9 giải thích "they also release toxins causing the death of other neurons".',
      },
      {
        id: 'q3',
        prompt_en: 'Which of the following is mentioned as a possible concussion symptom?',
        prompt_vi: 'Triệu chứng nào sau đây được nhắc tới khi bị chấn động não?',
        options: ['Blurry vision and balance problems', 'Tooth decay', 'High fever', 'Skin rash'],
        correct_index: 0,
        explanation_vi: 'Đoạn 11 liệt kê "blackout, headache, blurry vision, balance problems...".',
      },
    ],
  },
  {
    video_key: 'b2-teded-stage-fright',
    title: 'The science of stage fright (and how to overcome it) — Mikael Cho',
    title_vi: 'Khoa học đằng sau nỗi sợ sân khấu và cách vượt qua',
    cefr_level: 'B2',
    topic: 'TED-Ed · Tâm lý & Thuyết trình',
    duration_seconds: 248,
    speaker_accent: 'US',
    source_url: 'https://www.youtube.com/watch?v=K93fMnFKwfI',
    segments: [
      {
        start_sec: 6,
        end_sec: 12,
        text_en: 'Palms sweaty, heart racing, stomach in knots.',
        text_vi: 'Lòng bàn tay đổ mồ hôi, tim đập dồn dập, bụng thắt lại.',
        focus_words: ['palms sweaty', 'heart racing', 'in knots'],
      },
      {
        start_sec: 12,
        end_sec: 14,
        text_en: "You can't cry for help.",
        text_vi: 'Bạn chẳng thể kêu cứu.',
        focus_words: ['cry for help'],
      },
      {
        start_sec: 14,
        end_sec: 17,
        text_en: "Not only is your throat too tight to breathe, but it'd be so embarrassing.",
        text_vi: 'Không chỉ cổ họng nghẹn cứng khó thở, mà điều đó còn vô cùng xấu hổ.',
        focus_words: ['throat', 'embarrassing'],
      },
      {
        start_sec: 17,
        end_sec: 26,
        text_en:
          "No, you aren't being stalked by a monster, you're speaking in public, a fate some deem worse than death.",
        text_vi:
          'Không phải bạn đang bị quái vật rình rập, mà bạn đang nói trước đám đông — điều nhiều người sợ hơn cả cái chết.',
        focus_words: ['speaking in public', 'worse than death'],
      },
      {
        start_sec: 26,
        end_sec: 30,
        text_en: "See, when you're dead, you feel nothing; at a podium, you feel stage fright.",
        text_vi:
          'Khi chết bạn không còn cảm giác gì; còn trên bục phát biểu, bạn bị khớp sân khấu.',
        focus_words: ['podium', 'stage fright'],
      },
      {
        start_sec: 32,
        end_sec: 38,
        text_en:
          "But at some point we've all had to communicate in front of people, so you have to try and overcome it.",
        text_vi:
          'Nhưng sớm muộn ai cũng phải giao tiếp trước mọi người, nên bạn buộc phải học cách vượt qua nó.',
        focus_words: ['communicate', 'overcome'],
      },
      {
        start_sec: 38,
        end_sec: 41,
        text_en: 'To start, understand what stage fright is.',
        text_vi: 'Trước hết, hãy hiểu rõ nỗi sợ sân khấu thực chất là gì.',
        focus_words: ['understand', 'stage fright'],
      },
      {
        start_sec: 41,
        end_sec: 45,
        text_en: 'Humans, social animals that we are, are wired to worry about reputation.',
        text_vi:
          'Con người là sinh vật xã hội, nên não ta vốn được lập trình để lo lắng về danh tiếng.',
        focus_words: ['social animals', 'wired to', 'reputation'],
      },
      {
        start_sec: 45,
        end_sec: 47,
        text_en: 'Public speaking can threaten it.',
        text_vi: 'Việc nói trước công chúng có thể đe dọa danh tiếng đó.',
        focus_words: ['threaten'],
      },
      {
        start_sec: 47,
        end_sec: 52,
        text_en: 'Before a speech, you fret, "What if people think I\'m awful and I\'m an idiot?"',
        text_vi:
          'Trước khi phát biểu, bạn lo ngay ngáy: "Nhỡ mọi người nghĩ mình tệ hại và ngớ ngẩn thì sao?"',
        focus_words: ['fret', 'awful'],
      },
      {
        start_sec: 52,
        end_sec: 59,
        text_en:
          "That fear of being seen as an awful idiot is a threat reaction from a primitive part of your brain that's very hard to control.",
        text_vi:
          'Nỗi sợ bị đánh giá kém cỏi đó là phản ứng trước mối đe dọa từ vùng não nguyên thủy rất khó kiểm soát.',
        focus_words: ['threat reaction', 'primitive'],
      },
      {
        start_sec: 59,
        end_sec: 65,
        text_en:
          "It's the fight or flight response, a self-protective process seen in a range of animals, most of which don't give speeches.",
        text_vi:
          'Đó là phản ứng chiến đấu hay bỏ chạy — cơ chế tự vệ có ở nhiều loài động vật, dù phần lớn chúng chẳng bao giờ thuyết trình.',
        focus_words: ['fight or flight', 'self-protective'],
      },
    ],
    questions: [
      {
        id: 'q1',
        prompt_en: 'Why does public speaking trigger fear in humans?',
        prompt_vi: 'Tại sao nói trước đám đông lại kích hoạt nỗi sợ ở con người?',
        options: [
          'Because humans dislike bright lights',
          'Because humans are wired to worry about social reputation',
          'Because microphones damage hearing',
          'Because speeches are always too long',
        ],
        correct_index: 1,
        explanation_vi: 'Đoạn 8 nêu rõ "Humans... are wired to worry about reputation".',
      },
      {
        id: 'q2',
        prompt_en: 'What biological response drives stage fright?',
        prompt_vi: 'Phản ứng sinh học nào thúc đẩy nỗi sợ sân khấu?',
        options: [
          'The fight or flight response',
          'Long-term memory consolidation',
          'Deep sleep reflex',
          'Digestive relaxation',
        ],
        correct_index: 0,
        explanation_vi: 'Đoạn 12 gọi tên trực tiếp "the fight or flight response".',
      },
      {
        id: 'q3',
        prompt_en: 'Which physical symptoms are mentioned at the very beginning?',
        prompt_vi: 'Những biểu hiện cơ thể nào được nhắc ngay ở câu mở đầu?',
        options: [
          'Cold feet and sneezing',
          'Sweaty palms, racing heart, and stomach in knots',
          'Coughing and dizziness',
          'Sleepiness and yawning',
        ],
        correct_index: 1,
        explanation_vi: 'Câu 1 mở đầu bằng "Palms sweaty, heart racing, stomach in knots".',
      },
    ],
  },
  {
    video_key: 'b2-teded-memories',
    title: 'How memories form and how we lose them — Catharine Young',
    title_vi: 'Ký ức hình thành như thế nào và vì sao chúng ta quên?',
    cefr_level: 'B2',
    topic: 'TED-Ed · Trí nhớ & Khoa học',
    duration_seconds: 260,
    speaker_accent: 'US',
    source_url: 'https://www.youtube.com/watch?v=yOgAbKJGrTA',
    segments: [
      {
        start_sec: 6,
        end_sec: 10,
        text_en: 'Think back to a really vivid memory.',
        text_vi: 'Hãy nghĩ lại về một ký ức thật sống động.',
        focus_words: ['think back', 'vivid memory'],
      },
      {
        start_sec: 10,
        end_sec: 15,
        text_en: 'Got it? Okay, now try to remember what you had for lunch three weeks ago.',
        text_vi: 'Nghĩ ra chưa? Giờ thử nhớ xem ba tuần trước bạn đã ăn trưa món gì.',
        focus_words: ['remember'],
      },
      {
        start_sec: 15,
        end_sec: 20,
        text_en: "That second memory probably isn't as strong, but why not?",
        text_vi: 'Ký ức thứ hai có lẽ không rõ bằng, nhưng vì sao vậy?',
        focus_words: ['probably'],
      },
      {
        start_sec: 20,
        end_sec: 24,
        text_en: 'Why do we remember some things, and not others?',
        text_vi: 'Vì sao ta nhớ một số chuyện, còn những chuyện khác thì không?',
        focus_words: ['remember'],
      },
      {
        start_sec: 24,
        end_sec: 27,
        text_en: 'And why do memories eventually fade?',
        text_vi: 'Và tại sao ký ức cuối cùng lại phai nhạt dần?',
        focus_words: ['eventually', 'fade'],
      },
      {
        start_sec: 27,
        end_sec: 30,
        text_en: "Let's look at how memories form in the first place.",
        text_vi: 'Trước hết hãy xem ký ức hình thành bằng cách nào.',
        focus_words: ['in the first place'],
      },
      {
        start_sec: 30,
        end_sec: 41,
        text_en:
          'When you experience something, like dialing a phone number, the experience is converted into a pulse of electrical energy that zips along a network of neurons.',
        text_vi:
          'Khi bạn trải nghiệm một việc như bấm số điện thoại, trải nghiệm đó chuyển thành xung điện chạy dọc mạng lưới nơ-ron.',
        focus_words: ['converted into', 'electrical energy'],
      },
      {
        start_sec: 41,
        end_sec: 48,
        text_en:
          "Information first lands in short term memory, where it's available from anywhere from a few seconds to a couple of minutes.",
        text_vi:
          'Thông tin đầu tiên đi vào trí nhớ ngắn hạn và tồn tại từ vài giây tới một vài phút.',
        focus_words: ['short term memory', 'available'],
      },
      {
        start_sec: 48,
        end_sec: 56,
        text_en:
          "It's then transferred to long-term memory through areas such as the hippocampus, and finally to several storage regions across the brain.",
        text_vi:
          'Sau đó thông tin chuyển sang trí nhớ dài hạn qua các vùng như hồi hải mã, rồi tới nhiều vùng lưu trữ khắp não.',
        focus_words: ['transferred', 'long-term memory', 'hippocampus'],
      },
      {
        start_sec: 56,
        end_sec: 63,
        text_en:
          'Neurons throughout the brain communicate at dedicated sites called synapses using specialized neurotransmitters.',
        text_vi:
          'Các nơ-ron giao tiếp tại những khớp nối gọi là xi-náp nhờ các chất dẫn truyền thần kinh chuyên biệt.',
        focus_words: ['synapses', 'neurotransmitters'],
      },
      {
        start_sec: 63,
        end_sec: 72,
        text_en:
          'If two neurons communicate repeatedly, a remarkable thing happens: the efficiency of communication between them increases.',
        text_vi:
          'Nếu hai nơ-ron giao tiếp lặp đi lặp lại, hiệu suất truyền tín hiệu giữa chúng sẽ tăng lên rõ rệt.',
        focus_words: ['repeatedly', 'efficiency'],
      },
      {
        start_sec: 72,
        end_sec: 83,
        text_en:
          'This process, called long term potentiation, is considered to be a mechanism by which memories are stored long-term, but how do some memories get lost?',
        text_vi:
          'Quá trình gọi là tăng cường dài hạn này được xem là cơ chế lưu giữ ký ức lâu dài, nhưng vì sao vài ký ức vẫn mất đi?',
        focus_words: ['mechanism', 'stored long-term'],
      },
    ],
    questions: [
      {
        id: 'q1',
        prompt_en: 'How long does information usually stay in short-term memory?',
        prompt_vi: 'Thông tin thường tồn tại trong trí nhớ ngắn hạn bao lâu?',
        options: [
          'A few seconds to a couple of minutes',
          'Several days',
          'Exactly one hour',
          'Up to three weeks',
        ],
        correct_index: 0,
        explanation_vi: 'Đoạn 8 nêu rõ "from anywhere from a few seconds to a couple of minutes".',
      },
      {
        id: 'q2',
        prompt_en: 'Which brain region helps transfer memories to long-term storage?',
        prompt_vi: 'Vùng não nào hỗ trợ chuyển ký ức sang lưu trữ dài hạn?',
        options: ['The eardrum', 'The hippocampus', 'The optic nerve', 'The spinal cord'],
        correct_index: 1,
        explanation_vi: 'Đoạn 9 nhắc rõ "through areas such as the hippocampus".',
      },
      {
        id: 'q3',
        prompt_en: 'What happens when two neurons communicate repeatedly?',
        prompt_vi: 'Điều gì xảy ra khi hai nơ-ron giao tiếp lặp lại nhiều lần?',
        options: [
          'Their connection weakens',
          'Their communication efficiency increases',
          'They stop releasing neurotransmitters',
          'The memory fades immediately',
        ],
        correct_index: 1,
        explanation_vi:
          'Đoạn 11 khẳng định "the efficiency of communication between them increases".',
      },
    ],
  },
  {
    video_key: 'c1-bilingual',
    title: 'The benefits of a bilingual brain — Mia Nacamulli',
    title_vi: 'Lợi ích của bộ não song ngữ',
    cefr_level: 'C1',
    topic: 'TED-Ed · Ngôn ngữ & Tư duy',
    duration_seconds: 304,
    speaker_accent: 'US',
    source_url: 'https://www.youtube.com/watch?v=MMmOLN5zBLY',
    segments: [
      {
        start_sec: 19,
        end_sec: 24,
        text_en: "Chances are you belong to the world's bilingual and multilingual majority.",
        text_vi: 'Rất có thể bạn thuộc về đa số dân số biết hai hay nhiều ngôn ngữ trên thế giới.',
        focus_words: ['chances are', 'bilingual', 'multilingual'],
      },
      {
        start_sec: 24,
        end_sec: 30,
        text_en:
          'And besides having an easier time traveling or watching movies without subtitles, knowing two or more languages means that your brain',
        text_vi:
          'Ngoài việc đi du lịch hay xem phim không cần phụ đề dễ dàng hơn, biết từ hai ngôn ngữ trở lên còn có nghĩa là bộ não của bạn',
        focus_words: ['subtitles', 'besides'],
      },
      {
        start_sec: 30,
        end_sec: 35,
        text_en: 'may actually look and work differently than those of your monolingual friends.',
        text_vi:
          'có thể có cấu trúc và cách vận hành khác so với những người bạn chỉ nói một thứ tiếng.',
        focus_words: ['monolingual', 'differently'],
      },
      {
        start_sec: 35,
        end_sec: 39,
        text_en: 'So what does it really mean to know a language?',
        text_vi: 'Vậy thực sự "biết một ngôn ngữ" có nghĩa là gì?',
        focus_words: ['really mean'],
      },
      {
        start_sec: 39,
        end_sec: 47,
        text_en:
          'Language ability is typically measured in two active parts, speaking and writing, and two passive parts, listening and reading.',
        text_vi:
          'Năng lực ngôn ngữ thường được đo qua hai kỹ năng chủ động (nói, viết) và hai kỹ năng bị động (nghe, đọc).',
        focus_words: ['active parts', 'passive parts', 'measured'],
      },
      {
        start_sec: 47,
        end_sec: 56,
        text_en:
          'While a balanced bilingual has near equal abilities across the board in two languages, most bilinguals around the world know and use their languages',
        text_vi:
          'Trong khi người song ngữ cân bằng có trình độ gần như ngang nhau ở cả hai thứ tiếng, phần lớn người song ngữ sử dụng các ngôn ngữ',
        focus_words: ['balanced bilingual', 'across the board'],
      },
      {
        start_sec: 56,
        end_sec: 65,
        text_en:
          'in varying proportions. And depending on their situation and how they acquired each language, they can be classified into three general types.',
        text_vi:
          'theo những tỷ lệ khác nhau. Tùy hoàn cảnh và cách tiếp thu mỗi ngôn ngữ, họ được chia thành ba nhóm chính.',
        focus_words: ['varying proportions', 'acquired', 'classified'],
      },
      {
        start_sec: 65,
        end_sec: 73,
        text_en:
          "For example, let's take Gabriella, whose family immigrates to the US from Peru when she's two-years old.",
        text_vi: 'Ví dụ như Gabriella, gia đình cô bé di cư từ Peru sang Mỹ khi cô mới hai tuổi.',
        focus_words: ['immigrates'],
      },
      {
        start_sec: 73,
        end_sec: 83,
        text_en:
          'As a compound bilingual, Gabriella develops two linguistic codes simultaneously, with a single set of concepts, learning both English and Spanish',
        text_vi:
          'Là người song ngữ phức hợp, Gabriella phát triển hai hệ ngôn ngữ cùng lúc trên một tập khái niệm chung, học cả tiếng Anh và Tây Ban Nha',
        focus_words: ['compound bilingual', 'linguistic codes', 'simultaneously'],
      },
      {
        start_sec: 83,
        end_sec: 86,
        text_en: 'as she begins to process the world around her.',
        text_vi: 'ngay khi bắt đầu nhận thức thế giới xung quanh.',
        focus_words: ['process the world'],
      },
      {
        start_sec: 86,
        end_sec: 94,
        text_en:
          'Her teenage brother, on the other hand, might be a coordinate bilingual, working with two sets of concepts, learning English in school,',
        text_vi:
          'Ngược lại, anh trai tuổi thiếu niên của cô có thể là người song ngữ song song, dùng hai bộ khái niệm riêng và học tiếng Anh ở trường.',
        focus_words: ['coordinate bilingual', 'on the other hand'],
      },
    ],
    questions: [
      {
        id: 'q1',
        prompt_en: 'Which two skills are described as the "active parts" of language ability?',
        prompt_vi: 'Hai kỹ năng nào được mô tả là "kỹ năng chủ động" của năng lực ngôn ngữ?',
        options: [
          'Listening and reading',
          'Speaking and writing',
          'Reading and translating',
          'Listening and grammar',
        ],
        correct_index: 1,
        explanation_vi: 'Đoạn 5 nêu rõ "two active parts, speaking and writing".',
      },
      {
        id: 'q2',
        prompt_en: 'How does a compound bilingual like Gabriella learn two languages?',
        prompt_vi: 'Người song ngữ phức hợp như Gabriella tiếp thu hai ngôn ngữ ra sao?',
        options: [
          'Two linguistic codes simultaneously with a single set of concepts',
          'Only through formal grammar books in adulthood',
          'Strictly separated by school and workplace',
          'One language completely replaces the other',
        ],
        correct_index: 0,
        explanation_vi:
          'Đoạn 9 giải thích "develops two linguistic codes simultaneously, with a single set of concepts".',
      },
      {
        id: 'q3',
        prompt_en: 'How many general types of bilinguals are mentioned?',
        prompt_vi: 'Video nhắc tới bao nhiêu nhóm người song ngữ chính?',
        options: ['Two', 'Three', 'Four', 'Five'],
        correct_index: 1,
        explanation_vi: 'Đoạn 7 nêu "they can be classified into three general types".',
      },
    ],
  },
  {
    video_key: 'c1-teded-stress-brain',
    title: 'How stress affects your brain — Madhumita Murgia',
    title_vi: 'Căng thẳng kéo dài tác động tới não bộ như thế nào?',
    cefr_level: 'C1',
    topic: 'TED-Ed · Khoa học thần kinh',
    duration_seconds: 256,
    speaker_accent: 'US',
    source_url: 'https://www.youtube.com/watch?v=WuyPuH9ojCE',
    segments: [
      {
        start_sec: 6,
        end_sec: 15,
        text_en:
          'Are you sleeping restlessly, feeling irritable or moody, forgetting little things, and feeling overwhelmed and isolated?',
        text_vi:
          'Bạn có đang ngủ chập chờn, dễ cáu gắt, hay quên những việc nhỏ và cảm thấy quá tải, cô lập không?',
        focus_words: ['restlessly', 'irritable', 'overwhelmed'],
      },
      {
        start_sec: 15,
        end_sec: 17,
        text_en: "Don't worry. We've all been there.",
        text_vi: 'Đừng lo. Ai trong chúng ta cũng từng trải qua cảm giác đó.',
        focus_words: ['been there'],
      },
      {
        start_sec: 17,
        end_sec: 19,
        text_en: "You're probably just stressed out.",
        text_vi: 'Có lẽ bạn chỉ đang bị căng thẳng mà thôi.',
        focus_words: ['stressed out'],
      },
      {
        start_sec: 19,
        end_sec: 21,
        text_en: "Stress isn't always a bad thing.",
        text_vi: 'Căng thẳng không phải lúc nào cũng xấu.',
        focus_words: ['always'],
      },
      {
        start_sec: 21,
        end_sec: 29,
        text_en:
          "It can be handy for a burst of extra energy and focus, like when you're playing a competitive sport, or have to speak in public.",
        text_vi:
          'Nó có thể hữu ích khi cần bùng nổ năng lượng và sự tập trung, như lúc thi đấu thể thao hay thuyết trình trước đám đông.',
        focus_words: ['handy', 'extra energy', 'competitive sport'],
      },
      {
        start_sec: 29,
        end_sec: 37,
        text_en:
          'But when it is continuous, the kind most of us face day in and day out, it actually begins to change your brain.',
        text_vi:
          'Nhưng khi kéo dài liên tục ngày này qua ngày khác, căng thẳng thực sự bắt đầu làm thay đổi bộ não của bạn.',
        focus_words: ['continuous', 'day in and day out'],
      },
      {
        start_sec: 37,
        end_sec: 46,
        text_en:
          'Chronic stress, like being overworked or having arguments at home, can affect brain size, its structure, and how it functions,',
        text_vi:
          'Căng thẳng mãn tính, như làm việc quá sức hay cãi vã ở nhà, có thể ảnh hưởng kích thước, cấu trúc và chức năng não',
        focus_words: ['chronic stress', 'overworked', 'structure'],
      },
      {
        start_sec: 46,
        end_sec: 49,
        text_en: 'right down to the level of your genes.',
        text_vi: 'xuống tận cấp độ gen của bạn.',
        focus_words: ['genes'],
      },
      {
        start_sec: 49,
        end_sec: 60,
        text_en:
          'Stress begins with something called the hypothalamus pituitary adrenal axis, a series of interactions between endocrine glands in the brain and on the kidney,',
        text_vi:
          'Căng thẳng khởi nguồn từ trục hạ đồi – tuyến yên – thượng thận (HPA), chuỗi tương tác giữa các tuyến nội tiết ở não và thận',
        focus_words: ['endocrine glands', 'interactions'],
      },
      {
        start_sec: 60,
        end_sec: 63,
        text_en: "which controls your body's reaction to stress.",
        text_vi: 'giúp kiểm soát phản ứng của cơ thể trước áp lực.',
        focus_words: ['reaction'],
      },
      {
        start_sec: 63,
        end_sec: 76,
        text_en:
          'When your brain detects a stressful situation, your HPA axis is instantly activated and releases a hormone called cortisol, which primes your body for instant action.',
        text_vi:
          'Khi não phát hiện tình huống căng thẳng, trục HPA lập tức kích hoạt và tiết hormone cortisol chuẩn bị cho cơ thể hành động ngay.',
        focus_words: ['instantly activated', 'cortisol', 'primes'],
      },
      {
        start_sec: 76,
        end_sec: 81,
        text_en: 'But high levels of cortisol over long periods of time wreak havoc on your brain.',
        text_vi: 'Nhưng nồng độ cortisol cao trong thời gian dài sẽ tàn phá bộ não của bạn.',
        focus_words: ['high levels', 'wreak havoc'],
      },
    ],
    questions: [
      {
        id: 'q1',
        prompt_en: 'When can stress actually be helpful according to the talk?',
        prompt_vi: 'Theo bài nói, khi nào căng thẳng lại hữu ích?',
        options: [
          'When it lasts continuously for months',
          'For a short burst of extra energy and focus',
          'Only while sleeping',
          'When avoiding social interaction',
        ],
        correct_index: 1,
        explanation_vi: 'Đoạn 5 nêu rõ "handy for a burst of extra energy and focus".',
      },
      {
        id: 'q2',
        prompt_en: 'Which hormone is released when the HPA axis is activated?',
        prompt_vi: 'Hormone nào được tiết ra khi trục HPA kích hoạt?',
        options: ['Insulin', 'Cortisol', 'Melatonin', 'Hemoglobin'],
        correct_index: 1,
        explanation_vi: 'Đoạn 11 nói rõ "releases a hormone called cortisol".',
      },
      {
        id: 'q3',
        prompt_en: 'What effect does chronic stress have on the brain?',
        prompt_vi: 'Căng thẳng mãn tính tác động tới não bộ ra sao?',
        options: [
          'It affects brain size, structure, function, and even gene level',
          'It has no measurable physical effect',
          'It only improves short-term memory',
          'It permanently stops cortisol production',
        ],
        correct_index: 0,
        explanation_vi:
          'Đoạn 7–8 nêu rõ "affect brain size, its structure, and how it functions, right down to the level of your genes".',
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
