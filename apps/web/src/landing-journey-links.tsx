import { Link } from 'react-router';

export function JourneyAssessmentLink({
  light = false,
  onClick,
}: {
  light?: boolean;
  onClick?: () => void;
}) {
  return (
    <Link
      className={light ? 'journey-button button-white' : 'journey-button button-primary'}
      to="/dang-ky"
      onClick={onClick}
    >
      Đăng ký đánh giá đầu vào <span aria-hidden="true">→</span>
    </Link>
  );
}

export function JourneyTrialLink({
  dark = false,
  onClick,
}: {
  dark?: boolean;
  onClick?: () => void;
}) {
  return (
    <Link
      className={dark ? 'journey-button button-outline-dark' : 'journey-button button-outline'}
      to="/hoc-thu"
      onClick={onClick}
    >
      Học thử ngay <span aria-hidden="true">→</span>
    </Link>
  );
}
