# FluentDuo

FluentDuo là nền tảng học tiếng Anh trực tuyến 1–1 cá nhân hóa, kết nối học viên, giảng viên và bộ phận quản trị trên một hệ thống thống nhất. Học viên có thể theo dõi gói học, chọn khung giờ rảnh của giảng viên để đặt hoặc đổi lịch học, thanh toán qua VietQR, theo dõi lộ trình học tập và ôn tập từ vựng theo thuật toán lặp lại ngắt quãng FSRS. Giảng viên quản lý lịch rảnh, xuất lịch `.ics`, cấu hình phòng học trực tuyến, hoàn tất buổi học kèm đánh giá rubric và phản hồi chi tiết. Bộ phận quản trị vận hành tuyển sinh, khóa học, lịch học, đối soát thanh toán và phân quyền RBAC chi tiết.

- **Sản phẩm chạy Online:** [https://www.fluentduo.tech/](https://www.fluentduo.tech/)
- **Trang đăng nhập:** [https://www.fluentduo.tech/dang-nhap](https://www.fluentduo.tech/dang-nhap)
- **Kiểm tra trạng thái hệ thống:** [https://www.fluentduo.tech/health/live](https://www.fluentduo.tech/health/live) · [https://www.fluentduo.tech/health/ready](https://www.fluentduo.tech/health/ready)

## Công nghệ sử dụng

| Thành phần | Công nghệ & phiên bản |
| --- | --- |
| **Frontend** | React `19.3.1`, TypeScript `5.9.3`, Vite `8.3.7`, Tailwind CSS `4.3.5`, React Router `8.5.1`, Radix UI / shadcn, TanStack Table `9.3.1`, Recharts `3.8.0`, `@dnd-kit`, Sonner |
| **Backend** | Node.js `24.22.1`, NestJS `12.2.0`, Express, PostgreSQL driver `pg 8.23.1`, Zod `4.6.7`, Argon2 `0.45.1`, Helmet `8.3.0`, `cookie-parser`, `ts-fsrs` (`^6.0.1`), Swagger / OpenAPI (`@nestjs/swagger 12.0.3`, `openapi-typescript 7.13.0`) |
| **Cơ sở dữ liệu & Hạ tầng** | PostgreSQL `17.11` (49 file migration SQL với role tách biệt `app_reader` / `app_writer`), Caddy 2 (HTTPS reverse proxy & phục vụ SPA), Docker (`apps/api/Dockerfile`, `infra/compose/local.yml`), triển khai Online trên Oracle Cloud VPS & PostgreSQL |
| **Kiểm thử & Chất lượng** | Node test runner (`tsx 4.23.15`), Playwright `1.65.0`, ESLint `10.15.0`, Prettier `3.9.10`, GitHub Actions CI, Gitleaks secret scanning |

## Các chức năng chính

- **Khách & Tuyển sinh (`admissions`, `first-conversation`):** Trang giới thiệu chương trình, đăng ký học thử / tuyển sinh trực tuyến, xác minh email (khi bật transport) và trải nghiệm kiểm tra nhanh đầu vào.
- **Học viên (`student`):**
  - Theo dõi gói học đã đăng ký, số buổi học (credit) còn lại và lịch sử biến động credit.
  - Tạo đơn thanh toán VietQR, theo dõi trạng thái xác nhận đơn hàng.
  - Xem khung giờ rảnh của giảng viên, đặt lịch, đổi lịch hoặc hủy buổi học 1–1 kèm liên kết phòng học trực tuyến.
  - Theo dõi lộ trình học cá nhân hóa, bảng Kanban nhiệm vụ học tập, làm/nộp bài tập và ôn tập thẻ từ vựng lặp lại ngắt quãng (FSRS).
  - Luyện tập bổ trợ cùng Trợ lý AI (khi cấu hình `AI_EXECUTION_MODE=live`).
- **Giảng viên (`teacher`):**
  - Khai báo và quản lý khung giờ rảnh giảng dạy, xuất lịch `.ics`, thiết lập liên kết phòng học mặc định.
  - Quản lý danh sách học viên được phân công, theo dõi mục tiêu học tập từng buổi.
  - Chấm bài, ghi nhận hoàn tất buổi học kèm đánh giá theo rubric, nhận xét, ghi chú lỗi ngôn ngữ và đẩy thẻ từ vựng cho học viên.
  - Lưu trữ và tái sử dụng kho nhận xét mẫu (`teacher_feedback_snippets`).
- **Quản trị viên (`admin` & RBAC):**
  - Quản lý tài khoản người dùng và phân quyền chi tiết theo vai trò quản trị (`admin_roles`, `admin_role_permissions`).
  - Duyệt hồ sơ tuyển sinh, quản lý danh mục khóa học, tạo ghi danh (enrollment) và phân công giảng viên.
  - Điều phối lịch học, đối soát thanh toán VietQR, xử lý hoàn tiền, xem nhật ký kiểm toán (`audit_events`) và cấu hình chính sách AI.

## Kiến trúc & Tổ chức mã nguồn

| Thư mục / Tệp | Vai trò |
| --- | --- |
| [apps/web](apps/web) | Giao diện React, TypeScript và Vite cho khách, học viên, giảng viên và quản trị |
| [apps/api](apps/api) | NestJS REST API (`11` module nghiệp vụ), xác thực phiên HttpOnly/CSRF và phân quyền RBAC |
| [packages/contracts](packages/contracts) | Đặc tả OpenAPI (`fluentduo.openapi.json`) và kiểu TypeScript dùng chung |
| [database](database) | `49` migration SQL, bootstrap admin, kiểm tra guard và dữ liệu mẫu local |
| [infra](infra) | Cấu hình Caddy (`local` và mẫu `production`), PostgreSQL local Compose và công cụ sao lưu mã hóa |
| [scripts](scripts) | Script khởi tạo môi trường demo local, export OpenAPI contracts, kiểm tra policy repo & quét secret |
| [tests](tests) | Kiểm thử unit và tích hợp PostgreSQL cho toàn bộ nghiệp vụ API |
| [apps/api/Dockerfile](apps/api/Dockerfile) | Multi-stage Dockerfile đóng gói Backend API |
| [.env.production.example](.env.production.example) | Mẫu biến môi trường cho triển khai Production (không chứa secret) |

## Hướng dẫn cài đặt và chạy chương trình

### 1. Chạy nhanh với dữ liệu mẫu trên máy local

Yêu cầu cài đặt **Node.js `24.22.1`**, **npm `11`**, **PostgreSQL `17.11`** và **Caddy 2**. Có thể khởi chạy PostgreSQL bằng [Docker Compose local](infra/compose/local.yml) sau khi thiết lập các biến môi trường cần thiết.

1. Chạy `npm ci` ở thư mục gốc.
2. Tạo `.env` từ [.env.example](.env.example). Điền `LOCAL_ADMIN_DATABASE_URL` cho PostgreSQL local với tài khoản được phép tạo cơ sở dữ liệu và vai trò. Có thể đặt `CADDY_BIN` nếu Caddy chưa có trong `PATH`.
3. Chạy `node --env-file=.env --import tsx scripts/run-local-demo.ts preview`. Lệnh tự tạo cơ sở dữ liệu mẫu mới, áp dụng toàn bộ migration, nạp dữ liệu mẫu, build web và API, rồi in ra URL HTTPS local và đường dẫn `access_file` chứa tài khoản mẫu. Dùng `ca_file` được in ra nếu cần cấu hình tin cậy CA local.
4. Truy cập URL vừa in ra và đăng nhập bằng tài khoản mẫu trong `access_file`. Dừng bằng `Ctrl+C` hoặc chạy `npm run demo:stop -- --run <run_id>`.

### 2. Chạy thủ công ở chế độ phát triển (Local Development)

1. Chạy `npm ci` ở thư mục gốc.
2. Tạo `.env` từ [.env.example](.env.example), cấu hình `DATABASE_URL`, `MIGRATOR_DATABASE_URL` và `CSRF_SECRET`.
3. Áp dụng migration và khởi tạo admin (nếu dùng DB trống đã có role `app_reader`, `app_writer`):
   - `npm run db:migrate`
   - `npm run db:bootstrap-admin` (khi bật `ALLOW_ADMIN_BOOTSTRAP=true` cho lần đầu)
4. Chạy Backend (`npm run dev`) và Frontend (`npm run dev -w @fluentduo/web`), hoặc truy cập qua Caddy theo [infra/caddy/Caddyfile.local](infra/caddy/Caddyfile.local).

### 3. Triển khai môi trường Production (VPS + PostgreSQL + Caddy)

Khi triển khai Online (ví dụ mô hình hiện tại trên Oracle Cloud VPS & PostgreSQL):

1. Chuẩn bị file `.env` trên máy chủ theo mẫu [.env.production.example](.env.production.example) (đặt `NODE_ENV=production`, `APP_ORIGIN=https://www.fluentduo.tech`, `TRUST_PROXY_HOPS=1`, `BILLING_WEBHOOK_PROVIDER=vietqr_sepay` và `BILLING_WEBHOOK_SECRET` dài tối thiểu 32 ký tự).
2. Build Frontend và Backend: `npm ci && npm run build:web && npm run build` (hoặc build image từ [apps/api/Dockerfile](apps/api/Dockerfile) cho API).
3. Chạy `npm run db:migrate` bằng tài khoản `MIGRATOR_DATABASE_URL` trước khi khởi động bản phát hành.
4. Phục vụ `apps/web/dist` qua HTTPS và định tuyến `/api/*` cùng `/health/*` về Backend theo mẫu [infra/caddy/Caddyfile.production.example](infra/caddy/Caddyfile.production.example).
5. Kiểm tra `/health/ready` trả về `{"status":"ok"}` để xác nhận API kết nối ổn định với cơ sở dữ liệu và đúng phiên bản schema.

## Build và kiểm thử

| Lệnh | Mục đích |
| --- | --- |
| `npm run build` | Build backend (`@fluentduo/api`) |
| `npm run build:web` | Build frontend (`@fluentduo/web`) |
| `npm run typecheck` | Kiểm tra kiểu TypeScript toàn monorepo |
| `npm run lint` | Kiểm tra ESLint (`--max-warnings 0`) |
| `npm test` | Chạy test unit backend |
| `npm run test:web:unit` | Chạy test unit frontend |
| `npm run test:integration` | Chạy test tích hợp với database `_test` đã áp dụng migration và cấu hình hai URL test trong `.env` |
| `npm run repo:check` | Kiểm tra quy tắc lưu trữ Git (không lộ file nội bộ/secret) |
| `npm run secrets:check` | Quét secret trong lịch sử Git bằng Gitleaks |

## Tài khoản đăng nhập thử nghiệm & Bảo mật

- Hệ thống phân tách đầy đủ các vai trò **Quản trị viên (`admin` + RBAC)**, **Giảng viên (`teacher`)** và **Học viên (`student`)** với dữ liệu mẫu đã được chuẩn bị sẵn trên môi trường chạy Online (`https://www.fluentduo.tech`).
- Ứng dụng đọc toàn bộ secret, thông tin kết nối cơ sở dữ liệu, khóa webhook và token tích hợp từ biến môi trường trên máy chủ. Để đảm bảo an toàn cho hệ thống đang chạy công khai trên Internet, thông tin đăng nhập tài khoản chấm bài cho từng vai trò được bàn giao riêng cho giảng viên cùng hồ sơ nộp đồ án.
