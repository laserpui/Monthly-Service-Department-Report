# Service Repair Tracking System

Web App ภาษาไทยสำหรับติดตามงานซ่อม ค้นหางานที่เปิดอยู่ จัดการใบเสนอราคา และบันทึกประวัติการดำเนินงาน

## สถานะเผยแพร่ล่าสุด — 8 ธันวาคม 2026

อัปเดตเพิ่มเติม: Export หน้าเสนอราคาเปลี่ยนเป็น Excel (.xlsx) พร้อมไฮเปอร์ลิงก์จริงในคอลัมน์ K เผยแพร่ Apps Script เวอร์ชัน 33 และเว็บ commit 3f6726c แล้ว ตรวจไฟล์ที่ดาวน์โหลดจากเว็บจริงพบ 25 รายการและไฮเปอร์ลิงก์ 25 รายการ ชุดทดสอบผ่าน 47 รายการ การเปิดตรวจด้วย Excel ไม่ได้รับสิทธิ์ จึงตรวจ ZIP/XML และ native hyperlink relationships แทน

- เผยแพร่ไฟล์เว็บบน GitHub Pages แล้ว: commit b52c2d6
- อัปเดต RepairWrites.gs และ Index.html ใน Apps Script แล้ว และเผยแพร่เป็นเวอร์ชัน 32 บน deployment เดิม โดยคง URL และสิทธิ์เดิม
- ตรวจไฟล์หน้าเว็บที่ให้บริการจริงตรงกับไฟล์ในโครงการทั้ง admin.js, events.js, live.js, output.js และ styles.css
- CSV ที่ดาวน์โหลดจากหน้าเสนอราคาจริงมี 25 รายการ 11 คอลัมน์ คอลัมน์ K เป็นลิงก์รูป Google Drive ถูกต้องครบ 25 รายการ ไม่มีค่าผิดรูปแบบ
- ตรวจฟอร์มแก้ไข Visit และการเปิด/ยกเลิกหน้าต่างยืนยันลบบน Demo ที่เผยแพร่แล้ว ชุดทดสอบจำลองผ่าน 45 รายการ การตรวจหลังเผยแพร่ไม่ได้แก้ไขหรือลบข้อมูลจริง

## ฐานข้อมูล Google Sheets ใหม่

ใช้ [Service Repair Tracking Database — ฐานข้อมูลใหม่](https://docs.google.com/spreadsheets/d/1vuoYA9ItELkkk-A3fX50vUW-dRVeS3Zt84zqC9R4kmQ) โดย `google-apps-script/RepairDatabase.gs` กำหนด Spreadsheet ID เป็น `1vuoYA9ItELkkk-A3fX50vUW-dRVeS3Zt84zqC9R4kmQ` ฐานใหม่เริ่มจากข้อมูลหลักของช่าง 14 รายการและค่าเกณฑ์แจ้งเตือน 4 ค่า

- งาน ลูกค้า เครื่อง Visits, Attempts, ประวัติ และใบเสนอราคาเก็บแยกแท็บตาม `Schema.gs`
- ระบบบันทึกเวลาและอีเมลผู้บันทึกในประวัติ คำขอที่ส่งซ้ำใช้ `Request_Log` ตรวจรายการเดิม และการแก้ไขงานตรวจเวลาอัปเดตก่อนเขียน
- รูปใบเสนอราคาเก็บในโฟลเดอร์ Google Drive ที่กำหนดใน `QuotationDrive.gs` โดยใช้ชื่อ `SRN_ลูกค้า.นามสกุล` และโฟลเดอร์ `YYYY/MM` ตามวันที่เสนอราคาหรือวันที่แนบรูป ชีต `Quotations` เก็บ ID และตำแหน่งรูป
- เมื่อแท็บ `Users` ว่าง เจ้าของ Google Sheet สามารถเริ่มใช้งานในสิทธิ์ Admin ได้ หากกำหนดรายชื่อแล้ว ให้เพิ่มอีเมลเจ้าของพร้อม `ADMIN` และ `TRUE` ในแท็บนั้นด้วย บทบาท `VIEWER` เปิดอ่านได้ ผู้ใช้ต้องมีสิทธิ์เข้าถึง Sheet และผู้บันทึกรูปต้องเพิ่มไฟล์ในโฟลเดอร์ Drive ได้

## เปิดใช้งานผ่าน Apps Script

1. ใช้ [Apps Script](https://script.google.com/home) เพื่อสร้างโปรเจกต์ด้วยบัญชีเจ้าของฐานข้อมูลใหม่ เพิ่ม `Code.gs`, `Schema.gs`, `RepairDatabase.gs`, `RepairWrites.gs`, `QuotationDrive.gs` และ `Bridge.html` จากโฟลเดอร์ `google-apps-script/`
2. สร้างไฟล์ HTML ชื่อ `Index` แล้วใช้เนื้อหาจาก `google-apps-script/Index.html` หากแก้ไฟล์เว็บ ให้สร้างไฟล์นี้ใหม่ด้วย `node scripts/build-apps-script.cjs`
3. ใน **Project Settings** เปิดการแสดง `appsscript.json` แล้วใช้ manifest ในโฟลเดอร์โครงการ ซึ่งตั้งค่าเวลา `Asia/Bangkok` พร้อมบริการ **Google Sheets API v4** และ **Drive API v3** หากใช้ Google Cloud Project แบบกำหนดเอง ให้เปิด API ทั้งสองใน Cloud Project ด้วย [คู่มือ Advanced Google Services](https://developers.google.com/apps-script/guides/services/advanced)
4. เลือก **Deploy → New deployment → Web app** ตั้ง **Execute as → User accessing the web app** และเริ่มด้วย **Only myself** จากนั้นเปิด URL `/exec` และอนุญาตสิทธิ์ Google Sheets และ Drive [คู่มือ Web Apps](https://developers.google.com/apps-script/guides/web)
5. มุมขวาบนควรขึ้น **Google Sheets** หากเพิ่งเริ่มใช้ รายการงานจะว่าง เมื่อพร้อมเปิดงานจริงให้บันทึกผ่านหน้า Admin แล้วตรวจรายการใน `Repair_Master` และเหตุการณ์ใน `Repair_History`

## เปิดจาก GitHub Pages

เผยแพร่ `index.html` พร้อมไฟล์ JavaScript และ CSS ที่ root ของ repository ผู้ใช้ทำงานบน GitHub Pages โดยตรง และหน้าเว็บเชื่อมกับ Google Sheets ผ่าน Apps Script เบื้องหลังด้วยสิทธิ์ของบัญชี Google เดิม [คู่มือ GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

Apps Script อนุญาตเว็บจาก `https://laserpui.github.io` และเว็บทดสอบบนพอร์ต `8765` ของเครื่อง หากใช้โดเมนอื่น ให้ระบุใน `REPAIR_WEB_ORIGINS_` ของ `Code.gs` แล้วเผยแพร่ Apps Script เวอร์ชันใหม่

หากหน้าเว็บแจ้งว่าเปิดฐานข้อมูลไม่ได้ ให้กด **ตรวจสิทธิ์บัญชี Google** จากนั้นกลับมาแท็บเดิมแล้วกด **ลองใหม่** การเชื่อมต่ออาศัยเซสชัน Google ในเบราว์เซอร์และการอนุญาตให้ใช้เซสชันนั้นในเฟรมของเว็บ

## รหัสเข้า Admin สำหรับระบบงานซ่อม

- ใน Apps Script เปิด **Project Settings → Script Properties** และเพิ่ม `REPAIR_ADMIN_PASSWORD` โดยใช้รหัสที่กำหนด อย่าใส่ค่ารหัสในไฟล์เว็บหรือ GitHub
- เพิ่ม `AdminAccess.gs` และอัปเดต `RepairWrites.gs`, `QuotationDrive.gs`, `Bridge.html` และ `Index.html` ในโปรเจกต์ Apps Script เดิม
- เผยแพร่ Apps Script เวอร์ชันใหม่ที่ deployment เดิมควบคู่กับการอัปโหลด `app.js`, `events.js`, `live.js` และ `output.js` ไปที่ GitHub Pages เว็บและ Apps Script ต้องใช้เวอร์ชันที่รองรับรหัส Admin ทั้งคู่ก่อนเริ่มบันทึก
- เปิด Admin ด้วยบัญชี Google ที่มีบทบาท `ADMIN` แล้วกรอกรหัส เซสชันมีอายุสูงสุด 1 ชั่วโมงและต้องกรอกใหม่เมื่อรีเฟรชหน้า Dashboard และหน้าอ่านข้อมูลยังเปิดด้วยสิทธิ์เดิม

## โหมด Demo

เปิด `demo.html` เพื่อทดลองด้วยข้อมูลจำลอง ไฟล์นี้เป็นต้นทางสำหรับสร้างทั้ง `index.html` และ `google-apps-script/Index.html` ด้วยคำสั่ง `node scripts/build-apps-script.cjs`

หากต้องการเก็บรูปจาก Demo ลงเครื่อง สามารถเลือกโฟลเดอร์หลักใน Chrome หรือ Edge และเปิดหรือดาวน์โหลดรูปจากรายละเอียดงานได้

## การตรวจสอบ

รัน `node --test tests/demo.test.cjs` เพื่อตรวจโหมด Demo และจำลองการอ่านเขียนของ Apps Script รวมการสร้างงาน ประวัติ การส่งคำขอซ้ำ สิทธิ์ และการผูกไฟล์ใบเสนอราคา

## แก้ไขและลบข้อมูลที่บันทึกแล้ว

อัปเดต 8 ธันวาคม 2026

- ใน **Admin → จัดการงานซ่อม** ค้นหา SRN แล้วกด **แก้ไข** เพื่อแก้ข้อมูลงานเดิม หรือกด **ลบงานซ่อม** เพื่อลบงานและรายการ Visit, Attempt, ใบเสนอราคา และอะไหล่ของงานนั้นออกจากรายงาน
- ในหน้าแก้ไขงานและหน้า **บันทึกและปิดงาน** มีรายการ Visit/Attempt เดิมพร้อมปุ่มแก้ไขและลบ รองรับงานที่ปิดแล้ว การแก้ไขใช้รหัสรายการเดิมและเก็บเหตุผลไว้ในประวัติ
- ใบเสนอราคาเดิมแก้ได้ทั้งเลขใบเสนอราคา วันที่เสนอราคา ยอดเงิน สถานะ วันที่ตัดสินใจ เหตุผลที่ปฏิเสธ และเลือกรูปใหม่แทนรูปเดิม หากไม่เลือกรูปใหม่ ระบบใช้รูปเดิม
- ก่อนลบต้องระบุเหตุผลและพิมพ์ SRN ให้ตรงกับงาน หาก Visit มี Attempt เชื่อมอยู่ ต้องแก้ Attempt ให้ยกเลิกการเชื่อมหรือลบ Attempt ก่อน
- ฝั่ง Google Sheets ตรวจสิทธิ์ ADMIN และเซสชันรหัส Admin ตรวจข้อมูลเปลี่ยนจากอีกหน้าจอ และป้องกันการส่งคำขอซ้ำ การลบเก็บข้อมูลก่อนลบไว้ใน Repair_History แล้วล้างแถวข้อมูลโดยไม่เลื่อนแถว รูปใน Google Drive ยังคงอยู่
- Demo เก็บประวัติงานที่ลบไว้ใน deletedRepairs ของข้อมูลในเบราว์เซอร์ ไม่กระทบฐานข้อมูลจริง

## Export หน้าเสนอราคา

ปุ่ม Export Excel ส่งออกไฟล์ .xlsx โดยฝังไฮเปอร์ลิงก์จริงในคอลัมน์ K — ลิงก์รูปใบเสนอราคา เปิดใน Excel แล้วกดลิงก์ได้ทันทีโดยไม่ต้องดับเบิลคลิกแก้ไขเซลล์ ผู้เปิดลิงก์ต้องมีสิทธิ์ดูไฟล์เดิม ระบบไม่เปลี่ยนการแชร์รูป

ถ้ายังไม่มีรูปบน Google Drive ช่องนี้จะว่าง รวมรูปที่เก็บเฉพาะในเบราว์เซอร์ Demo เพราะยังไม่มี URL ถาวรสำหรับเปิดจาก Excel ตัวกรองและรายการที่ส่งออกยังใช้ขอบเขตเดิม ส่วนรายงานหน้าอื่นยังส่งออก CSV

## นำชุดอัปเดตนี้ขึ้นใช้งาน

1. อัปโหลด admin.js, events.js, live.js, output.js และ styles.css ไปยังเว็บไซต์เดิม
2. แทนที่ RepairWrites.gs และ Index.html ในโปรเจกต์ Apps Script เดิมด้วยไฟล์ใน google-apps-script/ แล้ว Deploy เวอร์ชันใหม่บน deployment เดิม
3. เปิดเว็บแล้วกด Ctrl+F5 ทดสอบแก้ไข/ลบใน Demo ก่อนใช้งานข้อมูลจริง

ไฟล์ index.html และ google-apps-script/Index.html สร้างใหม่แล้วด้วย node scripts/build-apps-script.cjs ชุดนี้ไม่เพิ่มคอลัมน์หรือแท็บในฐานข้อมูล

## แก้ไขลูกค้าและ Serial Number — 10 ธันวาคม 2026

- ไปที่ Admin → ข้อมูลหลักและตั้งค่า เลือกลูกค้าแล้วกดแก้ไขลูกค้า หรือเลือกเครื่องแล้วกดแก้ไขเครื่อง / Serial Number
- แก้ชื่อลูกค้า หรือเจ้าของเครื่อง ยี่ห้อ รุ่น และ Serial Number ได้ ต้องระบุเหตุผลและยืนยันบันทึก หน้าต่างแสดงจำนวนงานที่ได้รับผล รวมงานที่ปิดแล้ว
- คง customer_id / machine_id เดิม ปรับข้อมูลเครื่องในทุกงานที่เชื่อมด้วย machine_id และเก็บค่าเดิม/ค่าใหม่พร้อมผู้แก้ไขใน Repair_History การเปลี่ยนเจ้าของเครื่องจึงเปลี่ยนลูกค้าในงานเดิมทั้งหมดของเครื่องนั้นด้วย
- ป้องกันชื่อและ Serial ซ้ำ ตรวจ snapshot ของทะเบียนและเวอร์ชันของงานที่เชื่อมโยงก่อนบันทึก หากมีการแก้ไขหรือเพิ่มงานระหว่างเปิดหน้าต่างให้โหลดใหม่
- ทดสอบ node --test tests/demo.test.cjs ผ่าน 50 รายการ เผยแพร่ Apps Script เวอร์ชัน 34 บน deployment เดิม โดยคงสิทธิ์และ URL เดิม
