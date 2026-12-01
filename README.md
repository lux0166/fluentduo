# FluentDuo

FluentDuo là nền tảng học tiếng Anh trực tuyến 1–1. Học viên theo dõi gói học, chọn giờ rảnh của giáo viên, đặt hoặc đổi lịch và xem kết quả. Giáo viên quản lý lịch rảnh, xuất lịch .ics và phản hồi sau buổi học. Bộ phận quản trị theo dõi học vụ, lịch và thanh toán theo quyền được cấp.

[Website đang chạy](https://www.fluentduo.tech/) · [Trang đăng nhập](https://www.fluentduo.tech/dang-nhap)

## Kiến trúc

| Thư mục | Vai trò |
| --- | --- |
| [apps/web](apps/web) | Giao diện React, TypeScript và Vite cho học viên, giáo viên và quản trị |
| [apps/api](apps/api) | NestJS REST API, xác thực phiên và phân quyền |
| [packages/contracts](packages/contracts) | Kiểu TypeScript và hợp đồng OpenAPI dùng chung |
| [database](database) | Migration PostgreSQL, tạo môi trường local và dữ liệu mẫu |
| [infra](infra) | Cấu hình Caddy, PostgreSQL local và công cụ sao lưu |
| [tests](tests) | Kiểm thử unit và tích hợp API |

## Chạy với dữ liệu mẫu trên máy local

Cài Node.js 24.22.1, npm 11, PostgreSQL 17.11 và Caddy 2. Có thể khởi chạy PostgreSQL bằng [Docker Compose local](infra/compose/local.yml) sau khi thiết lập các biến nó yêu cầu.

1. Chạy `npm ci` ở thư mục gốc.
2. Tạo `.env` từ [.env.example](.env.example). Điền `LOCAL_ADMIN_DATABASE_URL` cho PostgreSQL local với tài khoản được phép tạo cơ sở dữ liệu và vai trò. Có thể đặt `CADDY_BIN` nếu Caddy chưa có trong `PATH`.
3. Chạy `node --env-file=.env --import tsx scripts/run-local-demo.ts preview`. Lệnh tạo cơ sở dữ liệu mẫu mới, áp dụng migration, build web và API, rồi in URL HTTPS local và đường dẫn `access_file` chứa tài khoản mẫu. Dùng `ca_file` được in ra nếu cần cấu hình tin cậy CA local.
4. Truy cập URL và dùng tài khoản mẫu trong `access_file`. Dừng bằng Ctrl+C hoặc chạy `npm run demo:stop -- --run <run_id>`.

## Build và kiểm thử

| Lệnh | Mục đích |
| --- | --- |
| `npm run build` | Build backend |
| `npm run build:web` | Build frontend |
| `npm run typecheck` | Kiểm tra kiểu TypeScript |
| `npm test` | Chạy test unit backend |
| `npm run test:web:unit` | Chạy test unit frontend |
| `npm run test:integration` | Chạy test tích hợp với database `_test` đã áp dụng migration và cấu hình hai URL test trong `.env` |

Khi triển khai, phục vụ `apps/web/dist` qua HTTPS và định tuyến `/api/*` cùng `/health/*` về backend. Backend đọc biến môi trường riêng và dùng tài khoản PostgreSQL runtime. Chạy `npm run db:migrate` bằng tài khoản migrator trước khi khởi động bản phát hành. Kiểm tra `/health/ready` để xác nhận API sẵn sàng với schema hiện tại.

Ứng dụng đọc secret, mật khẩu cơ sở dữ liệu và token Google từ môi trường backend. Tài khoản chấm được cấp riêng.
