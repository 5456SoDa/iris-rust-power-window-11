# แผนแพทช์ Lumora 0.1.2

เอกสารนี้คือผลตรวจ repo ก่อนออก 0.1.2 และลำดับงานที่ต้องทำ
ตรวจเมื่อ 11 ธ.ค. 2026 บน commit `8fd5503` (tag `v0.1.1`)

สถานะ: ลงมือทำครบแล้วเมื่อ 11 ธ.ค. 2026 เหลือเพียงทดสอบบนเครื่องจริง
และคำสั่ง push/tag

สิ่งที่ทำเสร็จในรอบนี้

- commit งานค้าง 3 ไฟล์ (ตัวติดตั้งตรวจ Iris เก่า, `.gitignore`, รายการทดสอบ)
- bump version เป็น 0.1.2 ครบ 11 จุด รวม `shim.js` และเทสต์ที่ยืนยันค่านั้น
- แก้ชื่อไฟล์ดาวน์โหลดใน README ตามชื่อจริงของ release 0.1.1
  (`Lumora_0.1.1_x64-setup.exe`, `Lumora_0.1.1_amd64.deb`)
- แก้เอกสารเรื่องวิดีโอ/GIF บน Windows ทั้ง 7 ไฟล์ให้ตรงกับ Media Foundation + wgpu
- แก้ลิงก์ repo เก่าใน `llms.txt`, issue template, `SECURITY.md`, `CONTRIBUTING.md`,
  `CODE_OF_CONDUCT.md`, `PULL_REQUEST_TEMPLATE.md`, metadata ของ GNOME extension
- เพิ่ม `CHANGELOG.md` และให้ workflow ใช้เป็นข้อความ release
- เพิ่มเลขเวอร์ชันใน Settings พร้อมคำแปล en/th
- CI: เช็ค tag กับ `Cargo.toml` + `package.json` + `tauri.conf.json` และ build frontend
  ก่อนเทสต์
- ข้าม `cargo fmt --check` เพราะโค้ดเดิมยังไม่ผ่าน fmt หลายไฟล์
  การจัดฟอร์แมตทั้ง repo ไม่ควรอยู่ในแพทช์นี้

---

## 1. สรุปสิ่งที่ต้องทำ (เรียงตามความสำคัญ)

### P0 - ต้องทำก่อนออก 0.1.2

| # | เรื่อง | ไฟล์ | ทำอะไร |
| --- | --- | --- | --- |
| 1 | ชื่อไฟล์ดาวน์โหลดใน README ผิด | `README.md` บรรทัด 24, 25, 39 | เขียน `iris_0.1.1_x64-setup.exe` แต่ไฟล์จริงคือ `Lumora_0.1.1_x64-setup.exe` แก้เป็นชื่อจริง และตรวจชื่อ `.deb` จาก artifact ของ Actions ก่อนเขียน |
| 2 | เอกสารบอกวิดีโอ/GIF บน Windows เล่นผ่าน WebView2 | `README.md`, `llms.txt`, `docs/architecture.md`, `docs/building.md`, `docs/formats.md`, `docs/platforms.md`, `docs/operations.md` | โค้ดจริงย้ายไป wgpu + Media Foundation (NV12) + `image` GIF แล้ว เอกสารจึงขัดกับพฤติกรรมจริง ต้องแก้ทั้งชุด |
| 3 | `llms.txt` ชี้ repo ผิด | `llms.txt` | ลิงก์ทั้งหมดเป็น `ayoubzulfiqar/iris` ต้องเป็น `5456SoDa/iris-rust-power-window-11` |
| 4 | งานแก้ตัวติดตั้งยังไม่ commit | 3 ไฟล์ค้าง | commit ก่อน bump version ไม่งั้น tag จะไม่มีโค้ดตัวติดตั้งใหม่ |
| 5 | ยังไม่เคยทดสอบอัปเกรด Lumora 0.1.1 -> 0.1.2 | - | เส้นทางนี้คือเส้นทางของผู้ใช้จริง ต้องทดสอบก่อนปล่อย (ดูข้อ 5) |

### P1 - ควรทำในแพทช์นี้

| # | เรื่อง | หมายเหตุ |
| --- | --- | --- |
| 6 | ไม่มี `CHANGELOG.md` | เพิ่มไฟล์ เริ่มที่ 0.1.2 และใช้เป็นข้อความ release notes |
| 7 | CI เช็ค version แค่ `Cargo.toml` | `binaries.yml` เทียบ tag กับ workspace version เท่านั้น ถ้า `package.json` หรือ `tauri.conf.json` ไม่ตรง จะหลุดไปถึง release แก้ให้เช็คทั้งสามที่ |
| 8 | CI ไม่มี typecheck ฝั่งหน้าเว็บ และไม่มี `cargo fmt --check` | เพิ่มใน job `test` ถูกและเร็ว |
| 9 | Windows job ไม่รันเทสต์เลย | `cargo test --lib` รันบน Ubuntu อย่างเดียว เพิ่ม `cargo test -p lumora --lib` บน Windows ถ้าเวลาไหว |
| 10 | `crates/iris-web/src/shim.js` มี `version: "0.1.1"` และเทสต์ยืนยันค่านี้ | `crates/iris-web/src/lib.rs:256` `assert!(SHIM.contains("0.1.1"))` ต้องแก้ทั้งคู่พร้อมกัน ไม่งั้นเทสต์พัง |
| 11 | ไม่มีที่แสดงเลขเวอร์ชันในโปรแกรม | ผู้ใช้แจ้งบั๊กไม่รู้รุ่น เสนอเพิ่มบรรทัดเล็ก ๆ ใน Settings พร้อมคำแปลไทย |
| 12 | `docs/operations.md` ยังเรียกโปรแกรมว่า Iris | บรรทัด 3 "a machine that runs Iris" และ "Version 0.1.1" |
| 13 | `bug_report.yml` ยังชี้ repo เก่าและ placeholder 0.1.1 | ลิงก์ advisory เป็น `ayoubzulfiqar/iris` และ placeholder `0.1.1` |
| 14 | README ตาราง crate ยังบอก `iris-video` เป็น Linux อย่างเดียว | ตอนนี้มี backend Windows แล้ว |

### P2 - ทำภายหลังได้ ไม่บล็อก 0.1.2

| # | เรื่อง | เหตุผลที่เลื่อนได้ |
| --- | --- | --- |
| 15 | ไม่มี code signing | SmartScreen ยังเตือน ต้องซื้อใบรับรอง เกินขอบเขตแพทช์ |
| 16 | ไม่มี auto-updater (`tauri-plugin-updater`) | ผู้ใช้ 0.1.2 ยังต้องโหลดเอง ถ้าจะมี ควรเป็น 0.2.0 |
| 17 | Release notes สร้างอัตโนมัติจาก commit | ภาษาและลำดับอาจอ่านยาก เขียนเองในหน้า release ดีกว่า |
| 18 | ไม่มีไฟล์ checksum | ใส่ `SHA256SUMS.txt` ใน release ช่วยผู้ใช้ตรวจไฟล์ |
| 19 | ไม่มี `.github/CODEOWNERS` และ labels | เป็น repo คนเดียว ไม่จำเป็น |
| 20 | `TODO: choowHowToInstall` ใน `installer-template.nsi` | เป็นของ upstream Tauri คงไว้ |

### สิ่งที่ต้องเอาออก

- สคริปต์ทดสอบเฉพาะเครื่องที่ยังตกค้างบนดิสก์:
  `scripts/finish-test2.ps1`, `scripts/install-lumora-update.ps1`,
  `scripts/test-iris-to-lumora*.ps1`, `scripts/test-real-iris-to-lumora*.ps1`
  ทุกไฟล์อยู่ใน `.gitignore` แล้ว แต่ควรลบออกจากดิสก์ให้หมดหลังทดสอบ
- ระวัง: `scripts/check-iris-state.ps1` และ `scripts/iris-memory-watch.ps1`
  เป็นไฟล์ที่ track ไว้ ใช้ต่อได้ ห้ามลบ

---

## 2. ไฟล์ที่ต้องแก้เลขเวอร์ชันเป็น 0.1.2

แก้พร้อมกันทั้งหมด แล้วรัน `cargo check` หนึ่งครั้งเพื่ออัปเดต `Cargo.lock`

1. `Cargo.toml` -> `[workspace.package] version`
2. `src-tauri/Cargo.toml` -> `[package] version`
3. `package.json` -> `version`
4. `src-tauri/tauri.conf.json` -> `version`
5. `crates/iris-web/src/shim.js` -> `version`
6. `crates/iris-web/src/lib.rs` -> ข้อความใน `assert!`
7. `README.md` -> บรรทัด version, ชื่อไฟล์ดาวน์โหลดทุกลิงก์
8. `llms.txt` -> "Version 0.1.2"
9. `docs/operations.md` -> "Version 0.1.2"
10. `.github/ISSUE_TEMPLATE/bug_report.yml` -> placeholder
11. `Cargo.lock` -> เกิดจากการรัน cargo เอง ไม่ต้องแก้มือ

---

## 3. ลำดับงานที่แนะนำ

ทำทีละขั้น ห้ามข้าม เพราะแต่ละขั้นใช้ผลของขั้นก่อน

**ขั้น 1 - เก็บงานค้าง**
commit 3 ไฟล์ที่ค้างเป็น 1-2 commit แล้วรัน `scripts/check-iris-state.ps1` ให้ยังได้ 12 PASS, 0 FAIL

**ขั้น 2 - bump version**
แก้ทั้ง 11 จุดในข้อ 2 แล้วรัน:
```bash
bun run build
cargo test --offline --lib
cargo test --offline -p lumora --lib
cargo check --workspace --offline
```
ต้องผ่านทั้งหมดก่อนไปต่อ

**ขั้น 3 - แก้เอกสาร P0/P1**
แก้ชื่อไฟล์ใน README, แก้เรื่อง WebView2 ทุกไฟล์, แก้ลิงก์ `llms.txt`,
เพิ่ม `CHANGELOG.md`, แก้ `docs/operations.md`, `bug_report.yml`
จากนั้นอ่าน diff ทั้งหมดอีกรอบด้วยตา

**ขั้น 4 - เพิ่มตัวตรวจใน CI**
- `test` job: เพิ่ม `bun install --frozen-lockfile` + `bun run build` + `cargo fmt --all -- --check`
- version guard: เทียบ tag กับ `Cargo.toml`, `package.json`, `tauri.conf.json` ทั้งสาม
- Windows job: เพิ่ม `cargo test -p lumora --lib`

**ขั้น 5 - เพิ่มเลขเวอร์ชันในโปรแกรม (ถ้าทำ)**
อ่านเวอร์ชันจาก `getVersion()` ของ Tauri แสดงใน Settings พร้อมคีย์ i18n en/th

**ขั้น 6 - build และทดสอบตัวติดตั้ง**
`bun run tauri build --bundles nsis` (ใช้เวลา ~6-7 นาที ห้ามรันซ้อน)

**ขั้น 7 - commit + tag + push**
commit "chore: release 0.1.2" แล้ว `git tag v0.1.2` แล้ว push ทั้ง commit และ tag

**ขั้น 8 - ตรวจ GitHub Actions และ release**
ดู run จนจบครบ 4 งาน ตรวจไฟล์แนบและข้อความ release

---

## 4. แผนทดสอบอัตโนมัติ (ทำทุกครั้งก่อน tag)

| คำสั่ง | ตรวจอะไร | ต้องได้ |
| --- | --- | --- |
| `bun run build` | TypeScript + Vite build | exit 0 |
| `cargo fmt --all -- --check` | รูปแบบโค้ด Rust | exit 0 |
| `cargo test --offline --lib` | engine crates ทั้งหมด รวม `iris-web` ที่ยืนยันเลข version | ผ่านทุกตัว |
| `cargo test --offline -p lumora --lib` | คำสั่ง Tauri และ IPC client | ผ่านทุกตัว |
| `cargo check --workspace --offline` | ทั้ง workspace คอมไพล์ได้ | exit 0 |
| `bun run tauri build --bundles nsis` | ตัวติดตั้ง Windows | ได้ `Lumora_0.1.2_x64-setup.exe` |
| `powershell -File scripts\check-iris-state.ps1` | สถานะเครื่องหลังติดตั้ง | ไม่มี FAIL |

ตรวจ i18n เพิ่มแบบเร็ว: เปิด `src/i18n.ts` แล้วยืนยันว่า `th` ยังมีคีย์ครบ
TypeScript บังคับเรื่องนี้อยู่แล้ว (`Record<TranslationKey, string>`) ถ้า build ผ่านก็แปลว่าครบ

---

## 5. แผนทดสอบบนเครื่องจริง (สำคัญที่สุดของแพทช์นี้)

### 5.1 เส้นทางอัปเกรด Lumora 0.1.1 -> 0.1.2 (ยังไม่เคยทดสอบ)

1. ติดตั้ง `Lumora_0.1.1_x64-setup.exe` แบบ `/S` ให้เป็นสถานะผู้ใช้จริง
2. ตั้ง wallpaper 1 ไฟล์ จด md5 ของ `%LOCALAPPDATA%\iris\state\active-wallpaper.json`
3. เปิด `Lumora_0.1.2_x64-setup.exe` เป็นหน้าต่าง ต้องเห็นหน้า Already Installed
4. เลือกอัปเกรด (ไม่ถอนก่อน) แล้วติดตั้งจนจบ
5. ตรวจ: ไฟล์ state md5 เท่าเดิม, wallpaper ขึ้นเองหลังติดตั้ง, autostart
   `LumoraDaemon` ยังชี้ `%LOCALAPPDATA%\Lumora\iris-daemon.exe`, ไม่มี `IrisDaemon`
6. ตรวจ Settings ยังจำค่าเดิม (ภาษา, FPS cap, โฟลเดอร์คลัง)

### 5.2 เส้นทางเดิมที่ต้องรันซ้ำเพื่อกันถอยหลัง

1. ติดตั้งใหม่บนเครื่องสะอาด (ถอน Lumora ก่อน แล้วติดตั้ง 0.1.2)
2. เส้นทาง Iris เก่า -> Lumora 0.1.2 แบบ GUI: ต้องเห็นปุ่ม
   "Uninstall before installing (iris)" และ wallpaper ยังอยู่หลังติดตั้ง
3. ถอนโปรแกรม: `Run` ต้องว่างทั้งสองชื่อ, โฟลเดอร์โปรแกรมและ state หาย
4. ติดตั้งใหม่หลังถอน แล้วเปิดครั้งแรกได้โดยไม่มีข้อมูลค้าง
5. โหมดเงียบ: `/S` และ `/P` ต้องไม่ค้างหน้าใดหน้าใด

### 5.3 รายการที่เหลือจาก `docs/manual-checklist.md`

ทำต่อตามไฟล์นั้น: ภาพวิดีโอ/GIF ด้วยตา, แยกจอต่อจอ, ล็อก/ปลดล็อกจอ,
เกมเต็มจอ, วัด CPU ก่อน/หลัง FPS cap, เปิด memory-watch หลายวัน,
playlist หมุนตอนปิดโปรแกรม, Browse โฟลเดอร์, ปิด/เปิด autostart แล้ว sign out/in,
สลับ EN/TH ทุกหน้า

---

## 6. งานฝั่ง GitHub

### ก่อน push
- [ ] ตรวจ `git status` ว่าไม่มีไฟล์เฉพาะเครื่องหลุดเข้ามา
- [ ] ตรวจว่าไม่มี path `C:\BigProject\...` ในไฟล์ที่ track
- [ ] ตรวจว่า `LICENSE` และ `NOTICE` ยังอยู่ใน `tauri.conf.json` resources

### ตอน push
- [ ] push commit ขึ้น `main`
- [ ] สร้าง tag `v0.1.2` ที่ commit เดียวกับ `main` (workflow บังคับให้ tag ตรงกับเลข version)
- [ ] push tag

### หลัง push
- [ ] ดู run ของ `Binaries` จนจบ: job `test`, `linux`, `windows`, `release` ต้อง success ทั้งหมด
- [ ] เปิดหน้า release ตรวจว่ามี `Lumora_0.1.2_x64-setup.exe`, `.deb` และไฟล์ binary ดิบ
- [ ] เขียนข้อความ release เอง: สรุปสิ่งที่แก้, วิธีอัปเกรดจาก 0.1.1, ข้อจำกัดที่ยังมี (ไม่มี code signing)
- [ ] แก้ README ถ้าชื่อไฟล์จริงไม่ตรงกับที่เขียนไว้
- [ ] ตรวจลิงก์ใน README และ `llms.txt` เปิดได้จริง
- [ ] ปิด issue ที่แก้ในรอบนี้ (ถ้ามี)

### ยังไม่มีและควรตัดสินใจ
- Code signing: ตัด SmartScreen warning ต้องมีใบรับรอง
- Auto-updater: ถ้าต้องการให้ผู้ใช้กดอัปเดตในโปรแกรม ต้องเพิ่ม `tauri-plugin-updater` และไฟล์ `latest.json` ใน release
- Checksum: ใส่ `SHA256SUMS.txt` ต่อท้าย release ง่ายและมีประโยชน์

---

## 7. ความเสี่ยงที่ต้องรู้

1. **ชื่อ identifier ยังเป็น `com.ayoubzulfiqar.iris`** ตั้งใจคงไว้เพื่อให้อัปเกรดทับของเดิมได้
   ห้ามเปลี่ยนใน 0.1.2 ถ้าเปลี่ยน ผู้ใช้เดิมจะได้โปรแกรมสองตัว
2. **state ยังอยู่ที่ `%LOCALAPPDATA%\iris`** ตั้งใจคงไว้ด้วยเหตุผลเดียวกัน
   เอกสารต้องอธิบายให้ชัด ไม่งั้นผู้ใช้จะหาว่ามีของเก่าค้าง
3. **หน้า reinstall ของ Iris เก่าและโหมดเงียบ** พิสูจน์แบบ GUI แล้ว แต่โหมด `/S` `/P`
   ยังไม่มีหลักฐาน ควรทดสอบในข้อ 5.2 ข้อ 5
4. **เอกสารเรื่อง Windows video** ถ้าไม่แก้ ผู้ใช้จะคาดหวัง WebView2 และรายงานบั๊กผิด
5. **build ใช้เวลา ~6-7 นาที** และห้ามรันซ้อน เพราะ Cargo ล็อกโฟลเดอร์ build
