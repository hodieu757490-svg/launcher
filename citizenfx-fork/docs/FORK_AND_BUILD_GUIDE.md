# Hướng Dẫn Fork & Tự Build CitizenFX C++ (WSC Custom Client & FXServer)

Tài liệu này hướng dẫn tích hợp **Launcher Riêng + Backend Rust (Ed25519 Ticket) + Runtime Rust/WASM Lua** vào bản fork mã nguồn mở `citizenfx/fivem`.

## 1. Yêu cầu hệ thống & Dung lượng ổ đĩa
- **Visual Studio 2022 Build Tools** (đã cài đặt: C++ Desktop Workload + Windows SDK).
- **Rust Toolchain** (`rustc` + `cargo`, đã cài đặt) để build `wsc_wasm_runtime.dll`.
- **Dung lượng trống khuyến nghị:** 45–60 GB (hiện ổ C còn ~48 GB, nên ưu tiên build `Release` và xóa thư mục `.obj` trung gian nếu cần).
- **RAM 16 GB:** Khi compile C++ bằng MSBuild/Ninja, giới hạn `-m:4` để tránh hết RAM ở bước link `citizen-resources-core` / `gta-core-five`.

## 2. Khởi tạo mã nguồn CitizenFX Fork
Chạy script đã tạo sẵn:
```powershell
cd C:\Users\Phuc Hung\.gemini\antigravity\scratch\gta-rp-platform
.\citizenfx-fork\scripts\setup-citizenfx.ps1 -InitSubmodules
```

## 3. Ba Patch Cốt Lõi Cho Bản Fork WSC

### Patch A — Tích hợp Vé Vào Game (`+wsc_ticket`) & Tách Auth Khỏi Cfx.re
1. **Client (`code/client/launcher` & `code/components/net`):**
   - Đọc tham số `+set wsc_ticket <token>` mà **WSC Desktop Launcher (Tauri)** truyền vào lúc khởi chạy.
   - Đính kèm `wsc_ticket` vào gói tin kết nối ban đầu (`clientInit` / connection token header) gửi tới Server.
   - Thay `CitizenGame.dll` splash screen & app branding thành tên/logo server của bạn.
2. **Server (`code/components/citizen-server-impl`):**
   - Gắn resource `server-resources/wsc-auth-bridge` (hoặc gọi thẳng `POST /api/v1/tickets/verify` trong `ClientDeferral` C++).
   - Từ chối mọi kết nối không có vé hợp lệ ký bởi khóa Ed25519 của `apps/backend`.

### Patch B — Nhúng Runtime Rust/WASM Chạy Lua (`citizen-scripting-wasm`)
1. Build thư viện động Rust:
   ```powershell
   cargo build -p wasm-lua-runtime --release
   ```
   File sinh ra:
   - `target/release/wsc_wasm_runtime.dll`
   - `target/release/wsc_wasm_runtime.dll.lib`
   - Header C: `crates/wasm-lua-runtime/include/wsc_wasm_runtime.h`
2. Tạo component mới `code/components/citizen-scripting-wasm/` dựa trên mẫu tại:
   `citizenfx-fork/components/citizen-scripting-wasm/WasmLuaScriptRuntime.cpp`
3. Đăng ký `WasmLuaScriptRuntime` vào `fx::ScriptEngine` của `citizen-server-impl` để các resource khai báo `lua54 'yes'` / `wasm_module` chạy qua sandbox Rust/WASM.

### Patch C — Đóng Gói Bản Cập Nhật Client Lên Backend Rust
Sau khi build `WSCClient.exe` và các file `.dll`:
1. Upload các file lên CDN (Cloudflare R2 / S3 / Nginx static).
2. Đăng manifest SHA-256 lên Backend qua `POST /api/v1/updater/admin/releases` (`component: "client"`).
3. **WSC Desktop Launcher** sẽ tự động so sánh hash SHA-256 từng file và tải phần thay đổi cho người chơi!
