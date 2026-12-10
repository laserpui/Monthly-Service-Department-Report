function saveRepairDatabase(request) {
  const email = repairUserEmail_();
  repairCheck_(request && typeof request.requestId === 'string' && /^[A-Za-z0-9-]{8,100}$/.test(request.requestId),'รหัสคำขอไม่ถูกต้อง');
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const db = readRepairDatabase_();
    const role = repairUserRole_(db,email);
    repairCheck_(role === 'ADMIN','บัญชีนี้ไม่มีสิทธิ์บันทึก');
    requireRepairAdminSession_(request.adminToken,email);
    const prior = db.Request_Log.rows.find(row => row.request_id === request.requestId);
    if (prior) {
      repairCheck_(prior.actor === email && prior.operation === request.operation,'รหัสคำขอซ้ำ');
      return repairClientState_(db,role);
    }

    const writes = [];
    const now = new Date().toISOString();
    const ctx = { db,writes,now,email };
    const values = request.values || {};
    const op = request.operation;
    let affectedRepairId = request.repairId || '';
    if (op === 'create') {
      affectedRepairId = saveRepairRecord_(ctx,values,null);
    } else if (['edit','progress','visit','attempt','transfer','quote','quote-number','quote-edit','visit-edit','attempt-edit','repair-delete','visit-delete','attempt-delete','quote-delete','close','reopen'].includes(op)) {
      const row = db.Repair_Master.rows.find(item => item.repair_id === request.repairId);
      repairCheck_(row,'ไม่พบงานซ่อม');
      repairCheck_(String(row.updated_at || '') === String(request.updatedAt || ''),'มีการแก้ไขงานนี้จากอีกหน้าจอ กรุณาโหลดข้อมูลใหม่ก่อนบันทึก');
      ctx.now = new Date(Math.max(Date.parse(now),(Date.parse(row.updated_at) || 0) + 1)).toISOString();
      if (op === 'edit') saveRepairRecord_(ctx,values,row);
      else if (op.endsWith('-delete')) deleteRepairData_(ctx,op,row,values,request);
      else if (op === 'reopen') reopenRepairRecord_(ctx,values,row);
      else saveRepairActivity_(ctx,op,row,values,request);
    } else if (['customer-merge','customer-retire','machine-transfer','machine-retire','customer-restore','machine-restore'].includes(op)) {
      saveRepairMasterOperation_(ctx,op,values);
    } else if (['customer-edit','machine-edit'].includes(op)) {
      saveRepairMasterEdit_(ctx,op,values);
    } else {
      saveRepairSettings_(ctx,op,values);
    }
    repairAppend_(writes,db.Request_Log,{
      request_id:request.requestId,operation:op,actor:email,created_at:now,
      result_json:JSON.stringify({ repair_id:affectedRepairId,quotation_id:request.quoteId || '' })
    });
    Sheets.Spreadsheets.batchUpdate({requests:writes},REPAIR_DATABASE_ID_);
    return repairClientState_(readRepairDatabase_(),role);
  } finally {
    lock.releaseLock();
  }
}

function repairText_(values,key,required = false) {
  const value = values[key];
  repairCheck_(value == null || typeof value === 'string' || typeof value === 'number','ข้อมูลไม่ถูกต้องใน ' + key);
  const text = String(value ?? '').trim();
  repairCheck_((!required || text) && text.length <= 10000,'กรุณาตรวจข้อมูล ' + key);
  return text;
}

function repairFields_(values,fields) {
  return Object.fromEntries(fields.split(' ').filter(key => Object.hasOwn(values,key)).map(key => [key,repairText_(values,key)]));
}

function repairEnum_(values,key,choices) {
  const text = repairText_(values,key,true);
  repairCheck_(choices.includes(text),'ตัวเลือกไม่ถูกต้องใน ' + key);
  return text;
}

function validRepairDay_(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !isNaN(date.getTime()) && date.toISOString().slice(0,10) === value;
}

function repairDay_(values,key,required = false) {
  const text = repairText_(values,key,required);
  repairCheck_(!text || validRepairDay_(text),'วันที่ไม่ถูกต้องใน ' + key);
  return text;
}

function repairClosingFields_(values,closing) {
  const changes = repairFields_(values,'final_outcome close_note service_report_url');
  const url = changes.service_report_url;
  repairCheck_(!url || /^https?:\/\/[^\s]+$/i.test(url),'ลิงก์รายงานต้องขึ้นต้นด้วย http:// หรือ https://');
  for (const key of ['repair_completed_at','returned_to_customer_at']) {
    if (closing || Object.hasOwn(values,key)) changes[key] = repairDay_(values,key,closing && key === 'repair_completed_at');
  }
  if (closing) {
    changes.final_outcome = repairText_(values,'final_outcome',true);
    changes.close_note = repairText_(values,'close_note',true);
    changes.service_report_url = url || '';
  }
  if (closing || Object.hasOwn(values,'test_result')) {
    const result = repairText_(values,'test_result',closing);
    repairCheck_(!result || REPAIR_TESTS_.includes(result),'ตัวเลือกไม่ถูกต้องใน test_result');
    changes.test_result = result;
  }
  return changes;
}

function validateRepairCompletion_(completed,reported,now) {
  const today = Utilities.formatDate(new Date(now),'Asia/Bangkok','yyyy-MM-dd');
  const reportedDay = Utilities.formatDate(new Date(reported),'Asia/Bangkok','yyyy-MM-dd');
  repairCheck_(completed >= reportedDay && completed <= today,'วันที่ซ่อมเสร็จต้องอยู่ระหว่างวันที่รับแจ้งถึงวันนี้');
}

function repairEngineer_(db,values,key,required = false) {
  const id = repairText_(values,key,required);
  repairCheck_(!id || db.Technicians.rows.some(row => row.technician_id === id),'ไม่พบช่างที่เลือก');
  return id;
}

const repairMasterActive_ = row => Boolean(row) && !/^(false|no|0)$/i.test(String(row.active));
const repairKey_ = value => String(value ?? '').trim().normalize('NFC').toLowerCase();
const repairId_ = prefix => prefix + '-' + Utilities.getUuid();

function findRepairCustomer_(db,name,machine,row) {
  const matches = db.Customers.rows.filter(item => repairKey_(item.customer_name) === repairKey_(name) && (repairMasterActive_(item) || item.customer_id === row?.customer_id));
  return matches.find(item => item.customer_id === machine?.customer_id) ||
    matches.find(item => item.customer_id === row?.customer_id) || matches[0];
}

function saveRepairRecord_(ctx,values,row) {
  const { db,writes,now,email } = ctx;
  const today = Utilities.formatDate(new Date(),'Asia/Bangkok','yyyy-MM-dd');
  const srn = repairText_(values,'srn',true);
  const reported = repairDay_(values,'reported_at',true);
  repairCheck_(reported <= today,'วันที่รับแจ้งต้องไม่เกินวันนี้');
  repairCheck_(!db.Repair_Master.rows.some(item => item.repair_id !== row?.repair_id && repairKey_(item.srn) === repairKey_(srn)),'เลขที่ SRN นี้มีอยู่แล้ว');
  const customerName = repairText_(values,'customer_name',true);
  const serial = repairText_(values,'serial_number');
  const brand = repairText_(values,'brand',true);
  const model = repairText_(values,'model',true);
  const assignedEngineer = Object.hasOwn(values,'assigned_engineer_id') ? repairEngineer_(db,values,'assigned_engineer_id') : row?.assigned_engineer_id || '';
  const previousSecondary = row ? repairSecondaryEngineer_(db.Repair_History.rows.filter(event => event.repair_id === row.repair_id)) : '';
  const secondaryEngineer = Object.hasOwn(values,'secondary_engineer_id') ? repairEngineer_(db,values,'secondary_engineer_id') : previousSecondary;
  repairCheck_(!secondaryEngineer || assignedEngineer,'กรุณาเลือกช่างผู้รับผิดชอบคนแรกก่อน');
  repairCheck_(!secondaryEngineer || secondaryEngineer !== assignedEngineer,'ช่างผู้รับผิดชอบทั้งสองคนต้องเป็นคนละคน');
  const existingMachine = serial ? db.Machines.rows.find(item => repairKey_(item.serial_number) === repairKey_(serial)) : null;
  const customer = findRepairCustomer_(db,customerName,existingMachine,row);
  const customerId = customer?.customer_id || repairId_('CUS');
  repairCheck_(!existingMachine || (repairMasterActive_(existingMachine) && existingMachine.customer_id === customerId) || (row && row.machine_id === existingMachine.machine_id && row.customer_id === customerId),'Serial Number นี้อยู่ในข้อมูลของลูกค้ารายอื่น');
  if (!customer) repairAppend_(writes,db.Customers,{customer_id:customerId,customer_name:customerName,active:true});
  const machineId = serial ? existingMachine?.machine_id || repairId_('MCH') : '';
  const serial_number = existingMachine?.serial_number || serial;
  if (serial && !existingMachine) repairAppend_(writes,db.Machines,{machine_id:machineId,customer_id:customerId,brand,model,serial_number,active:true});

  const base = {
    srn,reported_at:reported,customer_id:customerId,machine_id:machineId,brand,model,serial_number,
    initial_service_type:repairEnum_(values,'initial_service_type',REPAIR_TYPES_),
    current_location_type:repairEnum_(values,'current_location_type',REPAIR_LOCATIONS_),
    issue_description:repairText_(values,'issue_description',true),
    assigned_engineer_id:assignedEngineer,
    priority:repairEnum_(values,'priority',['CRITICAL','HIGH','MEDIUM','LOW']),
    ...repairFields_(values,'storage_location received_by'),updated_at:now,updated_by:email
  };
  for (const key of ['received_at_company_at','repair_started_at','returned_to_customer_at']) {
    if (Object.hasOwn(values,key)) base[key] = repairDay_(values,key);
  }
  if (row) {
    const reason = repairText_(values,'edit_reason',true);
    if (row.status === 'CLOSED') {
      Object.assign(base,repairClosingFields_(values,false));
      const completed = base.repair_completed_at ?? row.repair_completed_at;
      repairCheck_(!row.repair_completed_at || completed,'กรุณาระบุวันที่ซ่อมเสร็จ');
      if (completed) {
        const completedDay = Utilities.formatDate(new Date(completed),'Asia/Bangkok','yyyy-MM-dd');
        validateRepairCompletion_(completedDay,reported,now);
      } else if (row.closed_at) {
        const closedDay = Utilities.formatDate(new Date(row.closed_at),'Asia/Bangkok','yyyy-MM-dd');
        repairCheck_(reported <= closedDay,'วันที่รับแจ้งต้องไม่หลังวันปิดงาน');
      }
    }
    const keys = Object.keys(base).filter(key => !['updated_at','updated_by'].includes(key) && String(row[key] ?? '') !== String(base[key]));
    repairUpdate_(writes,db.Repair_Master,row,base);
    if (secondaryEngineer !== previousSecondary) repairHistory_(ctx,row.repair_id,REPAIR_SECONDARY_ENGINEER_EVENT_,reason,previousSecondary,secondaryEngineer);
    if (keys.includes('current_location_type')) repairHistory_(ctx,row.repair_id,'ย้ายสถานที่',reason,row.current_location_type,base.current_location_type);
    repairHistory_(ctx,row.repair_id,'แก้ไขข้อมูลงาน',reason,
      JSON.stringify(Object.fromEntries(keys.map(key => [key,row[key] ?? '']))),
      JSON.stringify(Object.fromEntries(keys.map(key => [key,base[key]]))));
  } else {
    const year = today.slice(0,4);
    const number = Math.max(0,...[...db.Repair_Master.rows,...db.Repair_History.rows].map(item => {
      const match = String(item.repair_id).match(/^REP-(\d{4})-(\d+)$/);
      return match?.[1] === year ? Number(match[2]) : 0;
    })) + 1;
    const id = 'REP-' + year + '-' + String(number).padStart(5,'0');
    const status = repairEnum_(values,'status',REPAIR_STATUS_.filter(code => code !== 'CLOSED'));
    repairAppend_(writes,db.Repair_Master,{...base,repair_id:id,status,created_at:now,created_by:email});
    repairHistory_(ctx,id,'เปิดงาน','รับแจ้งซ่อม','',status);
    if (secondaryEngineer) repairHistory_(ctx,id,REPAIR_SECONDARY_ENGINEER_EVENT_,'เปิดงาน','',secondaryEngineer);
    return id;
  }
}

function repairHistory_(ctx,id,type,note,oldValue = '',newValue = '') {
  repairAppend_(ctx.writes,ctx.db.Repair_History,{
    event_id:repairId_('EVT'),repair_id:id,occurred_at:ctx.now,actor:ctx.email,event_type:type,note,
    old_value:oldValue,new_value:newValue
  });
}

function reopenRepairRecord_(ctx,values,row) {
  repairCheck_(row.status === 'CLOSED','กรุณาเลือกงานที่ปิดแล้ว');
  const status = repairEnum_(values,'status',REPAIR_STATUS_.filter(code => code !== 'CLOSED'));
  const fields = ['closed_at','repair_completed_at','test_result','final_outcome','close_note','service_report_url'];
  const previous = Object.fromEntries(fields.map(key => [key,row[key] ?? '']));
  const reset = Object.fromEntries(fields.map(key => [key,'']));
  repairUpdate_(ctx.writes,ctx.db.Repair_Master,row,{...reset,status,updated_at:ctx.now,updated_by:ctx.email});
  repairHistory_(ctx,row.repair_id,'เปิดงานอีกครั้ง','กลับมาดำเนินการต่อ',
    JSON.stringify({status:row.status,...previous,returned_to_customer_at:row.returned_to_customer_at || ''}),status);
}

function saveRepairActivity_(ctx,op,row,values,request) {
  const {db,writes,now,email} = ctx;
  const id = row.repair_id;
  repairCheck_(row.status !== 'CLOSED' || ['quote-edit','visit-edit','attempt-edit'].includes(op),'งานนี้ปิดแล้ว');
  const changes = {updated_at:now,updated_by:email};
  const created = {repair_id:id,created_at:now,created_by:email};
  if (op === 'progress') {
    const status = repairEnum_(values,'status',REPAIR_STATUS_.filter(code => code !== 'CLOSED'));
    Object.assign(changes,repairFields_(values,'hold_reason next_action'),{status});
    repairHistory_(ctx,id,status === row.status ? 'บันทึกความคืบหน้า' : 'เปลี่ยนสถานะ',repairText_(values,'note',true),row.status,status);
  } else if (op === 'transfer') {
    const location = repairEnum_(values,'current_location_type',REPAIR_LOCATIONS_);
    repairCheck_(location !== row.current_location_type,'กรุณาเลือกสถานที่ใหม่');
    changes.current_location_type = location;
    repairHistory_(ctx,id,'ย้ายสถานที่',repairText_(values,'note',true),row.current_location_type,location);
  } else if (op === 'visit' || op === 'visit-edit') {
    const locations = {IN_HOUSE:'In-House',ON_SITE:'On-Site',FACTORY:'โรงงาน',OTHER:'อื่น ๆ'};
    const currentLocation = Object.hasOwn(locations,row.current_location_type) ? locations[row.current_location_type] : 'ไม่ระบุสถานที่';
    const location = repairText_(values,'site_location') || currentLocation;
    const date = repairDay_(values,'scheduled_visit_at',true);
    const followup = repairEnum_(values,'follow_up_required',['yes','no']) === 'yes';
    saveRepairChild_(ctx,db.Service_Visits,op,request,values,{
      ...created,visit_id:repairId_('VIS'),scheduled_visit_at:date,actual_visit_at:repairDay_(values,'actual_visit_at'),
      site_location:location,visit_engineer_id:repairEngineer_(db,values,'visit_engineer_id',true),
      visit_findings:repairText_(values,'visit_findings'),follow_up_required:followup,next_visit_at:repairDay_(values,'next_visit_at',followup)
    });
    if (op === 'visit') repairHistory_(ctx,id,'เพิ่มการเข้าบริการ',location + ' · ' + date);
  } else if (op === 'attempt' || op === 'attempt-edit') {
    const result = repairEnum_(values,'test_result',REPAIR_TESTS_);
    const reason = repairText_(values,'failure_reason',result === 'FAIL');
    const visit = repairText_(values,'visit_id');
    repairCheck_(!visit || db.Service_Visits.rows.some(item => item.visit_id === visit && item.repair_id === id),'ครั้งเข้าบริการไม่ตรงกับงานนี้');
    const number = Math.max(0,...db.Repair_Attempts.rows.filter(item=>item.repair_id===id).map(item=>Number(item.attempt_no)||0)) + 1;
    const work = repairText_(values,'actions_taken',true);
    saveRepairChild_(ctx,db.Repair_Attempts,op,request,values,{
      ...created,attempt_id:repairId_('ATT'),attempt_no:number,visit_id:visit,attempt_at:repairDay_(values,'attempt_at',true),
      engineer_id:repairEngineer_(db,values,'engineer_id',true),location_type:repairEnum_(values,'location_type',REPAIR_LOCATIONS_),
      ...repairFields_(values,'symptom_before parts_replaced remaining_symptom next_action'),
      actions_taken:work,test_result:result,failure_reason:reason,failure_note:repairText_(values,'failure_note',reason === 'อื่น ๆ'),
      next_owner_id:repairEngineer_(db,values,'next_owner_id')
    });
    if (op === 'attempt') repairHistory_(ctx,id,'เพิ่มรอบการซ่อม','ครั้งที่ ' + number + ' · ' + result + '\n' + work);
  } else if (op === 'quote') {
    const number = repairText_(values,'quotation_number');
    const amount = Number(repairText_(values,'quoted_amount_thb',true));
    repairCheck_(Number.isFinite(amount) && amount >= 0 && amount <= 1e12,'จำนวนเงินไม่ถูกต้อง');
    const date = repairDay_(values,'quoted_at');
    const nextQuote = {
      ...created,quotation_id:'QUO-' + request.requestId,quotation_number:number,quoted_at:date,quoted_amount_thb:amount,
      ...repairFields_(values,'quotation_status rejection_reason'),decision_at:repairDay_(values,'decision_at'),updated_at:now,updated_by:email
    };
    if (values.image_data_url) {
      const image = storeQuotationImage_({
        uploadId:nextQuote.quotation_id,srn:row.srn,customer:db.Customers.rows.find(item=>item.customer_id===row.customer_id)?.customer_name,
        date,source:values.image_data_url
      });
      nextQuote.image_drive_id = image.id;
      nextQuote.image_drive_path = image.path;
    }
    repairAppend_(writes,db.Quotations,nextQuote);
    repairHistory_(ctx,id,'เพิ่มใบเสนอราคา',number || 'ยังไม่ระบุเลขใบเสนอราคา');
  } else if (op === 'quote-edit') {
    const quote = db.Quotations.rows.find(item => item.quotation_id === request.quoteId && item.repair_id === id);
    repairCheck_(quote,'ไม่พบใบเสนอราคาในงานนี้');
    const fields = ['quotation_number','quoted_at','quoted_amount_thb','quotation_status','decision_at','rejection_reason','image_drive_id','image_drive_path'];
    const previous = Object.fromEntries(fields.map(key => [key,quote[key] || '']));
    const updated = {quotation_status:repairText_(values,'quotation_status'),decision_at:repairDay_(values,'decision_at'),rejection_reason:repairText_(values,'rejection_reason')};
    if (Object.hasOwn(values,'quotation_number')) updated.quotation_number = repairText_(values,'quotation_number');
    if (Object.hasOwn(values,'quoted_at')) updated.quoted_at = repairDay_(values,'quoted_at');
    if (Object.hasOwn(values,'quoted_amount_thb')) {
      const amount = Number(repairText_(values,'quoted_amount_thb',true));
      repairCheck_(Number.isFinite(amount) && amount >= 0 && amount <= 1e12,'จำนวนเงินไม่ถูกต้อง');
      updated.quoted_amount_thb = amount;
    }
    if (values.image_data_url) {
      const image = storeQuotationImage_({uploadId:'QUO-' + request.requestId,srn:row.srn,customer:db.Customers.rows.find(item=>item.customer_id===row.customer_id)?.customer_name,date:updated.quoted_at ?? quote.quoted_at,source:values.image_data_url});
      updated.image_drive_id = image.id;
      updated.image_drive_path = image.path;
    }
    repairUpdate_(writes,db.Quotations,quote,{...updated,updated_at:now,updated_by:email});
    repairHistory_(ctx,id,'แก้ไขใบเสนอราคา',quote.quotation_number || 'ยังไม่ระบุเลขใบเสนอราคา',JSON.stringify(previous),JSON.stringify(updated));
  } else if (op === 'quote-number') {
    const quote = db.Quotations.rows.find(item => item.quotation_id === request.quoteId && item.repair_id === id);
    repairCheck_(quote && !quote.quotation_number,'ไม่พบใบเสนอราคาที่ยังรอเลข');
    const number = repairText_(values,'quotation_number',true);
    repairUpdate_(writes,db.Quotations,quote,{quotation_number:number,updated_at:now,updated_by:email});
    repairHistory_(ctx,id,'กรอกเลขใบเสนอราคา',number);
  } else if (op === 'close') {
    Object.assign(changes,repairClosingFields_(values,true),{status:'CLOSED',closed_at:now});
    validateRepairCompletion_(changes.repair_completed_at,row.reported_at,now);
    repairHistory_(ctx,id,'ปิดงาน',changes.close_note,row.status,'CLOSED');
  }
  repairUpdate_(writes,db.Repair_Master,row,changes);
}

function saveRepairSettings_(ctx,op,values) {
  const {db,writes} = ctx;
  const setting = (key,value) => {
    const row = db.Settings.rows.find(item=>item.config_key===key);
    if (row) repairUpdate_(writes,db.Settings,row,{config_value:value});
    else repairAppend_(writes,db.Settings,{config_key:key,config_value:value});
  };
  if (op === 'thresholds') {
    const levels = ['watch','repeated','manager','critical'].map(key=>Number(repairText_(values,key,true)));
    repairCheck_(levels.every((value,index)=>Number.isSafeInteger(value)&&value>(levels[index-1]||0)),'เกณฑ์ต้องเป็นจำนวนเต็มและเรียงจากน้อยไปมาก');
    ['watch_threshold','repeated_failure_threshold','manager_threshold','critical_threshold'].forEach((key,index)=>setting(key,levels[index]));
  } else if (op === 'status-label') {
    setting('status_label:' + repairEnum_(values,'code',REPAIR_STATUS_),repairText_(values,'label',true));
  } else if (op === 'engineer') {
    repairAppend_(writes,db.Technicians,{technician_id:repairId_('TEC'),display_name:repairText_(values,'name',true),active:true});
  } else if (op === 'customer') {
    const name = repairText_(values,'name',true);
    repairCheck_(!findRepairCustomer_(db,name),'ชื่อลูกค้านี้มีอยู่แล้ว');
    repairAppend_(writes,db.Customers,{customer_id:repairId_('CUS'),customer_name:name,active:true});
  } else if (op === 'machine') {
    const customer = repairText_(values,'customer_id',true);
    const serial = repairText_(values,'serial_number',true);
    repairCheck_(db.Customers.rows.some(item=>item.customer_id===customer && repairMasterActive_(item)),'ไม่พบลูกค้าที่เลือก');
    repairCheck_(!db.Machines.rows.some(item=>repairKey_(item.serial_number)===repairKey_(serial)),'Serial Number นี้มีอยู่แล้ว');
    repairAppend_(writes,db.Machines,{
      machine_id:repairId_('MCH'),customer_id:customer,serial_number:serial,
      brand:repairText_(values,'brand',true),model:repairText_(values,'model',true),active:true
    });
  } else throw new Error('ไม่รองรับคำสั่งนี้');
}

// Clear cells in place to preserve row indexes within the atomic batch.
function clearRepairRow_(ctx,table,row) {
  repairUpdate_(ctx.writes,table,row,Object.fromEntries(table.header.map(key => [key,''])));
}
function saveRepairChild_(ctx,table,op,request,values,data) {
  if (!op.endsWith('-edit')) return repairAppend_(ctx.writes,table,data);
  const key = op === 'visit-edit' ? 'visit_id' : 'attempt_id';
  const old = table.rows.find(item => item[key] === request.quoteId && item.repair_id === data.repair_id);
  repairCheck_(old,'ไม่พบข้อมูลในงานนี้');
  const reason = repairText_(values,'edit_reason',true);
  const changes = Object.fromEntries(Object.entries(data).filter(([name]) => ![key,'attempt_no','repair_id','created_at','created_by'].includes(name)));
  repairUpdate_(ctx.writes,table,old,changes);
  repairHistory_(ctx,data.repair_id,op === 'visit-edit' ? 'แก้ไข Visit' : 'แก้ไข Attempt',reason,JSON.stringify(repairRecord_(old)),JSON.stringify(changes));
}
function deleteRepairData_(ctx,op,row,values,request) {
  const reason = repairText_(values,'reason',true);
  repairCheck_(repairText_(values,'confirm_srn',true) === row.srn,'กรุณาพิมพ์ SRN ให้ตรงกับงาน');
  const definitions = {'visit-delete':['Service_Visits','visit_id','Visit'],'attempt-delete':['Repair_Attempts','attempt_id','Attempt'],'quote-delete':['Quotations','quotation_id','ใบเสนอราคา']};
  if (op === 'repair-delete') {
    const snapshot = {repair:repairRecord_(row)};
    for (const name of ['Service_Visits','Repair_Attempts','Quotations','Spare_Parts']) {
      if (!ctx.db[name]) continue;
      const children = ctx.db[name].rows.filter(item => item.repair_id === row.repair_id);
      snapshot[name] = children.map(repairRecord_);
      children.forEach(item => clearRepairRow_(ctx,ctx.db[name],item));
    }
    repairHistory_(ctx,row.repair_id,'ลบงานซ่อม',reason,JSON.stringify(snapshot),'');
    clearRepairRow_(ctx,ctx.db.Repair_Master,row);
  } else {
    const [name,key,label] = definitions[op];
    const item = ctx.db[name].rows.find(item => item[key] === request.quoteId && item.repair_id === row.repair_id);
    repairCheck_(item,'ไม่พบข้อมูลในงานนี้');
    if (op === 'visit-delete') repairCheck_(!ctx.db.Repair_Attempts.rows.some(attempt => attempt.visit_id === item.visit_id),'Visit นี้มี Attempt เชื่อมอยู่ กรุณาแก้ไขหรือลบ Attempt ก่อน');
    repairHistory_(ctx,row.repair_id,'ลบ ' + label,reason,JSON.stringify(repairRecord_(item)),'');
    clearRepairRow_(ctx,ctx.db[name],item);
    repairUpdate_(ctx.writes,ctx.db.Repair_Master,row,{updated_at:ctx.now,updated_by:ctx.email});
  }
}

function repairMasterSnapshot_(db,kind,id) {
  const customer = db.Customers.rows.find(item => item.customer_id === id);
  const machine = db.Machines.rows.find(item => item.machine_id === id);
  const record = kind === 'customer' ? customer && {customer_name:customer.customer_name} :
    machine && Object.fromEntries(['customer_id','brand','model','serial_number'].map(key => [key,machine[key] || '']));
  const repairs = db.Repair_Master.rows.filter(row => kind === 'customer' ? row.customer_id === id : row.machine_id === id);
  return {record,repairs:repairs.map(row => [row.repair_id,row.updated_at || '']).sort((a,b) => a[0].localeCompare(b[0]))};
}
function saveRepairMasterEdit_(ctx,op,values) {
  const {db,writes,email} = ctx;
  const kind = op === 'customer-edit' ? 'customer' : 'machine';
  const id = repairText_(values,'record_id',true);
  const before = repairMasterSnapshot_(db,kind,id);
  repairCheck_(before.record,'ไม่พบข้อมูลหลักที่เลือก');
  // Snapshot can be larger than a normal text field when many repairs are linked.
  repairCheck_(typeof values.expected_snapshot === 'string' && JSON.stringify(before) === values.expected_snapshot,
    'ข้อมูลนี้มีการเปลี่ยนแปลง กรุณาโหลดข้อมูลใหม่และเปิดหน้าต่างแก้ไขอีกครั้ง');
  const reason = repairText_(values,'edit_reason',true);
  let changes;
  if (kind === 'customer') {
    const name = repairText_(values,'customer_name',true);
    repairCheck_(!db.Customers.rows.some(item => item.customer_id !== id && repairKey_(item.customer_name) === repairKey_(name) && repairMasterActive_(item)),'ชื่อลูกค้านี้มีอยู่แล้ว');
    changes = {customer_name:name};
    repairUpdate_(writes,db.Customers,db.Customers.rows.find(item => item.customer_id === id),changes);
  } else {
    changes = Object.fromEntries(['customer_id','brand','model','serial_number'].map(key => [key,repairText_(values,key,true)]));
    repairCheck_(db.Customers.rows.some(item => item.customer_id === changes.customer_id),'ไม่พบลูกค้าที่เลือก');
    repairCheck_(!db.Machines.rows.some(item => item.machine_id !== id && repairKey_(item.serial_number) === repairKey_(changes.serial_number)),'Serial Number นี้มีอยู่แล้ว');
    repairUpdate_(writes,db.Machines,db.Machines.rows.find(item => item.machine_id === id),changes);
  }
  repairCheck_(JSON.stringify(before.record) !== JSON.stringify(changes),'ยังไม่มีการเปลี่ยนแปลงข้อมูล');
  const customerName = customerId => db.Customers.rows.find(item => item.customer_id === customerId)?.customer_name || '';
  const oldValue = {record_id:id,...before.record,...(kind === 'machine' ? {customer_name:customerName(before.record.customer_id)} : {})};
  const newValue = {record_id:id,...changes,...(kind === 'machine' ? {customer_name:customerName(changes.customer_id)} : {})};
  const eventType = kind === 'customer' ? 'แก้ไขข้อมูลลูกค้า' : 'แก้ไขทะเบียนเครื่อง';
  for (const [repairId] of before.repairs) {
    const row = db.Repair_Master.rows.find(item => item.repair_id === repairId);
    const updatedAt = new Date(Math.max(Date.parse(ctx.now),(Date.parse(row.updated_at) || 0) + 1)).toISOString();
    const identity = kind === 'machine' ? {...changes} : {};
    if (kind === 'machine' && changes.customer_id === before.record.customer_id) delete identity.customer_id;
    repairUpdate_(writes,db.Repair_Master,row,{...identity,updated_at:updatedAt,updated_by:email});
    repairHistory_(ctx,repairId,eventType,reason,JSON.stringify(oldValue),JSON.stringify(newValue));
  }
  if (!before.repairs.length) repairHistory_(ctx,'',eventType,reason,JSON.stringify(oldValue),JSON.stringify(newValue));
}

function repairMasterManagementSnapshot_(db,kind,id) {
  const before = repairMasterSnapshot_(db,kind,id);
  return {...before,
    active:repairMasterActive_((kind === 'customer' ? db.Customers.rows : db.Machines.rows).find(row => row[kind === 'customer' ? 'customer_id' : 'machine_id'] === id)),
    machines:db.Machines.rows.filter(row => kind === 'customer' ? row.customer_id === id : row.machine_id === id)
      .map(row => [row.machine_id,row.customer_id,row.brand || '',row.model || '',row.serial_number || '',repairMasterActive_(row)]).sort((a,b) => a[0].localeCompare(b[0])),
    customers:db.Customers.rows.map(row => [row.customer_id,row.customer_name,repairMasterActive_(row)]).sort((a,b) => a[0].localeCompare(b[0]))};
}
function saveRepairMasterOperation_(ctx,operation,values) {
  const {db,writes,email} = ctx, kind = operation.split('-')[0];
  const id = repairText_(values,'record_id',true), before = repairMasterManagementSnapshot_(db,kind,id);
  repairCheck_(before.record,'ไม่พบข้อมูลหลัก');
  repairCheck_(typeof values.expected_snapshot === 'string' && JSON.stringify(before) === values.expected_snapshot,'ข้อมูลนี้มีการเปลี่ยนแปลง กรุณาโหลดข้อมูลใหม่และเปิดหน้าต่างอีกครั้ง');
  const reason = repairText_(values,'edit_reason',true), name = kind === 'customer' ? before.record.customer_name : before.record.serial_number;
  repairCheck_(repairText_(values,'confirm_name',true) === name,'ชื่อหรือ Serial Number ที่ยืนยันไม่ตรงกับรายการ');
  const restore = operation.endsWith('-restore'), retire = operation.endsWith('-retire');
  repairCheck_(restore ? !before.active : before.active,restore ? 'รายการนี้เปิดใช้งานอยู่แล้ว' : 'รายการนี้ปิดใช้งานแล้ว');
  const machine = db.Machines.rows.find(row => row.machine_id === id), customer = db.Customers.rows.find(row => row.customer_id === id);
  const target = repairText_(values,'target_customer_id'), targetCustomer = db.Customers.rows.find(row => row.customer_id === target);
  if (['customer-merge','machine-transfer'].includes(operation)) {
    repairCheck_(repairMasterActive_(targetCustomer),'กรุณาเลือกลูกค้าปลายทางที่เปิดใช้งาน');
    repairCheck_(target !== (kind === 'customer' ? id : machine.customer_id),'กรุณาเลือกลูกค้ารายอื่น');
  }
  const titles = {'customer-merge':'รวมลูกค้าชื่อซ้ำ','customer-retire':'ลบลูกค้าจากรายการ','machine-transfer':'โอนเจ้าของเครื่อง','machine-retire':'ลบเครื่องจากรายการ','customer-restore':'เปิดใช้งานลูกค้าอีกครั้ง','machine-restore':'เปิดใช้งานเครื่องอีกครั้ง'};
  const oldValue = {record_id:id,...before.record,active:before.active};
  let changes = {};
  if (operation === 'customer-merge') {
    changes = {target_customer_id:target,target_customer_name:targetCustomer.customer_name,active:false,machine_ids:before.machines.map(row => row[0])};
    db.Machines.rows.filter(row => row.customer_id === id).forEach(row => repairUpdate_(writes,db.Machines,row,{customer_id:target}));
    db.Repair_Master.rows.filter(row => row.customer_id === id).forEach(row => {
      const updatedAt = new Date(Math.max(Date.parse(ctx.now),(Date.parse(row.updated_at) || 0) + 1)).toISOString();
      repairUpdate_(writes,db.Repair_Master,row,{customer_id:target,updated_at:updatedAt,updated_by:email});
      repairHistory_(ctx,row.repair_id,titles[operation],reason,JSON.stringify(oldValue),JSON.stringify(changes));
    });
    repairUpdate_(writes,db.Customers,customer,{active:false});
  } else if (operation === 'machine-transfer') {
    const day = repairDay_(values,'transferred_at',true), today = Utilities.formatDate(new Date(),'Asia/Bangkok','yyyy-MM-dd');
    repairCheck_(day <= today,'วันที่โอนต้องไม่เกินวันนี้');
    changes = {customer_id:target,customer_name:targetCustomer.customer_name,transferred_at:day,serial_number:machine.serial_number};
    oldValue.customer_name = db.Customers.rows.find(row => row.customer_id === machine.customer_id)?.customer_name || '';
    repairUpdate_(writes,db.Machines,machine,{customer_id:target});
  } else if (retire) {
    repairCheck_(!before.repairs.length && (kind !== 'customer' || !before.machines.length),'รายการนี้มีงานซ่อมหรือเครื่องอ้างอิงอยู่ กรุณารวมลูกค้าหรือโอนเจ้าของเครื่องแทน');
    changes = {active:false};
    repairUpdate_(writes,kind === 'customer' ? db.Customers : db.Machines,kind === 'customer' ? customer : machine,changes);
  } else if (restore) {
    if (kind === 'customer') repairCheck_(!db.Customers.rows.some(row => row.customer_id !== id && repairMasterActive_(row) && repairKey_(row.customer_name) === repairKey_(name)),'ชื่อนี้มีรายการที่เปิดใช้งานอยู่แล้ว');
    else repairCheck_(repairMasterActive_(db.Customers.rows.find(row => row.customer_id === machine.customer_id)),'กรุณาเปิดใช้งานลูกค้าเจ้าของเครื่องก่อน');
    changes = {active:true};
    repairUpdate_(writes,kind === 'customer' ? db.Customers : db.Machines,kind === 'customer' ? customer : machine,changes);
  }
  repairHistory_(ctx,'',titles[operation],reason,JSON.stringify(oldValue),JSON.stringify(changes));
}
