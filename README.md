# WSC — Nền Tảng Launcher Riêng Cho Server GTA V RP

Monorepo mã nguồn đầy đủ gồm:
1. **`apps/backend`** — Backend Rust (Axum + Tokio + SQLx MariaDB): tài khoản Email + Discord OAuth2, nộp & duyệt Whitelist, vé vào game một lần ký bằng **Ed25519**, ban Account/HWID, tin tức, server heartbeat, Tauri v2 Auto-Updater & Client SHA-256 Manifest API.
2. **`apps/web`** — Website đăng ký tài khoản, nộp Whitelist, tải Launcher & Trang Quản trị duyệt Whitelist / User / News / nhúng WSAdmin.
3. **`apps/launcher`** — Desktop Launcher **Tauri v2** (Rust + React + Tailwind) mang thương hiệu riêng (`src/branding.ts`), tự động phát hiện GTA V, đăng nhập Email/Discord (loopback OAuth2), tải & kiểm tra SHA-256 cache, tự cập nhật và đóng gói bản cài Windows `.exe` (NSIS) / `.msi`.
4. **`apps/wsadmin`** — Fork từ `txAdmin` rebrand thành **WSAdmin** + **`server-resources/wsc-auth-bridge`** gắn vào FXServer để xác thực Join Ticket & đẩy heartbeat.
5. **`crates/wasm-lua-runtime`** — Runtime **Rust/WASM (`wasmtime` + sandboxed Lua 5.4)** chạy resource viết bằng Lua có giới hạn CPU instruction/fuel chống treo server, hot-reload, CLI test runner và thư viện động C-ABI **`wsc_wasm_runtime.dll`** + header C.
6. **`citizenfx-fork/`** — Script shallow-clone & build CitizenFX C++ Fork (`scripts/setup-citizenfx.ps1`), mẫu C++ bridge `citizen-scripting-wasm/WasmLuaScriptRuntime.cpp` và hướng dẫn patch chi tiết.

---

## Khởi Chạy Nhanh (Local Dev)

### 1. Tạo Database trên MariaDB
Mở HeidiSQL hoặc MariaDB CLI và chạy:
```sql
CREATE DATABASE IF NOT EXISTS wsc_platform CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
```
Copy `.env.example` thành `.env` và điền mật khẩu MariaDB của bạn vào `DATABASE_URL`.

### 2. Chạy Backend Rust (`:8080`)
```powershell
cargo run -p wsc-backend
```
Backend sẽ tự động chạy migration tạo toàn bộ bảng, tạo sẵn tài khoản `superadmin` (`admin@wsc.local` / `Admin@123456`), server mẫu và bài viết chào mừng.

### 3. Chạy Website Whitelist & Admin Portal (`:5173`)
```powershell
cd apps/web
npm run dev
```

### 4. Chạy hoặc Đóng Gói Bản Cài Desktop Launcher (Tauri v2)
```powershell
cd apps/launcher
npm run tauri dev      # Chạy cửa sổ Launcher ở chế độ dev
npm run tauri build    # Đóng gói file cài đặt .exe (NSIS) và .msi
```

### 5. Chạy Thử Runtime Rust/WASM Chạy Resource Lua
```powershell
cargo run -p wasm-lua-runtime -- crates/wasm-lua-runtime/examples/sample_rp_resource
```

### 6. Chạy FXServer + txAdmin (`:40120`) với `wsc-auth-bridge`
```powershell
.\server\start-txadmin.ps1
```
Mở `http://localhost:40120`, chọn **Existing Server Data** trỏ tới `server/server-data`. Trong **txAdmin Live Console**, dùng trực tiếp các lệnh:
- `wave_status` — kiểm tra kết nối Rust Backend & số người chơi
- `wave_wl_list [pending|all]` — xem danh sách đơn Whitelist
- `wave_wl_approve <id> [ghi chú]` — duyệt Whitelist ngay trên txAdmin
- `wave_wl_reject <id> [lý do]` — từ chối Whitelist ngay trên txAdmin

### 7. Fork & Build CitizenFX C++
Xem hướng dẫn đầy đủ tại [citizenfx-fork/docs/FORK_AND_BUILD_GUIDE.md](citizenfx-fork/docs/FORK_AND_BUILD_GUIDE.md).
