# FluentDuo — Nền tảng học tiếng Anh trực tuyến 1–1

**Website**: [https://www.fluentduo.tech](https://www.fluentduo.tech)

## Thành viên thực hiện (Đồ án chuyên ngành)

| STT | Họ và tên             | MSSV       |
| :-: | --------------------- | ---------- |
|  1  | Trần Đức Huy          | 2380600888 |
|  2  | Trần Nguyễn Quốc Vinh | 2380602569 |
|  3  | Đặng Thái Phong       | 2380611676 |

## Tài khoản kiểm thử

Đăng nhập trực tiếp tại [https://www.fluentduo.tech/dang-nhap](https://www.fluentduo.tech/dang-nhap):

| Vai trò                 | Email                         | Mật khẩu           | Ghi chú                                                          |
| ----------------------- | ----------------------------- | ------------------ | ---------------------------------------------------------------- |
| Giáo viên (`teacher`)   | `teacher.test@fluentduo.tech` | `TeacherTest@2026` | Có sẵn hồ sơ giáo viên, lịch rảnh và học viên mẫu                |
| Học viên (`student`)    | `student.test@fluentduo.tech` | `StudentTest@2026` | Đã ghi danh khóa mẫu với 8 buổi học khả dụng và lộ trình học     |
| Quản trị viên (`admin`) | `admin.test@fluentduo.tech`   | `AdminTest@2026`   | Quyền quản trị đầy đủ (nên khóa hoặc hạ quyền sau khi chấm xong) |

---

## Giới thiệu đề tài

**FluentDuo** là nền tảng học tiếng Anh trực tuyến 1–1 (mỗi buổi học kéo dài 60 phút, lịch học hiển thị theo giờ Việt Nam), được phát triển theo kiến trúc monorepo sử dụng `npm workspaces` để kết nối ba nhóm người dùng chính: **Học viên**, **Giáo viên** và **Quản trị viên**.

Hệ thống hỗ trợ trọn vẹn quy trình đào tạo và vận hành thực tế:

- Khám phá khóa học, hồ sơ giáo viên và tra cứu chứng chỉ trên cổng công khai.
- Đăng ký tài khoản học viên kèm xác minh email, hoặc nộp hồ sơ ứng tuyển giáo viên trực tuyến.
- Thực hiện buổi trao đổi và đánh giá đầu vào (`first-conversation`) để xây dựng lộ trình học và đồ thị kiến thức cá nhân hóa.
- Đặt lịch học 1–1, tham gia lớp học trực tuyến nhúng WebRTC, nộp bài tập, làm bài thi thử và nhận chứng chỉ.
- Luyện tập và hội thoại với trợ lý AI theo cơ chế _human-in-the-loop_ (có quản lý đồng thuận và ôn tập ngắt quãng FSRS).
- Quản lý gói học, sổ tín chỉ buổi học, thanh toán qua VietQR, đối soát webhook, hoàn tiền và tính bảng lương giáo viên, kết hợp phân quyền RBAC chi tiết và nhật ký kiểm toán.

---

## Công nghệ sử dụng

- **Runtime & Monorepo**: Node.js `24.22.1` (`>=24.22.1 <25`), npm `>=11 <12`, npm workspaces (`apps/api`, `apps/web`, `packages/contracts`), TypeScript `5.9.3`.
- **Backend (`@fluentduo/api`)**: NestJS `12.2.0` (`@nestjs/platform-express`), `@nestjs/swagger` `12.0.3`, Zod `4.6.7`, `pg` `8.23.1`, Argon2 `0.45.1`, Helmet `8.3.0`, `cookie-parser` `1.4.7`, `multer` `2.5.0`, `ts-fsrs`.
- **Frontend (`@fluentduo/web`)**: React `19.3.1`, Vite `8.3.7`, React Router `8.5.1`, Tailwind CSS `4.3.5`, Radix UI (`radix-ui` / `@radix-ui/*`), TanStack Table `9.3.1`, `@dnd-kit/*`, Recharts `3.8.0`, Sonner `2.0.8`, Tabler Icons `3.51.0`, `cmdk`, font `Be Vietnam Pro` & `Inter`.
- **Contracts (`@fluentduo/contracts`)**: TypeScript types sinh từ OpenAPI (`openapi-typescript` `7.13.0`, `@apidevtools/swagger-parser` `13.1.0`).
- **Cơ sở dữ liệu & Lưu trữ**: PostgreSQL `17.11` (73 SQL migration trong `database/migrations/`, tách biệt role `app_runtime` và `app_migrator`), Cloudflare R2 tương thích S3 (tùy chọn, hỗ trợ chế độ `disabled` / `local` / `r2`).
- **Hạ tầng, Bảo mật & Kiểm thử**: Docker (`apps/api/Dockerfile`, `infra/compose/local.yml`), Caddy 2 (`infra/caddy/Caddyfile.local` làm reverse proxy HTTPS cục bộ), ESLint `10.15.0`, Prettier `3.9.10`, Node test runner + `tsx` `4.23.15`, Playwright `1.65.0`, Gitleaks.
- **Tích hợp mở rộng (có chế độ `fixture`/`sandbox` chạy offline khi phát triển)**: VietQR / SePay webhook, lớp học WebRTC (LiveKit / Daily), Google Meet / Google Calendar, nhà cung cấp AI (OpenAI-compatible / Gemini TTS), Resend email, Web Push VAPID.

---

## Các chức năng chính

### 1. Cổng công khai & Tuyển sinh

- Trang giới thiệu lộ trình học, danh mục khóa học, danh sách và chi tiết giáo viên, tra cứu chứng chỉ công khai.
- Đăng ký tài khoản học viên kèm xác minh email; nộp và bổ sung hồ sơ ứng tuyển giáo viên.
- Đặt lịch trao đổi và đánh giá đầu vào (`first-conversation`).

### 2. Xác thực, Phân quyền & Bảo mật

- Quản lý phiên đăng nhập, chống CSRF, băm mật khẩu bằng Argon2.
- Xác thực hai yếu tố TOTP (MFA), đăng nhập OAuth, luồng quên/đặt lại mật khẩu, cài đặt quyền riêng tư.
- Phân quyền RBAC chi tiết cho tài khoản quản trị và ghi nhật ký kiểm toán (`audit`).

### 3. Phân hệ Học viên

- Theo dõi kế hoạch học hằng ngày, hồ sơ năng lực, đồ thị kiến thức (_Knowledge Graph_), tiến độ theo chặng và minh chứng mục tiêu.
- Đặt, đổi và hủy lịch học 1–1 (đặt trước từ 2 giờ đến tối đa 30 ngày; hủy trước từ 12 giờ trở lên được hoàn buổi).
- Tham gia lớp học trực tuyến 1–1; làm và nộp bài tập kèm tệp đính kèm; làm bài thi thử (`exam-runner`) và nhận chứng chỉ.
- Luyện tập và hội thoại với AI (quản lý đồng thuận sử dụng AI `ai-consent`, lên lịch ôn tập theo thuật toán FSRS).
- Theo dõi sổ tín chỉ buổi học và tạo đơn thanh toán qua VietQR.

### 4. Phân hệ Giáo viên

- Thiết lập lịch rảnh định kỳ, đồng bộ và liên kết Google Calendar.
- Quản lý danh sách học viên phụ trách, lịch dạy, giáo trình và ghi chú buổi học.
- Hàng đợi chấm bài theo rubric, mẫu nhận xét nhanh (`snippets`), bảng Kanban theo dõi tiến độ và thư viện tài liệu.
- Theo dõi các tác vụ AI hỗ trợ soạn thảo (_human-in-the-loop_), xem tổng kết giảng dạy hằng tháng và phiếu lương (`payslips`).

### 5. Phân hệ Quản trị & Vận hành

- Dashboard KPI tổng quan và phân tích tài chính BI.
- Quản lý tài khoản, vai trò/quyền quản trị, chương trình đào tạo, yêu cầu ghi danh và thay đổi khóa học.
- Duyệt hồ sơ tuyển sinh giáo viên, điều phối giáo viên dạy thay (`substitutes`), giải quyết khiếu nại (`disputes`) và phiếu hỗ trợ.
- Quản lý đơn thanh toán, đối soát webhook, hoàn tiền, mã ưu đãi (voucher) và bảng lương.
- Quản lý ngân hàng đề luyện tập, cấu hình AI và tham số hệ thống, gửi thông báo hàng loạt (`broadcasts`), hộp thư email (`outbox`), nhắn tin nội bộ và thông báo thời gian thực (SSE + Web Push).

---

## Cấu trúc thư mục chính

```text
.
├── apps/
│   ├── api/            # Backend API NestJS (@fluentduo/api) và Dockerfile
│   └── web/            # Frontend React + Vite (@fluentduo/web)
├── packages/
│   └── contracts/      # Kiểu dữ liệu TypeScript sinh từ OpenAPI (@fluentduo/contracts)
├── database/           # Script migration, bootstrap admin và dữ liệu seed demo
├── infra/
│   ├── backup/         # Công cụ sao lưu và kiểm tra khôi phục DB mã hóa
│   ├── caddy/          # Cấu hình Caddy 2 reverse proxy HTTPS cục bộ
│   └── compose/        # Docker Compose cho PostgreSQL 17.11 cục bộ
├── scripts/            # Tiện ích cấp phát DB, seed demo, export contracts, kiểm tra repo
└── tests/              # Unit test, integration test và load test
```

---

## Hướng dẫn cài đặt và chạy chương trình

### Yêu cầu hệ thống

- **Node.js** `24.22.1` (`>=24.22.1 <25`) và **npm** `>=11 <12`.
- **PostgreSQL** `17.11` (cài trực tiếp hoặc chạy qua Docker).
- **Caddy 2** (tùy chọn, dùng khi chạy HTTPS cục bộ hoặc chế độ demo tích hợp).

### Bước 1 — Cài đặt thư viện

```bash
npm ci
```

### Bước 2 — Khởi chạy PostgreSQL 17.11

Có thể dùng Docker Compose với `infra/compose/local.yml` (cần truyền `DB_ADMIN_USER`, `DB_ADMIN_PASSWORD`, tùy chọn `DB_NAME`; lắng nghe tại `127.0.0.1:5432`) hoặc dùng PostgreSQL 17.11 đã cài sẵn trên máy:

```bash
DB_ADMIN_USER=postgres DB_ADMIN_PASSWORD=your_password DB_NAME=fluentduo docker compose -f infra/compose/local.yml up -d
```

### Bước 3 — Cấu hình biến môi trường (`.env`)

Sao chép file mẫu `.env.example` thành `.env`:

- PowerShell (Windows):
  ```powershell
  Copy-Item .env.example .env
  ```
- Bash (Linux/macOS):
  ```bash
  cp .env.example .env
  ```

Cập nhật tối thiểu các biến bắt buộc trong `.env`:

- `DATABASE_URL` và `MIGRATOR_DATABASE_URL`: chuỗi kết nối PostgreSQL 17.11 (hoặc dùng `npm run db:provision-local` sau khi bật `ALLOW_LOCAL_PROVISION=true` và điền `LOCAL_ADMIN_DATABASE_URL` để tạo DB và file `.env.*` mới).
- `CSRF_SECRET`: chuỗi ngẫu nhiên tối thiểu 32 ký tự.
- `APP_ORIGIN`: origin của frontend (ví dụ `https://localhost:8443` hoặc địa chỉ dev đang dùng).

> **Lưu ý**: Ở môi trường `NODE_ENV=development`, các dịch vụ ngoài mặc định chạy chế độ ngoại tuyến (`BILLING_WEBHOOK_PROVIDER=vietqr_sandbox`, `AI_EXECUTION_MODE=fixture`, `CLASSROOM_EXECUTION_MODE=fixture`, `R2_STORAGE_MODE=disabled`) nên không cần API key bên thứ ba để khởi chạy.

### Bước 4 — Chạy migration và tạo tài khoản quản trị

Chạy toàn bộ SQL migration:

```bash
npm run db:migrate
```

_(Tùy chọn)_ Tạo tài khoản quản trị đầu tiên (yêu cầu đặt `ALLOW_ADMIN_BOOTSTRAP=true` và điền `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_PASSWORD` trong `.env`):

```bash
npm run db:bootstrap-admin
```

### Bước 5 — Chạy chương trình

#### Chế độ phát triển (Development — mở 2 terminal)

- Terminal 1 — Khởi chạy Backend API (mặc định `127.0.0.1:3000`):
  ```bash
  npm run dev
  ```
- Terminal 2 — Khởi chạy Frontend Web (Vite dev server):
  ```bash
  npm run dev -w @fluentduo/web
  ```

#### Build & chạy bản Production

```bash
npm run build
npm run build:web
npm start
```

Có thể dùng Caddy 2 với `infra/caddy/Caddyfile.local` để phục vụ `apps/web/dist` và reverse proxy `/api/*`, `/health/*` về API tại `https://localhost:8443`, hoặc đóng gói API bằng Docker:

```bash
docker build -f apps/api/Dockerfile -t fluentduo-api .
```

#### Chế độ demo tích hợp cục bộ (tùy chọn)

Lệnh dưới đây tự tạo database demo, nạp dữ liệu mẫu và khởi chạy full-stack qua HTTPS với Caddy 2 (yêu cầu PostgreSQL 17.11, Caddy 2 và `LOCAL_ADMIN_DATABASE_URL`):

```bash
npm run demo:preview
```

Dừng phiên demo theo `run_id` được in ra:

```bash
npm run demo:stop -- --run <run_id>
```

### Bước 6 — Kiểm tra chất lượng mã nguồn & kiểm thử

```bash
npm run lint
npm run format:check
npm run typecheck
npm run repo:check
npm test
npm run test:web:unit
```

Các lệnh kiểm thử mở rộng (yêu cầu PostgreSQL test / trình duyệt Playwright):

```bash
npm run test:integration
npm run test:web:e2e
```
