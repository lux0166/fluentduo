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

| Vai trò                 | Email                         | Mật khẩu            | Ghi chú                                                        |
| ----------------------- | ----------------------------- | ------------------- | -------------------------------------------------------------- |
| Giáo viên (`teacher`)   | `teacher.test@fluentduo.tech` | `TeacherTest@2026`  | Có sẵn hồ sơ giáo viên, lịch rảnh và học viên mẫu              |
| Học viên (`student`)    | `student.test@fluentduo.tech` | `StudentTest@2026`  | Đã ghi danh khóa mẫu với 8 buổi học khả dụng và lộ trình học   |
| Quản trị viên (`admin`) | _(Cấp riêng cho hội đồng)_    | _(Không công khai)_ | Tài khoản toàn quyền production không lưu dạng bản rõ trên Git |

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
- **Cơ sở dữ liệu & Lưu trữ**: PostgreSQL `17.11` (100 SQL migration trong `database/migrations/`, tách biệt role `app_runtime` và `app_migrator`), Cloudflare R2 tương thích S3 (tùy chọn, hỗ trợ chế độ `disabled` / `local` / `r2`).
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

### 6. Phân hệ RAG đối chiếu căn cứ chấm bài viết đầu vào (QA Preview)

- **Kiến trúc truy xuất tất định**: Sử dụng Structured Metadata + Lexical Retrieval (`apps/api/src/modules/first-conversation/rag/retrieve.ts`) trên bản chụp tri thức đóng băng (`snapshot`) theo từng `rubric_version`, đảm bảo truy xuất lặp lại được, lọc prompt injection và ghi rõ lý do loại nguồn (`revoked`, `scope_mismatch`, `not_approved`).
- **Quản trị nguồn & an toàn dữ liệu**: Ví dụ mẫu phải qua quy trình duyệt tách biệt 2 người (`reviewer_id ≠ author_id`), hỗ trợ thu hồi nguồn tức thời (`POST /api/v1/assessment-rag/sources/:id/revoke`) làm mất hiệu lực điểm liên quan thay vì giữ lại điểm dựa trên căn cứ đã hủy.
- **Giao diện thẩm định cho giáo viên**: Ma trận hiệu chuẩn 4 tiêu chí (`TA`, `CC`, `LR`, `GRA`) × 2 bài viết kèm ngăn trượt chi tiết 3 lớp căn cứ (Câu trong bài, Hướng dẫn chấm, Lý do hai mô hình độc lập) và biểu mẫu nhận xét QA có khóa lạc quan (`expected_revision`), tách biệt hoàn toàn khỏi điểm chính thức của học viên.
- **Cô lập bằng cờ tính năng**: Mặc định `ASSESSMENT_RAG_MODE=off` và `ASSESSMENT_RAG_EXAMPLES=false`; chỉ hiển thị cho giáo viên nằm trong allowlist QA khi bật `teacher_preview`, không bao giờ hiển thị ở màn hình học viên.
- **Khung benchmark ghép cặp 3 nhánh (`M3` gốc vs `M4a` chỉ quy tắc vs `M4b` quy tắc + ví dụ)**:
  ```bash
  # Chạy đối chứng ngoại tuyến (deterministic fixture, 32 ca tổng hợp)
  node --import tsx scripts/assessment-rag/run-benchmark.ts --mode offline

  # Chạy đối chứng với mô hình AI thật (yêu cầu khóa QA riêng, tuyệt đối không dùng AI_API_KEY production)
  ASSESSMENT_RAG_QA_API_BASE_URL=https://... ASSESSMENT_RAG_QA_API_KEY=... \
    node --import tsx scripts/assessment-rag/run-benchmark.ts --mode qa-live --max-cases 16
  ```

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

### Yêu cầu hệ thống & kiểm tra môi trường

- **Node.js** `24.22.1` (`>=24.22.1 <25`) và **npm** `>=11 <12`.
- **PostgreSQL** `17.11` (cài trực tiếp trên máy hoặc chạy qua Docker Desktop / Docker Engine).
- **Caddy 2** (tùy chọn cho bước proxy HTTPS cục bộ tại `https://localhost:8443` hoặc chế độ demo tích hợp; vì cookie phiên đăng nhập của hệ thống bật cờ `Secure`, cần truy cập qua HTTPS khi đăng nhập trên trình duyệt).

Kiểm tra nhanh phiên bản đã cài:

```bash
node -v
npm -v
docker --version
caddy version
```

> **Lưu ý trên Windows PowerShell**: Nếu chạy `npm` gặp lỗi ExecutionPolicy (`npm.ps1 cannot be loaded because running scripts is disabled`), hãy thay `npm` bằng `npm.cmd` (ví dụ `npm.cmd ci`, `npm.cmd run dev`).

---

### Cách 1 — Chạy nhanh bản demo tích hợp đầy đủ (khuyến nghị khi kiểm thử cục bộ)

Lệnh `demo:preview` tự kiểm tra Node `24.22.1`, PostgreSQL `17.11` và Caddy 2, tự tạo database mới dạng `fluentduo_p16_*_demo`, chạy toàn bộ 100 SQL migration, tạo admin, nạp dữ liệu mẫu và khởi chạy API (cổng `3002`) cùng Caddy HTTPS tại `https://localhost:8445`:

- **Windows PowerShell**:
  ```powershell
  $env:LOCAL_ADMIN_DATABASE_URL = "postgresql://postgres:your_password@127.0.0.1:5432/postgres"
  npm.cmd run demo:preview
  ```
- **Linux / macOS (Bash)**:
  ```bash
  LOCAL_ADMIN_DATABASE_URL="postgresql://postgres:your_password@127.0.0.1:5432/postgres" npm run demo:preview
  ```

Khi sẵn sàng, terminal sẽ in JSON chứa `url` (`https://localhost:8445`), `run_id` và đường dẫn `access_file` (chứa email/mật khẩu mẫu cục bộ để đăng nhập thử). Dừng phiên demo bằng:

```bash
npm run demo:stop -- --run <run_id>
```

---

### Cách 2 — Cài đặt và chạy thủ công từng bước

#### Bước 1 — Tải mã nguồn và cài đặt thư viện

```bash
git clone https://github.com/lux0166/fluentduo.git
cd fluentduo
npm ci
```

#### Bước 2 — Khởi chạy PostgreSQL 17.11

- **Phương án A — Dùng Docker Compose (`infra/compose/local.yml`, lắng nghe tại `127.0.0.1:5432`)**:
  - Windows PowerShell:
    ```powershell
    $env:DB_ADMIN_USER = "postgres"
    $env:DB_ADMIN_PASSWORD = "your_password"
    $env:DB_NAME = "fluentduo"
    docker compose -f infra/compose/local.yml up -d
    ```
  - Linux / macOS (Bash):
    ```bash
    DB_ADMIN_USER=postgres DB_ADMIN_PASSWORD=your_password DB_NAME=fluentduo docker compose -f infra/compose/local.yml up -d
    ```
  Kiểm tra container đạt trạng thái `healthy`:
  ```bash
  docker compose -f infra/compose/local.yml ps
  ```
- **Phương án B — PostgreSQL 17.11 cài sẵn trên máy**: Đảm bảo dịch vụ PostgreSQL 17.11 đang lắng nghe tại `127.0.0.1:5432` và ghi nhớ mật khẩu tài khoản `postgres`.

#### Bước 3 — Khởi tạo CSDL, phân quyền Role và cấu hình `.env`

Các SQL migration yêu cầu có sẵn 2 role nhóm `app_reader`, `app_writer` (`NOLOGIN`) và tách biệt tài khoản `migrator` (chủ sở hữu schema) với `runtime` (API sử dụng khi chạy). Chọn **1 trong 2** phương án sau:

- **Phương án 3A — Cấp phát tự động bằng CLI `db:provision-local` (khuyến nghị)**:
  Lệnh này tự tạo `app_reader`, `app_writer`, tạo cặp role `fd_*_migrator` / `fd_*_runtime`, tạo database mới khớp mẫu `fluentduo_*_dev` (hoặc `*_demo`, `*_test`) và sinh sẵn file `.env.demo.local` kèm `CSRF_SECRET` và mật khẩu ngẫu nhiên:
  - Windows PowerShell:
    ```powershell
    $env:ALLOW_LOCAL_PROVISION = "true"
    $env:LOCAL_ADMIN_DATABASE_URL = "postgresql://postgres:your_password@127.0.0.1:5432/postgres"
    $env:LOCAL_DATABASE_NAME = "fluentduo_local_dev"
    $env:LOCAL_ENV_FILE = ".env.demo.local"
    npm.cmd run db:provision-local
    Copy-Item .env.demo.local .env
    ```
  - Linux / macOS (Bash):
    ```bash
    ALLOW_LOCAL_PROVISION=true \
    LOCAL_ADMIN_DATABASE_URL="postgresql://postgres:your_password@127.0.0.1:5432/postgres" \
    LOCAL_DATABASE_NAME=fluentduo_local_dev \
    LOCAL_ENV_FILE=.env.demo.local \
    npm run db:provision-local
    cp .env.demo.local .env
    ```

- **Phương án 3B — Tự tạo bằng SQL và sao chép `.env.example`**:
  1. Kết nối vào PostgreSQL với quyền `postgres` và chạy khối SQL sau:
     ```sql
     CREATE ROLE app_reader NOLOGIN;
     CREATE ROLE app_writer NOLOGIN;
     CREATE ROLE app_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD 'migrator_password';
     CREATE ROLE app_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD 'runtime_password';
     GRANT app_reader, app_writer TO app_runtime;
     CREATE DATABASE fluentduo OWNER app_migrator;
     REVOKE ALL ON DATABASE fluentduo FROM PUBLIC;
     GRANT CONNECT ON DATABASE fluentduo TO app_runtime;
     ```
  2. Sao chép `.env.example` thành `.env` (`Copy-Item .env.example .env` trên PowerShell hoặc `cp .env.example .env` trên Bash).
  3. Sinh `CSRF_SECRET` ngẫu nhiên bằng Node:
     ```bash
     node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
     ```
  4. Cập nhật các biến cốt lõi trong `.env`:

| Biến môi trường         | Ý nghĩa & giá trị gợi ý                                                                |
| ----------------------- | -------------------------------------------------------------------------------------- |
| `NODE_ENV`              | Đặt `development` khi chạy phát triển cục bộ                                           |
| `PORT` / `APP_HOST`     | Cổng và host API lắng nghe (mặc định `3000` và `127.0.0.1`)                            |
| `APP_ORIGIN`            | Origin truy cập từ trình duyệt (ví dụ `https://localhost:8443` khi qua Caddy)          |
| `DATABASE_URL`          | Chuỗi kết nối role runtime (`postgresql://app_runtime:...@127.0.0.1:5432/fluentduo`)   |
| `MIGRATOR_DATABASE_URL` | Chuỗi kết nối role migrator (`postgresql://app_migrator:...@127.0.0.1:5432/fluentduo`) |
| `CSRF_SECRET`           | Chuỗi ngẫu nhiên tối thiểu 32 ký tự vừa tạo ở trên                                     |
| `TRUST_PROXY_HOPS`      | Đặt `1` khi đứng sau Caddy/Nginx reverse proxy, `0` nếu gọi trực tiếp                  |

> **Lưu ý**: Ở `NODE_ENV=development`, các tích hợp ngoài mặc định chạy ngoại tuyến (`BILLING_WEBHOOK_PROVIDER=vietqr_sandbox`, `AI_EXECUTION_MODE=fixture`, `CLASSROOM_EXECUTION_MODE=fixture`, `R2_STORAGE_MODE=disabled`), không cần API key bên thứ ba để khởi chạy.

#### Bước 4 — Chạy SQL Migration, tạo tài khoản Admin và (tùy chọn) Seed dữ liệu mẫu

1. **Áp dụng toàn bộ 100 SQL migration**:

   ```bash
   npm run db:migrate
   ```

   Thành công sẽ in JSON dạng `{"applied":[...]}`.

2. **Tạo tài khoản quản trị viên đầu tiên**:
   Trong `.env`, đặt `ALLOW_ADMIN_BOOTSTRAP=true` cùng `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_NAME` và `BOOTSTRAP_ADMIN_PASSWORD` (tối thiểu 12 ký tự), sau đó chạy:

   ```bash
   npm run db:bootstrap-admin
   ```

3. **_(Tùy chọn)_ Nạp dữ liệu mẫu (`db:seed-demo`)**:
   Chỉ áp dụng cho database tên dạng `fluentduo_*_demo` vừa chạy migration xong và mới có duy nhất 1 tài khoản admin (với `NODE_ENV=development`, `ALLOW_DEMO_SEED=true`, `BOOTSTRAP_ADMIN_EMAIL` kết thúc bằng `@example.invalid`, `DEMO_PASSWORD` >= 20 ký tự):
   ```bash
   npm run db:seed-demo
   ```

#### Bước 5 — Build và khởi chạy ứng dụng

- **Chạy đầy đủ Web + API qua HTTPS cục bộ (`https://localhost:8443`)**:
  1. Build Backend API và Frontend Web:
     ```bash
     npm run build
     npm run build:web
     ```
  2. **Terminal 1** — Khởi chạy Backend API (`http://127.0.0.1:3000`):
     ```bash
     npm run dev
     ```
     _(Hoặc chạy bản đã biên dịch bằng `npm start`.)_
  3. Kiểm tra API đã sẵn sàng kết nối DB:
     ```bash
     curl http://127.0.0.1:3000/health/live
     curl http://127.0.0.1:3000/health/ready
     ```
     Cả hai endpoint phải trả HTTP `200` (`/health/ready` trả JSON chứa `"status":"ok"`).
  4. **Terminal 2** — Khởi chạy Caddy 2 reverse proxy phục vụ `apps/web/dist` và chuyển tiếp `/api/*`, `/health/*`:
     ```bash
     caddy run --config infra/caddy/Caddyfile.local
     ```
  5. Mở trình duyệt truy cập **`https://localhost:8443`** (chấp nhận chứng chỉ tự ký nội bộ của Caddy ở lần đầu mở).

- **Chạy riêng Frontend Vite dev server (hot-reload giao diện khi phát triển)**:

  ```bash
  npm run dev -w @fluentduo/web
  ```

- **Đóng gói Backend API bằng Docker**:
  ```bash
  docker build -f apps/api/Dockerfile -t fluentduo-api .
  ```

#### Bước 6 — Kiểm tra chất lượng mã nguồn & kiểm thử

| Lệnh                       | Mục đích                                                                       |
| -------------------------- | ------------------------------------------------------------------------------ |
| `npm run lint`             | Kiểm tra ESLint (`--max-warnings 0`) trên toàn bộ API, Web, DB, scripts, tests |
| `npm run format:check`     | Kiểm tra định dạng mã nguồn theo cấu hình Prettier                             |
| `npm run typecheck`        | Kiểm tra kiểu TypeScript cho toàn workspace và `@fluentduo/web`                |
| `npm run repo:check`       | Kiểm tra chính sách tệp theo dõi trong Git (không lọt file nhạy cảm)           |
| `npm run secrets:check`    | Quét bí mật trong lịch sử Git bằng Gitleaks                                    |
| `npm run contracts:check`  | Kiểm tra đồng bộ OpenAPI contracts giữa Backend và `@fluentduo/contracts`      |
| `npm test`                 | Chạy unit test Backend (`tests/unit/*.test.ts`)                                |
| `npm run test:web:unit`    | Chạy unit test Frontend (`apps/web/tests/*.unit.ts`)                           |
| `npm run test:integration` | Chạy integration test với PostgreSQL test (`TEST_DATABASE_URL`)                |
| `npm run test:web:e2e`     | Chạy kiểm thử E2E bằng Playwright                                              |

---

### Xử lý sự cố thường gặp

- **PowerShell báo lỗi không chạy được `npm.ps1`**: Hệ thống Windows đang chặn script `.ps1`; chạy bằng `npm.cmd` thay cho `npm`.
- **`npm run db:migrate` báo lỗi thiếu role `app_reader` hoặc `app_writer`**: Sử dụng `npm run db:provision-local` ở Bước 3A hoặc chạy đầy đủ khối SQL tạo 2 role `NOLOGIN` ở Bước 3B trước khi migrate.
- **`GET /health/ready` trả về HTTP `503`**: Kiểm tra PostgreSQL đã chạy đúng cổng, `DATABASE_URL` đúng mật khẩu/tên DB và đã chạy xong `npm run db:migrate`.
- **Đăng nhập trên trình duyệt không giữ phiên (401/CSRF) khi mở `http://`**: Cookie phiên (`session`, `prelogin_csrf`) được thiết lập thuộc tính `Secure`, vì vậy cần truy cập qua HTTPS (`https://localhost:8443` với Caddy 2 hoặc `npm run demo:preview`).
- **Xung đột cổng `3000`, `5432` hoặc `8443`**: Kiểm tra tiến trình đang chiếm cổng hoặc điều chỉnh `PORT` trong `.env`.
