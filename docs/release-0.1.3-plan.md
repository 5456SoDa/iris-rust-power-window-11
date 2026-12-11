# แผนแพทช์ Lumora 0.1.3

เอกสารนี้คือผลตรวจทั้งหมดก่อนออก 0.1.3 (โค้ด, UI, ตัวติดตั้ง, GitHub)
และสิ่งที่ทำแล้วในแพทช์นี้

วันที่ตรวจ: 2026-12-11 · ฐานจาก 0.1.2 (`4b9ae8b`)

## 1. ผลตรวจตามหัวข้อที่ขอ

### 1.1 บรรทัดเวอร์ชันท้ายหน้า Settings

ตรวจด้วยการเปิดโปรแกรมจริงและอ่านหน้าจอ:

| ภาษา | ข้อความที่เห็น |
| --- | --- |
| อังกฤษ | `Lumora version v0.1.2` |
| ไทย | `เวอร์ชัน Lumora v0.1.2` |

ผล: ขึ้นครบทั้งสองภาษา ไม่ต้องแก้โค้ดส่วนนี้ หลัง bump เป็น 0.1.3
บรรทัดเดียวกันจะอ่านค่าจาก `getVersion()` จึงขึ้น `v0.1.3` เอง

### 1.2 บั๊กและข้อบกพร่องที่พบและแก้ใน 0.1.3

| # | ระดับ | เรื่อง | สาเหตุ | การแก้ |
| --- | --- | --- | --- | --- |
| 1 | กลาง | ภาษาไทยยังเห็นชื่อจอเป็นอังกฤษ (`All displays`, `Display 1`) | `targetLabel()` ฝังข้อความอังกฤษไว้ | เพิ่มคีย์ `target.all`, `target.primary`, `target.display` และส่งภาษาเข้าไปทุกจุดเรียก |
| 2 | กลาง | Windows เห็นหมวด GNOME Shell และกดติดตั้งได้จริง | ไม่มีการกันแพลตฟอร์มทั้งฝั่ง UI และฝั่ง Rust | UI แสดงเฉพาะเมื่อเซสชันเป็น GNOME, `install_sync` คืน error บนแพลตฟอร์มอื่น, `extension_dir` คืน `None` |
| 3 | สูง | ตัวดาวน์โหลด URL ตาม redirect เองก่อนตรวจที่อยู่ปลายทาง | ใช้ `Policy::limited(5)` ของ reqwest | ปิด redirect ของไคลเอนต์ แล้วไล่ทีละ hop เอง พร้อมตรวจ DNS ของทุก hop |
| 4 | สูง | ชื่อโดเมนที่ชี้ไป localhost/วงใน ผ่านการตรวจ | ตรวจเฉพาะ IP ที่พิมพ์ตรง ๆ | เพิ่ม `ensure_public_host()` ตรวจผล DNS ทุกที่อยู่ก่อนยิง request |
| 5 | ต่ำ | ที่เก็บไฟล์ดาวน์โหลดไม่ตรงกับที่ UI บอก | สองเส้นทาง (`Wallpaper/Imports`, `Pictures/Iris`) | ใช้ `Pictures/Lumora/Imports` ที่เดียว และแก้ข้อความ UI |
| 6 | ต่ำ | โฟลเดอร์คลังเริ่มต้นไม่รู้จักชื่อใหม่ | ตรวจแค่ `Pictures/Iris` | เพิ่ม `Pictures/Lumora` ก่อน แล้วคง `Iris` เป็นตัวสำรอง |
| 7 | ต่ำ | คำขอดาวน์โหลดแนะนำตัวว่า `Iris/0.1` | ค่าคงที่เก่า | ใช้ `Lumora/<version>` จาก `CARGO_PKG_VERSION` |

### 1.3 สิ่งที่ตรวจแล้วไม่พบปัญหา

- IPC: timeout, reconnect ครั้งเดียว, ตรวจ id ของคำตอบ, ตรวจ path ของ scene
  (`safe_relative`), ปฏิเสธ symlink, จำกัดขนาดรูปและ thumbnail
- Security: CSP แคบ, capability มีแค่ `core:default`, `opener:default`,
  `dialog:default`, daemon แยก process และไม่รับคำสั่งจากภายนอก
- Performance: timer 16 ms เฉพาะเมื่อมี slot เล่น, `skip_for_cap` กันการวาดเกิน
  เพดาน FPS, `needs_frame` ไม่ตื่นเมื่อ paused, telemetry สุ่มทุก 1 วินาที
- ตัวติดตั้ง: NSIS currentUser, backup/restore `active-wallpaper.json`,
  downgrade guard, ปุ่มถอน Iris เก่า

### 1.4 สิ่งที่ยังไม่ได้ทำ (เสนอเป็น 0.2.0)

| เรื่อง | เหตุผลที่เลื่อน |
| --- | --- |
| Code signing (Windows/Linux) | ต้องมีใบรับรองและค่าใช้จ่าย ไม่ใช่แพทช์ |
| Auto-updater (`tauri-plugin-updater`) | ต้องมี signing key และช่องทางแจกจ่าย ควรมาพร้อม 0.2.0 |
| เมนู tray เป็นภาษาอังกฤษอย่างเดียว | ต้องอ่านค่าภาษาจากฝั่ง Rust หรือเก็บค่าลงไฟล์ state |
| ชื่อจอแบบอ่านง่าย (`\\.\DISPLAY1` -> ชื่อรุ่นจอ) | ต้องเพิ่มการอ่าน EDID ฝั่ง Windows |
| ชื่อ preset สี accent เป็นอังกฤษ (`Iris`, `Violet`, ...) | เป็นชื่อเฉพาะ ไม่แปล |

## 2. ไฟล์ที่แก้ใน 0.1.3

| ไฟล์ | สิ่งที่แก้ |
| --- | --- |
| `src/types.ts` | `targetLabel(target, lang)` |
| `src/i18n.ts` | คีย์ใหม่ 4 ตัว, ที่เก็บไฟล์นำเข้า, ข้อความเงื่อนไขดาวน์โหลด |
| `src/App.tsx`, `src/components/{TopBar,NowPlayingBar,InspectorPanel,SettingsPanel}.tsx` | ส่งภาษาเข้า `targetLabel`, ซ่อนหมวด GNOME |
| `src-tauri/src/gnome.rs` | กันแพลตฟอร์ม |
| `src-tauri/src/import_url.rs` | ไล่ redirect เอง, ตรวจ DNS, โฟลเดอร์ปลายทาง, user agent |
| `src-tauri/src/commands.rs` | `Pictures/Lumora` ในโฟลเดอร์คลังเริ่มต้น |
| ไฟล์เวอร์ชัน 9 ไฟล์ | bump เป็น 0.1.3 |
| `CHANGELOG.md` | หัวข้อ 0.1.3 และวิธีอัปเกรด |
| `.github/workflows/binaries.yml` | เพิ่ม `SHA256SUMS.txt` ใน release |

## 3. ลำดับงานที่ทำแล้ว

1. แก้บั๊กทั้ง 7 ข้อ
2. bump version ครบทุกไฟล์
3. `bun run build`, `cargo test --lib`, `cargo test -p lumora --lib`
4. build ตัวติดตั้ง `Lumora_0.1.3_x64-setup.exe`
5. ติดตั้งทับ 0.1.2 และตรวจ state, autostart, เวอร์ชัน
6. commit, tag `v0.1.3`, push, ตรวจ Actions และ release

## 4. งานฝั่ง GitHub ที่ยังเปิดอยู่

- เพิ่ม `SHA256SUMS.txt` ใน release (ทำในแพทช์นี้)
- เปิด branch protection สำหรับ `main` (ต้องทำในหน้า Settings ของ repo)
- เปิด Dependabot alerts และ secret scanning (หน้า Settings)
- Code signing และ auto-updater (0.2.0)
