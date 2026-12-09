import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { AdmissionsService } from '../../apps/api/src/modules/admissions/admissions.service';
import {
  AiProviderException,
  AiProviderRegistry,
  type StructuredJsonRequest,
} from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import {
  buildFixtureAiExam,
  buildFixtureAiExamV1,
  expectedAnswersForAiExam,
  pickFreshThemeSeed,
  type RawGeneratedAiExamV2,
} from '../../apps/api/src/modules/first-conversation/ai-assessment.policy';
import {
  AI_PLACEMENT_V1_BLUEPRINT_ID,
  AI_PLACEMENT_V2_BLUEPRINT_ID,
  type AiExamSnapshot,
} from '../../apps/api/src/modules/first-conversation/ai-assessment.types';
import { FirstConversationAssessmentService } from '../../apps/api/src/modules/first-conversation/assessment.service';
import { FirstConversationService } from '../../apps/api/src/modules/first-conversation/first-conversation.service';
import { testApp } from '../helpers/test-app';

function buildUniqueMockLiveExamV2(
  tag: 'apollo' | 'zephyr',
  seedOffset: number,
): RawGeneratedAiExamV2 {
  const seed = pickFreshThemeSeed({ goal: 'work' }, [], () => seedOffset % 6);
  const fixture = buildFixtureAiExam({
    generationId: randomUUID(),
    generatedAt: '2026-12-09T10:00:00.000Z',
    themeSeed: seed,
    answers: { goal: 'work' },
  });

  const vocabBank =
    tag === 'zephyr'
      ? [
          'glacier',
          'herbarium',
          'cedar',
          'fresnel',
          'ceramics',
          'stoneware',
          'cypress',
          'orchards',
          'barometric',
          'harmonics',
          'quarry',
          'lantern',
          'baffles',
          'kiln',
          'foyer',
          'alpine',
          'reservoirs',
          'telemetry',
          'foliage',
          'quartz',
          'artisan',
          'glazing',
          'balcony',
          'monsoon',
          'canopy',
          'tundra',
          'estuary',
          'meadow',
          'harbor',
          'compass',
        ]
      : [
          'maritime',
          'customs',
          'manifest',
          'firmware',
          'calibration',
          'ledger',
          'microgrid',
          'inverter',
          'substation',
          'conservatory',
          'irrigation',
          'skylights',
          'pavilion',
          'rehearsal',
          'triage',
          'pharmacy',
          'dispatch',
          'orbital',
          'antenna',
          'spectrum',
          'uplink',
          'textile',
          'weaving',
          'dyeing',
          'canyon',
          'geology',
          'sediment',
          'survey',
          'foundry',
          'turbine',
        ];

  const isZ = tag === 'zephyr';
  const passages: RawGeneratedAiExamV2['passages'] = isZ
    ? [
        {
          id: 'p_cloze_1',
          kind: 'cloze',
          label: 'Đoạn điền từ 1 · Zephyr',
          heading: 'Alpine Botanical Herbarium Digitization Notice',
          body: 'Archivists at the highland botanical herbarium launched a scanning initiative [1] preserve fragile alpine moss folios gathered over ninety years. Volunteers handling pressed sheets must wear cotton gloves [2] prevent humidity transfer. Once cataloging wraps next Friday, researchers can inspect high-resolution plates online [3] filing paper slips.',
          translation_vi:
            'Nhóm lưu trữ thực vật triển khai số hóa tiêu bản rêu cổ để bảo quản lâu dài và giúp nhà nghiên cứu tra cứu trực tuyến.',
        },
        {
          id: 'p_cloze_2',
          kind: 'cloze',
          label: 'Đoạn điền từ 2 · Zephyr',
          heading: 'Chamber Recital Cedar Acoustic Upgrade',
          body: 'Acoustic designers suspended curved cedar baffles above the chamber recital stage [1] quartet harmonics carry evenly across every balcony seat. Performers reported cleaner resonance during Tuesday rehearsals [2] fewer echoes beside the marble foyer. Autumn passes remain on sale online [3] weekend tiers fill early.',
          translation_vi:
            'Kỹ sư âm thanh lắp tấm gỗ tuyết tùng trên sân khấu hòa nhạc giúp âm thanh đều khắp khán phòng và giảm vang ở tiền sảnh.',
        },
        {
          id: 'p_single_1',
          kind: 'single',
          label: 'Văn bản đơn 1 · Zephyr',
          heading: 'Glacier Observatory Solar Telemetry Upgrade',
          body: 'Scientists at the northern glacier observatory replaced aging copper gauges with solar-powered telemetry beacons recording snowfall density every fifteen minutes. Previously, winter gales often snapped surface cables and left hydrologists estimating spring meltwater volumes for valley orchards. With encrypted satellite relays now feeding live barometric trends directly to downstream reservoirs, irrigation planners can balance canal gates weeks ahead of peak thaw.',
          translation_vi:
            'Các nhà khoa học tại trạm quan sát sông băng thay thiết bị cũ bằng cảm biến năng lượng mặt trời đo mật độ tuyết theo thời gian thực để hỗ trợ điều tiết thủy lợi.',
        },
        {
          id: 'p_single_2',
          kind: 'single',
          label: 'Văn bản đơn 2 · Zephyr',
          heading: 'Coastal Granite Lighthouse Restoration Grant',
          body: 'Maritime historians secured a preservation grant to repair the nineteenth-century granite lighthouse above Lantern Cove. Rather than closing the headland footpath during masonry stabilization, rangers rerouted hikers along the western cypress bluff where plaques explain historic Fresnel lenses. Local pottery studios and ferry crews expect autumn attendance to climb once twilight lantern tours reopen.',
          translation_vi:
            'Các nhà sử học ven biển nhận tài trợ tu bổ ngọn hải đăng đá hoa cương thế kỷ 19 và mở tuyến đi bộ tạm qua đồi bách phía tây.',
        },
        {
          id: 'p_double_a',
          kind: 'double_a',
          group_key: 'double_1',
          label: 'Văn bản A · Zephyr',
          heading: 'Kyoto-Hanoi Ceramics Biennial Schedule',
          body: 'Artisans joining the autumn ceramics biennial may sign up for kiln-glazing demonstrations in Pavilion North at 10:00 A.M. Saturday. Capacity is limited to twenty guests per furnace bay, with stoneware clay provided at check-in.',
          translation_vi:
            'Nghệ nhân dự triển lãm gốm có thể đăng ký trình diễn tráng men lúc 10:00 sáng thứ Bảy tại Khu Bắc, giới hạn 20 người mỗi lò.',
        },
        {
          id: 'p_double_b',
          kind: 'double_b',
          group_key: 'double_1',
          label: 'Văn bản B · Zephyr',
          heading: 'Re: Saturday Kiln Demonstration Relocation',
          body: 'Dear biennial guests, due to unexpected ventilation inspection in Pavilion North, Saturday glazing demonstrations have shifted to Courtyard Studio C at 10:30 A.M. All twenty confirmed passes stay valid, and herbal tea will be served outdoors.',
          translation_vi:
            'Kính gửi khách mời, do kiểm tra thông gió tại Khu Bắc, buổi trình diễn tráng men chuyển sang Xưởng Sân C lúc 10:30.',
        },
      ]
    : [
        {
          id: 'p_cloze_1',
          kind: 'cloze',
          label: 'Đoạn điền từ 1 · Apollo',
          heading: 'Harbor Customs Manifest Digital Handover',
          body: 'Maritime clerks across Apollo Harbor updated the freight manifest template [1] regional customs brokers can verify container seals before Thursday dusk. Inspectors requested concise anomaly notes [2] uploading raw scanner dumps. Approved clearance sheets will sync automatically [3] all terminal gates.',
          translation_vi:
            'Nhân viên cảng Apollo cập nhật biểu mẫu vận đơn điện tử để đại lý hải quan kiểm tra niêm phong container trước chiều thứ Năm.',
        },
        {
          id: 'p_cloze_2',
          kind: 'cloze',
          label: 'Đoạn điền từ 2 · Apollo',
          heading: 'Microgrid Substation Firmware Calibration Note',
          body: 'Substation engineers confirmed that modular firmware calibration lowers inverter downtime far more consistently [1] overnight manual resets. However, coastal turbine sites still face telemetry delays, [2] slows diagnostic triage during peak gusts. Starting Tuesday, technicians will archive sensor logs immediately [3] maintenance closes.',
          translation_vi:
            'Kỹ sư trạm biến áp xác nhận hiệu chuẩn phần mềm theo mô-đun giảm thời gian dừng máy tốt hơn đặt lại thủ công qua đêm.',
        },
        {
          id: 'p_single_1',
          kind: 'single',
          label: 'Văn bản đơn 1 · Apollo',
          heading: 'Original Dispatch Apollo: Orbital Uplink Calibration',
          body: "Coordinators across Apollo Observatory reviewed telemetry milestones for next month's orbital antenna deployment. Because two ground arrays needed sharper spectrum calibration before Friday noon, lead engineer Mina Vo separated hardware stress tests from operator workshops. This dual-track schedule lets specialists audit uplink stability while trainers finalize concise handbooks without delaying satellite handover. Please email your calibration memo by 2:30 P.M. Thursday.",
          translation_vi:
            'Nhóm điều phối Đài quan sát Apollo tách kiểm thử phần cứng và đào tạo vận hành thành hai luồng song song để đảm bảo hạn nộp báo cáo trước 14:30 thứ Năm.',
        },
        {
          id: 'p_single_2',
          kind: 'single',
          label: 'Văn bản đơn 2 · Apollo',
          heading: 'Textile Foundry Natural Dyeing Pilot Report',
          body: 'Over eight weeks, our sustainable textile foundry tested closed-loop indigo dyeing vats across three weaving sheds. Water consumption declined by thirty-eight percent once supervisors standardized rinse temperatures and recycled mineral bath water. Still, quality inspectors noted slight shade drift on heavyweight canvas bolts whenever humidity spiked overnight. Engineers will add inline optical sensors next month before expanding the line.',
          translation_vi:
            'Trong tám tuần, xưởng dệt thử nghiệm bể nhuộm chàm tuần hoàn giúp giảm 38% lượng nước tiêu thụ và sẽ lắp thêm cảm biến quang học để ổn định sắc độ vải.',
        },
        {
          id: 'p_double_a',
          kind: 'double_a',
          group_key: 'double_1',
          label: 'Văn bản A · Apollo',
          heading: 'Quarterly Logistics Audit Briefing Agenda',
          body: 'Regional warehouse leads are invited to the Quarterly Logistics Audit Briefing on Wednesday at Pier 7 Hall (Room 204). Session 1 begins at 09:00 with customs compliance reviews; printed ledger packets will be handed out at 08:40.',
          translation_vi:
            'Các trưởng kho khu vực được mời dự cuộc họp kiểm toán logistics vào thứ Tư tại Phòng 204 lúc 09:00, phát sổ tài liệu in lúc 08:40.',
        },
        {
          id: 'p_double_b',
          kind: 'double_b',
          group_key: 'double_1',
          label: 'Văn bản B · Apollo',
          heading: 'Re: Room 204 Relocation & Portal Ledger PDF',
          body: "Team, because electrical rewiring continues in Room 204 until noon, Wednesday's Logistics Audit Briefing moves to Maritime Annex Room 310 at the exact same 09:00 start time. Paper ledger packets are canceled; download the updated spreadsheet PDF before 08:50.",
          translation_vi:
            'Do phòng 204 nâng cấp điện đến trưa, buổi họp kiểm toán chuyển sang Phòng 310 giữ nguyên giờ 09:00; hủy bản in và tải PDF trước 08:50.',
        },
      ];

  const promptFrames = isZ
    ? [
        (a: string, b: string, c: string) =>
          `Before winter snowfall hit ${a}, botanists cataloged rare ${b} specimens near ${c} ______ carefully.`,
        (a: string, b: string, c: string) =>
          `Yesterday evening at ${a} conservatory, acoustic designers hung ${b} panels above ${c} ______ smoothly.`,
        (a: string, b: string, c: string) =>
          `Hydrologists measuring ${a} meltwater calibrated mountain ${b} gauges beside ${c} ______ accurately.`,
        (a: string, b: string, c: string) =>
          `Coastal masons restoring ${a} stonework inspected vintage ${b} lenses along ${c} ______ thoroughly.`,
        (a: string, b: string, c: string) =>
          `Ceramic artisans preparing ${a} glazes tested stoneware ${b} clay inside ${c} ______ patiently.`,
        (a: string, b: string, c: string) =>
          `Park rangers rerouting ${a} footpaths posted interpretive ${b} maps overlooking ${c} ______ promptly.`,
        (a: string, b: string, c: string) =>
          `Quartet violinists rehearsing ${a} sonatas praised resonant ${b} timber throughout ${c} ______ warmly.`,
        (a: string, b: string, c: string) =>
          `Curators digitizing ${a} herbarium plates wore cotton ${b} gloves around ${c} ______ consistently.`,
        (a: string, b: string, c: string) => `Cloze placeholder ${a} ${b} ${c}`,
        (a: string, b: string, c: string) => `Cloze placeholder ${a} ${b} ${c}`,
        (a: string, b: string, c: string) => `Cloze placeholder ${a} ${b} ${c}`,
        (a: string, b: string, c: string) => `Cloze placeholder ${a} ${b} ${c}`,
        (a: string, b: string, c: string) => `Cloze placeholder ${a} ${b} ${c}`,
        (a: string, b: string, c: string) => `Cloze placeholder ${a} ${b} ${c}`,
        (a: string, b: string, c: string) =>
          `How often do solar ${a} beacons transmit barometric ${b} readings toward ${c}?`,
        (a: string, b: string, c: string) =>
          `Why did valley ${a} irrigators previously misjudge spring ${b} flows entering ${c}?`,
        (a: string, b: string, c: string) =>
          `What advantage do encrypted ${a} relays offer agricultural ${b} planners around ${c}?`,
        (a: string, b: string, c: string) =>
          `In the alpine ${a} report, what does "calibrate" mean regarding ${b} gates near ${c}?`,
        (a: string, b: string, c: string) =>
          `Which shoreline ${a} trail stayed open while masons stabilized ${b} walls facing ${c}?`,
        (a: string, b: string, c: string) =>
          `Who funded nineteenth-century ${a} lighthouse preservation overlooking ${b} waters beside ${c}?`,
        (a: string, b: string, c: string) =>
          `Why do local ${a} ferries anticipate stronger autumn ${b} attendance near ${c}?`,
        (a: string, b: string, c: string) =>
          `What can readers infer about historical ${a} optics displayed along ${b} bluffs by ${c}?`,
        (a: string, b: string, c: string) =>
          `Combining both ${a} notices, where will Saturday's glazing ${b} workshop meet at ${c}?`,
        (a: string, b: string, c: string) =>
          `What time change affected pavilion ${a} guests attending ${b} demonstrations inside ${c}?`,
        (a: string, b: string, c: string) =>
          `Which refreshment detail was newly announced for ${a} artisans visiting ${b} studios in ${c}?`,
        (a: string, b: string, c: string) =>
          `Why did biennial ${a} organizers vacate northern ${b} bays ahead of ${c}?`,
        (a: string, b: string, c: string) =>
          `Which welcoming reply helps lost ${a} visitors locate ${b} exhibitions around ${c}?`,
        (a: string, b: string, c: string) =>
          `How should a gallery ${a} host answer questions about ${b} acoustics inside ${c}?`,
        (a: string, b: string, c: string) =>
          `Which diplomatic explanation balances ${a} preservation budgets against ${b} access near ${c}?`,
        (a: string, b: string, c: string) =>
          `How can an exhibition ${a} director tactfully justify shifting ${b} kilns into ${c}?`,
      ]
    : [
        (a: string, b: string, c: string) =>
          `Ahead of Thursday clearance at ${a} pier, brokers audited ${b} containers near ${c} ______ swiftly.`,
        (a: string, b: string, c: string) =>
          `Following midnight ${a} gusts, substation technicians flashed ${b} firmware inside ${c} ______ safely.`,
        (a: string, b: string, c: string) =>
          `Before satellite ${a} handover, orbital engineers tuned ${b} antennas across ${c} ______ precisely.`,
        (a: string, b: string, c: string) =>
          `Inside weaving ${a} sheds, textile supervisors recycled ${b} mineral baths near ${c} ______ cleanly.`,
        (a: string, b: string, c: string) =>
          `During quarterly ${a} reconciliation, customs auditors flagged ${b} ledgers from ${c} ______ promptly.`,
        (a: string, b: string, c: string) =>
          `When coastal ${a} turbines stalled, dispatch crews replaced ${b} inverters near ${c} ______ rapidly.`,
        (a: string, b: string, c: string) =>
          `To prevent ${a} shade drift on canvas bolts, foundry ${b} specialists mounted ${c} ______ securely.`,
        (a: string, b: string, c: string) =>
          `Only after ${a} spectrum stress tests closed did ${b} analysts sign ${c} ______ formally.`,
        (a: string, b: string, c: string) => `Cloze placeholder ${a} ${b} ${c}`,
        (a: string, b: string, c: string) => `Cloze placeholder ${a} ${b} ${c}`,
        (a: string, b: string, c: string) => `Cloze placeholder ${a} ${b} ${c}`,
        (a: string, b: string, c: string) => `Cloze placeholder ${a} ${b} ${c}`,
        (a: string, b: string, c: string) => `Cloze placeholder ${a} ${b} ${c}`,
        (a: string, b: string, c: string) => `Cloze placeholder ${a} ${b} ${c}`,
        (a: string, b: string, c: string) =>
          `By what afternoon hour must ${a} technicians email orbital ${b} memos covering ${c}?`,
        (a: string, b: string, c: string) =>
          `Why did Mina Vo separate ${a} hardware stress trials from ${b} operator classes at ${c}?`,
        (a: string, b: string, c: string) =>
          `What issue affected two ground ${a} arrays prior to Friday's ${b} deadline for ${c}?`,
        (a: string, b: string, c: string) =>
          `In the orbital ${a} dispatch, what does "dual-track" imply about ${b} teams handling ${c}?`,
        (a: string, b: string, c: string) =>
          `By what percentage did indigo ${a} dyeing cut water usage across ${b} sheds near ${c}?`,
        (a: string, b: string, c: string) =>
          `What operational change allowed foundry ${a} managers to stabilize ${b} rinse heat at ${c}?`,
        (a: string, b: string, c: string) =>
          `What quality concern did textile ${a} inspectors spot on heavy ${b} canvas during ${c}?`,
        (a: string, b: string, c: string) =>
          `Why will plant ${a} engineers install optical ${b} sensors before scaling ${c}?`,
        (a: string, b: string, c: string) =>
          `Based on both ${a} memos, which maritime room now hosts Wednesday's ${b} audit for ${c}?`,
        (a: string, b: string, c: string) =>
          `Which printed ${a} handout from Pier 7 was canceled in the ${b} update regarding ${c}?`,
        (a: string, b: string, c: string) =>
          `What portal action should warehouse ${a} leads complete before 08:50 for ${b} sessions on ${c}?`,
        (a: string, b: string, c: string) =>
          `Why could Room 204 not accommodate ${a} compliance reviewers during ${b} morning over ${c}?`,
        (a: string, b: string, c: string) =>
          `Which helpful reply guides new ${a} customs brokers through ${b} manifests at ${c}?`,
        (a: string, b: string, c: string) =>
          `How should a depot ${a} lead respond constructively to ${b} firmware delays near ${c}?`,
        (a: string, b: string, c: string) =>
          `Which executive answer weighs ${a} scanner automation against ${b} clerk coaching across ${c}?`,
        (a: string, b: string, c: string) =>
          `How can an operations ${a} director tactfully defend pausing ${b} canvas lines for ${c}?`,
      ];

  const pragmaticsDialogues = isZ
    ? [
        (a: string, b: string) =>
          `Visitor (${a}): "Excuse me, could you point me toward the ${b} botanical gallery?"`,
        (a: string, b: string) =>
          `Cellist (${a}): "We noticed echoes near the marble entrance—will ${b} baffles help tonight?"`,
        (a: string, b: string) =>
          `Council Member (${a}): "Why repair coastal ${b} masonry before resurfacing the parking lot?"`,
        (a: string, b: string) =>
          `Sponsor (${a}): "Moving Saturday's ${b} kiln showcase on short notice feels risky—what changed?"`,
      ]
    : [
        (a: string, b: string) =>
          `Junior Broker (${a}): "Could you walk me through verifying ${b} container seals?"`,
        (a: string, b: string) =>
          `Grid Client (${a}): "We worry coastal ${b} gusts might delay Tuesday's substation sign-off."`,
        (a: string, b: string) =>
          `VP Logistics (${a}): "Before buying automated ${b} scanners, what trade-off matters most?"`,
        (a: string, b: string) =>
          `Mill Director (${a}): "Why add optical ${b} sensors when water savings already hit 38%?"`,
      ];

  const questions = fixture.questions.map((q, idx) => {
    const w1 = vocabBank[idx % vocabBank.length] ?? 'alpha';
    const w2 = vocabBank[(idx + 7) % vocabBank.length] ?? 'beta';
    const w3 = vocabBank[(idx + 13) % vocabBank.length] ?? 'gamma';
    if (q.section === 'cloze') {
      const blankNum = (idx % 3) + 1;
      return {
        ...q,
        prompt: `Choose the best option for blank [${blankNum}].`,
        options: {
          a: `${w1}-optA-${idx}`,
          b: `${w2}-optB-${idx}`,
          c: `${w3}-optC-${idx}`,
          d: `${tag}-optD-${idx}`,
        },
        correct_answer: 'a' as const,
        explanation_vi: `Giải thích cho chỗ trống ${blankNum} của đề ${tag}.`,
      };
    }
    const buildPrompt = promptFrames[idx];
    const pragIdx = idx - 26;
    const buildDialogue = pragIdx >= 0 ? pragmaticsDialogues[pragIdx] : undefined;
    return {
      ...q,
      ...(q.context_line !== undefined && buildDialogue
        ? {
            context_line: buildDialogue(`${w1}${idx}`, `${w2}`),
          }
        : {}),
      prompt: buildPrompt
        ? buildPrompt(`${w1}${idx}`, w2, w3)
        : `Distinct question ${idx} on ${w1} ${w2} ${w3} ______?`,
      options: {
        a: `calibrated-${tag}-${idx}`,
        b: `deferred-${tag}-${idx}`,
        c: `misplaced-${tag}-${idx}`,
        d: `neglected-${tag}-${idx}`,
      },
      correct_answer: 'a' as const,
      explanation_vi: `Giải thích cho câu ${idx + 1} của đề ${tag}.`,
    };
  });

  const wt1 = fixture.writing_tasks[0];
  const wt2 = fixture.writing_tasks[1];
  assert.ok(wt1 && wt2);

  return {
    theme_label: `Chủ đề ${tag} · ${seed.labelVi}`,
    passages,
    questions,
    writing_tasks: [
      {
        ...wt1,
        title_vi: `Task 1 · Phản hồi tình huống (${tag})`,
        prompt_en: isZ
          ? 'Write a 60-110 word email to ceramics biennial attendees announcing the kiln demonstration move to Courtyard Studio C at 10:30 A.M.'
          : 'Write a 60-110 word email to warehouse leads explaining the relocation to Maritime Annex Room 310 and PDF download before 08:50.',
      },
      {
        ...wt2,
        title_vi: `Task 2 · Nêu quan điểm (${tag})`,
        prompt_en: isZ
          ? 'Write a 110-200 word paragraph arguing whether coastal towns should spend restoration grants on granite lighthouses or botanical archives.'
          : 'Write a 110-200 word paragraph discussing whether maritime logistics hubs should invest first in automated customs scanners or staff training.',
      },
    ],
    speaking_prompt: isZ
      ? 'Describe in 45–60 seconds how you would guide international visitors during the ceramics studio relocation.'
      : 'Explain in 45–60 seconds how you coordinate orbital uplink checks across engineering and training teams.',
  };
}

async function createOnboardedStudent(
  ctx: Awaited<ReturnType<typeof testApp>>,
  admin: Awaited<ReturnType<Awaited<ReturnType<typeof testApp>>['actor']>>,
  templateStudent: Awaited<ReturnType<Awaited<ReturnType<typeof testApp>>['actor']>>,
  label: string,
) {
  const admissions = ctx.app.get(AdmissionsService);
  const conversations = ctx.app.get(FirstConversationService);
  const email = `ai-place-${label.toLowerCase()}-${randomUUID()}@example.invalid`;
  const intake = await admissions.submit(
    {
      kind: 'student',
      email,
      display_name: `AI Placement ${label}`,
      motivation: 'Thuyết trình công việc',
      availability: 'Tối thứ 3, 5',
      consent: true,
    },
    randomUUID(),
  );
  const accepted = await admissions.decide(admin, intake.receipt_code, {
    status: 'accepted',
    version: 1,
    note: 'AI placement test',
    temporary_password: 'Ai-placement-temp-password',
  });
  assert.ok(accepted.user_id);
  const student = { ...templateStudent, email, id: accepted.user_id };

  await conversations.update(
    student,
    { action: 'answer', version: 1, answer: { step: 'goal', goal: 'work' } },
    randomUUID(),
  );
  await conversations.update(
    student,
    {
      action: 'answer',
      version: 2,
      answer: { step: 'scenario', scenario: 'Báo cáo quý', scenario_choice: 'work_presentation' },
    },
    randomUUID(),
  );
  await conversations.update(
    student,
    {
      action: 'answer',
      version: 3,
      answer: { step: 'time', capacity: { mode: 'known', days: 3, minutes: 20 } },
    },
    randomUUID(),
  );
  return student;
}

async function setupAiTestEnv(t: TestContext) {
  const ctx = await testApp(process.env, {
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'live',
    AI_PROVIDER: 'openai_compatible',
    AI_AUDIO_MODE: 'browser_only',
    AI_API_URL: 'https://integrate.api.nvidia.com/v1',
    AI_API_KEY: 'integration-test-live-key',
    AI_MODEL: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
  });
  t.after(() => ctx.close());
  ctx.config.env.FIRST_CONVERSATION_ENABLED = true;
  ctx.config.env.FIRST_CONVERSATION_ASSESSMENT_ENABLED = true;
  const admin = await ctx.actor('admin');
  const templateStudent = await ctx.actor('student');
  const assessments = ctx.app.get(FirstConversationAssessmentService);
  const conversations = ctx.app.get(FirstConversationService);
  const providers = ctx.app.get(AiProviderRegistry);
  return { ctx, admin, templateStudent, assessments, conversations, providers };
}

test('ai-placement-v2 30-MCQ + dual-writing end-to-end uniqueness, 3-chunk retry, writing_drafts persistence, fallback recovery, and v1 backward compatibility', async (t) => {
  const { ctx, admin, templateStudent, assessments, conversations, providers } =
    await setupAiTestEnv(t);

  const studentA = await createOnboardedStudent(ctx, admin, templateStudent, 'studentA');
  const studentB = await createOnboardedStudent(ctx, admin, templateStudent, 'studentB');
  const studentC = await createOnboardedStudent(ctx, admin, templateStudent, 'studentC');
  const studentLegacyV1 = await createOnboardedStudent(ctx, admin, templateStudent, 'legacyV1');

  const convA = await conversations.get(studentA);
  assert.equal(convA.available, true);
  assert.equal(convA.assessment_mode, 'ai_unique');
  assert.equal(convA.ai_assessment_available, true);

  const examA = buildUniqueMockLiveExamV2('apollo', 0);
  const examB = buildUniqueMockLiveExamV2('zephyr', 3);

  let chunk1Calls = 0;
  let chunk2Calls = 0;
  let chunk3Calls = 0;
  let failGradingV2Once = true;
  let forceExamGenerationFailure = false;

  const pickExamForAttempt = (callCount: number): RawGeneratedAiExamV2 =>
    // Call 1 (Student A): examA.
    // Call 2 (Student B attempt 1): deliberately return examA to prove anti-duplication retry!
    // Call 3 (Student B attempt 2): return completely distinct examB.
    callCount <= 2 ? examA : examB;

  t.mock.method(
    providers,
    'generateStructuredJson',
    async (request: StructuredJsonRequest<unknown>) => {
      if (request.schemaName === 'ai_placement_v2_chunk_use_of_english') {
        if (forceExamGenerationFailure) {
          throw new AiProviderException('AI_PROVIDER_ERROR', 'Simulated upstream 502');
        }
        chunk1Calls += 1;
        const src = pickExamForAttempt(chunk1Calls);
        const raw = {
          theme_label: src.theme_label,
          grammar_questions: src.questions.filter((q) => q.section === 'grammar_vocab'),
          cloze_passages: src.passages.filter((p) => p.kind === 'cloze'),
          cloze_questions: src.questions.filter((q) => q.section === 'cloze'),
        };
        const checked = request.validate(raw);
        assert.equal(checked.ok, true, checked.ok ? '' : checked.reason);
        return {
          provider: 'openai_compatible',
          model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
          data: checked.ok ? checked.data : null,
          usage: { input_tokens: 400, output_tokens: 1500, latency_ms: 40 },
        };
      }
      if (request.schemaName === 'ai_placement_v2_chunk_reading') {
        if (forceExamGenerationFailure) {
          throw new AiProviderException('AI_PROVIDER_ERROR', 'Simulated upstream 502');
        }
        chunk2Calls += 1;
        const src = pickExamForAttempt(chunk2Calls);
        const raw = {
          single_passages: src.passages.filter((p) => p.kind === 'single'),
          reading_single_questions: src.questions.filter((q) => q.section === 'reading_single'),
          double_passages: src.passages.filter(
            (p) => p.kind === 'double_a' || p.kind === 'double_b',
          ),
          reading_double_questions: src.questions.filter((q) => q.section === 'reading_double'),
        };
        const checked = request.validate(raw);
        assert.equal(checked.ok, true, checked.ok ? '' : checked.reason);
        return {
          provider: 'openai_compatible',
          model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
          data: checked.ok ? checked.data : null,
          usage: { input_tokens: 500, output_tokens: 2100, latency_ms: 50 },
        };
      }
      if (request.schemaName === 'ai_placement_v2_chunk_pragmatics_writing') {
        if (forceExamGenerationFailure) {
          throw new AiProviderException('AI_PROVIDER_ERROR', 'Simulated upstream 502');
        }
        chunk3Calls += 1;
        const src = pickExamForAttempt(chunk3Calls);
        const raw = {
          pragmatics_questions: src.questions.filter((q) => q.section === 'pragmatics'),
          writing_tasks: src.writing_tasks,
          speaking_prompt: src.speaking_prompt,
        };
        const checked = request.validate(raw);
        assert.equal(checked.ok, true, checked.ok ? '' : checked.reason);
        return {
          provider: 'openai_compatible',
          model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
          data: checked.ok ? checked.data : null,
          usage: { input_tokens: 350, output_tokens: 1100, latency_ms: 35 },
        };
      }
      if (request.schemaName === 'ai_placement_grading_v2') {
        if (failGradingV2Once) {
          failGradingV2Once = false;
          throw new AiProviderException('AI_PROVIDER_ERROR', 'Transient v2 grading error');
        }
        const rawGrading = {
          task1_evaluation: {
            score: 80,
            cefr: 'B2',
            criteria: {
              task_achievement: {
                score: 80,
                note_vi: 'Nêu đủ thông tin chuyển phòng và hạn tải PDF.',
              },
              coherence: { score: 80, note_vi: 'Mạch lạc, rõ bố cục email.' },
              lexical_resource: { score: 80, note_vi: 'Từ vựng công việc chính xác.' },
              grammar_accuracy: { score: 80, note_vi: 'Ngữ pháp ổn định.' },
            },
            feedback_vi: 'Email ngắn gọn, đúng trọng tâm và lịch sự.',
          },
          task2_evaluation: {
            score: 90,
            cefr: 'C1',
            criteria: {
              task_achievement: { score: 90, note_vi: 'Lập luận hai chiều thuyết phục.' },
              coherence: { score: 90, note_vi: 'Liên kết ý mượt và rõ dẫn chứng.' },
              lexical_resource: { score: 90, note_vi: 'Dùng từ học thuật chính xác.' },
              grammar_accuracy: { score: 90, note_vi: 'Kiểm soát tốt câu phức.' },
            },
            feedback_vi: 'Đoạn lập luận rõ quan điểm và có dẫn chứng thực tế.',
          },
          corrections: [
            {
              task_id: 'task1',
              original: 'will sends the PDF',
              improved: 'will send the PDF',
              reason_vi: 'Sau trợ động từ "will" dùng động từ nguyên mẫu.',
            },
          ],
          overall_writing_feedback_vi:
            'Cả hai bài Viết rõ ý; Task 2 nổi trội về lập luận và liên kết đoạn.',
          overall_cefr: 'C1',
          strengths_vi: ['Đạt 30/30 câu trắc nghiệm trên cả 5 phần.'],
          priority_gaps_vi: ['Kiểm tra lại chia động từ sau trợ động từ khi viết email nhanh.'],
          overall_feedback_vi:
            'Kết quả kiểm tra đầu vào ghi nhận trình độ sơ bộ C1 qua 30 câu trắc nghiệm và 2 bài Viết.',
        };
        const checked = request.validate(rawGrading);
        assert.equal(checked.ok, true, checked.ok ? '' : checked.reason);
        return {
          provider: 'openai_compatible',
          model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
          data: checked.ok ? checked.data : null,
          usage: { input_tokens: 450, output_tokens: 700, latency_ms: 45 },
        };
      }
      if (request.schemaName === 'ai_placement_grading_v1') {
        const rawGradingV1 = {
          writing_evaluation: {
            score: 76,
            cefr: 'B2',
            criteria: {
              task_achievement: { score: 76, note_vi: 'Đủ ý chính.' },
              coherence: { score: 76, note_vi: 'Liên kết rõ.' },
              lexical_resource: { score: 76, note_vi: 'Từ vựng phù hợp.' },
              grammar_accuracy: { score: 76, note_vi: 'Ngữ pháp ổn.' },
            },
            corrections: [],
            feedback_vi: 'Bài viết v1 đạt yêu cầu giao tiếp công việc.',
          },
          overall_cefr: 'B2',
          strengths_vi: ['Đạt 10/10 câu trắc nghiệm bài v1.'],
          priority_gaps_vi: ['Luyện thêm câu phức trong văn viết.'],
          overall_feedback_vi: 'Trình độ sơ bộ B2 trên hồ sơ bài kiểm tra v1.',
        };
        const checked = request.validate(rawGradingV1);
        assert.equal(checked.ok, true, checked.ok ? '' : checked.reason);
        return {
          provider: 'openai_compatible',
          model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
          data: checked.ok ? checked.data : null,
          usage: { input_tokens: 250, output_tokens: 350, latency_ms: 30 },
        };
      }
      return {
        provider: 'deterministic_fixture',
        model: 'fixture',
        data: await request.fixtureOutput(),
        usage: { input_tokens: 10, output_tokens: 10, latency_ms: 5 },
      };
    },
  );

  // 1. Start Student A -> receives 30-question v2 exam with ZERO pre-submit leaks
  await assessments.update(studentA, { action: 'start', mode: 'ai_unique' }, randomUUID());
  const viewA = await assessments.get(studentA);
  assert.equal(viewA.mode, 'ai_unique');
  assert.equal(viewA.blueprint, AI_PLACEMENT_V2_BLUEPRINT_ID);
  assert.ok(viewA.ai_exam);
  assert.equal(viewA.ai_exam.version, AI_PLACEMENT_V2_BLUEPRINT_ID);
  assert.equal(viewA.ai_exam.recommended_minutes, 25);
  assert.equal(viewA.ai_exam.questions.length, 30);
  assert.equal(viewA.ai_exam.passages.length, 6);
  assert.equal(viewA.ai_exam.writing_tasks.length, 2);
  const preSubmitA = JSON.stringify(viewA);
  assert.equal(preSubmitA.includes('correct_answer'), false);
  assert.equal(preSubmitA.includes('explanation_vi'), false);
  assert.equal(preSubmitA.includes('translation_vi'), false);
  assert.equal(viewA.session?.ai_evaluation, null);

  // 2. Start Student B -> Attempt 1 duplicates examA -> anti-duplication guard retries -> Attempt 2 succeeds with examB
  await assessments.update(studentB, { action: 'start', mode: 'ai_unique' }, randomUUID());
  assert.equal(chunk1Calls, 3);
  assert.equal(chunk2Calls, 3);
  assert.equal(chunk3Calls, 3);
  const viewB = await assessments.get(studentB);
  assert.ok(viewB.ai_exam);
  assert.equal(viewB.ai_exam.questions.length, 30);
  assert.notEqual(viewA.ai_exam.generation_id, viewB.ai_exam.generation_id);
  assert.notEqual(viewA.ai_exam.reading_passage.heading, viewB.ai_exam.reading_passage.heading);
  assert.notEqual(
    viewA.ai_exam.writing_tasks[1]?.prompt_en,
    viewB.ai_exam.writing_tasks[1]?.prompt_en,
  );

  // 3. Strict live integrity on Student C: upstream failure throws 503 AI_ASSESSMENT_UNAVAILABLE
  forceExamGenerationFailure = true;
  await assert.rejects(
    () => assessments.update(studentC, { action: 'start', mode: 'ai_unique' }, randomUUID()),
    { code: 'AI_ASSESSMENT_UNAVAILABLE', status: 503 },
  );
  forceExamGenerationFailure = false;

  // 4. Dual writing_drafts save + Submit on Student A -> fallback recovery -> retry upgrades to weighted 40/60 (80*0.4 + 90*0.6 = 86)
  const snapRes = await ctx.fixtures.query<{ ai_exam_snapshot: AiExamSnapshot }>(
    'SELECT ai_exam_snapshot FROM first_conversation_assessments WHERE student_id=$1',
    [studentA.id],
  );
  const snapA = snapRes.rows[0]?.ai_exam_snapshot;
  assert.ok(snapA);
  const expectedA = expectedAnswersForAiExam(snapA, studentA.id);
  const task1Text =
    'Dear warehouse leads, please note that Wednesday briefing has moved to Maritime Annex Room 310 at 09:00 due to rewiring in Room 204. Paper packets are canceled, so we will sends the PDF link for download before 08:50. Please confirm attendance by Tuesday afternoon.';
  const task2Text =
    'In my view, maritime logistics hubs should invest in structured staff training alongside automated customs scanners rather than treating hardware as a standalone fix. First, automated scanners only speed up inspections when operators know how to interpret exception codes accurately and resolve discrepancies on the spot. Second, well-trained clerks reduce repeated handover errors across regional gates and keep compliance audits predictable. While scanners deliver immediate throughput gains, pairing technology with targeted training ensures sustainable long-term reliability across busy seasonal peaks.';

  const expQ1 = expectedA['q1'];
  const expQ23 = expectedA['q23'];
  assert.ok(expQ1 && expQ23);
  await assessments.update(
    studentA,
    {
      action: 'save_ai_draft',
      version: 1,
      responses: { q1: expQ1, q23: expQ23 },
      writing_drafts: { task1: task1Text, task2: task2Text },
      flagged: ['q14', 'q26'],
    },
    randomUUID(),
  );

  const afterDraft = await assessments.get(studentA);
  assert.equal(afterDraft.session?.writing_drafts.task1, task1Text);
  assert.equal(afterDraft.session?.writing_drafts.task2, task2Text);
  assert.ok((afterDraft.session?.writing_draft.length ?? 0) > 0);

  await assessments.update(
    studentA,
    {
      action: 'submit_ai_assessment',
      version: 2,
      responses: expectedA,
      writing_drafts: { task1: task1Text, task2: task2Text },
      elapsed_seconds: 1320,
    },
    randomUUID(),
  );

  const afterFallback = await assessments.get(studentA);
  assert.equal(afterFallback.session?.ai_evaluation?.provenance, 'objective_only_fallback');
  assert.equal(afterFallback.session?.ai_evaluation?.total_correct, 30);
  assert.equal(afterFallback.session?.ai_evaluation?.total_questions, 30);
  assert.equal(afterFallback.session?.ai_evaluation?.writing.status, 'pending_ai_retry');
  assert.equal(afterFallback.session?.ai_evaluation?.writing.tasks?.length, 2);

  assert.ok(afterFallback.session);
  await assessments.update(
    studentA,
    { action: 'retry_ai_grading', version: afterFallback.session.version },
    randomUUID(),
  );
  const afterRetry = await assessments.get(studentA);
  assert.equal(afterRetry.session?.ai_evaluation?.provenance, 'ai_live');
  assert.equal(afterRetry.session?.ai_evaluation?.writing.status, 'scored');
  assert.equal(afterRetry.session?.ai_evaluation?.writing.score, 86);
  assert.equal(afterRetry.session?.ai_evaluation?.writing.tasks?.[0]?.score, 80);
  assert.equal(afterRetry.session?.ai_evaluation?.writing.tasks?.[1]?.score, 90);
  assert.equal(afterRetry.session?.ai_evaluation?.writing.corrections[0]?.task_id, 'task1');
  assert.ok(afterRetry.ai_exam?.passages.every((p) => Boolean(p.translation_vi)));
  assert.ok(afterRetry.ai_exam?.questions.every((q) => q.review?.is_correct === true));

  // 5. Existing legacy ai-placement-v1 DB row continues to work seamlessly across get, save, submit
  const v1Seed = pickFreshThemeSeed({ goal: 'work' }, [], () => 2);
  const v1Snap = buildFixtureAiExamV1({
    generationId: randomUUID(),
    generatedAt: '2026-12-08T10:00:00.000Z',
    themeSeed: v1Seed,
    answers: { goal: 'work' },
  });
  await ctx.fixtures.query(
    `INSERT INTO first_conversation_assessments(student_id, blueprint, ai_exam_snapshot, ai_generation_fingerprint, started_at)
     VALUES($1, $2, $3, $4, CURRENT_TIMESTAMP)`,
    [
      studentLegacyV1.id,
      AI_PLACEMENT_V1_BLUEPRINT_ID,
      JSON.stringify(v1Snap),
      v1Snap.prompt_fingerprint,
    ],
  );

  const legacyView = await assessments.get(studentLegacyV1);
  assert.equal(legacyView.blueprint, AI_PLACEMENT_V1_BLUEPRINT_ID);
  assert.equal(legacyView.ai_exam?.version, AI_PLACEMENT_V1_BLUEPRINT_ID);
  assert.equal(legacyView.ai_exam?.questions.length, 10);
  assert.equal(legacyView.ai_exam?.recommended_minutes, 10);
  assert.equal(legacyView.ai_exam?.passages.length, 1);
  assert.equal(legacyView.ai_exam?.writing_tasks.length, 1);

  const expectedLegacy = expectedAnswersForAiExam(v1Snap, studentLegacyV1.id);
  const legacyWriting =
    'Hello team, we completed the regional checklist verification today and confirmed the handover schedule for Thursday afternoon.';
  const legacyQ1 = expectedLegacy['q1'];
  assert.ok(legacyQ1);
  await assessments.update(
    studentLegacyV1,
    {
      action: 'save_ai_draft',
      version: 1,
      responses: { q1: legacyQ1 },
      writing_draft: legacyWriting,
    },
    randomUUID(),
  );
  await assessments.update(
    studentLegacyV1,
    {
      action: 'submit_ai_assessment',
      version: 2,
      responses: expectedLegacy,
      writing_draft: legacyWriting,
      elapsed_seconds: 340,
    },
    randomUUID(),
  );
  const legacySubmitted = await assessments.get(studentLegacyV1);
  assert.equal(legacySubmitted.blueprint, AI_PLACEMENT_V1_BLUEPRINT_ID);
  assert.equal(legacySubmitted.session?.ai_evaluation?.version, AI_PLACEMENT_V1_BLUEPRINT_ID);
  assert.equal(legacySubmitted.session?.ai_evaluation?.total_correct, 10);
  assert.equal(legacySubmitted.session?.ai_evaluation?.writing.status, 'scored');
  assert.equal(legacySubmitted.session?.writing_drafts.task1, legacyWriting);
});
