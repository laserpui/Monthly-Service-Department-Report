"use strict";

function monthSummary() {
  openDialog("สถิติการรับแจ้ง", "ตารางรายเดือน", exportButton("monthly") + '<div class="table-scroll" tabindex="0"><table><thead><tr><th scope="col">เดือน</th><th scope="col">In-House</th><th scope="col">On-Site</th><th scope="col">รวม</th></tr></thead><tbody>' +
    monthlyTotals().map(row => '<tr><td><div class="row-copy"><button class="text-button" data-month="' + row.month + '">' + monthLabel(row.month) + '</button>' +
      copyItemButton("คัดลอกยอดเดือน " + monthLabel(row.month),[monthLabel(row.month),"In-House " + row.in_house,"On-Site " + row.on_site,"รวม " + row.total].join("\n"),true) + '</div></td><td>' + row.in_house + '</td><td>' + row.on_site + '</td><td>' + row.total + '</td></tr>').join("") + '</tbody></table></div>');
}
function monthDetail(month) {
  const rows = monthlyRepairs(month);
  openDialog("งานที่รับแจ้งรายเดือน",monthLabel(month) + " · " + rows.length + " งาน",'<div class="data-actions"><button class="button compact" data-action="month-summary">ตารางรายเดือน</button>' + exportButton("month",month) + '</div>' +
    records("รายการรับแจ้งซ่อม",rows,row => '<button class="text-button" data-open="' + esc(row.repair_id) + '">' + esc(row.srn) + '</button><p>' + esc(row.repair_id + " · " + state.customers[row.customer_id] + " · " + R.types[row.initial_service_type]) + '</p>'));
}
function clearFilters() {
  Object.keys(filters).forEach(key => { filters[key] = ""; });
  tablePage = 1;
}
function commit(form, next, message) {
  try {
    R.save(next);
  } catch {
    throw new Error("บันทึกไม่ได้ กรุณาตรวจสอบพื้นที่จัดเก็บของเบราว์เซอร์");
  }
  state = next;
  if (dialog.open) dialog.close();
  render();
  notify(message);
}
function requireRule(condition, message) {
  if (!condition) throw new Error(message);
}
function copyState() {
  return JSON.parse(JSON.stringify(state));
}

function openReopenRepair(id) {
  const row = findRepair(id);
  if (row?.status !== "CLOSED") return;
  const statuses = activeStatuses();
  const closing = [...row.history].reverse().find(entry => entry.event_type === "ปิดงาน" && entry.new_value === "CLOSED");
  const status = Object.hasOwn(statuses,closing?.old_value) ? closing.old_value : "PENDING_INSPECTION";
  openDialog("จัดการงานซ่อม","ยืนยันเปิดงานอีกครั้ง",
    '<p class="subtitle">' + esc(row.srn) + ' จะกลับมาบันทึกข้อมูลได้ และระบบจะเก็บข้อมูลการปิดครั้งเดิมไว้ในประวัติ</p>' +
    '<form data-form="reopen" data-repair="' + esc(id) + '" data-updated-at="' + esc(row.updated_at || "") + '">' +
    fields([pick("status","สถานะหลังเปิดงาน",statuses)],{status}) +
    '<p class="error" role="alert" hidden></p><div class="actions">' +
    '<button type="button" class="button" data-action="cancel-reopen">ยกเลิก</button>' +
    '<button type="submit" class="button primary">' + icon("check") + ' ยืนยันเปิดงานอีกครั้ง</button></div></form>');
}

function saveReopenedRepair(form,values) {
  const next = copyState();
  const row = next.repairs.find(job => job.repair_id === form.dataset.repair);
  requireRule(row?.status === "CLOSED","กรุณาเลือกงานที่ปิดแล้ว");
  requireRule((row.updated_at || "") === form.dataset.updatedAt,"งานนี้มีการเปลี่ยนแปลง กรุณาเปิดหน้าต่างยืนยันใหม่");
  requireRule(Object.hasOwn(activeStatuses(),values.status),"กรุณาเลือกสถานะหลังเปิดงาน");
  const closureFields = ["closed_at","repair_completed_at","test_result","final_outcome","close_note","service_report_url"];
  const previous = Object.fromEntries(closureFields.map(key => [key,row[key] ?? ""]));
  const entry = R.history("เปิดงานอีกครั้ง","กลับมาดำเนินการต่อ",JSON.stringify({status:row.status,...previous,returned_to_customer_at:row.returned_to_customer_at || ""}),values.status);
  row.history.push(entry);
  closureFields.forEach(key => { row[key] = ""; });
  row.status = values.status;
  row.updated_at = entry.occurred_at;
  showReopenedAdminRepair(row.repair_id);
  commit(form,next,"เปิดงานอีกครั้งแล้ว");
}

const quoteImages = new WeakMap();

async function updateQuoteImage(input) {
  const file = input.files[0];
  const form = input.form;
  const status = form.querySelector("#quote-image-status");
  const preview = form.querySelector(".quote-image-preview");
  const picture = preview.querySelector("img");
  const remove = form.querySelector('[data-action="clear-quote-image"]');

  quoteImages.delete(input);
  preview.hidden = true;
  picture.removeAttribute("src");
  remove.hidden = !file;
  status.textContent = "";
  status.classList.remove("error");
  input.setCustomValidity("");
  if (!file) return;
  input.setCustomValidity("กำลังเตรียมรูปใบเสนอราคา");
  status.textContent = "กำลังเตรียมรูป…";

  try {
    requireRule(quoteImageTypes.split(",").includes(file.type), "กรุณาเลือกรูป JPG, PNG หรือ WebP");
    requireRule(file.size > 0 && file.size <= quoteImageMaxBytes, "รูปต้องมีขนาดไม่เกิน 1 MB และมีข้อมูล");
    const source = await new Promise((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("อ่านไฟล์รูปไม่ได้ กรุณาเลือกไฟล์อีกครั้ง"));
      reader.readAsDataURL(file);
    });
    requireRule(isQuoteImage(source), "รูปแบบไฟล์ไม่ถูกต้อง");
    const image = new Image();
    image.src = source;
    await image.decode().catch(() => { throw new Error("เปิดรูปไม่ได้ กรุณาเลือกไฟล์รูปที่สมบูรณ์"); });
    if (!input.isConnected || input.files[0] !== file) return;
    quoteImages.set(input,{ file, data:source });
    picture.src = source;
    preview.hidden = false;
    status.textContent = file.name;
    input.setCustomValidity("");
  } catch (error) {
    if (!input.isConnected || input.files[0] !== file) return;
    status.textContent = error.message;
    status.classList.add("error");
    input.setCustomValidity(error.message);
  }
}

function validateUrl(value) {
  if (!value) return;
  let url;
  try { url = new URL(value); } catch {}
  requireRule(url && ["https:","http:"].includes(url.protocol), "ลิงก์เอกสารต้องขึ้นต้นด้วย https:// หรือ http://");
}
function saveRepair(form, values) {
  const next = copyState();
  const editing = adminTab === "edit";
  const current = editing ? next.repairs.find(row => row.repair_id === selectedId) : null;
  requireRule(values.reported_at <= R.today, "วันที่รับแจ้งต้องไม่เกินวันนี้");
  requireRule(!values.due_date || values.due_date >= values.reported_at, "กำหนดเสร็จต้องไม่ก่อนวันที่รับแจ้ง");
  if (current?.status === "CLOSED") {
    const completion = values.repair_completed_at ?? current.repair_completed_at;
    requireRule(!current.repair_completed_at || completion, "กรุณาระบุวันที่ซ่อมเสร็จ");
    if (completion) validateRepairCompletion(completion,values.reported_at);
    else requireRule(!R.closedDay(current) || values.reported_at <= R.closedDay(current), "วันที่รับแจ้งต้องไม่หลังวันปิดงาน");
  }
  requireRule(!next.repairs.some(row => row.repair_id !== current?.repair_id && row.srn.toLowerCase() === values.srn.toLowerCase()), "เลขที่ SRN นี้มีอยู่แล้ว");
  const customerName = values.customer_name?.trim();
  const serial = values.serial_number?.trim() || "";
  const { brand, model } = values;
  requireRule(customerName, "กรุณากรอกชื่อลูกค้า");
  const assigned_engineer_id = values.assigned_engineer_id ?? current?.assigned_engineer_id ?? "";
  const secondary_engineer_id = values.secondary_engineer_id ?? current?.secondary_engineer_id ?? "";
  requireRule([assigned_engineer_id,secondary_engineer_id].every(id => !id || Object.hasOwn(next.engineers,id)), "กรุณาเลือกช่างผู้รับผิดชอบจากรายการ");
  requireRule(!secondary_engineer_id || assigned_engineer_id, "กรุณาเลือกช่างผู้รับผิดชอบคนแรกก่อน");
  requireRule(!secondary_engineer_id || secondary_engineer_id !== assigned_engineer_id, "ช่างผู้รับผิดชอบทั้งสองคนต้องเป็นคนละคน");
  requireRule(brand && model?.trim() && (isOtherBrand(brand) || Object.hasOwn(machineChoices("model",brand),model)), "กรุณาระบุยี่ห้อและรุ่นของเครื่อง");
  String(values.attachments || "").split(/\s+/).filter(Boolean).forEach(validateUrl);

  const existingMachine = !serial ? null : current && lookupKey(current.serial_number) === lookupKey(serial)
    ? next.machines.find(machine => machine.machine_id === current.machine_id) || findMachineBySerial(next,serial)
    : findMachineBySerial(next,serial);
  const customers = Object.entries(next.customers).filter(([id,name]) => lookupKey(name) === lookupKey(customerName) && (activeCustomer(next,id) || id === current?.customer_id));
  const existingCustomer = customers.find(([id]) => id === existingMachine?.customer_id)
    || customers.find(([id]) => id === current?.customer_id) || customers[0];
  const customer_id = existingCustomer?.[0] || "CUS-" + R.id();
  requireRule(!existingMachine || (masterEnabled(existingMachine.active) && existingMachine.customer_id === customer_id) || (current && current.machine_id === existingMachine.machine_id && current.customer_id === customer_id), "Serial Number นี้อยู่ในข้อมูลของลูกค้ารายอื่น กรุณาตรวจสอบชื่อลูกค้า");

  if (!existingCustomer) next.customers[customer_id] = customerName;
  const machine_id = serial ? existingMachine?.machine_id || "MCH-" + R.id() : "";
  const serial_number = existingMachine && machine_id === current?.machine_id ? current.serial_number : existingMachine?.serial_number || serial;
  if (serial && !existingMachine) next.machines.push({ machine_id, customer_id, brand, model, serial_number });

  const now = new Date().toISOString();
  const { edit_reason, customer_name, status, closed_at, ...changes } = values;
  if (current?.status === "CLOSED") validateUrl(changes.service_report_url);
  const data = { ...changes, ...(!editing ? {status} : {}), customer_id, machine_id, serial_number, assigned_engineer_id, secondary_engineer_id, updated_at:now };
  if (current) {
    const keys = Object.keys(data).filter(key => key !== "updated_at" && String(current[key] ?? "") !== String(data[key] ?? ""));
    if (keys.includes("current_location_type")) current.history.push(R.history("ย้ายสถานที่",edit_reason,current.current_location_type,data.current_location_type));
    const oldValues = Object.fromEntries(keys.map(key => [key,current[key] ?? ""]));
    const newValues = Object.fromEntries(keys.map(key => [key,data[key] ?? ""]));
    current.history.push(R.history("แก้ไขข้อมูลงาน",edit_reason,JSON.stringify(oldValues),JSON.stringify(newValues)));
    Object.assign(current,data);
  } else {
    const year = R.today.slice(0,4);
    const number = [...next.repairs,...(next.deletedRepairs || [])].reduce((maximum,row) => row.repair_id.startsWith("REP-" + year + "-") ? Math.max(maximum,Number(row.repair_id.split("-")[2])) : maximum, 0) + 1;
    next.repairs.push({ ...data, repair_id:"REP-" + year + "-" + String(number).padStart(5,"0"), created_at:now, history:[R.history("เปิดงาน","รับแจ้งซ่อม","",data.status)], attempts:[], visits:[], quotes:[], parts:[] });
  }
  showSavedAdminRepair(values.srn);
  commit(form,next,editing ? "บันทึกการแก้ไขแล้ว" : "เปิดงานซ่อมแล้ว");
}
function validateRepairCompletion(completion, reported) {
  requireRule(completion && completion >= R.bangkokDay(reported) && completion <= R.today, "วันที่ซ่อมเสร็จต้องอยู่ระหว่างวันที่รับแจ้งถึงวันนี้");
}

function saveActivity(form, values) {
  const next = copyState();
  const row = next.repairs.find(item => item.repair_id === selectedId);
  requireRule(row && R.active(row), "กรุณาเลือกงานที่ยังเปิดอยู่");
  let entry;
  let savedQuote;
  if (activity === "progress") {
    entry = R.history(values.status === row.status ? "บันทึกความคืบหน้า" : "เปลี่ยนสถานะ",values.note,row.status,values.status);
    const { note, ...changes } = values;
    Object.assign(row,changes);
  } else if (activity === "visit") {
    requireRule(values.follow_up_required !== "yes" || values.next_visit_at, "ระบุวันนัดครั้งต่อไปเมื่อเลือกว่าต้องเข้าซ้ำ");
    const location = values.site_location?.trim() || R.locations[row.current_location_type] || "ไม่ระบุสถานที่";
    row.visits.push({ ...values, site_location:location, visit_id:R.id(), repair_id:row.repair_id, follow_up_required:values.follow_up_required === "yes" });
    entry = R.history("เพิ่มการเข้าบริการ",location + " · " + date(values.scheduled_visit_at));
  } else if (activity === "attempt") {
    requireRule(values.test_result !== "FAIL" || values.failure_reason, "ระบุสาเหตุที่ซ่อมไม่สำเร็จ");
    requireRule(values.failure_reason !== "อื่น ๆ" || values.failure_note, "ระบุรายละเอียดสาเหตุอื่น ๆ");
    const attempt_no = Math.max(0,...row.attempts.map(item => Number(item.attempt_no) || 0)) + 1;
    row.attempts.push({ ...values, attempt_id:R.id(), repair_id:row.repair_id, attempt_no, created_at:new Date().toISOString(), created_by:"Admin Demo" });
    entry = R.history("เพิ่มรอบการซ่อม","ครั้งที่ " + attempt_no + " · " + R.tests[values.test_result] + "\n" + values.actions_taken);
  } else if (activity === "transfer") {
    requireRule(values.current_location_type !== row.current_location_type, "กรุณาเลือกสถานที่ใหม่");
    entry = R.history("ย้ายสถานที่",values.note,row.current_location_type,values.current_location_type);
    row.current_location_type = values.current_location_type;

  } else if (activity === "quote") {
    savedQuote = { ...values, repair_id:row.repair_id, quotation_id:R.id() };
    if (savedQuote.image_data_url) {
      savedQuote.image_attached_at = new Date().toISOString();
      savedQuote.image_archive_label = savedQuote.quotation_number || "quotation";
      savedQuote.image_drive_srn = row.srn;
      savedQuote.image_drive_customer = next.customers[row.customer_id];
    }
    row.quotes.push(savedQuote);
    entry = R.history("เพิ่มใบเสนอราคา",quotationLabel(savedQuote));
  } else if (activity === "close") {
    validateRepairCompletion(values.repair_completed_at,row.reported_at);
    validateUrl(values.service_report_url);
    entry = R.history("ปิดงาน",values.close_note,row.status,"CLOSED");
    Object.assign(row,values,{ status:"CLOSED", closed_at:new Date().toISOString() });
  }
  row.history.push(entry);
  row.updated_at = entry.occurred_at;
  activity = savedQuote && !savedQuote.quotation_number ? "quote" : "progress";
  commit(form,next,"บันทึกการดำเนินงานแล้ว");
  return savedQuote;
}
function openQuoteNumber(repairId,quoteId) {
  const row = findRepair(repairId);
  const quote = row?.quotes.find(item => item.quotation_id === quoteId);
  if (!row || !R.active(row) || !quote || quote.quotation_number) return;
  openDialog("ใบเสนอราคา", "กรอกเลขใบเสนอราคา",
    '<p class="subtitle">' + esc([row.srn,quote.quoted_at ? date(quote.quoted_at) : "",quoteCurrency.format(quote.quoted_amount_thb)].filter(Boolean).join(" · ")) + '</p>' +
    '<form class="quote-number-form" data-form="quote-number" data-repair="' + esc(repairId) + '" data-key="' + esc(quoteId) + '">' +
    fields([["quotation_number","เลขใบเสนอราคา","text",true]]) + formFooter("บันทึกเลขใบเสนอราคา") + '</form>');
}

function saveQuoteNumber(form, values) {
  const next = copyState();
  const row = next.repairs.find(item => item.repair_id === form.dataset.repair);
  const quote = row?.quotes.find(item => item.quotation_id === form.dataset.key);
  requireRule(row && R.active(row) && quote && !quote.quotation_number, "ไม่พบใบเสนอราคาที่ยังรอเลขในงานที่เปิดอยู่");
  const number = values.quotation_number?.trim();
  requireRule(number, "กรุณากรอกเลขใบเสนอราคา");
  if (quote.image_data_url && quote.image_archive_label === undefined) quote.image_archive_label = "file";
  quote.quotation_number = number;
  const entry = R.history("กรอกเลขใบเสนอราคา",number);
  row.history.push(entry);
  row.updated_at = entry.occurred_at;
  commit(form,next,"บันทึกเลขใบเสนอราคาแล้ว");
}

function openQuoteEdit(repairId, quoteId, field = "quotation_status") {
  const row = findRepair(repairId);
  const quote = row?.quotes.find(item => item.quotation_id === quoteId);
  if (!isAdmin() || !quote || (isLiveDatabase() && state.role !== "ADMIN")) return;
  if (!repairAdminUnlocked()) return render();
  openDialog("แก้ไขใบเสนอราคา",row.srn + " · " + quotationLabel(quote),
    '<form data-form="quote-edit" data-repair="' + esc(repairId) + '" data-key="' + esc(quoteId) + '" data-updated-at="' + esc(row.updated_at || "") + '">' +
    fields(activityDefinitions(row).quote,quote).replace('name="quoted_amount_thb"','name="quoted_amount_thb" step="0.01"').replace('min="1"','min="0"') + quoteImageButton(quote,repairId) + quoteImageField() +
    '<p class="error" role="alert" hidden></p><div class="actions"><button type="button" class="button" data-action="cancel-quote-edit">ยกเลิก</button><button type="submit" class="button primary">บันทึกการแก้ไข</button></div></form>');
  if (["quotation_status","decision_at","rejection_reason"].includes(field)) dialog.querySelector('[name="' + field + '"]')?.focus();
}
function saveQuoteEdit(form, values) {
  const next = copyState();
  const row = next.repairs.find(item => item.repair_id === form.dataset.repair);
  const quote = row?.quotes.find(item => item.quotation_id === form.dataset.key);
  requireRule(quote,"ไม่พบใบเสนอราคา");
  requireRule((row.updated_at || "") === form.dataset.updatedAt,"มีการแก้ไขงานนี้ กรุณาเปิดฟอร์มใหม่ก่อนบันทึก");
  const keys = ["quotation_status","decision_at","rejection_reason"];
  const changes = Object.fromEntries(keys.map(key => [key,String(values[key] || "").trim()]));
  for (const key of ["quotation_number","quoted_at","quoted_amount_thb"]) if (Object.hasOwn(values,key)) changes[key] = values[key];
  if (Object.hasOwn(changes,"quoted_amount_thb")) requireRule(String(changes.quoted_amount_thb).trim() !== "" && Number.isFinite(Number(changes.quoted_amount_thb)) && Number(changes.quoted_amount_thb) >= 0 && Number(changes.quoted_amount_thb) <= 1e12,"จำนวนเงินไม่ถูกต้อง");
  requireRule(!changes.quoted_at || validRecordDate(changes.quoted_at),"วันที่เสนอราคาไม่ถูกต้อง");
  if (values.image_data_url) {
    changes.image_data_url = values.image_data_url; changes.image_name = values.image_name;
    changes.image_attached_at = new Date().toISOString(); changes.image_archive_label = quote.image_archive_label || "quotation";
    changes.image_drive = null;
  }
  requireRule(!changes.decision_at || (/^\d{4}-\d{2}-\d{2}$/.test(changes.decision_at) && !Number.isNaN(Date.parse(changes.decision_at)) && new Date(changes.decision_at).toISOString().slice(0,10) === changes.decision_at),"วันที่ตัดสินใจไม่ถูกต้อง");
  const old = Object.fromEntries(Object.keys(changes).filter(key => key !== "image_data_url").map(key => [key,quote[key] || ""]));
  const entry = R.history("แก้ไขใบเสนอราคา",quotationLabel(quote),JSON.stringify(old),JSON.stringify(changes));
  Object.assign(quote,changes);
  row.history.push(entry);
  row.updated_at = entry.occurred_at;
  commit(form,next,"บันทึกการแก้ไขใบเสนอราคาแล้ว");
}

function saveSettings(form, values) {
  const next = copyState();
  if (form.dataset.form === "thresholds") {
    const keys = ["watch","repeated","manager","critical"];
    const levels = keys.map(key => +values[key]);
    requireRule(levels.every((level,index) => Number.isSafeInteger(level) && level > (levels[index - 1] || 0)), "กำหนดเกณฑ์เป็นจำนวนเต็มและเรียงจากน้อยไปมาก");
    next.settings = Object.fromEntries(keys.map((key,index) => [key,levels[index]]));
  } else if (form.dataset.form === "status-label") {
    next.statuses[values.code] = values.label;
  } else if (form.dataset.form === "engineer") {
    next.engineers["TEC-" + R.id()] = values.name;
  } else if (form.dataset.form === "customer") {
    next.customers["CUS-" + R.id()] = values.name;
  } else if (form.dataset.form === "machine") {
    requireRule(!next.machines.some(m => m.serial_number.toLowerCase() === values.serial_number.toLowerCase()), "Serial Number นี้มีอยู่แล้ว");
    next.machines.push({ ...values, machine_id:"MCH-" + R.id() });
  }
  commit(form,next,"บันทึกข้อมูลหลักแล้ว");
}

document.addEventListener("click", event => {
  const target = event.target.closest("button, a, [data-open]");
  if (!target) return;
  const action = target.dataset;
  if (action.keywordOption) return selectKeywordOption(target);
  if (action.action === "reload-live-data") return loadLiveDatabase();
  if (action.exportView) {
    const report = getReport(action.exportView,action.key);
    if (!report) return;
    if (report.format === "xlsx") {
      downloadBlob(new Blob([quotationWorkbook(report.rows)],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),safeFilename(report.name) + "-" + R.today + ".xlsx");
      return notify("ส่งออก Excel พร้อมลิงก์รูปภาพแล้ว");
    }
    downloadBlob(new Blob([csvText(report.rows)],{type:"text/csv;charset=utf-8"}),safeFilename(report.name) + "-" + R.today + ".csv");
    return notify("ส่งออก CSV แล้ว");
  }
  if (Object.hasOwn(action,"copyItem")) {
    if (Object.hasOwn(action,"copyText")) return copyText(action.copyText);
    const content = target.closest(".copyable-item").querySelector(".copy-content");
    return copyText((content.querySelector(".record-text") || content).innerText);
  }
  if (action.masterOperation) {
    const kind = action.masterOperation.split("-")[0];
    return openMasterOperation(action.masterOperation,action.key || document.querySelector("#master-" + kind).value);
  }
  if (action.editMaster) return openMasterEdit(action.editMaster,document.querySelector("#master-" + action.editMaster).value);
  if (action.action === "cancel-master-edit") return dialog.close();
  if (action.editRecord) return openRecordEdit(action.repair,action.kind,action.editRecord);
  if (action.deleteRecord) return openRecordDelete(action.repair,action.kind,action.deleteRecord);
  if (action.action === "cancel-record") return dialog.close();
  if (action.editQuote) return openQuoteEdit(action.repair,action.editQuote,action.field);
  if (action.action === "cancel-quote-edit") return dialog.close();
  if (action.fillQuoteNumber) return openQuoteNumber(action.repair,action.fillQuoteNumber);
  if (action.quoteImage) return openQuoteImage(action.key,action.quoteImage);
  if (action.uploadQuote) return uploadQuoteToDrive(action.repair,action.uploadQuote);
  if (action.archiveQuote) {
    const quote = findRepair(action.key)?.quotes.find(quote => quote.quotation_id === action.archiveQuote);
    return saveQuoteImageToFolder(quote,true);
  }
  if (action.action === "choose-quote-folder") return chooseQuoteFolder();
  if (action.reopenJob) return openReopenRepair(action.reopenJob);
  if (action.action === "cancel-reopen") return dialog.close();
  if (action.action === "change-update-job") {
    selectedId = "";
    resetAdminFilters("update");
    activity = "progress";
    render();
    document.querySelector("#update-job-query").focus();
    return;
  }
  if (action.action === "reset-admin-filters") {
    resetAdminFilters(adminTab);
    render();
    document.querySelector('[data-admin-filter="query"]')?.focus({preventScroll:true});
    return;
  }
  if (action.adminPage) {
    adminPage = Number(action.adminPage);
    adminResults();
    (document.querySelector('[data-admin-page]:not(:disabled)') || document.querySelector("#admin-query"))?.focus({preventScroll:true});
    return;
  }
  if (action.action === "clear-quote-image") {
    const input = target.form.elements.quote_image;
    input.value = "";
    updateQuoteImage(input);
    input.focus();
    return;
  }
  if (action.open) return detail(action.open);
  if (action.month) return monthDetail(action.month);
  if (action.action === "month-summary") return monthSummary();
  if (action.action === "chart-range") {
    return openDialog("จำนวนการแจ้งซ่อมรายเดือน","เลือกช่วงเดือน",'<form data-form="chart">' + fields([["start","เริ่มเดือน","month",true],["end","ถึงเดือน","month",true]],chart) + formFooter("ใช้ช่วงเดือน") + '</form>');
  }
  if (action.metric || action.dashboardStatus) {
    clearFilters();
    filters.status = action.dashboardStatus || (action.metric === "closed" ? "CLOSED" : "");
    if (Object.hasOwn(flagChecks,action.metric)) filters.flag = action.metric;
    render();
    document.querySelector("#repair-list h2")?.focus();
    return;
  }
  if (action.action === "clear-filters") {
    clearFilters();
    render();
    document.querySelector('[data-filter="query"]')?.focus({preventScroll:true});
  } else if (action.page) {
    tablePage = +action.page;
    table();
    (document.querySelector('[data-page]:not(:disabled)') || document.querySelector('[data-filter="query"]'))?.focus({ preventScroll:true });
  } else if (action.adminTab || action.edit || action.update || action.activity) {
    if (action.adminTab) adminTab = action.adminTab;
    if (action.edit || action.update) {
      selectedId = action.edit || action.update;
      adminTab = action.edit ? "edit" : "update";
      activity = "progress";
    }
    if (action.activity) activity = action.activity;
    render();
    if (action.edit) document.querySelector("#repair-form-title")?.focus();
    if (action.update) document.querySelector("#update-job-title")?.focus();
  }
});
document.addEventListener("change", event => {
  const field = event.target;
  if (field.name === "quote_image") return updateQuoteImage(field);
  if (field.dataset.adminFilter && field.dataset.adminFilter !== "query") setAdminFilter(field.dataset.adminFilter,field.value);
  if (field.dataset.filter && field.dataset.filter !== "query") {
    filters[field.dataset.filter] = field.value;
    tablePage = 1;
    table();
  }
  if (field.id === "chart-type") {
    chart.type = field.value;
    document.querySelector("#monthly-panel").innerHTML = monthlyPanel();
    document.querySelector("#chart-type").focus();
  }
  if (field.form?.dataset.form === "repair") {
    if (field.name === "initial_service_type" && adminTab === "new") field.form.elements.current_location_type.value = field.value;
    if (field.name === "brand") {
      delete field.form.dataset.suggestedMachine;
      syncRepairModels(field.form,"");
    }
    if (field.name === "serial_number") syncRepairSerial(field.form);
    if (["current_location_type","initial_service_type"].includes(field.name)) syncRepairLocation(field.form);
  }
});
document.addEventListener("input", event => {
  if (event.target.dataset.keywordInput === "true") updateKeywordPicker(event.target);
  if (event.target.dataset.filter === "query") {
    filters.query = event.target.value;
    tablePage = 1;
    table();
  }
  if (event.target.dataset.adminFilter === "query") setAdminFilter("query",event.target.value);
  if (event.target.form?.querySelector(".error")) event.target.form.querySelector(".error").hidden = true;
});
document.addEventListener("submit", event => {
  const form = event.target;
  if (!form.dataset.form) return;
  event.preventDefault();
  if (!form.isConnected) return;
  if (form.dataset.form === "admin-login") return submitRepairAdminLogin(form,new FormData(form).get("password"));
  const error = form.querySelector(".error");
  const values = Object.fromEntries([...new FormData(form)]
    .filter(([,value]) => typeof value === "string")
    .map(([key,value]) => [key,value.trim()]));
  try {
    requireRule(Array.from(form.querySelectorAll("[required]:not(:disabled)")).every(field => values[field.name]), "กรุณากรอกข้อมูลที่จำเป็นให้ครบ");
    if (form.dataset.form === "chart") {
      requireRule(values.start <= values.end && values.end <= R.month && values.end <= R.shiftMonth(values.start,23), "เลือกช่วงไม่เกิน 24 เดือน และสิ้นสุดไม่เกินเดือนปัจจุบัน");
      Object.assign(chart,values);
      dialog.close();
      document.querySelector("#monthly-panel").innerHTML = monthlyPanel();
      document.querySelector('[data-action="chart-range"]').focus();
      return;
    }
    if (["activity","quote-edit"].includes(form.dataset.form)) {
      const input = form.elements.quote_image;
      const file = input?.files[0];
      if (file) {
        const attachment = quoteImages.get(input);
        requireRule(attachment?.file === file, "กรุณารอให้รูปตัวอย่างแสดงก่อนบันทึก");
        values.image_name = file.name;
        values.image_data_url = attachment.data;
      }
    }
    if (isLiveDatabase()) return saveLiveForm(form,values);
    if (form.dataset.form === "repair") saveRepair(form,values);
    else if (form.dataset.form === "master-operation") saveMasterOperation(form,values);
    else if (["customer-edit","machine-edit"].includes(form.dataset.form)) saveMasterEdit(form,values);
    else if (form.dataset.form === "reopen") saveReopenedRepair(form,values);
    else if (form.dataset.form === "quote-edit") saveQuoteEdit(form,values);
    else if (["record-edit","record-delete"].includes(form.dataset.form)) saveRecordChange(form,values);
    else if (form.dataset.form === "quote-number") saveQuoteNumber(form,values);
    else if (form.dataset.form === "activity") {
      const savedQuote = saveActivity(form,values);
      if (savedQuote?.image_data_url) {
        if (canUploadQuoteToDrive()) uploadQuoteToDrive(savedQuote.repair_id,savedQuote.quotation_id);
        else saveQuoteImageToFolder(savedQuote);
      }
    } else saveSettings(form,values);
  } catch (failure) {
    error.textContent = failure.message;
    error.hidden = false;
  }
});

const validRecordDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
function canManageRecords() {
  return isAdmin() && repairAdminUnlocked() && (!isLiveDatabase() || state.role === "ADMIN");
}
function openRecordEdit(repairId,kind,key) {
  if (!canManageRecords() || !recordKinds[kind]) return;
  const row = findRepair(repairId);
  const [collection,id,label] = recordKinds[kind];
  const item = row?.[collection].find(item => item[id] === key);
  if (!item) return;
  if (kind === "quote") return openQuoteEdit(repairId,key);
  openDialog("แก้ไขข้อมูล",row.srn + " · " + label,
    '<form data-form="record-edit" data-kind="' + kind + '" data-repair="' + esc(repairId) + '" data-key="' + esc(key) + '" data-updated-at="' + esc(row.updated_at || "") + '">' +
    fields([...activityDefinitions(row)[kind],...(kind === "visit" ? [["site_location","สถานที่เข้าบริการ"]] : []),["edit_reason","เหตุผลการแก้ไข","text",true]],{...item,follow_up_required:item.follow_up_required ? "yes" : "no"}) +
    '<button type="button" class="button" data-action="cancel-record">ยกเลิก</button>' + formFooter("บันทึกการแก้ไข") + '</form>');
}
function openRecordDelete(repairId,kind,key) {
  if (!canManageRecords() || (kind !== "repair" && !recordKinds[kind])) return;
  const row = findRepair(repairId);
  if (!row) return;
  const spec = recordKinds[kind];
  const item = kind === "repair" ? row : row[spec[0]].find(item => item[spec[1]] === key);
  if (!item) return;
  const label = kind === "repair" ? "งานซ่อมพร้อม Visit, Attempt และใบเสนอราคาทั้งหมด" : spec[2];
  openDialog("ยืนยันการลบ",row.srn + " · ลบ" + label,
    '<p>รายการจะถูกนำออกจากระบบและรายงาน โดยเก็บประวัติการลบไว้ รูปเดิมใน Google Drive ยังคงอยู่</p>' +
    '<form data-form="record-delete" data-kind="' + kind + '" data-repair="' + esc(repairId) + '" data-key="' + esc(key) + '" data-updated-at="' + esc(row.updated_at || "") + '">' +
    fields([["reason","เหตุผลการลบ","textarea",true],["confirm_srn","พิมพ์ SRN เพื่อยืนยัน","text",true]]) +
    '<button type="button" class="button" data-action="cancel-record">ยกเลิก</button>' + formFooter("ยืนยันลบข้อมูล") + '</form>');
}
function saveRecordChange(form,values) {
  requireRule(canManageRecords(),"กรุณาเข้าสู่ Admin");
  const next = copyState();
  const row = next.repairs.find(item => item.repair_id === form.dataset.repair);
  requireRule(row && (row.updated_at || "") === form.dataset.updatedAt,"มีการแก้ไขงานนี้ กรุณาเปิดฟอร์มใหม่ก่อนบันทึก");
  const kind = form.dataset.kind;
  const spec = recordKinds[kind];
  const item = kind === "repair" ? row : spec && row[spec[0]].find(item => item[spec[1]] === form.dataset.key);
  requireRule(item,"ไม่พบข้อมูลที่เลือก");
  const deleting = form.dataset.form === "record-delete";
  if (deleting) {
    requireRule(values.reason?.trim() && values.confirm_srn === row.srn,"กรุณาระบุเหตุผลและพิมพ์ SRN ให้ตรงกับงาน");
    requireRule(kind !== "visit" || !row.attempts.some(attempt => attempt.visit_id === item.visit_id),"Visit นี้มี Attempt เชื่อมอยู่ กรุณาแก้ไขหรือลบ Attempt ก่อน");
    const audit = R.history("ลบ " + (spec?.[2] || "งานซ่อม"),values.reason,JSON.stringify(item),"");
    if (kind === "repair") {
      (next.deletedRepairs ||= []).push({repair_id:row.repair_id,srn:row.srn,history:[...row.history,audit]});
      next.repairs = next.repairs.filter(job => job !== row);
      selectedId = ""; adminTab = "manage";
    } else { row[spec[0]] = row[spec[0]].filter(record => record !== item); row.history.push(audit); row.updated_at = audit.occurred_at; }
  } else {
    requireRule(values.edit_reason?.trim(),"กรุณาระบุเหตุผลการแก้ไข");
    const changes = Object.fromEntries([...activityDefinitions(row)[kind],...(kind === "visit" ? [["site_location"]] : [])].map(([key]) => [key,String(values[key] || "").trim()]));
    for (const key of kind === "visit" ? ["scheduled_visit_at","actual_visit_at","next_visit_at"] : ["attempt_at"]) requireRule(!changes[key] || validRecordDate(changes[key]),"วันที่ไม่ถูกต้อง");
    if (kind === "visit") {
      requireRule(changes.scheduled_visit_at && Object.hasOwn(next.engineers,changes.visit_engineer_id),"กรุณาระบุวันนัดและช่าง");
      requireRule(["yes","no"].includes(changes.follow_up_required),"กรุณาเลือกว่าต้องเข้าซ้ำหรือไม่");
      requireRule(changes.follow_up_required !== "yes" || changes.next_visit_at,"กรุณาระบุวันนัดครั้งต่อไป");
      changes.follow_up_required = changes.follow_up_required === "yes";
      changes.site_location ||= R.locations[row.current_location_type];
    } else {
      requireRule(changes.attempt_at && changes.actions_taken && Object.hasOwn(next.engineers,changes.engineer_id) && Object.hasOwn(R.locations,changes.location_type) && Object.hasOwn(R.tests,changes.test_result),"กรุณากรอกข้อมูล Attempt ให้ครบ");
      requireRule(!changes.visit_id || row.visits.some(visit => visit.visit_id === changes.visit_id),"Visit ไม่ตรงกับงานนี้");
      requireRule(!changes.next_owner_id || Object.hasOwn(next.engineers,changes.next_owner_id),"ไม่พบช่างผู้รับผิดชอบต่อ");
      requireRule(changes.test_result !== "FAIL" || changes.failure_reason,"ระบุสาเหตุที่ซ่อมไม่สำเร็จ");
      requireRule(changes.failure_reason !== "อื่น ๆ" || changes.failure_note,"ระบุรายละเอียดสาเหตุอื่น ๆ");
    }
    const audit = R.history("แก้ไข " + spec[2],values.edit_reason,JSON.stringify(item),JSON.stringify(changes));
    Object.assign(item,changes); row.history.push(audit); row.updated_at = audit.occurred_at;
  }
  commit(form,next,deleting ? "ลบข้อมูลแล้ว" : "บันทึกการแก้ไขแล้ว");
}

function saveMasterEdit(form,values) {
  const next = copyState();
  const kind = form.dataset.form === "customer-edit" ? "customer" : "machine";
  const id = form.dataset.key;
  const before = masterEditData(next,kind,id);
  requireRule(JSON.stringify(before) === form.dataset.snapshot,"ข้อมูลนี้มีการเปลี่ยนแปลง กรุณาโหลดข้อมูลใหม่และเปิดหน้าต่างแก้ไขอีกครั้ง");
  const reason = String(values.edit_reason || "").trim();
  requireRule(reason,"กรุณาระบุเหตุผลการแก้ไข");
  let changes;
  if (kind === "customer") {
    const name = String(values.customer_name || "").trim();
    requireRule(name,"กรุณาระบุชื่อลูกค้า");
    requireRule(!Object.entries(next.customers).some(([key,value]) => key !== id && lookupKey(value) === lookupKey(name)),"ชื่อลูกค้านี้มีอยู่แล้ว");
    changes = {customer_name:name};
    next.customers[id] = name;
  } else {
    changes = Object.fromEntries(["customer_id","brand","model","serial_number"].map(key => [key,String(values[key] || "").trim()]));
    requireRule(Object.values(changes).every(Boolean),"กรุณากรอกข้อมูลเครื่องให้ครบ");
    requireRule(Object.hasOwn(next.customers,changes.customer_id),"ไม่พบลูกค้าที่เลือก");
    requireRule(!next.machines.some(machine => machine.machine_id !== id && lookupKey(machine.serial_number) === lookupKey(changes.serial_number)),"Serial Number นี้มีอยู่แล้ว");
    const machine = next.machines.find(item => item.machine_id === id);
    requireRule(machine,"ไม่พบเครื่องที่เลือก");
    Object.assign(machine,changes);
  }
  requireRule(JSON.stringify(before.record) !== JSON.stringify(changes),"ยังไม่มีการเปลี่ยนแปลงข้อมูล");
  const oldValue = {record_id:id,...before.record,...(kind === "machine" ? {customer_name:next.customers[before.record.customer_id]} : {})};
  const newValue = {record_id:id,...changes,...(kind === "machine" ? {customer_name:next.customers[changes.customer_id]} : {})};
  const eventType = kind === "customer" ? "แก้ไขข้อมูลลูกค้า" : "แก้ไขทะเบียนเครื่อง";
  for (const [repairId] of before.repairs) {
    const row = next.repairs.find(item => item.repair_id === repairId);
    if (kind === "machine") {
      const {customer_id,...identity} = changes;
      Object.assign(row,identity);
      if (customer_id !== before.record.customer_id) row.customer_id = customer_id;
    }
    const entry = R.history(eventType,reason,JSON.stringify(oldValue),JSON.stringify(newValue));
    row.history.push(entry);
    row.updated_at = new Date(Math.max(Date.now(),(Date.parse(row.updated_at) || 0) + 1)).toISOString();
  }
  if (!before.repairs.length) (next.masterHistory ||= []).push(R.history(eventType,reason,JSON.stringify(oldValue),JSON.stringify(newValue)));
  commit(form,next,"บันทึกการแก้ไขข้อมูลหลักแล้ว");
}

// Search pickers keep record IDs separate from the text the user types.
document.addEventListener("keydown", event => {
  const input = event.target;
  if (input.dataset.keywordInput !== "true" || event.isComposing) return;
  const picker = input.closest(".keyword-picker");
  const list = picker.querySelector(".keyword-results");
  if (event.key === "Escape") { closeKeywordPicker(picker); event.preventDefault(); return; }
  if (!["ArrowDown","ArrowUp","Enter"].includes(event.key)) return;
  if (list.hidden) {
    if (event.key === "Enter") return;
    updateKeywordPicker(input,false);
  }
  const buttons = [...list.querySelectorAll("button")];
  if (!buttons.length) { if (event.key === "Enter") event.preventDefault(); return; }
  event.preventDefault();
  let index = Number(picker.dataset.activeIndex ?? -1);
  if (event.key === "Enter") return selectKeywordOption(buttons[Math.max(0,index)]);
  index = event.key === "ArrowDown" ? (index + 1) % buttons.length : (index <= 0 ? buttons.length - 1 : index - 1);
  picker.dataset.activeIndex = String(index);
  buttons.forEach((button,i) => button.setAttribute("aria-selected",String(i === index)));
  input.setAttribute("aria-activedescendant",buttons[index].id);
  buttons[index].scrollIntoView({block:"nearest"});
});
document.addEventListener("focusout", event => {
  const picker = event.target.closest(".keyword-picker");
  if (picker && !picker.contains(event.relatedTarget)) closeKeywordPicker(picker);
});
function saveMasterOperation(form,values) {
  const next = copyState(), operation = form.dataset.operation, kind = operation.split("-")[0], id = form.dataset.key;
  requireRule(Object.hasOwn(masterOperationTitles,operation),"ไม่รองรับคำสั่งนี้");
  const before = masterManagementSnapshot(next,kind,id);
  requireRule(before.record && (kind !== "customer" || before.record.customer_name !== undefined),"ไม่พบข้อมูลหลัก");
  requireRule(JSON.stringify(before) === form.dataset.snapshot,"ข้อมูลนี้มีการเปลี่ยนแปลง กรุณาโหลดข้อมูลใหม่และเปิดหน้าต่างอีกครั้ง");
  const reason = String(values.edit_reason || "").trim(), name = kind === "customer" ? before.record.customer_name : before.record.serial_number;
  requireRule(reason,"กรุณาระบุเหตุผล");
  requireRule(String(values.confirm_name || "").trim() === name,"ชื่อหรือ Serial Number ที่ยืนยันไม่ตรงกับรายการ");
  const restore = operation.endsWith("-restore"), retire = operation.endsWith("-retire");
  requireRule(restore ? !before.active : before.active,restore ? "รายการนี้เปิดใช้งานอยู่แล้ว" : "รายการนี้ปิดใช้งานแล้ว");
  const machine = next.machines.find(row => row.machine_id === id);
  const target = String(values.target_customer_id || "").trim();
  if (["customer-merge","machine-transfer"].includes(operation)) {
    requireRule(activeCustomer(next,target),"กรุณาเลือกลูกค้าปลายทางที่เปิดใช้งาน");
    requireRule(target !== (kind === "customer" ? id : machine.customer_id),"กรุณาเลือกลูกค้ารายอื่น");
  }
  const oldValue = {record_id:id,...before.record,active:before.active};
  let changes = {};
  if (operation === "customer-merge") {
    changes = {target_customer_id:target,target_customer_name:next.customers[target],active:false,machine_ids:before.machines.map(row => row[0])};
    next.machines.filter(row => row.customer_id === id).forEach(row => { row.customer_id = target; });
    next.repairs.filter(row => row.customer_id === id).forEach(row => {
      row.customer_id = target;
      row.history.push(R.history(masterOperationTitles[operation],reason,JSON.stringify(oldValue),JSON.stringify(changes)));
      row.updated_at = new Date(Math.max(Date.now(),(Date.parse(row.updated_at) || 0) + 1)).toISOString();
    });
  } else if (operation === "machine-transfer") {
    requireRule(validRecordDate(values.transferred_at) && values.transferred_at <= R.today,"วันที่โอนต้องเป็นวันที่ถูกต้องและไม่เกินวันนี้");
    changes = {customer_id:target,customer_name:next.customers[target],transferred_at:values.transferred_at,serial_number:machine.serial_number};
    oldValue.customer_name = next.customers[machine.customer_id];
    machine.customer_id = target;
  } else if (retire) {
    requireRule(!before.repairs.length && (kind !== "customer" || !before.machines.length),"รายการนี้มีงานซ่อมหรือเครื่องอ้างอิงอยู่ กรุณารวมลูกค้าหรือโอนเจ้าของเครื่องแทน");
    changes = {active:false};
  } else if (restore) {
    if (kind === "customer") requireRule(!Object.entries(next.customers).some(([key,label]) => key !== id && activeCustomer(next,key) && lookupKey(label) === lookupKey(name)),"ชื่อนี้มีรายการที่เปิดใช้งานอยู่แล้ว");
    else requireRule(activeCustomer(next,machine.customer_id),"กรุณาเปิดใช้งานลูกค้าเจ้าของเครื่องก่อน");
    changes = {active:true};
  }
  if (kind === "customer") {
    if (restore) next.inactiveCustomers = (next.inactiveCustomers || []).filter(key => key !== id);
    else next.inactiveCustomers = [...new Set([...(next.inactiveCustomers || []),id])];
  } else if (retire || restore) machine.active = restore;
  (next.masterHistory ||= []).push(R.history(masterOperationTitles[operation],reason,JSON.stringify(oldValue),JSON.stringify(changes)));
  commit(form,next,"บันทึก" + masterOperationTitles[operation] + "แล้ว");
}
