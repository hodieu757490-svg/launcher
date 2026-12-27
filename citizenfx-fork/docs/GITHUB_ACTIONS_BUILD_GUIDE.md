# Hướng Dẫn Tự Động Build `WaveClient.exe` & `WaveFXServer.exe` Bằng GitHub Actions (Không Tốn Ổ C)

Workflow `.github/workflows/build-wave-client.yml` giúp máy chủ Windows của **GitHub Actions** tự động:
1. Compile thư viện **Rust/WASM Lua Runtime** (`wsc_wasm_runtime.dll`).
2. Clone fork `fivem-wl/wl-fivem` (đã chứa component `ros-patches-five`) và áp patch **WAVE ROLEPLAY** (đổi icon/logo sang chữ **W** xanh dương, đổi tên thành `WaveClient.exe`, nhúng `citizen-scripting-wasm`, cấu hình vào thẳng game không hiện giao diện FiveM).
3. Đóng gói sẵn **`WaveClient-win64.zip`**, **`WaveFXServer-win64.zip`** và **`client-manifest.json`** (SHA-256 từng file để Wave Launcher tự cập nhật cho người chơi).

---

## Bước 1 — Tạo Repository Private trên GitHub & Đẩy Code Lên

1. Vào https://github.com/new → tạo 1 repo mới tên **`wave-roleplay-platform`** (chọn **Private**).
2. Mở PowerShell tại thư mục dự án và chạy 3 lệnh:
   ```powershell
   cd "C:\Users\Phuc Hung\.gemini\antigravity\scratch\gta-rp-platform"
   git remote add origin https://github.com/<TEN_GITHUB_CUA_BAN>/wave-roleplay-platform.git
   git push -u origin main
   ```
   *(Các file nhạy cảm như `.env`, `updater.key`, `target/`, `server/fxserver/` đã được `.gitignore` chặn tự động — an toàn 100%).*

---

## Bước 2 — Bấm Chạy Build Trên GitHub Actions

1. Mở repo trên GitHub → bấm tab **Actions**.
2. Chọn workflow **"Build WAVE ROLEPLAY Custom Client & FXServer (CitizenFX C++ Fork)"** ở cột trái.
3. Bấm nút **Run workflow** → chọn:
   - `build_target`: **`both`** (hoặc `client-only` nếu chỉ cần `WaveClient.exe`)
   - `client_version`: `0.1.0`
   - `backend_url`: `http://127.0.0.1:8080` (hoặc domain VPS backend của bạn)
4. Bấm **Run workflow** và chờ GitHub build xong → vào mục **Artifacts** tải về gói **`wave-roleplay-citizenfx-v0.1.0.zip`**.

---

## Bước 3 — Cài `WaveClient.exe` Để Bấm "VÀO GAME NGAY" Vào Thẳng GTA V (Không Hiện FiveM)

- **Cách nhanh (chạy trên máy bạn):**
  Giải nén `WaveClient-win64.zip` vào thư mục **`C:\WaveClient\`** (sao cho có file `C:\WaveClient\WaveClient.exe`).
  → Mở **Wave Launcher** → bấm **VÀO GAME NGAY** → Launcher sẽ tự phát hiện `C:\WaveClient\WaveClient.exe` và **phóng thẳng vào GTA V không mở FiveM nữa!**
- **Cách phân phối tự động cho toàn bộ người chơi (Production):**
  Upload các file trong `WaveClient-win64.zip` lên CDN (Cloudflare R2 / Nginx) rồi đẩy nội dung `client-manifest.json` vào API `POST /api/v1/updater/admin/releases`. Khi người chơi bấm **Đồng bộ Cache** trên **Wave Launcher**, Launcher sẽ tự tải `WaveClient.exe` về `%LOCALAPPDATA%\gg.waveroleplay.launcher\client-cache\WaveClient.exe` và tự chạy mỗi khi bấm **VÀO GAME NGAY**!
