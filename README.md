# FluentDuo · Học tiếng Anh trực tuyến một kèm một

[Website](https://www.fluentduo.tech/) · [Học thử](https://www.fluentduo.tech/hoc-thu) · [Khóa học](https://www.fluentduo.tech/khoa-hoc) · [Đăng nhập](https://www.fluentduo.tech/dang-nhap)

FluentDuo giúp học viên tìm giáo viên, đặt buổi học và luyện tập theo những gì còn thiếu trong bài đầu vào. Giáo viên có thể xem lại bài làm, đối chiếu nhận xét của AI với học liệu và quyết định nội dung cần luyện trong chặng tiếp theo.

**Đồ án chuyên ngành Công nghệ thông tin · HUTECH**

| Thành viên            | MSSV       |
| --------------------- | ---------- |
| Trần Đức Huy          | 2380600888 |
| Trần Nguyễn Quốc Vinh | 2380602569 |
| Đặng Thái Phong       | 2380611676 |

## Tài khoản giáo viên kiểm thử (`www.fluentduo.tech`)

Đăng nhập trực tiếp tại [https://www.fluentduo.tech/dang-nhap](https://www.fluentduo.tech/dang-nhap). Tất cả 12 tài khoản giáo viên dưới đây đã mở lịch rảnh `08:00–22:00` (giờ Việt Nam) và áp dụng ràng buộc chống trùng lịch ở tầng cơ sở dữ liệu (`guard_lesson_schedule`):

| Giáo viên             | Email đăng nhập                    | Mật khẩu           | Chuyên môn chính                             |
| --------------------- | ---------------------------------- | ------------------ | -------------------------------------------- |
| Thầy Nguyễn Minh Khôi | `teacher.test@fluentduo.tech`      | `TeacherTest@2026` | Tiếng Anh Giao Tiếp & Phát Âm 1–1            |
| Cô Lê Phương Linh     | `gv.linh.ielts@fluentduo.tech`     | `FluentDemo@2026`  | IELTS 8.5 chuyên Speaking & Writing 1–1      |
| Thầy Phạm Quang Huy   | `gv.huy.business@fluentduo.tech`   | `FluentDemo@2026`  | Tiếng Anh Công Sở & Thuyết Trình 1–1         |
| Cô Nguyễn Thu Thảo    | `gv.thao.pronun@fluentduo.tech`    | `FluentDemo@2026`  | Phát âm & Shadowing 1–1                      |
| Thầy Đặng Hoàng Nam   | `gv.nam.toeic@fluentduo.tech`      | `FluentDemo@2026`  | TOEIC 990 & Tiếng Anh Chuyên Ngành IT        |
| Cô Võ Khánh Vy        | `gv.vy.foundation@fluentduo.tech`  | `FluentDemo@2026`  | Nền tảng Giao tiếp A1–B1 cho người mới       |
| Thầy Bùi Tiến Dũng    | `gv.dung.interview@fluentduo.tech` | `FluentDemo@2026`  | Phỏng vấn Tiếng Anh & Giao tiếp Doanh nghiệp |
| Cô Hoàng Lan Anh      | `gv.anh.speaking@fluentduo.tech`   | `FluentDemo@2026`  | IELTS Speaking 7.0+ & Tư duy Diễn đạt        |
| Thầy Trần Anh Tuấn    | `gv.tuan.comm@fluentduo.tech`      | `FluentDemo@2026`  | Giao tiếp Hằng ngày & Du lịch Quốc tế        |
| Cô Đỗ Bảo Ngọc        | `gv.ngoc.writing@fluentduo.tech`   | `FluentDemo@2026`  | IELTS Writing & Email Công việc 1–1          |
| Thầy Lý Gia Khang     | `gv.khang.exec@fluentduo.tech`     | `FluentDemo@2026`  | Tiếng Anh Điều hành & Họp Quốc tế            |
| Lê Hoàng Nam          | `giaovien1@fluentduo.tech`         | `FluentDemo@2026`  | Tiếng Anh Giao Tiếp & IELTS Speaking 1–1     |

- **Tài khoản quản trị viên (`admin`)**: `huy27042003@gmail.com` _(mật khẩu cấp riêng cho hội đồng, không công khai trên GitHub)_.

## Mã nguồn và cơ sở dữ liệu

| Thành phần        | Đường dẫn                                                                                                                   | Nội dung                                                                                                |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Giao diện         | [apps/web/src](apps/web/src)                                                                                                | React, TypeScript, Vite, Tailwind CSS. Giao diện công khai và khu vực của ba vai trò.                   |
| API               | [apps/api/src/modules](apps/api/src/modules)                                                                                | NestJS, TypeScript và `pg`. Xử lý phân quyền, lịch học, học tập, đánh giá và thanh toán.                |
| Script SQL        | [database/migrations](database/migrations)                                                                                  | Các tệp SQL tạo và cập nhật cấu trúc PostgreSQL theo thứ tự.                                            |
| Dữ liệu mẫu       | [database/seeds](database/seeds)                                                                                            | Tài khoản, lớp học, bài tập và lộ trình dùng khi chạy trên máy cá nhân.                                 |
| Hợp đồng API      | [OpenAPI](packages/contracts/openapi/fluentduo.openapi.json) · [Kiểu TypeScript](packages/contracts/src/generated/api.d.ts) | Đối chiếu đường dẫn, tham số và cấu trúc phản hồi giữa giao diện và API.                                |
| Môi trường cục bộ | [Caddy](infra/caddy/Caddyfile.local) · [Docker Compose](infra/compose/local.yml)                                            | Caddy phục vụ web qua HTTPS và chuyển tiếp yêu cầu đến API. Docker Compose cung cấp PostgreSQL nếu cần. |
| Kiểm thử          | [API](tests) · [Web](apps/web/tests)                                                                                        | Kiểm thử đơn vị, tích hợp và thao tác trình duyệt với Playwright.                                       |

**Để dựng cơ sở dữ liệu từ đầu**, dùng [bản demo](#chạy-bản-demo-trên-máy-cá-nhân) bên dưới. Mã nguồn đã có script SQL và dữ liệu mẫu, không cần bản sao dữ liệu của người dùng thật.

## Các luồng nghiệp vụ chính

| Vai trò       | Thao tác                                                                            | Kết quả có thể kiểm tra                                                               |
| ------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Học viên      | Xác minh email, làm bài đầu vào, chọn giáo viên và giờ học, vào lớp, nộp bài.       | Lịch đã đặt, số lượt còn lại, phản hồi và tiến độ từng chặng.                         |
| Giáo viên     | Mở giờ rảnh, xem bài Viết, xác minh Đọc và Nói, điều chỉnh rồi phát hành chặng học. | Căn cứ chấm theo từng tiêu chí, mục tiêu của buổi học và bài luyện giao cho học viên. |
| Quản trị viên | Quản lý tài khoản, khóa học, ghi danh, thanh toán, hoàn tiền và phản ánh.           | Quan hệ giữa hồ sơ học, đơn thanh toán và các lần thay đổi số lượt.                   |

### Đặt lịch và vào lớp

Khi học viên chọn giờ, [phân hệ lịch học](apps/api/src/modules/scheduling) kiểm tra giờ trống và số lượt khả dụng. Một lần đặt thành công tạo buổi học và giữ một lượt. Nếu giờ đó vừa được đặt, học viên cần chọn giờ khác. Các mốc đặt, đổi và hủy phụ thuộc vào [chính sách đang áp dụng](https://www.fluentduo.tech/api/v1/public/policy).

Khi hai bên vào cùng buổi học, [phòng học](apps/web/src/classroom-room.tsx) kiểm tra quyền tham gia qua API. Ở chế độ [WebRTC một kèm một](apps/web/src/classroom-webrtc.ts), hai trình duyệt trao đổi thông tin kết nối rồi truyền âm thanh và hình ảnh. Khi thử cuộc gọi, dùng hai phiên đăng nhập riêng và cấp quyền micro, camera cho từng phiên.

### Chấm Viết có đối chiếu học liệu (RAG)

RAG giúp giáo viên trả lời hai câu hỏi khi xem một nhận xét của AI. Nhận xét dựa trên câu nào của học viên và hướng dẫn chấm nào được dùng?

1. [Tiến trình chấm nền](apps/api/src/modules/first-conversation/rag/live-worker.ts) chọn bài đã nộp đủ điều kiện, kiểm tra hồ sơ học và sự đồng ý sử dụng AI của học viên.
2. [Bộ truy xuất](apps/api/src/modules/first-conversation/rag/retrieve.ts) lọc học liệu theo phạm vi, phiên bản hướng dẫn chấm, dạng bài và tiêu chí. Trong số nguồn hợp lệ, hệ thống ưu tiên các đoạn có nhãn yêu cầu và từ khóa trùng với đề bài.
3. Hai lượt chấm A và B đánh giá từng bài theo bốn tiêu chí gồm đáp ứng yêu cầu, mạch lạc, từ vựng và ngữ pháp. Với một thư và một đoạn văn, giáo viên có tám mục để đối chiếu giữa hai lượt chấm.
4. [Bộ kiểm tra trích dẫn](apps/api/src/modules/first-conversation/rag/validate.ts) đối chiếu mã câu với bài nộp và mã học liệu với nguồn được phép dùng cho tiêu chí đó. Giáo viên có thể [xem lại căn cứ](apps/api/src/modules/first-conversation/rag/feedback.service.ts) khi hai kết quả khác nhau. Một trích dẫn đúng nguồn vẫn có thể đi kèm nhận xét sai.

**Cấu hình chạy thật.** [Cấu hình API](apps/api/src/shared/config/app-config.ts) mặc định đặt `ASSESSMENT_RAG_MODE=off`. Chế độ `live` cần `AI_ENABLED=true`, `AI_EXECUTION_MODE=live`, `ASSESSMENT_RAG_MODE=live`, dịch vụ mô hình và học liệu đã chuẩn bị cho đúng phạm vi. Có thể chọn riêng hai mô hình bằng `ASSESSMENT_RAG_MODEL_A` và `ASSESSMENT_RAG_MODEL_B`. Bản demo cục bộ không cần khóa AI để khởi động. Để thử logic truy xuất mà không gọi dịch vụ bên ngoài, dùng [kiểm thử ngoại tuyến](#kiểm-thử).

### Từ kết quả đầu vào đến bài luyện

Ví dụ, học viên đọc đúng ngày và giờ họp nhưng khi nói lại chỉ nhắc ngày. Giáo viên ghi nhận phần còn thiếu, xem lại [kết quả đầu vào](apps/api/src/modules/first-conversation) và duyệt [chặng học](apps/api/src/modules/pce) có mục tiêu xác nhận đầy đủ ngày, giờ. Học viên luyện bằng một tình huống khác như gọi điện báo giờ họp mới. Giáo viên có thể dựa vào lần làm tiếp theo để xem học viên đã tự nhắc đủ thông tin chưa.

## Chạy bản demo trên máy cá nhân

### 1. Chuẩn bị

- Git, **Node.js 24.22.1** hoặc bản mới hơn trong nhánh 24, **npm 11**. Dự án kiểm tra phiên bản khi cài đặt.
- **PostgreSQL 17.11** trên máy và tài khoản có quyền tạo database, role. [Script kiểm tra](scripts/local-demo/config.ts) yêu cầu đúng phiên bản và địa chỉ máy cục bộ.
- **Caddy 2** trong `PATH` hoặc đặt `CADDY_BIN` trỏ đến tệp thực thi. Cần để trống cổng `3002` và `8445`.

```sh
git clone https://github.com/lux0166/fluentduo.git
cd fluentduo
node -v
npm -v
caddy version
npm ci
```

Trên Windows, nếu PowerShell chặn `npm.ps1`, dùng `npm.cmd` thay cho `npm`.

### 2. Kết nối PostgreSQL

Nếu đã có PostgreSQL 17.11, chuyển sang bước 3. Nếu chưa có, có thể chạy riêng dịch vụ cơ sở dữ liệu bằng Docker Compose trên cổng `5432`. Chọn một trong hai cách sau và giữ nguyên cửa sổ terminal cho bước tiếp theo.

**PowerShell**

```powershell
$env:DB_ADMIN_USER = "postgres"
$env:DB_ADMIN_PASSWORD = node -p "require('node:crypto').randomBytes(24).toString('hex')"
docker compose -f infra/compose/local.yml up -d --wait db
$env:LOCAL_ADMIN_DATABASE_URL = "postgresql://postgres:$($env:DB_ADMIN_PASSWORD)@127.0.0.1:5432/postgres"
```

**Bash**

```bash
export DB_ADMIN_USER=postgres
export DB_ADMIN_PASSWORD="$(node -p "require('node:crypto').randomBytes(24).toString('hex')")"
docker compose -f infra/compose/local.yml up -d --wait db
export LOCAL_ADMIN_DATABASE_URL="postgresql://postgres:${DB_ADMIN_PASSWORD}@127.0.0.1:5432/postgres"
```

Các lệnh trên tạo mật khẩu cho lần khởi tạo đầu tiên. Lưu mật khẩu cục bộ để dùng lại với cùng volume. Nếu volume đã có dữ liệu, dùng mật khẩu đã đặt trước đó.

### 3. Khởi động

Nếu đã đặt `LOCAL_ADMIN_DATABASE_URL` ở bước 2, chạy ngay `npm run demo:preview`. Với PostgreSQL cài sẵn, đặt biến trong terminal trước khi chạy. Thay `USER`, `PASSWORD` và cổng bằng thông tin cục bộ, mã hóa các ký tự đặc biệt trong mật khẩu theo chuẩn URL.

```powershell
# PowerShell
$env:LOCAL_ADMIN_DATABASE_URL = "postgresql://USER:PASSWORD@127.0.0.1:5432/postgres"
npm run demo:preview
```

```bash
# Bash
export LOCAL_ADMIN_DATABASE_URL="postgresql://USER:PASSWORD@127.0.0.1:5432/postgres"
npm run demo:preview
```

[Trình khởi chạy](scripts/local-demo/runtime.ts) tạo database riêng, chạy migration, tạo tài khoản quản trị, nạp [dữ liệu mẫu](database/seeds/personalized-demo.ts), biên dịch API và web rồi khởi động HTTPS. Không cần tạo `.env` hay chạy seed thủ công cho cách này.

### 4. Đăng nhập và kiểm tra

Khi terminal in `preview_ready`, giữ cửa sổ đó mở và truy cập **https://localhost:8445**. Trường `ca_file` chỉ đến chứng chỉ CA của phiên này nếu trình duyệt chưa tin cậy HTTPS cục bộ. Có thể kiểm tra API qua `https://localhost:8445/health/ready`.

Mở tệp được ghi ở `access_file` trong kết quả khởi động. Tệp này nằm tại `.data/local-demo/<run_id>/access.txt` và chứa mật khẩu được tạo riêng cho phiên demo.

| Vai trò           | Email cục bộ            | Gợi ý kiểm tra                                                                        |
| ----------------- | ----------------------- | ------------------------------------------------------------------------------------- |
| Học viên          | `minh@example.invalid`  | Mở khóa học và tìm bài **Email đề xuất đổi lịch họp**.                                |
| Giáo viên         | `lan@example.invalid`   | Mở hồ sơ Lê Minh, đối chiếu mục tiêu và bài tập đã giao.                              |
| Giáo viên thứ hai | `nam@example.invalid`   | So sánh danh sách học viên phụ trách giữa hai giáo viên.                              |
| Quản trị viên     | `admin@example.invalid` | Dùng mật khẩu ban đầu, đổi mật khẩu khi được yêu cầu rồi kiểm tra thông tin ghi danh. |

Các tài khoản trên chỉ dùng tại máy cục bộ. Khi xem bản triển khai tại [www.fluentduo.tech](https://www.fluentduo.tech/dang-nhap), có thể dùng danh sách tài khoản giáo viên kiểm thử ở đầu trang hoặc tài khoản quản trị được nhóm cấp riêng. Không đưa mật khẩu quản trị, khóa dịch vụ, tệp `.env` hoặc `access.txt` lên GitHub.

### 5. Dừng và mở lại

Mở terminal thứ hai trong thư mục dự án. Thay `<run_id>` bằng giá trị bắt đầu bằng `preview-` được in lúc khởi động.

```sh
npm run demo:stop -- --run "<run_id>"
npm run demo:preview -- --run "<run_id>"
```

Lệnh thứ hai dùng lại dữ liệu đã tạo nếu mã nguồn và bản build vẫn khớp. Sau khi đổi phiên bản mã nguồn, chạy `npm run demo:preview` không kèm `--run` để tạo phiên mới.

## Cách khởi tạo cơ sở dữ liệu

[Trình cấp phát](database/provision-local.ts) tách tài khoản chạy migration (`MIGRATOR_DATABASE_URL`) khỏi tài khoản API (`DATABASE_URL`). [Trình migration](database/migration-runner.ts) chạy các tệp SQL theo thứ tự tên và lưu tên tệp, checksum, thời điểm áp dụng vào `schema_migrations`. Muốn thay đổi lược đồ đã áp dụng, thêm migration mới.

- [Tài khoản và phân quyền](database/migrations/0001_identity_operations.sql) · [Đào tạo](database/migrations/0002_academics.sql) · [Đặt lịch](database/migrations/0003_scheduling_notifications.sql) · [Thanh toán](database/migrations/0004_billing.sql)
- [Minh chứng đầu vào](database/migrations/0094_placement_evidence.sql) · [Xác minh kết quả học](database/migrations/0098_verified_learning.sql) · [Nguồn học liệu và lượt chấm RAG](database/migrations/0100_assessment_rag.sql)

Sau khi demo khởi động, có thể mở đúng database được ghi trong tệp `.env.local-demo-<run_id>.local` bằng tài khoản migration và kiểm tra lịch sử bằng truy vấn chỉ đọc sau.

```sql
SELECT name, applied_at
FROM schema_migrations
ORDER BY name DESC
LIMIT 5;
```

Nếu cần chạy migration riêng cho môi trường phát triển, đặt `MIGRATOR_DATABASE_URL` trong `.env` theo [cấu hình mẫu](.env.example), rồi chạy `npm run db:migrate` từ thư mục gốc. Database phải được [cấp phát các role cần thiết](database/provision-local.ts) trước đó. Không chạy riêng tệp SQL cuối trên database trống vì các bảng phụ thuộc vào migration trước.

## Kiểm thử

Chạy từ thư mục gốc sau `npm ci`.

```sh
npm run typecheck
npm test
npm run test:web:unit
```

Để kiểm tra riêng RAG với [dữ liệu giả lập](tests/fixtures/assessment-rag/fixtures.ts), chạy hai lệnh sau. Lệnh thứ hai lưu báo cáo trong `.data/assessment-rag/reports/`. Kết quả ngoại tuyến dùng để kiểm tra quy tắc truy xuất và trích dẫn, không đo độ chính xác chấm bài của mô hình đang vận hành.

```sh
node --import tsx --test tests/unit/assessment-rag-*.test.ts
node --import tsx scripts/assessment-rag/run-benchmark.ts --mode offline --max-cases 4
```

Để chạy `npm run test:integration`, chuẩn bị PostgreSQL kiểm thử riêng và cấu hình `TEST_ADMIN_DATABASE_URL` theo [quy trình CI](.github/workflows/backend.yml). Không trỏ bộ kiểm thử vào cơ sở dữ liệu đang phục vụ người học.
