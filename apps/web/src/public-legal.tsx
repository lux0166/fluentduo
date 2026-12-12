import { useEffect } from 'react';
import { Link } from 'react-router';
import { IconArrowLeft, IconArrowRight } from '@tabler/icons-react';
import { usePlatformPolicy, type PlatformPolicy } from './platform-policy';
import { PublicCatalogFooter } from './public-catalog';
import { PublicPage } from './public-page';
import './public-catalog.css';

export type LegalKind = 'terms' | 'privacy' | 'refund';

interface LegalDocument {
  title: string;
  pageTitle: string;
  updatedAt: string;
  lead: string;
  sections: Array<{ heading: string; paragraphs: string[]; bullets?: string[] }>;
}

function buildRefundLegalDocument(policy: PlatformPolicy | undefined): LegalDocument {
  const cancellationBullets = policy
    ? [
        `Hủy trước giờ bắt đầu từ ${policy.refund_notice_hours} giờ trở lên: buổi học đã giữ chỗ được hoàn trả nguyên vẹn vào số buổi còn lại.`,
        `Hủy khi còn dưới ${policy.refund_notice_hours} giờ: buổi học được tính là đã sử dụng (hệ thống hiển thị cảnh báo rõ trước khi bạn xác nhận).`,
        `Đổi giờ học: có thể thực hiện trước giờ bắt đầu ít nhất ${policy.reschedule_notice_hours} giờ, tối đa ${policy.max_student_reschedules} lần cho mỗi chuỗi buổi học.`,
        'Trường hợp giáo viên vắng mặt (teacher_no_show) hoặc lỗi kỹ thuật được xác nhận: học viên được hoàn lại 1 buổi vào quỹ tín chỉ.',
      ]
    : [
        'Hủy đúng thời hạn thông báo trước giờ bắt đầu theo cấu hình vận hành hiện hành: buổi học đã giữ chỗ được hoàn trả nguyên vẹn vào số buổi còn lại.',
        'Hủy muộn sau mốc thông báo: buổi học được tính là đã sử dụng (hệ thống luôn hiển thị cảnh báo rõ trước khi bạn xác nhận).',
        'Trường hợp giáo viên vắng mặt (teacher_no_show) hoặc lỗi kỹ thuật được xác nhận: học viên được hoàn lại 1 buổi vào quỹ tín chỉ.',
      ];

  return {
    title: 'Chính sách hoàn tiền và hủy buổi',
    pageTitle: 'Chính sách hoàn tiền và hủy buổi · FluentDuo',
    updatedAt: 'Cập nhật lần cuối: 12/2026',
    lead: 'Quy định minh bạch về thời hạn hủy buổi học, hoàn trả số buổi khả dụng và hoàn tiền theo từng lô giao dịch.',
    sections: [
      {
        heading: '1. Hủy hoặc đổi giờ buổi học 1 kèm 1',
        paragraphs: [
          'Hệ thống áp dụng mốc thông báo trước giờ bắt đầu để đảm bảo quyền lợi cho cả học viên và lịch trống của giáo viên:',
        ],
        bullets: cancellationBullets,
      },
      {
        heading: '2. Hoàn tiền gói buổi chưa sử dụng',
        paragraphs: [
          'Học viên có thể gửi yêu cầu hoàn tiền cho các buổi khả dụng chưa sử dụng kèm thông tin tài khoản ngân hàng nhận hoàn tiền. Yêu cầu được đối soát theo từng lô thanh toán thực tế (FIFO) trước khi chi trả.',
        ],
      },
    ],
  };
}

const STATIC_LEGAL_CONTENT: Record<Exclude<LegalKind, 'refund'>, LegalDocument> = {
  terms: {
    title: 'Điều khoản sử dụng',
    pageTitle: 'Điều khoản sử dụng · FluentDuo',
    updatedAt: 'Cập nhật lần cuối: 12/2026',
    lead: 'Quy định quyền và trách nhiệm giữa học viên, giáo viên và FluentDuo khi sử dụng nền tảng học tiếng Anh trực tuyến 1 kèm 1.',
    sections: [
      {
        heading: '1. Phạm vi dịch vụ',
        paragraphs: [
          'FluentDuo cung cấp hệ thống quản lý học tập 1 kèm 1, đặt lịch trực tuyến, lưu trữ nhận xét sau buổi học và tự luyện với trợ lý AI.',
          'Gửi đăng ký ban đầu không tự động phát sinh nghĩa vụ thanh toán cho tới khi học viên xác nhận gói học và hoàn tất giao dịch.',
        ],
      },
      {
        heading: '2. Tài khoản và bảo mật truy cập',
        paragraphs: [
          'Người dùng chịu trách nhiệm giữ bí mật mật khẩu và các thiết bị đang đăng nhập. Khi phát hiện truy cập bất thường, hãy thu hồi phiên đăng nhập từ trang Hồ sơ hoặc đặt lại mật khẩu.',
        ],
      },
      {
        heading: '3. Quy tắc ứng xử trong lớp học',
        paragraphs: [
          'Học viên và giáo viên tôn trọng giờ học đã đặt, sử dụng liên kết phòng học HTTPS hợp lệ và không chia sẻ thông tin liên hệ cá nhân trái mục đích giảng dạy trên nền tảng.',
        ],
      },
    ],
  },
  privacy: {
    title: 'Chính sách bảo mật',
    pageTitle: 'Chính sách bảo mật · FluentDuo',
    updatedAt: 'Cập nhật lần cuối: 12/2026',
    lead: 'Cách FluentDuo thu thập, bảo vệ và giới hạn phạm vi sử dụng dữ liệu cá nhân của học viên và giáo viên.',
    sections: [
      {
        heading: '1. Dữ liệu được thu thập',
        paragraphs: ['Chúng tôi chỉ thu thập dữ liệu cần thiết cho việc học tập và vận hành:'],
        bullets: [
          'Thông tin định danh tài khoản (họ tên, email, múi giờ học tập).',
          'Hồ sơ học tập (mục tiêu CEFR, lộ trình học, bài tập, nhận xét buổi học).',
          'Thông tin giao dịch học phí và đối soát hoàn tiền khi phát sinh yêu cầu.',
        ],
      },
      {
        heading: '2. Nguyên tắc không công khai dữ liệu nhạy cảm',
        paragraphs: [
          'Email, số điện thoại, số tài khoản ngân hàng, đơn giá thù lao và liên kết phòng học riêng của giáo viên tuyệt đối không hiển thị trên các trang công khai.',
        ],
      },
      {
        heading: '3. Dữ liệu tự luyện AI',
        paragraphs: [
          'Tính năng tự luyện AI tuân theo tùy chọn đồng thuận của học viên và không chia sẻ dữ liệu định danh cá nhân ngoài phạm vi xử lý bài luyện.',
        ],
      },
    ],
  },
};

export function PublicLegalPage({ kind }: { kind: LegalKind }) {
  const policyLoad = usePlatformPolicy();
  const policy = policyLoad.result.state === 'ready' ? policyLoad.result.data : undefined;
  const doc = kind === 'refund' ? buildRefundLegalDocument(policy) : STATIC_LEGAL_CONTENT[kind];

  useEffect(() => {
    document.title = doc.pageTitle;
    window.scrollTo(0, 0);
  }, [doc.pageTitle]);

  return (
    <PublicPage
      id={`public-legal-${kind}`}
      layout="legal-layout"
      navigation="home"
      footer={<PublicCatalogFooter />}
    >
      <div className="flex flex-col gap-3">
        <Link className="journey-text-link" to="/">
          <IconArrowLeft size={16} aria-hidden="true" />
          Về trang giới thiệu
        </Link>
        <p className="catalog-kicker">{doc.updatedAt}</p>
        <h1 className="public-title">{doc.title}</h1>
        <p className="catalog-lead">{doc.lead}</p>
      </div>

      {doc.sections.map((section) => (
        <section key={section.heading} className="legal-section">
          <h2>{section.heading}</h2>
          {section.paragraphs.map((p, idx) => (
            <p key={idx}>{p}</p>
          ))}
          {section.bullets && (
            <ul>
              {section.bullets.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          )}
        </section>
      ))}

      <div className="catalog-actions">
        <Link className="journey-button button-primary" to="/dang-ky">
          Đăng ký học
          <IconArrowRight size={18} aria-hidden="true" />
        </Link>
        <Link className="journey-button button-outline" to="/khoa-hoc">
          Xem danh mục khóa học
        </Link>
      </div>
    </PublicPage>
  );
}
