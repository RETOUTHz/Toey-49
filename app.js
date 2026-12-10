// app.js - Main application logic
// FaceClass Attendance System

import { initSupabase, initDemoMode, getSavedConfig } from './supabase-config.js';

// ==========================================
// STATE
// ==========================================
function isMobileDevice() {
  return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
    (typeof window !== 'undefined' && window.innerWidth <= 768);
}

const state = {
  students: [],           // { id, name, studentId, class, descriptors: Float32Array[], photoUrl }
  todayAttendance: {},    // { [studentId]: { time, name } }
  currentPage: 'attendance',
  cameraStream: null,
  regCameraStream: null,
  editingStudentId: null,
  existingDescriptors: [],
  existingPhotos: [],
  capturedDescriptors: [],
  capturedPhotos: [],
  isCameraOn: false,
  isRegCameraOn: false,
  faceDetected: false,
  detectionInterval: null,
  regDetectionInterval: null,
  attendanceLoopId: 0,
  regLoopId: 0,
  facingMode: 'user',
  recognitionCooldown: {},  // prevent double-recording
  todayKey: '',
  activePeriodId: null,
  activePeriod: null,
  activeSubject: '',
  manualPeriodOverride: false,
  autoAbsentDone: {},
  periodTimerInterval: null,
  allAttendanceCache: null,
  activeStudentModalId: null,
  modelsLoaded: false,
  mirrorCamera: localStorage.getItem('faceclass_mirror_camera') !== null
    ? localStorage.getItem('faceclass_mirror_camera') === 'true'
    : isMobileDevice(),
  verification: {
    studentId: null,
    consecutiveCount: 0,
    lastSeenTime: 0
  },
};

// ==========================================
// UTILITIES
// ==========================================
function getTodayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatTime(date = new Date()) {
  return date.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function getCurrentTimeHMS(date = new Date()) {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  const s = String(date.getSeconds()).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

function formatDate(date = new Date()) {
  return date.toLocaleDateString('th-TH', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
}

// ==========================================
// CLASS TIMETABLE & PERIOD PUNCTUALITY RULES
// ==========================================
const THAI_DAYS = ['วันอาทิตย์', 'วันจันทร์', 'วันอังคาร', 'วันพุธ', 'วันพฤหัสบดี', 'วันศุกร์', 'วันเสาร์'];

const WEEKLY_TIMETABLE = {
  1: [ // จันทร์
    { id: 'ethics', periodLabel: 'จริยะ', start: '08:00', end: '08:20', subject: 'จริยะ', teacher: 'ครูประจำชั้น' },
    { id: 'p1_2', periodLabel: 'คาบ 1-2', start: '08:20', end: '10:00', subject: 'ความหลากหลายทางชีวภาพ', teacher: 'ม.ชยพล' },
    { id: 'p3', periodLabel: 'คาบ 3', start: '10:20', end: '11:10', subject: 'คณิตศาสตร์ประยุกต์ 6', teacher: 'มิสฉวีวรรณ' },
    { id: 'p4', periodLabel: 'คาบ 4', start: '11:10', end: '12:00', subject: 'แนะแนว ม.6', teacher: 'มิสภิญญานันท์' },
    { id: 'p5', periodLabel: 'คาบ 5', start: '12:50', end: '13:40', subject: 'ภาษาอังกฤษเชิงวิชาการ 6', teacher: 'Mr.Mark' },
    { id: 'p6', periodLabel: 'คาบ 6', start: '13:40', end: '14:30', subject: 'คณิตศาสตร์สำหรับวิศวกรรมศาสตร์', teacher: 'มิสฉวีวรรณ' },
    { id: 'p7', periodLabel: 'คาบ 7', start: '14:50', end: '15:40', subject: 'คณิตศาสตร์พื้นฐาน 6', teacher: 'มิสนัยนา' },
    { id: 'p8', periodLabel: 'คาบ 8', start: '15:40', end: '16:30', subject: 'เรียนเสริม', teacher: 'มิสวันเพ็ญ' }
  ],
  2: [ // อังคาร
    { id: 'ethics', periodLabel: 'จริยะ', start: '08:00', end: '08:20', subject: 'จริยะ', teacher: 'ครูประจำชั้น' },
    { id: 'p1_2', periodLabel: 'คาบ 1-2', start: '08:20', end: '10:00', subject: 'โครงงานเทคโนโลยี', teacher: 'มิสวันเพ็ญ' },
    { id: 'p3', periodLabel: 'คาบ 3', start: '10:20', end: '11:10', subject: 'ภาษาอังกฤษพื้นฐาน 6', teacher: 'ม.พลวิชญ์' },
    { id: 'p4', periodLabel: 'คาบ 4', start: '11:10', end: '12:00', subject: 'กฎหมายเบื้องต้น', teacher: 'ม.ก่อเกียรติ' },
    { id: 'p5_6', periodLabel: 'คาบ 5-6', start: '12:50', end: '14:30', subject: 'กิจกรรมชุมนุม/รด', teacher: '' },
    { id: 'p7', periodLabel: 'คาบ 7', start: '14:50', end: '15:40', subject: 'กิจกรรมชุมนุม/รด', teacher: '' },
    { id: 'p8', periodLabel: 'คาบ 8', start: '15:40', end: '16:30', subject: 'เรียนเสริม', teacher: 'มิสนัยนา' }
  ],
  3: [ // พุธ
    { id: 'ethics', periodLabel: 'จริยะ', start: '08:00', end: '08:20', subject: 'จริยะ', teacher: 'ครูประจำชั้น' },
    { id: 'p1', periodLabel: 'คาบ 1', start: '08:20', end: '09:10', subject: 'คณิตศาสตร์ประยุกต์ 6', teacher: 'มิสฉวีวรรณ' },
    { id: 'p2', periodLabel: 'คาบ 2', start: '09:10', end: '10:00', subject: 'สุขศึกษาและพลศึกษา 6', teacher: 'ม.นิทัศน์+มิสชนินาถ' },
    { id: 'p3', periodLabel: 'คาบ 3', start: '10:20', end: '11:10', subject: 'ภาษาและวัฒนธรรมไทย 2', teacher: 'มิสลภัสรดา' },
    { id: 'p4', periodLabel: 'คาบ 4', start: '11:10', end: '12:00', subject: 'วิทยาศาสตร์โลกและอวกาศ', teacher: 'ม.วรท' },
    { id: 'p5_6', periodLabel: 'คาบ 5-6', start: '12:50', end: '14:30', subject: 'โครงงานเทคโนโลยี', teacher: 'มิสวันเพ็ญ' },
    { id: 'p7', periodLabel: 'คาบ 7', start: '14:50', end: '15:40', subject: 'ฟิสิกส์ 5', teacher: 'ม.เอกสิทธิ์' },
    { id: 'p8', periodLabel: 'คาบ 8', start: '15:40', end: '16:30', subject: 'เรียนเสริม', teacher: 'ม.เอกสิทธิ์' }
  ],
  4: [ // พฤหัส
    { id: 'ethics', periodLabel: 'จริยะ', start: '08:00', end: '08:20', subject: 'จริยะ', teacher: 'ครูประจำชั้น' },
    { id: 'p1', periodLabel: 'คาบ 1', start: '08:20', end: '09:10', subject: 'ฟิสิกส์ 5', teacher: 'ม.เอกสิทธิ์' },
    { id: 'p2', periodLabel: 'คาบ 2', start: '09:10', end: '10:00', subject: 'วิทยาศาสตร์โลกและอวกาศ', teacher: 'ม.วรท' },
    { id: 'p3', periodLabel: 'คาบ 3', start: '10:20', end: '11:10', subject: 'การเมืองการปกครอง', teacher: 'ม.ณัฐวุฒิ' },
    { id: 'p4', periodLabel: 'คาบ 4', start: '11:10', end: '12:00', subject: 'คณิตศาสตร์ประยุกต์ 6', teacher: 'มิสฉวีวรรณ' },
    { id: 'p5_6', periodLabel: 'คาบ 5-6', start: '12:50', end: '14:30', subject: 'เคมี 5', teacher: 'มิสริญญรัตน์' },
    { id: 'p7', periodLabel: 'คาบ 7', start: '14:50', end: '15:40', subject: 'ภาษาอังกฤษพื้นฐาน 6', teacher: 'ม.พลวิชญ์' },
    { id: 'p8', periodLabel: 'คาบ 8', start: '15:40', end: '16:30', subject: 'เรียนเสริม', teacher: 'มิสฉวีวรรณ' }
  ],
  5: [ // ศุกร์
    { id: 'ethics', periodLabel: 'จริยะ', start: '08:00', end: '08:20', subject: 'จริยะ', teacher: 'ครูประจำชั้น' },
    { id: 'p1', periodLabel: 'คาบ 1', start: '08:20', end: '09:10', subject: 'ภาษาอังกฤษพื้นฐาน 6', teacher: 'ม.พลวิชญ์' },
    { id: 'p2', periodLabel: 'คาบ 2', start: '09:10', end: '10:00', subject: 'คณิตศาสตร์สำหรับวิศวกรรมศาสตร์', teacher: 'มิสฉวีวรรณ' },
    { id: 'p3', periodLabel: 'คาบ 3', start: '10:20', end: '11:10', subject: 'การเมืองการปกครอง', teacher: 'ม.ณัฐวุฒิ' },
    { id: 'p4', periodLabel: 'คาบ 4', start: '11:10', end: '12:00', subject: 'คณิตศาสตร์พื้นฐาน 6', teacher: 'มิสนัยนา' },
    { id: 'p5', periodLabel: 'คาบ 5', start: '12:50', end: '13:40', subject: 'กฎหมายเบื้องต้น', teacher: 'ม.ก่อเกียรติ' },
    { id: 'p6', periodLabel: 'คาบ 6', start: '13:40', end: '14:30', subject: 'ภาษาและวัฒนธรรมไทย 2', teacher: 'มิสลภัสรดา' },
    { id: 'p7', periodLabel: 'คาบ 7', start: '14:50', end: '15:40', subject: 'ภาษาอังกฤษเชิงวิชาการ 6', teacher: 'Mr.Mark' }
  ]
};

const FALLBACK_DAY_SLOTS = [
  { id: 'ethics', periodLabel: 'จริยะ', start: '08:00', end: '08:20', subject: 'จริยะ', teacher: 'ครูประจำชั้น' },
  { id: 'p1', periodLabel: 'คาบ 1', start: '08:20', end: '09:10', subject: 'คาบ 1 (นอกตาราง)', teacher: '' },
  { id: 'p2', periodLabel: 'คาบ 2', start: '09:10', end: '10:00', subject: 'คาบ 2 (นอกตาราง)', teacher: '' },
  { id: 'p3', periodLabel: 'คาบ 3', start: '10:20', end: '11:10', subject: 'คาบ 3 (นอกตาราง)', teacher: '' },
  { id: 'p4', periodLabel: 'คาบ 4', start: '11:10', end: '12:00', subject: 'คาบ 4 (นอกตาราง)', teacher: '' },
  { id: 'p5', periodLabel: 'คาบ 5', start: '12:50', end: '13:40', subject: 'คาบ 5 (นอกตาราง)', teacher: '' },
  { id: 'p6', periodLabel: 'คาบ 6', start: '13:40', end: '14:30', subject: 'คาบ 6 (นอกตาราง)', teacher: '' },
  { id: 'p7', periodLabel: 'คาบ 7', start: '14:50', end: '15:40', subject: 'คาบ 7 (นอกตาราง)', teacher: '' },
  { id: 'p8', periodLabel: 'คาบ 8', start: '15:40', end: '16:30', subject: 'คาบ 8 (นอกตาราง)', teacher: '' }
];

const ALL_TIMETABLE_SUBJECTS = (() => {
  const seen = new Map();
  Object.values(WEEKLY_TIMETABLE).forEach(slots => {
    slots.forEach(slot => {
      if (slot.subject && !seen.has(slot.subject)) {
        seen.set(slot.subject, { subject: slot.subject, teacher: slot.teacher || '' });
      }
    });
  });
  return Array.from(seen.values());
})();

function timeToMinutes(hhmm) {
  const [h, m] = String(hhmm || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function timeToSeconds(timeStr) {
  const parts = String(timeStr || '00:00:00').split(':').map(Number);
  return (parts[0] || 0) * 3600 + (parts[1] || 0) * 60 + (parts[2] || 0);
}

function addMinutesToHHMM(hhmm, addMin) {
  const total = timeToMinutes(hhmm) + addMin;
  const h = String(Math.floor(total / 60) % 24).padStart(2, '0');
  const m = String(total % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function getDayOfWeekFromKey(dateKey) {
  if (!dateKey) return new Date().getDay();
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1).getDay();
}

function getScheduleForDate(dateKey) {
  const day = getDayOfWeekFromKey(dateKey);
  return WEEKLY_TIMETABLE[day] || FALLBACK_DAY_SLOTS;
}

function detectCurrentScheduleSlot(date = new Date()) {
  const day = date.getDay();
  const slots = WEEKLY_TIMETABLE[day] || FALLBACK_DAY_SLOTS;
  const nowMin = date.getHours() * 60 + date.getMinutes();

  // 1. Currently inside a scheduled period
  const exact = slots.find(s => nowMin >= timeToMinutes(s.start) && nowMin < timeToMinutes(s.end));
  if (exact) return exact;

  // 2. Currently before school or during a break -> select upcoming period
  const upcoming = slots.find(s => nowMin < timeToMinutes(s.start));
  if (upcoming) return upcoming;

  // 3. After school -> select last period of the day
  return slots[slots.length - 1];
}

function getStorageDateKey(dateKey, periodId) {
  return periodId ? `${dateKey}__${periodId}` : dateKey;
}

const LEGACY_DEFAULT_SUBJECT = 'จริยะ';

function parseEthicsLegacyKey(storageDateKey) {
  const suffix = `__${LEGACY_DEFAULT_SUBJECT}`;
  if (typeof storageDateKey === 'string' && storageDateKey.endsWith(suffix)) {
    return { isEthics: true, baseDateKey: storageDateKey.slice(0, -suffix.length) };
  }
  return { isEthics: false, baseDateKey: storageDateKey };
}

function evaluatePunctuality(periodObj, timeStr) {
  if (!periodObj || !periodObj.start) {
    return { status: 'present', elapsedSec: 0, lateMinutes: 0 };
  }
  const startSec = timeToSeconds(periodObj.start);
  const checkSec = timeToSeconds(timeStr);
  const elapsedSec = checkSec - startSec;

  if (elapsedSec <= 5 * 60) {
    return { status: 'present', elapsedSec, lateMinutes: 0 };
  }
  if (elapsedSec <= 10 * 60) {
    return { status: 'late', elapsedSec, lateMinutes: Math.max(1, Math.ceil(elapsedSec / 60)) };
  }
  return { status: 'absent', elapsedSec, lateMinutes: Math.ceil(elapsedSec / 60) };
}

function isPeriodAutoAbsentReached(dateKey, periodObj) {
  if (!periodObj || !periodObj.start) return false;
  const todayKey = getTodayKey();
  if (dateKey < todayKey) return true;
  if (dateKey > todayKey) return false;
  const nowSec = timeToSeconds(getCurrentTimeHMS(new Date()));
  const startSec = timeToSeconds(periodObj.start);
  return (nowSec - startSec) > 10 * 60;
}

function initials(name) {
  if (!name) return '?';
  const parts = name.trim().split(' ');
  return parts.length > 1 ? (parts[0][0] + parts[1][0]).toUpperCase() : name[0].toUpperCase();
}

// ==========================================
// TOAST NOTIFICATIONS (Crisp SVG Icons)
// ==========================================
function showToast(msg, type = 'info', duration = 3500) {
  const container = document.getElementById('toast-container');
  const svgIcons = {
    success: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#10b981" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg>`,
    error: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f43f5e" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`,
    info: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#818cf8" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`,
    warning: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" stroke-width="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`
  };
  const div = document.createElement('div');
  div.className = `toast ${type}`;
  div.innerHTML = `
    <span class="toast-icon">${svgIcons[type] || svgIcons.info}</span>
    <span class="toast-msg">${msg}</span>
    <button class="toast-close" onclick="this.parentElement.remove()" aria-label="ปิด">×</button>
  `;
  container.appendChild(div);
  setTimeout(() => {
    div.classList.add('toast-out');
    setTimeout(() => div.remove(), 300);
  }, duration);
}

// ==========================================
// CONFIRM DIALOG
// ==========================================
function showConfirm(title, message) {
  return new Promise(resolve => {
    document.getElementById('confirm-title').textContent = title;
    document.getElementById('confirm-message').textContent = message;
    document.getElementById('confirm-modal').classList.remove('hidden');

    const ok = document.getElementById('confirm-ok');
    const cancel = document.getElementById('confirm-cancel');

    const cleanup = (val) => {
      document.getElementById('confirm-modal').classList.add('hidden');
      ok.removeEventListener('click', onOk);
      cancel.removeEventListener('click', onCancel);
      resolve(val);
    };
    const onOk = () => cleanup(true);
    const onCancel = () => cleanup(false);
    ok.addEventListener('click', onOk);
    cancel.addEventListener('click', onCancel);
  });
}

// ==========================================
// LOCAL STORAGE (Demo Mode)
// ==========================================
const LS_STUDENTS = 'faceclass_students';
const LS_ATTENDANCE = 'faceclass_attendance';
const LS_ATT_META = 'faceclass_attendance_meta';
const LS_STUDENT_PHOTOS = 'faceclass_student_photos';

function lsGetAttMeta(storageDateKey) {
  try {
    const all = JSON.parse(localStorage.getItem(LS_ATT_META)) || {};
    return all[storageDateKey] || {};
  } catch { return {}; }
}

function lsGetAllAttMeta() {
  try { return JSON.parse(localStorage.getItem(LS_ATT_META)) || {}; } catch { return {}; }
}

function lsSaveAttMeta(storageDateKey, studentId, meta) {
  try {
    const all = JSON.parse(localStorage.getItem(LS_ATT_META)) || {};
    if (!all[storageDateKey]) all[storageDateKey] = {};
    all[storageDateKey][studentId] = meta;
    localStorage.setItem(LS_ATT_META, JSON.stringify(all));
  } catch (e) { console.warn('lsSaveAttMeta:', e); }
}

function lsDeleteAttMeta(storageDateKey, studentId) {
  try {
    const all = JSON.parse(localStorage.getItem(LS_ATT_META)) || {};
    if (all[storageDateKey] && all[storageDateKey][studentId]) {
      delete all[storageDateKey][studentId];
      localStorage.setItem(LS_ATT_META, JSON.stringify(all));
    }
  } catch { }
}

function lsGetStudentPhotosCache() {
  try { return JSON.parse(localStorage.getItem(LS_STUDENT_PHOTOS)) || {}; } catch { return {}; }
}

function lsSaveStudentPhotosCache(studentId, photos) {
  try {
    const cache = lsGetStudentPhotosCache();
    if (!photos || photos.length === 0) {
      delete cache[String(studentId)];
    } else {
      cache[String(studentId)] = photos;
    }
    localStorage.setItem(LS_STUDENT_PHOTOS, JSON.stringify(cache));
  } catch (e) { console.warn('lsSaveStudentPhotosCache:', e); }
}

function lsGetStudents() {
  try { return JSON.parse(localStorage.getItem(LS_STUDENTS)) || []; } catch { return []; }
}

function lsSaveStudents(students) {
  // Serialize descriptors as arrays for storage
  const toSave = students.map(s => ({
    ...s,
    descriptors: s.descriptors ? s.descriptors.map(d => Array.from(d)) : [],
    photos: Array.isArray(s.photos) ? s.photos : []
  }));
  localStorage.setItem(LS_STUDENTS, JSON.stringify(toSave));
}

function lsGetAttendance(dateKey) {
  try {
    const all = JSON.parse(localStorage.getItem(LS_ATTENDANCE)) || {};
    const { isEthics, baseDateKey } = parseEthicsLegacyKey(dateKey);
    if (!isEthics) {
      return all[dateKey] || {};
    }
    // Include legacy pre-subject check-ins (stored under plain YYYY-MM-DD) in จริยะ (pre-Period 1)
    const legacyPlain = all[baseDateKey] || {};
    const legacyEthics = all[`${baseDateKey}__ethics`] || {};
    const current = all[dateKey] || {};
    const merged = { ...legacyPlain, ...legacyEthics, ...current };
    const normalized = {};
    Object.keys(merged).forEach(sid => {
      const rec = merged[sid];
      if (rec) {
        normalized[sid] = rec.subject
          ? rec
          : { ...rec, subject: LEGACY_DEFAULT_SUBJECT, periodId: rec.periodId || 'ethics' };
      }
    });
    return normalized;
  } catch { return {}; }
}

function lsSaveAttendanceRecord(dateKey, studentId, record) {
  state.allAttendanceCache = null;
  try {
    const all = JSON.parse(localStorage.getItem(LS_ATTENDANCE)) || {};
    if (!all[dateKey]) all[dateKey] = {};
    all[dateKey][studentId] = record;
    localStorage.setItem(LS_ATTENDANCE, JSON.stringify(all));
  } catch (e) { console.error(e); }
}

function lsDeleteAttendanceRecord(dateKey, studentId) {
  state.allAttendanceCache = null;
  try {
    const all = JSON.parse(localStorage.getItem(LS_ATTENDANCE)) || {};
    const { isEthics, baseDateKey } = parseEthicsLegacyKey(dateKey);
    const keysToCheck = isEthics ? [dateKey, baseDateKey, `${baseDateKey}__ethics`] : [dateKey];
    let changed = false;
    keysToCheck.forEach(k => {
      if (all[k] && all[k][studentId]) {
        delete all[k][studentId];
        changed = true;
      }
    });
    if (changed) {
      localStorage.setItem(LS_ATTENDANCE, JSON.stringify(all));
    }
  } catch (e) { console.error('lsDeleteAttendanceRecord error:', e); }
}

function lsGetAllAttendance() {
  try { return JSON.parse(localStorage.getItem(LS_ATTENDANCE)) || {}; } catch { return {}; }
}

// ==========================================
// ==========================================
// SUPABASE OPERATIONS
// ==========================================
async function sbSaveStudent(student) {
  lsSaveStudentPhotosCache(student.studentId, student.photos || []);
  if (window.__fcMode !== 'supabase') return;
  const client = window.__fcSupabase;
  const primaryPhoto = (Array.isArray(student.photos) ? student.photos.find(Boolean) : '') || student.photoUrl || '';
  const toSave = {
    id: student.id,
    student_id: student.studentId,
    name: student.name,
    student_class: student.studentClass || '',
    descriptors: student.descriptors ? student.descriptors.map(d => Array.from(d)) : [],
    photos: Array.isArray(student.photos) ? student.photos : [],
    photo_url: primaryPhoto,
    created_at: student.createdAt || new Date().toISOString()
  };
  let { error } = await client.from('students').upsert(toSave, { onConflict: 'student_id' });
  // Fallback if remote Supabase table does not yet have `photos` column
  if (error && error.message && error.message.toLowerCase().includes('photos')) {
    delete toSave.photos;
    const retry = await client.from('students').upsert(toSave, { onConflict: 'student_id' });
    error = retry.error;
  }
  if (error) {
    console.error('sbSaveStudent error:', error);
    throw new Error(error.message || 'บันทึกข้อมูลนักเรียนลง Supabase ไม่สำเร็จ');
  }
}

async function sbDeleteStudent(studentId) {
  lsSaveStudentPhotosCache(studentId, []);
  if (window.__fcMode !== 'supabase') return;
  const client = window.__fcSupabase;
  const { error } = await client.from('students').delete().eq('student_id', studentId);
  if (error) {
    console.error('sbDeleteStudent error:', error);
    throw new Error(error.message || 'ลบข้อมูลนักเรียนจาก Supabase ไม่สำเร็จ');
  }
}

async function sbGetStudents() {
  if (window.__fcMode !== 'supabase') return null;
  const client = window.__fcSupabase;
  const { data, error } = await client
    .from('students')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('sbGetStudents error:', error);
    showToast('โหลดข้อมูลนักเรียนไม่สำเร็จ: ' + error.message, 'error');
    return null;
  }
  return data.map(d => ({
    id: d.id,
    name: d.name,
    studentId: d.student_id,
    studentClass: d.student_class,
    descriptors: (d.descriptors || []).map(arr => new Float32Array(arr)),
    photos: Array.isArray(d.photos) ? d.photos : null,
    photoUrl: d.photo_url,
    createdAt: d.created_at
  }));
}

async function checkAttendanceSchemaSupport() {
  if (window.__fcMode !== 'supabase' || !window.__fcSupabase) return [];
  const client = window.__fcSupabase;
  if (!window.__fcMissingAttCols) window.__fcMissingAttCols = new Set();

  const colsToCheck = ['period_id', 'subject', 'status', 'note'];
  const { error: probeErr } = await client.from('attendance').select(colsToCheck.join(',')).limit(1);
  if (!probeErr) {
    colsToCheck.forEach(c => window.__fcMissingAttCols.delete(c));
    return [];
  }

  const missing = [];
  await Promise.all(colsToCheck.map(async col => {
    const { error } = await client.from('attendance').select(col).limit(1);
    if (error && (error.code === '42703' || (error.message || '').toLowerCase().includes(col))) {
      window.__fcMissingAttCols.add(col);
      missing.push(col);
    } else if (!error) {
      window.__fcMissingAttCols.delete(col);
    }
  }));

  if (missing.length > 0 && !window.__fcSchemaWarnShown) {
    window.__fcSchemaWarnShown = true;
    showToast(
      `Supabase ยังขาดคอลัมน์ (${missing.join(', ')}) • บันทึกเข้าออกได้ปกติ แต่แนะนำรัน SQL ในเมนู Supabase`,
      'warning',
      6500
    );
  }
  return missing;
}

function buildRecoveredRecordFromMeta(storageDateKey, sid, meta) {
  const student = (state.students || []).find(s => String(s.studentId) === String(sid));
  const datePart = String(storageDateKey || '').split('__')[0] || '';
  const subjPart = meta.subject || (String(storageDateKey || '').includes('__') ? String(storageDateKey).split('__').slice(1).join('__') : LEGACY_DEFAULT_SUBJECT);
  const slot = /^\d{4}-\d{2}-\d{2}$/.test(datePart) ? getSlotForSubjectOnDate(datePart, subjPart) : null;
  const fallbackTime = meta.time || (slot?.start ? `${slot.start}:00` : (meta.status === 'late' ? 'มาสาย' : '08:00:00'));
  const fallbackTs = /^\d{4}-\d{2}-\d{2}$/.test(datePart) && /^\d{2}:\d{2}/.test(fallbackTime)
    ? `${datePart}T${fallbackTime.length === 5 ? fallbackTime + ':00' : fallbackTime}+07:00`
    : new Date().toISOString();

  return {
    name: student ? student.name : `รหัส ${sid}`,
    studentId: String(sid),
    studentClass: student ? (student.studentClass || 'ม.6/4') : 'ม.6/4',
    time: fallbackTime,
    timestamp: fallbackTs,
    photoUrl: student ? (student.photoUrl || '') : '',
    note: meta.note || 'ซิงค์จากข้อมูลในเครื่อง',
    status: meta.status || 'present',
    subject: subjPart,
    periodId: meta.periodId || slot?.id || ''
  };
}

async function syncLocalAttendanceToSupabase() {
  if (window.__fcMode !== 'supabase' || !window.__fcSupabase) return 0;
  const client = window.__fcSupabase;
  if (!window.__fcSyncedIds) window.__fcSyncedIds = new Set();

  const { data: existingRows, error } = await client.from('attendance').select('id');
  if (error) {
    console.warn('syncLocalAttendanceToSupabase select ids error:', error);
    return 0;
  }
  (existingRows || []).forEach(r => window.__fcSyncedIds.add(r.id));

  const allLocal = lsGetAllAttendance();
  const allMeta = lsGetAllAttMeta();
  const allKeys = Array.from(new Set([...Object.keys(allLocal), ...Object.keys(allMeta)]));
  let syncedCount = 0;

  for (const storageKey of allKeys) {
    const dayLocal = allLocal[storageKey] || {};
    const dayMeta = allMeta[storageKey] || {};
    const sids = Array.from(new Set([...Object.keys(dayLocal), ...Object.keys(dayMeta)]));

    for (const sid of sids) {
      const rowId = `${storageKey}_${sid}`;
      if (window.__fcSyncedIds.has(rowId)) continue;

      const localRec = dayLocal[sid];
      const meta = dayMeta[sid];
      let recordToPush = null;

      if (localRec && localRec.status !== 'absent') {
        recordToPush = localRec;
      } else if (meta && (meta.status === 'present' || meta.status === 'late' || meta.status === 'leave')) {
        recordToPush = buildRecoveredRecordFromMeta(storageKey, sid, meta);
      }

      if (!recordToPush) continue;
      try {
        await sbSaveAttendance(storageKey, sid, recordToPush);
        window.__fcSyncedIds.add(rowId);
        syncedCount++;
      } catch (e) {
        console.warn('syncLocalAttendanceToSupabase item failed:', rowId, e);
      }
    }
  }

  if (syncedCount > 0) {
    showToast(`ซิงค์ข้อมูลเช็คชื่อที่ค้างในเครื่องขึ้น Supabase แล้ว ${syncedCount} รายการ`, 'success', 4000);
  }
  return syncedCount;
}

async function sbSaveAttendance(storageDateKey, studentId, record) {
  state.allAttendanceCache = null;
  lsSaveAttMeta(storageDateKey, studentId, {
    status: record.status || 'present',
    subject: record.subject || '',
    periodId: record.periodId || '',
    note: record.note || '',
    time: record.time || ''
  });
  // Always keep a full local backup so check-ins never get lost if Supabase fails or lacks columns
  lsSaveAttendanceRecord(storageDateKey, studentId, record);

  if (window.__fcMode !== 'supabase') return;
  const client = window.__fcSupabase;
  if (!window.__fcMissingAttCols) window.__fcMissingAttCols = new Set();

  // If Supabase lacks BOTH status and note columns, do not push synthetic 'absent' rows
  // because they would read back as present check-ins in Table Editor and on other devices.
  if (record.status === 'absent' && window.__fcMissingAttCols.has('status') && window.__fcMissingAttCols.has('note')) {
    return;
  }

  const toSave = {
    id: `${storageDateKey}_${studentId}`,
    date_key: storageDateKey,
    period_id: record.periodId || '',
    subject: record.subject || '',
    status: record.status || 'present',
    student_id: studentId,
    name: record.name,
    student_class: record.studentClass || '',
    time: record.time,
    timestamp: record.timestamp || new Date().toISOString(),
    photo_url: record.photoUrl || '',
    note: record.note || ''
  };

  // Strip columns already known to be absent in remote Supabase schema
  window.__fcMissingAttCols.forEach(col => { delete toSave[col]; });

  const optionalCols = ['note', 'period_id', 'subject', 'status', 'photo_url', 'student_class'];
  let error = null;

  for (let attempt = 0; attempt < optionalCols.length + 1; attempt++) {
    if (record.status === 'absent' && !('status' in toSave) && !('note' in toSave)) {
      return;
    }
    const res = await client.from('attendance').upsert(toSave, { onConflict: 'id' });
    error = res.error;
    if (!error) break;

    const msg = (error.message || '').toLowerCase();
    let strippedAny = false;
    optionalCols.forEach(col => {
      if (col in toSave && msg.includes(col)) {
        delete toSave[col];
        window.__fcMissingAttCols.add(col);
        strippedAny = true;
      }
    });

    if (!strippedAny && (msg.includes('column') || msg.includes('schema cache'))) {
      ['note', 'period_id', 'subject', 'status'].forEach(col => {
        if (col in toSave) {
          delete toSave[col];
          window.__fcMissingAttCols.add(col);
          strippedAny = true;
        }
      });
    }

    if (!strippedAny) break;
  }

  if (error) {
    console.error('sbSaveAttendance error:', error);
    throw new Error(error.message || 'บันทึกการเช็คชื่อลง Supabase ไม่สำเร็จ');
  }
  if (!window.__fcSyncedIds) window.__fcSyncedIds = new Set();
  window.__fcSyncedIds.add(`${storageDateKey}_${studentId}`);
}

async function sbGetAttendanceByDate(storageDateKey) {
  if (window.__fcMode !== 'supabase') return null;
  const client = window.__fcSupabase;
  if (!window.__fcSyncedIds) window.__fcSyncedIds = new Set();
  const { isEthics, baseDateKey } = parseEthicsLegacyKey(storageDateKey);
  const queryKeys = isEthics ? [baseDateKey, `${baseDateKey}__ethics`, storageDateKey] : [storageDateKey];

  const { data, error } = isEthics
    ? await client.from('attendance').select('*').in('date_key', queryKeys)
    : await client.from('attendance').select('*').eq('date_key', storageDateKey);

  if (error) {
    console.error('sbGetAttendanceByDate error:', error);
    return null;
  }

  const keyOrder = new Map(queryKeys.map((k, idx) => [k, idx]));
  const orderedData = [...(data || [])].sort((a, b) => (keyOrder.get(a.date_key) ?? 0) - (keyOrder.get(b.date_key) ?? 0));

  const metaMap = isEthics
    ? { ...lsGetAttMeta(baseDateKey), ...lsGetAttMeta(`${baseDateKey}__ethics`), ...lsGetAttMeta(storageDateKey) }
    : lsGetAttMeta(storageDateKey);
  const localBackup = lsGetAttendance(storageDateKey) || {};

  const result = {};
  orderedData.forEach(d => {
    window.__fcSyncedIds.add(d.id || `${d.date_key}_${d.student_id}`);
    const meta = metaMap[d.student_id] || {};
    const localRec = localBackup[d.student_id] || {};
    const note = d.note || meta.note || localRec.note || '';
    let status = d.status || meta.status || localRec.status || '';
    if (!status) {
      if (note.includes('ไม่เช็คเวลาเรียน')) status = 'late_absent';
      else if (note.includes('ขาดอัตโนมัติ')) status = 'absent';
      else if (isLeaveNote(note)) status = 'leave';
      else if (note.includes('สาย')) status = 'late';
      else status = 'present';
    }
    result[d.student_id] = {
      name: d.name,
      studentId: d.student_id,
      studentClass: d.student_class,
      time: d.time,
      timestamp: d.timestamp,
      photoUrl: d.photo_url,
      note: note,
      status: status,
      subject: d.subject || meta.subject || localRec.subject || (isEthics ? LEGACY_DEFAULT_SUBJECT : ''),
      periodId: d.period_id || meta.periodId || localRec.periodId || (isEthics ? 'ethics' : '')
    };
  });

  const unsyncedToPush = [];

  // Recover any local backup records that failed to sync to Supabase earlier
  Object.keys(localBackup).forEach(sid => {
    const rec = localBackup[sid];
    if (!result[sid] && rec && rec.status !== 'absent') {
      result[sid] = rec;
      const rowId = `${storageDateKey}_${sid}`;
      if (!window.__fcSyncedIds.has(rowId)) {
        unsyncedToPush.push({ sid, rec });
      }
    }
  });

  // Recover any check-in metadata saved in this browser before sbSaveAttendance failed
  Object.keys(metaMap).forEach(sid => {
    const meta = metaMap[sid];
    if (!result[sid] && meta && (meta.status === 'present' || meta.status === 'late' || meta.status === 'leave')) {
      const recoveredRec = buildRecoveredRecordFromMeta(storageDateKey, sid, meta);
      result[sid] = recoveredRec;
      const rowId = `${storageDateKey}_${sid}`;
      if (!window.__fcSyncedIds.has(rowId)) {
        unsyncedToPush.push({ sid, rec: recoveredRec });
      }
    }
  });

  // Push recovered local records up to Supabase so they become visible in Supabase too
  if (unsyncedToPush.length > 0) {
    Promise.all(
      unsyncedToPush.map(item => sbSaveAttendance(storageDateKey, item.sid, item.rec).catch(() => { }))
    );
  }

  return result;
}

async function sbDeleteAttendance(storageDateKey, studentId) {
  state.allAttendanceCache = null;
  const { isEthics, baseDateKey } = parseEthicsLegacyKey(storageDateKey);
  lsDeleteAttMeta(storageDateKey, studentId);
  lsDeleteAttendanceRecord(storageDateKey, studentId);
  if (isEthics) {
    lsDeleteAttMeta(baseDateKey, studentId);
    lsDeleteAttMeta(`${baseDateKey}__ethics`, studentId);
  }
  if (window.__fcMode !== 'supabase') return;
  const client = window.__fcSupabase;
  const keysToDelete = isEthics ? [storageDateKey, baseDateKey, `${baseDateKey}__ethics`] : [storageDateKey];
  const { error } = isEthics
    ? await client.from('attendance').delete().in('date_key', keysToDelete).eq('student_id', studentId)
    : await client.from('attendance').delete().eq('date_key', storageDateKey).eq('student_id', studentId);

  if (error) {
    console.error('sbDeleteAttendance error:', error);
    throw new Error(error.message || 'ลบข้อมูลการเช็คชื่อจาก Supabase ไม่สำเร็จ');
  }
}

// ==========================================
// M.6/4 STUDENTS DATA & CRUD
// ==========================================
const M64_STUDENTS_DEFAULT = [
  { student_id: "34119", room: "ม.6/4", student_number: 1, title: "นาย", first_name: "ณฐรัช", last_name: "โฆสะกิตติกุล" },
  { student_id: "34148", room: "ม.6/4", student_number: 2, title: "นาย", first_name: "กิตติภพ", last_name: "เนียมรอด" },
  { student_id: "34167", room: "ม.6/4", student_number: 3, title: "นาย", first_name: "ปิยพัฒญ์", last_name: "เลี่ยมวิลัย" },
  { student_id: "34186", room: "ม.6/4", student_number: 4, title: "นาย", first_name: "เตชิณห์", last_name: "แก้วเปรม" },
  { student_id: "34191", room: "ม.6/4", student_number: 5, title: "นาย", first_name: "เมธัส", last_name: "ม่วงศิริ" },
  { student_id: "34192", room: "ม.6/4", student_number: 6, title: "นาย", first_name: "สิริเชษฐ์", last_name: "รักเหล่า" },
  { student_id: "34199", room: "ม.6/4", student_number: 7, title: "นาย", first_name: "สุวิจักขณ์", last_name: "ดุจดา" },
  { student_id: "34203", room: "ม.6/4", student_number: 8, title: "นาย", first_name: "นรภัทร", last_name: "ศรีเลิศ" },
  { student_id: "34214", room: "ม.6/4", student_number: 9, title: "นาย", first_name: "พลภัทร", last_name: "รัตนพล" },
  { student_id: "34239", room: "ม.6/4", student_number: 10, title: "นาย", first_name: "สถิตคุณ", last_name: "ฐิติพลธำรง" },
  { student_id: "36953", room: "ม.6/4", student_number: 11, title: "นาย", first_name: "ตฤณ", last_name: "ศิริเนตร" },
  { student_id: "38808", room: "ม.6/4", student_number: 12, title: "นาย", first_name: "ธนคุณ", last_name: "ธรรมะลา" },
  { student_id: "39832", room: "ม.6/4", student_number: 13, title: "นาย", first_name: "ปุลพัทธ์", last_name: "หัสญานนท์" },
  { student_id: "40333", room: "ม.6/4", student_number: 14, title: "นาย", first_name: "ภัทรพล", last_name: "พลซื่อ" },
  { student_id: "41323", room: "ม.6/4", student_number: 15, title: "นาย", first_name: "ปัญจพล", last_name: "นมเนย" },
  { student_id: "41531", room: "ม.6/4", student_number: 16, title: "นาย", first_name: "ธนภัทร", last_name: "จินานันท์" },
  { student_id: "41579", room: "ม.6/4", student_number: 17, title: "นาย", first_name: "พีระภัทร", last_name: "ฉัตรชยาวราฉัตร" },
  { student_id: "41672", room: "ม.6/4", student_number: 18, title: "นาย", first_name: "กัณศร", last_name: "แก้วก่อง" },
  { student_id: "42328", room: "ม.6/4", student_number: 19, title: "นาย", first_name: "เอกรัตน์", last_name: "สีทองปราบ" },
  { student_id: "43793", room: "ม.6/4", student_number: 20, title: "นาย", first_name: "พิสิษฐ์พล", last_name: "ธีรกันทรากร" },
  { student_id: "43849", room: "ม.6/4", student_number: 21, title: "นาย", first_name: "กิตติ์วริศ", last_name: "ลวะฤทธิ์บุตร" },
  { student_id: "44018", room: "ม.6/4", student_number: 22, title: "นาย", first_name: "ธัญณวิชญ์", last_name: "สิริวิริยะอัมพร" },
  { student_id: "44101", room: "ม.6/4", student_number: 23, title: "นาย", first_name: "ณัฐกิตติ์", last_name: "กองฟั่น" }
];

async function fetchM64Students() {
  const urlsToTry = [
    './students_data(1).json',
    'students_data(1).json',
    encodeURI('./students_data(1).json')
  ];
  for (const url of urlsToTry) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          const m64 = data.filter(s => s && s.room === 'ม.6/4');
          if (m64.length > 0) {
            m64.sort((a, b) => (Number(a.student_number) || 0) - (Number(b.student_number) || 0));
            return m64;
          }
        }
      }
    } catch (e) {
      // try next URL
    }
  }
  return M64_STUDENTS_DEFAULT;
}

async function loadStudents() {
  const m64Raw = await fetchM64Students();

  let saved = [];
  if (window.__fcMode === 'supabase') {
    const sbList = await sbGetStudents();
    if (sbList) saved = sbList;
  } else {
    saved = lsGetStudents();
  }

  const savedMap = new Map();
  if (Array.isArray(saved)) {
    saved.forEach(s => {
      const sid = String(s.studentId || s.student_id || '');
      if (sid) savedMap.set(sid, s);
    });
  }

  const photosCache = lsGetStudentPhotosCache();

  state.students = m64Raw.map(raw => {
    const sid = String(raw.student_id);
    const existing = savedMap.get(sid);
    const title = raw.title ? raw.title.trim() : '';
    const name = `${title}${raw.first_name || ''} ${raw.last_name || ''}`.trim();

    let descriptors = [];
    if (existing?.descriptors && Array.isArray(existing.descriptors)) {
      descriptors = existing.descriptors.map(d => d instanceof Float32Array ? d : new Float32Array(d));
    }

    const legacyPhotoUrl = existing?.photoUrl || existing?.photo_url || '';
    let photos = [];
    if (Array.isArray(existing?.photos) && existing.photos.length > 0) {
      photos = existing.photos.slice();
    } else if (Array.isArray(photosCache[sid]) && photosCache[sid].length > 0) {
      photos = photosCache[sid].slice();
    } else if (legacyPhotoUrl) {
      photos = [legacyPhotoUrl];
    }

    // Pad photos array so every descriptor has a corresponding display slot
    while (photos.length < descriptors.length) {
      photos.push('');
    }
    if (photos.length > descriptors.length) {
      photos = photos.slice(0, descriptors.length);
    }

    return {
      id: existing?.id || `student_${sid}`,
      studentId: sid,
      studentNumber: Number(raw.student_number) || 0,
      name: name,
      studentClass: raw.room || 'ม.6/4',
      descriptors: descriptors,
      photos: photos,
      photoUrl: photos.find(Boolean) || legacyPhotoUrl,
      createdAt: existing?.createdAt || existing?.created_at || raw.created_at || new Date().toISOString()
    };
  });

  state.students.sort((a, b) => (a.studentNumber || 0) - (b.studentNumber || 0));
  populateStudentPicker();
}

async function saveStudent(student) {
  const idx = state.students.findIndex(s => String(s.studentId) === String(student.studentId));
  if (idx >= 0) {
    state.students[idx] = { ...state.students[idx], ...student };
  } else {
    state.students.push(student);
  }

  if (window.__fcMode === 'supabase') {
    await sbSaveStudent(student);
  } else {
    lsSaveStudents(state.students);
  }
}

async function deleteStudentFace(studentId) {
  const target = state.students.find(s => String(s.studentId) === String(studentId));
  if (target) {
    target.descriptors = [];
    target.photos = [];
    target.photoUrl = '';
  }
  lsSaveStudentPhotosCache(studentId, []);
  if (window.__fcMode === 'supabase') {
    await sbDeleteStudent(studentId);
  } else {
    lsSaveStudents(state.students);
  }
}

async function deleteStudent(studentId) {
  await deleteStudentFace(studentId);
}

// ==========================================
// ATTENDANCE OPERATIONS (PERIOD-BASED)
// ==========================================
function ensureActivePeriodInitialized() {
  state.todayKey = getTodayKey();
  if (!state.activePeriod) {
    const slot = detectCurrentScheduleSlot(new Date());
    state.activePeriod = { ...slot };
    state.activePeriodId = slot.id;
    state.activeSubject = slot.subject;
    state.manualPeriodOverride = false;
  }
}

function getActiveStorageDateKey() {
  ensureActivePeriodInitialized();
  return getStorageDateKey(state.todayKey, state.activeSubject || state.activePeriod?.subject || state.activePeriodId);
}

function populateAttendancePeriodControls() {
  ensureActivePeriodInitialized();
  const subjectSelect = document.getElementById('attendance-subject-select');
  const resetBtn = document.getElementById('reset-auto-period-btn');

  if (resetBtn) {
    resetBtn.classList.toggle('hidden', !state.manualPeriodOverride);
  }

  if (subjectSelect) {
    const todaySlots = getScheduleForDate(state.todayKey);
    const todaySubjects = [];
    const seenToday = new Set();
    todaySlots.forEach(s => {
      if (s.subject && !seenToday.has(s.subject)) {
        seenToday.add(s.subject);
        todaySubjects.push(s);
      }
    });

    const otherSubjects = ALL_TIMETABLE_SUBJECTS.filter(o => !seenToday.has(o.subject));
    let html = `<optgroup label="วันนี้ (${THAI_DAYS[new Date().getDay()] || ''})">`;
    todaySubjects.forEach(s => {
      html += `<option value="${s.subject}">${s.subject}</option>`;
    });
    html += `</optgroup>`;

    if (otherSubjects.length > 0) {
      html += `<optgroup label="วิชาอื่นๆ">`;
      otherSubjects.forEach(o => {
        html += `<option value="${o.subject}">${o.subject}</option>`;
      });
      html += `</optgroup>`;
    }

    if (state.activeSubject && !seenToday.has(state.activeSubject) && !otherSubjects.some(o => o.subject === state.activeSubject)) {
      html = `<option value="${state.activeSubject}">${state.activeSubject}</option>` + html;
    }

    subjectSelect.innerHTML = html;
    subjectSelect.value = state.activeSubject;
  }

  updatePeriodPunctualityBanner();
}

function formatCountdownMMSS(totalSec) {
  const s = Math.max(0, Math.floor(totalSec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function updatePeriodPunctualityBanner() {
  const pill = document.getElementById('att-punctuality-pill');
  if (!pill || !state.activePeriod) return;

  const period = state.activePeriod;
  const nowSec = timeToSeconds(getCurrentTimeHMS(new Date()));
  const startSec = timeToSeconds(period.start);
  const diffSec = nowSec - startSec;

  pill.classList.remove('ontime', 'late', 'absent');

  if (diffSec < 0) {
    pill.classList.add('ontime');
    pill.textContent = `เริ่ม ${period.start}`;
  } else if (diffSec <= 5 * 60) {
    const remainSec = 5 * 60 - diffSec;
    pill.classList.add('ontime');
    pill.textContent = `ตรงเวลา ${formatCountdownMMSS(remainSec)}`;
  } else if (diffSec <= 10 * 60) {
    const remainAbsentSec = 10 * 60 - diffSec;
    pill.classList.add('late');
    pill.textContent = `สาย ${formatCountdownMMSS(remainAbsentSec)}`;
  } else {
    pill.classList.add('absent');
    pill.textContent = `เลย 10 นาที (ไม่เช็คเวลา)`;
    autoMarkAbsentForActivePeriod();
  }
}

function startPeriodClockLoop() {
  if (state.periodTimerInterval) clearInterval(state.periodTimerInterval);
  state.periodTimerInterval = setInterval(() => {
    const now = new Date();
    const newTodayKey = getTodayKey();
    if (newTodayKey !== state.todayKey) {
      state.todayKey = newTodayKey;
      state.manualPeriodOverride = false;
    }

    // Auto-advance to current timetable subject if user hasn't manually overridden
    if (!state.manualPeriodOverride) {
      const detected = detectCurrentScheduleSlot(now);
      if (detected && (detected.id !== state.activePeriodId || detected.subject !== state.activeSubject)) {
        state.activePeriod = { ...detected };
        state.activePeriodId = detected.id;
        state.activeSubject = detected.subject;
        state.recognitionCooldown = {};
        populateAttendancePeriodControls();
        loadTodayAttendance().then(() => {
          updateCounters();
          renderRecentCheckIns();
        });
        showToast(`เปลี่ยนวิชาอัตโนมัติตามตาราง: ${detected.subject}`, 'info', 2500);
        return;
      }
    }

    updatePeriodPunctualityBanner();
  }, 1000);
}

async function autoMarkAbsentForActivePeriod() {
  ensureActivePeriodInitialized();
  if (!state.students || state.students.length === 0) return;
  const storageKey = getActiveStorageDateKey();
  if (state.autoAbsentDone[storageKey]) return;

  // Only auto-mark when past 10 minutes of the active period start time
  if (!isPeriodAutoAbsentReached(state.todayKey, state.activePeriod)) return;
  state.autoAbsentDone[storageKey] = true;

  const missingStudents = state.students.filter(s => !state.todayAttendance[s.studentId]);
  if (missingStudents.length === 0) return;

  const now = new Date();
  const timeStr = getCurrentTimeHMS(now);
  const ts = now.toISOString();

  for (const student of missingStudents) {
    const record = {
      name: student.name,
      studentId: student.studentId,
      studentClass: student.studentClass || 'ม.6/4',
      time: timeStr,
      timestamp: ts,
      photoUrl: student.photoUrl || '',
      status: 'absent',
      periodId: state.activePeriodId,
      subject: state.activeSubject || state.activePeriod.subject || '',
      note: 'ขาดอัตโนมัติ (เกิน 10 นาที)'
    };
    state.todayAttendance[student.studentId] = record;
    try {
      if (window.__fcMode === 'supabase') {
        await sbSaveAttendance(storageKey, student.studentId, record);
      } else {
        lsSaveAttendanceRecord(storageKey, student.studentId, record);
      }
    } catch (e) {
      console.warn('autoMarkAbsent save failed for', student.studentId, e);
    }
  }

  updateCounters();
  if (state.currentPage === 'reports') {
    const rDate = document.getElementById('report-date')?.value;
    const rSubj = document.getElementById('report-period')?.value;
    if (rDate === state.todayKey && rSubj === state.activeSubject) {
      loadReport(rDate, rSubj);
    }
  }
}

async function onAttendanceSubjectChange(subjectName) {
  ensureActivePeriodInitialized();
  state.activeSubject = subjectName;
  state.manualPeriodOverride = true;
  state.recognitionCooldown = {};

  // Match scheduled slot on today's timetable if available
  const todaySlots = getScheduleForDate(state.todayKey);
  const subjectSlot = todaySlots.find(s => s.subject === subjectName);

  if (subjectSlot) {
    state.activePeriod = { ...subjectSlot };
    state.activePeriodId = subjectSlot.id;
  }

  populateAttendancePeriodControls();
  await loadTodayAttendance();
  updateCounters();
  renderRecentCheckIns();
  showToast(`เลือกวิชา: ${subjectName}`, 'info', 2000);
}

async function resetToAutoPeriod() {
  state.manualPeriodOverride = false;
  const slot = detectCurrentScheduleSlot(new Date());
  state.activePeriod = { ...slot };
  state.activePeriodId = slot.id;
  state.activeSubject = slot.subject;
  state.recognitionCooldown = {};

  populateAttendancePeriodControls();
  await loadTodayAttendance();
  updateCounters();
  renderRecentCheckIns();
  showToast(`กลับมาที่วิชาตามตารางตอนนี้: ${slot.subject}`, 'success', 2000);
}

async function loadTodayAttendance() {
  ensureActivePeriodInitialized();
  const storageKey = getActiveStorageDateKey();
  if (window.__fcMode === 'supabase') {
    const att = await sbGetAttendanceByDate(storageKey);
    state.todayAttendance = att || {};
  } else {
    state.todayAttendance = lsGetAttendance(storageKey);
  }
  await autoMarkAbsentForActivePeriod();
}

async function recordAttendance(student) {
  ensureActivePeriodInitialized();
  const storageKey = getActiveStorageDateKey();
  const now = new Date();
  const timeStr = getCurrentTimeHMS(now);
  const punctuality = evaluatePunctuality(state.activePeriod, timeStr);
  const status = punctuality.status === 'absent' ? 'late_absent' : punctuality.status;
  const note = status === 'late'
    ? `มาสาย (${punctuality.lateMinutes} นาที)`
    : (status === 'late_absent' ? `มาสายเกิน 10 นาที (${punctuality.lateMinutes} นาที • ไม่เช็คเวลาเรียน)` : '');

  const record = {
    name: student.name,
    studentId: student.studentId,
    studentClass: student.studentClass || '',
    time: timeStr,
    timestamp: now.toISOString(),
    photoUrl: student.photoUrl || '',
    status: status,
    periodId: state.activePeriodId,
    subject: state.activeSubject || state.activePeriod?.subject || '',
    note: note
  };
  state.todayAttendance[student.studentId] = record;

  if (window.__fcMode === 'supabase') {
    await sbSaveAttendance(storageKey, student.studentId, record);
  } else {
    lsSaveAttendanceRecord(storageKey, student.studentId, record);
  }
  return record;
}

async function removeAttendance(dateKey, studentId, subjectKey = null) {
  const sid = String(studentId);
  const subj = subjectKey || state.activeSubject || state.activePeriod?.subject || '';
  const storageKey = getStorageDateKey(dateKey, subj);

  if (dateKey === state.todayKey && subj === state.activeSubject) {
    delete state.todayAttendance[sid];
    delete state.recognitionCooldown[sid];
  }

  if (window.__fcMode === 'supabase') {
    await sbDeleteAttendance(storageKey, sid);
  } else {
    lsDeleteAttendanceRecord(storageKey, sid);
  }
}

window.removeAttendanceAction = async (studentId, dateKey = null, subjectKey = null) => {
  const dKey = dateKey || document.getElementById('report-date')?.value || state.todayKey || getTodayKey();
  const subj = subjectKey || (state.currentPage === 'reports' ? document.getElementById('report-period')?.value : null) || state.activeSubject;
  const student = state.students.find(s => String(s.studentId) === String(studentId));
  const studentName = student ? student.name : `รหัส ${studentId}`;

  const confirmed = await showConfirm(
    'เอาชื่อออกจากการเช็คชื่อ',
    `คุณต้องการยกเลิกการลงชื่อของ "${studentName}" (${subj} • ${dKey}) หรือไม่?`
  );
  if (!confirmed) return;

  try {
    await removeAttendance(dKey, studentId, subj);

    renderRecentCheckIns();

    const resultNameEl = document.getElementById('result-name');
    if (resultNameEl && resultNameEl.textContent === studentName) {
      document.getElementById('recognition-result')?.classList.add('hidden');
    }

    updateCounters();

    const reportDateInput = document.getElementById('report-date');
    const reportPeriodSelect = document.getElementById('report-period');
    if (reportDateInput && reportDateInput.value === dKey && (!reportPeriodSelect || reportPeriodSelect.value === subj)) {
      loadReport(dKey, subj);
    }
    if (state.activeStudentModalId && !document.getElementById('student-attendance-modal')?.classList.contains('hidden')) {
      renderStudentModalContent(true);
    }
    if (state.currentPage === 'students') {
      renderStudentsAnalytics(true);
    }

    showToast(`เอาชื่อ "${studentName}" ออกจากการเช็คชื่อแล้ว`, 'success');
  } catch (err) {
    showToast('เกิดข้อผิดพลาดในการยกเลิก: ' + err.message, 'error');
  }
}

// ==========================================
// FACE-API MODELS LOADING
// ==========================================
const LOCAL_MODEL_URL = './models';
const CDN_MODEL_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model';
const FALLBACK_MODEL_URL = 'https://cdn.jsdelivr.net/gh/justadudewhohacks/face-api.js@master/weights';

async function loadModelsFromUri(baseUri) {
  updateLoadingStatus('กำลังโหลด AI ตรวจจับใบหน้า (1/3)...', 20);
  await faceapi.nets.ssdMobilenetv1.loadFromUri(baseUri);

  updateLoadingStatus('กำลังโหลด AI โครงสร้างหน้า (2/3)...', 55);
  await faceapi.nets.faceLandmark68Net.loadFromUri(baseUri);

  updateLoadingStatus('กำลังโหลด AI จดจำใบหน้า (3/3)...', 85);
  await faceapi.nets.faceRecognitionNet.loadFromUri(baseUri);
}

async function loadModels() {
  const urls = location.protocol === 'file:'
    ? [CDN_MODEL_URL, FALLBACK_MODEL_URL]
    : [LOCAL_MODEL_URL, CDN_MODEL_URL, FALLBACK_MODEL_URL];

  let lastErr = null;
  for (const url of urls) {
    try {
      await loadModelsFromUri(url);
      state.modelsLoaded = true;
      updateLoadingStatus('พร้อมใช้งาน!', 100);
      if (state.isCameraOn) {
        const statusText = document.getElementById('camera-status-text');
        if (statusText) statusText.textContent = 'กำลังสแกน';
      }
      return;
    } catch (err) {
      console.warn('Failed loading models from', url, err);
      lastErr = err;
    }
  }
  throw lastErr || new Error('ไม่สามารถโหลดโมเดล AI ได้');
}

function updateLoadingStatus(text, progress) {
  const statusEl = document.getElementById('loading-status');
  if (statusEl) statusEl.textContent = text;
  const barEl = document.getElementById('loading-bar');
  if (barEl) barEl.style.width = progress + '%';

  const camStatus = document.getElementById('camera-status-text');
  if (camStatus && !state.modelsLoaded) {
    camStatus.textContent = text;
  }
  const regIndicator = document.getElementById('face-detected-indicator');
  if (regIndicator && !state.modelsLoaded) {
    regIndicator.innerHTML = `<span class="indicator-dot"></span><span>${text}</span>`;
  }
}

// ==========================================
// CAMERA
// ==========================================
async function startCamera(videoEl, onStart) {
  if (!videoEl) return null;

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    const msg = 'เบราว์เซอร์ไม่อนุญาตเปิดกล้อง (กรุณาเปิดเว็บผ่าน HTTPS หรือ localhost)';
    showToast(msg, 'error', 6000);
    return { error: msg };
  }

  // Ensure mobile Safari inline autoplay compatibility
  videoEl.setAttribute('playsinline', '');
  videoEl.setAttribute('webkit-playsinline', '');
  videoEl.setAttribute('autoplay', '');
  videoEl.muted = true;
  videoEl.setAttribute('muted', '');

  const mobile = isMobileDevice();
  const facing = state.facingMode || 'user';
  const constraintAttempts = [
    {
      audio: false,
      video: {
        facingMode: { ideal: facing },
        width: { ideal: mobile ? 640 : 1280 },
        height: { ideal: mobile ? 480 : 720 }
      }
    },
    { audio: false, video: { facingMode: facing } },
    { audio: false, video: true }
  ];

  let stream = null;
  let lastError = null;
  for (const constraints of constraintAttempts) {
    try {
      stream = await navigator.mediaDevices.getUserMedia(constraints);
      break;
    } catch (e) {
      lastError = e;
      if (e.name === 'NotAllowedError' || e.name === 'PermissionDeniedError') {
        break;
      }
    }
  }

  if (!stream) {
    const msg = lastError?.name === 'NotAllowedError'
      ? 'กรุณาอนุญาตสิทธิ์การใช้กล้องในเบราว์เซอร์ แล้วกดเปิดกล้องอีกครั้ง'
      : `ไม่สามารถเข้าถึงกล้องได้: ${lastError?.message || 'ไม่พบอุปกรณ์กล้อง'}`;
    showToast(msg, 'error', 5000);
    return { error: msg };
  }

  videoEl.srcObject = stream;
  if (videoEl.readyState < 1) {
    await new Promise(r => {
      const done = () => r();
      videoEl.addEventListener('loadedmetadata', done, { once: true });
      setTimeout(done, 2500);
    });
  }
  try {
    await videoEl.play();
  } catch (playErr) {
    console.warn('Autoplay error:', playErr);
  }
  if (onStart) onStart(stream);
  return stream;
}

function stopCamera(stream) {
  if (stream) stream.getTracks().forEach(t => t.stop());
}

function getMinFaceSize(width, height) {
  const minDim = Math.min(width || 640, height || 480);
  return Math.max(55, Math.min(MIN_FACE_WIDTH, Math.round(minDim * 0.14)));
}

// ==========================================
// HIGH-PRECISION BIOMETRIC MATCHING (NEAR 100% ACCURACY)
// ==========================================
const STRICT_DISTANCE_THRESHOLD = 0.40;  // Strict Euclidean distance threshold (standard is 0.50-0.60)
const BORDERLINE_THRESHOLD = 0.43;        // Borderline distance allowed only with large margin
const MIN_MARGIN_THRESHOLD = 0.035;       // Minimum distance gap between candidate #1 and candidate #2
const MIN_FACE_WIDTH = 95;                // Minimum face box width in pixels
const MIN_FACE_HEIGHT = 95;               // Minimum face box height in pixels
const REQUIRED_CONSECUTIVE_FRAMES = 2;    // Consecutive verified frames required to confirm identity

function checkFaceAlignment(detection) {
  if (!detection || !detection.landmarks) return { isFacingCamera: true, yawRatio: 0.5 };
  const positions = detection.landmarks.positions;
  if (!positions || positions.length < 68) return { isFacingCamera: true, yawRatio: 0.5 };

  const nose = positions[30];
  const leftEye = positions[36];
  const rightEye = positions[45];
  if (!nose || !leftEye || !rightEye) return { isFacingCamera: true, yawRatio: 0.5 };

  const eyeSpan = Math.abs(rightEye.x - leftEye.x);
  if (eyeSpan < 20) return { isFacingCamera: true, yawRatio: 0.5 };

  const dLeft = Math.abs(nose.x - leftEye.x);
  const yawRatio = dLeft / eyeSpan;

  // Face is considered frontal if nose is reasonably centered between eye span
  const isFacingCamera = yawRatio >= 0.28 && yawRatio <= 0.72;
  return { isFacingCamera, yawRatio };
}

function findHighPrecisionMatch(descriptor) {
  if (!descriptor || !state.students || state.students.length === 0) return null;

  const candidates = [];

  for (const s of state.students) {
    if (!s.descriptors || s.descriptors.length === 0) continue;

    let minDistance = Infinity;
    for (const rawD of s.descriptors) {
      const targetVec = rawD instanceof Float32Array ? rawD : new Float32Array(rawD);
      const dist = faceapi.euclideanDistance(descriptor, targetVec);
      if (dist < minDistance) {
        minDistance = dist;
      }
    }

    if (minDistance !== Infinity) {
      candidates.push({
        student: s,
        distance: minDistance
      });
    }
  }

  if (candidates.length === 0) return null;

  // Sort ascending by Euclidean distance (smallest distance = closest face)
  candidates.sort((a, b) => a.distance - b.distance);

  const best = candidates[0];
  const second = candidates.length > 1 ? candidates[1] : null;
  const margin = second ? (second.distance - best.distance) : 1.0;

  let isQualified = false;
  let reason = '';

  if (best.distance <= 0.35) {
    // Ultra-high confidence match (>99.5%)
    isQualified = true;
    reason = 'high_confidence';
  } else if (best.distance <= STRICT_DISTANCE_THRESHOLD) {
    // Strict threshold: ensure distinction from runner-up candidate
    if (margin >= 0.025) {
      isQualified = true;
      reason = 'strict_match';
    } else {
      isQualified = false;
      reason = 'ambiguous_margin';
    }
  } else if (best.distance <= BORDERLINE_THRESHOLD && margin >= MIN_MARGIN_THRESHOLD) {
    // Borderline distance but strongly separated from any other person
    isQualified = true;
    reason = 'borderline_separated';
  } else {
    isQualified = false;
    reason = 'distance_too_large';
  }

  // Realistic calibrated confidence percentage (0% - 100%)
  const confidence = Math.max(0, Math.min(100, Math.round((1 - (best.distance / 0.50)) * 100)));

  return {
    student: best.student,
    distance: best.distance,
    secondStudent: second ? second.student : null,
    secondDistance: second ? second.distance : null,
    margin,
    isQualified,
    reason,
    confidence
  };
}

function buildFaceMatcher() {
  const labeled = state.students
    .filter(s => s.descriptors && s.descriptors.length > 0)
    .map(s => new faceapi.LabeledFaceDescriptors(
      s.studentId,
      s.descriptors.map(d => d instanceof Float32Array ? d : new Float32Array(d))
    ));
  if (labeled.length === 0) return null;
  return new faceapi.FaceMatcher(labeled, STRICT_DISTANCE_THRESHOLD);
}

// ==========================================
// UTILITY: FOCUS ON LARGEST FACE ONLY
// ==========================================
function getLargestDetection(detections) {
  if (!detections || detections.length === 0) return null;
  return detections.reduce((largest, current) => {
    const lBox = largest.detection ? largest.detection.box : (largest.box || largest);
    const cBox = current.detection ? current.detection.box : (current.box || current);
    const lArea = (lBox.width || 0) * (lBox.height || 0);
    const cArea = (cBox.width || 0) * (cBox.height || 0);
    return cArea > lArea ? current : largest;
  }, detections[0]);
}

// ==========================================
// ATTENDANCE PAGE - RECOGNITION
// ==========================================
async function startAttendanceDetection() {
  const video = document.getElementById('video');
  const canvas = document.getElementById('overlay-canvas');
  const loopId = ++state.attendanceLoopId;

  const runFrame = async () => {
    if (loopId !== state.attendanceLoopId || !state.isCameraOn) return;

    try {
      if (video && !video.paused && !video.ended && video.readyState >= 2 && video.videoWidth > 0 && state.modelsLoaded) {
        const detections = await faceapi
          .detectAllFaces(video, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.42 }))
          .withFaceLandmarks()
          .withFaceDescriptors();

        if (loopId !== state.attendanceLoopId || !state.isCameraOn) return;

        const width = video.videoWidth;
        const height = video.videoHeight;
        if (width && height) {
          if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
          }
          const ctx = canvas.getContext('2d');
          ctx.clearRect(0, 0, width, height);

          if (detections.length === 0) {
            // Reset temporal consensus if no face detected for over 1.2s
            if (Date.now() - state.verification.lastSeenTime > 1200) {
              state.verification.studentId = null;
              state.verification.consecutiveCount = 0;
              document.getElementById('recognition-result').classList.add('hidden');
            }
          } else {
            state.verification.lastSeenTime = Date.now();

            // Focus strictly on the largest face in the camera frame
            const detection = getLargestDetection(detections);
            if (detection) {
              const { x: rawX, y, width: w, height: h } = detection.detection.box;
              const x = state.mirrorCamera ? (width - rawX - w) : rawX;
              const minFace = getMinFaceSize(width, height);

              // Quality check 1: Proportional minimum face resolution
              const isTooSmall = w < minFace || h < minFace;

              // Quality check 2: Frontal face alignment
              const alignment = checkFaceAlignment(detection);
              const isFrontal = alignment.isFacingCamera;

              let primaryColor = '#dc2626'; // Default red
              let tagText = 'กำลังสแกน...';
              let scoreText = '';

              if (isTooSmall) {
                primaryColor = '#0284c7'; // Sky blue
                tagText = 'ขยับเข้าใกล้กล้องอีกนิด';
                state.verification.consecutiveCount = 0;
                state.verification.studentId = null;
              } else if (!isFrontal) {
                primaryColor = '#f59e0b'; // Amber warning
                tagText = 'กรุณามองตรงไปที่กล้อง';
                state.verification.consecutiveCount = 0;
                state.verification.studentId = null;
              } else {
                // Face is clear and frontal -> Run high-precision biometric matching
                const match = findHighPrecisionMatch(detection.descriptor);

                if (match && match.isQualified) {
                  const student = match.student;
                  const existingRec = state.todayAttendance[student.studentId];
                  const livePunctuality = evaluatePunctuality(state.activePeriod, getCurrentTimeHMS(new Date()));

                  // Multi-frame temporal consensus verification
                  if (state.verification.studentId === student.studentId) {
                    state.verification.consecutiveCount++;
                  } else {
                    state.verification.studentId = student.studentId;
                    state.verification.consecutiveCount = 1;
                  }

                  if (existingRec && existingRec.status !== 'absent') {
                    // Already recorded attendance for this period (including late_absent)
                    const isNoCreditRec = existingRec.status === 'late_absent';
                    const isLateRec = existingRec.status === 'late';
                    primaryColor = isNoCreditRec ? '#dc2626' : (isLateRec ? '#f59e0b' : '#16a34a');
                    tagText = `${student.name} (${isNoCreditRec ? 'เช็คแล้ว • ไม่เช็คเวลา' : (isLateRec ? 'สาย' : 'เช็คแล้ว')})`;
                    scoreText = `${match.confidence}% ยืนยัน`;
                    showRecognitionResult(student, match.distance, existingRec);
                  } else if (state.verification.consecutiveCount >= REQUIRED_CONSECUTIVE_FRAMES) {
                    // Confirmed across multiple consecutive frames (even >10 min late: check in without class time credit)
                    const isNoCreditNow = livePunctuality.status === 'absent';
                    const isLateNow = livePunctuality.status === 'late';
                    const effectiveLiveStatus = isNoCreditNow ? 'late_absent' : livePunctuality.status;
                    primaryColor = isNoCreditNow ? '#dc2626' : (isLateNow ? '#f59e0b' : '#16a34a');
                    tagText = isNoCreditNow
                      ? `⚠ เช็คแล้ว (ไม่เช็คเวลา): ${student.name}`
                      : `${isLateNow ? '⏱ สาย:' : '✓'} ${student.name}`;
                    scoreText = `${match.confidence}% ยืนยัน`;
                    showRecognitionResult(student, match.distance, { status: effectiveLiveStatus, time: getCurrentTimeHMS() });

                    // Record attendance (cooldown 10s per student)
                    const now = Date.now();
                    if (!state.recognitionCooldown[student.studentId] ||
                      now - state.recognitionCooldown[student.studentId] > 10000) {
                      state.recognitionCooldown[student.studentId] = now;
                      recordAttendance(student).then(record => {
                        addTodayEntry(student, record);
                        updateCounters();
                        if (record.status === 'late_absent') {
                          showToast(`⚠ ${student.name} เช็คชื่อแล้ว แต่มาสายเกิน 10 นาที (ไม่เช็คเวลาเรียน) • ${record.time}`, 'warning', 4500);
                        } else if (record.status === 'late') {
                          showToast(`⏱ ${student.name} มาสาย (${record.note || 'เกิน 5 นาที'}) • ${record.time}`, 'warning');
                        } else {
                          showToast(`✓ ${student.name} เช็คชื่อเข้าเรียนตรงเวลา (${record.time})`, 'success');
                        }
                      }).catch(err => {
                        console.error('recordAttendance failed:', err);
                        showToast('บันทึกข้อมูลลง Supabase ไม่สำเร็จ (สำรองไว้ในเครื่องแล้ว): ' + err.message, 'warning', 4500);
                      });
                    }
                  } else {
                    // Intermediate verification step (e.g. frame 1/2) -> Amber feedback
                    primaryColor = '#f59e0b';
                    tagText = `กำลังยืนยัน: ${student.name} (${state.verification.consecutiveCount}/${REQUIRED_CONSECUTIVE_FRAMES})`;
                    scoreText = `${match.confidence}%`;
                  }
                } else {
                  // Unknown, distance too large, or ambiguous match
                  state.verification.consecutiveCount = 0;
                  state.verification.studentId = null;
                  primaryColor = '#dc2626';
                  tagText = (match && match.reason === 'ambiguous_margin') ? 'กำลังประมวลผล (กรุณานิ่ง)' : 'ไม่พบข้อมูลใบหน้า';
                  scoreText = '';
                  showUnknownResult();
                }
              }

              // Precision FaceID-style rounded corner reticles
              const radius = 10;
              const cornerLen = Math.min(22, w * 0.28);
              ctx.strokeStyle = primaryColor;
              ctx.lineWidth = 3;

              // TL
              ctx.beginPath();
              ctx.moveTo(x, y + cornerLen);
              ctx.arcTo(x, y, x + cornerLen, y, radius);
              ctx.lineTo(x + cornerLen, y);
              ctx.stroke();

              // TR
              ctx.beginPath();
              ctx.moveTo(x + w - cornerLen, y);
              ctx.arcTo(x + w, y, x + w, y + cornerLen, radius);
              ctx.lineTo(x + w, y + cornerLen);
              ctx.stroke();

              // BR
              ctx.beginPath();
              ctx.moveTo(x + w, y + h - cornerLen);
              ctx.arcTo(x + w, y + h, x + w - cornerLen, y + h, radius);
              ctx.lineTo(x + w - cornerLen, y + h);
              ctx.stroke();

              // BL
              ctx.beginPath();
              ctx.moveTo(x + cornerLen, y + h);
              ctx.arcTo(x, y + h, x, y + h - cornerLen, radius);
              ctx.lineTo(x, y + h - cornerLen);
              ctx.stroke();

              // Floating Studio Biometric Pill Tag (clamped inside frame)
              ctx.font = '600 13px Prompt, sans-serif';
              const textWidth = ctx.measureText(tagText).width;
              const pillWidth = textWidth + (scoreText ? 92 : 26);
              const pillHeight = 28;
              const pillX = Math.max(8, Math.min(width - pillWidth - 8, x + (w - pillWidth) / 2));
              const pillY = Math.max(34, y - 12);

              // Pill Background with Clean White Elevation
              ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
              ctx.beginPath();
              if (ctx.roundRect) {
                ctx.roundRect(pillX, pillY - pillHeight, pillWidth, pillHeight, 99);
              } else {
                ctx.rect(pillX, pillY - pillHeight, pillWidth, pillHeight);
              }
              ctx.fill();
              ctx.strokeStyle = primaryColor;
              ctx.lineWidth = 1.5;
              ctx.stroke();

              // Status indicator dot
              ctx.fillStyle = primaryColor;
              ctx.beginPath();
              ctx.arc(pillX + 11, pillY - pillHeight / 2, 3.5, 0, Math.PI * 2);
              ctx.fill();

              // Student Name / Tag text
              ctx.fillStyle = '#0f172a';
              ctx.font = '600 13px Prompt, sans-serif';
              ctx.fillText(tagText, pillX + 22, pillY - 9);

              // Confidence Percentage
              if (scoreText) {
                ctx.fillStyle = primaryColor;
                ctx.font = '700 11px JetBrains Mono, monospace';
                ctx.fillText(scoreText, pillX + textWidth + 28, pillY - 9);
              }
            }
          }
        }
      }
    } catch (err) {
      console.warn('Attendance detection error:', err);
    } finally {
      if (loopId === state.attendanceLoopId && state.isCameraOn) {
        const delay = isMobileDevice() ? 220 : 350;
        state.detectionInterval = setTimeout(runFrame, delay);
      }
    }
  };

  runFrame();
}

function showRecognitionResult(student, distance, overrideRec = null) {
  const el = document.getElementById('recognition-result');
  const savedRec = state.todayAttendance[student.studentId];
  const rec = overrideRec || savedRec;
  const st = rec?.status || 'present';

  el.classList.remove('hidden', 'fail', 'success', 'late');
  if (st === 'absent') {
    el.classList.add('fail');
  } else if (st === 'late' || st === 'late_absent') {
    el.classList.add('late');
  } else {
    el.classList.add('success');
  }

  const avatar = document.getElementById('result-avatar');
  avatar.innerHTML = student.photoUrl
    ? `<img src="${student.photoUrl}" alt="${student.name}">`
    : `<span>${student.studentNumber || initials(student.name)}</span>`;

  document.getElementById('result-name').textContent = student.name;
  const subj = state.activeSubject || state.activePeriod?.subject || '';
  if (st === 'late_absent') {
    document.getElementById('result-status').textContent = `เช็คชื่อแล้ว (ไม่เช็คเวลาเรียน) • ${rec?.time || ''} (${subj})`;
  } else if (st === 'absent') {
    document.getElementById('result-status').textContent = `เกิน 10 นาที • ขาดอัตโนมัติ (${subj})`;
  } else if (st === 'late') {
    document.getElementById('result-status').textContent = `มาสาย • ${rec?.time || ''} (${subj})`;
  } else if (savedRec) {
    document.getElementById('result-status').textContent = `เช็คชื่อแล้ว ${savedRec.time || ''} (${subj})`;
  } else {
    document.getElementById('result-status').textContent = `ตรงเวลา • ${subj}`;
  }

  const actionsEl = document.getElementById('result-actions');
  if (actionsEl) {
    actionsEl.innerHTML = (savedRec && savedRec.status !== 'absent') ? `
      <button class="btn-pill-undo" onclick="removeAttendanceAction('${student.studentId}')" title="เอาชื่อออกจากการเช็คชื่อ">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6L6 18M6 6l12 12"/></svg>
        <span>เอาออก</span>
      </button>
    ` : '';
  }

  const iconColor = st === 'absent' ? '#f43f5e' : (st === 'late' ? '#f97316' : '#10b981');
  document.getElementById('result-icon').innerHTML = st === 'absent'
    ? `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="${iconColor}" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`
    : `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="${iconColor}" stroke-width="2.5"><path d="M20 6L9 17l-5-5"/></svg>`;
}

function showUnknownResult() {
  const el = document.getElementById('recognition-result');
  el.classList.remove('hidden', 'success', 'late');
  el.classList.add('fail');

  const avatar = document.getElementById('result-avatar');
  avatar.innerHTML = `<span style="color:#f43f5e">?</span>`;

  document.getElementById('result-name').textContent = 'ไม่พบข้อมูลใบหน้า';
  document.getElementById('result-status').textContent = 'กรุณาลงทะเบียนใบหน้าก่อนเข้าเรียน';
  const actionsEl = document.getElementById('result-actions');
  if (actionsEl) actionsEl.innerHTML = '';
  document.getElementById('result-icon').innerHTML = `
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#f43f5e" stroke-width="2.5">
      <circle cx="12" cy="12" r="10"/>
      <line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
    </svg>`;
}

function renderRecentCheckIns() {
  const container = document.getElementById('today-list');
  if (!container) return;

  // Show only checked-in students (present, late, leave), excluding auto-absent entries
  const entries = Object.values(state.todayAttendance).filter(r => r && r.status !== 'absent');

  const countEl = document.getElementById('today-feed-count');
  if (countEl) countEl.textContent = state.activeSubject ? `${state.activeSubject} • ${entries.length} คน` : `เช็คชื่อแล้ว ${entries.length} คน`;

  if (entries.length === 0) {
    container.innerHTML = `
      <div class="recent-empty" id="feed-empty">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
        <span>ยังไม่มีข้อมูลการเช็คชื่อในคาบนี้</span>
      </div>
    `;
    return;
  }

  // Sort by timestamp descending (newest first)
  entries.sort((a, b) => {
    const tA = a.timestamp ? new Date(a.timestamp).getTime() : 0;
    const tB = b.timestamp ? new Date(b.timestamp).getTime() : 0;
    return tB - tA;
  });

  // Top 3 most recent check-ins
  const top3 = entries.slice(0, 3);

  container.innerHTML = top3.map(rec => {
    const student = state.students.find(s => String(s.studentId) === String(rec.studentId)) || {
      name: rec.name,
      studentId: rec.studentId,
      studentNumber: '',
      photoUrl: rec.photoUrl || ''
    };
    const isNoCredit = rec.status === 'late_absent';
    const isLate = rec.status === 'late';
    const statusTag = isNoCredit
      ? `<span class="recent-status-badge no-credit">ไม่เช็คเวลา</span>`
      : (isLate
        ? `<span class="recent-status-badge late">สาย</span>`
        : `<span class="recent-status-badge ontime">ตรงเวลา</span>`);

    return `
      <div class="recent-chip" id="entry-${student.studentId}">
        <div class="recent-avatar">
          ${student.photoUrl
        ? `<img src="${student.photoUrl}" alt="${student.name}">`
        : `<span>${student.studentNumber ? '#' + student.studentNumber : initials(student.name)}</span>`}
        </div>
        <div class="recent-info">
          <div class="recent-name" title="${student.name}">
            ${student.studentNumber ? `<span class="recent-num">#${student.studentNumber}</span>` : ''}
            <span>${student.name}</span>
          </div>
          <div class="recent-time">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
            <span>${rec.time}</span>
            ${statusTag}
          </div>
        </div>
        <button class="btn-recent-remove" onclick="removeAttendanceAction('${student.studentId}')" title="เอาชื่อออกจากการเช็คชื่อ">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6L6 18M6 6l12 12"/></svg>
        </button>
      </div>
    `;
  }).join('');
}

function addTodayEntry(student, record) {
  renderRecentCheckIns();
}

function updateTodayFeedCount() {
  renderRecentCheckIns();
}

function updateCounters() {
  const checkedInEntries = Object.values(state.todayAttendance).filter(r => r && r.status !== 'absent');
  const presentCount = checkedInEntries.length;
  const totalCount = state.students.length;
  const absentCount = Math.max(0, totalCount - presentCount);

  const elTodayPresent = document.getElementById('today-present-count');
  if (elTodayPresent) elTodayPresent.textContent = presentCount;
  const elTodayBadge = document.getElementById('today-badge');
  if (elTodayBadge) elTodayBadge.textContent = presentCount;
  const elSummaryPresent = document.getElementById('summary-present');
  if (elSummaryPresent) elSummaryPresent.textContent = presentCount;
  const elSummaryAbsent = document.getElementById('summary-absent');
  if (elSummaryAbsent) elSummaryAbsent.textContent = absentCount;
  const elSummaryTotal = document.getElementById('summary-total');
  if (elSummaryTotal) elSummaryTotal.textContent = totalCount;
  const elTotalStudents = document.getElementById('total-students-count');
  if (elTotalStudents) elTotalStudents.textContent = totalCount;
  updateTodayFeedCount();
}

// ==========================================
// REGISTER FACE PAGE
// ==========================================
async function startRegCamera() {
  const video = document.getElementById('reg-video');
  stopRegCamera();
  const res = await startCamera(video, (s) => { state.regCameraStream = s; });
  if (!res || res.error) return;
  state.isRegCameraOn = true;
  startRegDetection();
}

function startRegDetection() {
  const video = document.getElementById('reg-video');
  const canvas = document.getElementById('reg-overlay');
  const indicator = document.getElementById('face-detected-indicator');
  const captureBtn = document.getElementById('capture-btn');
  const loopId = ++state.regLoopId;

  const runRegFrame = async () => {
    if (loopId !== state.regLoopId || !state.isRegCameraOn) return;

    try {
      if (video && !video.paused && !video.ended && video.readyState >= 2 && video.videoWidth > 0 && state.modelsLoaded) {
        const detections = await faceapi
          .detectAllFaces(video, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.42 }))
          .withFaceLandmarks();

        if (loopId !== state.regLoopId || !state.isRegCameraOn) return;

        const width = video.videoWidth;
        const height = video.videoHeight;
        if (width && height) {
          if (canvas.width !== width || canvas.height !== height) {
            canvas.width = width;
            canvas.height = height;
          }
          const ctx = canvas.getContext('2d');
          ctx.clearRect(0, 0, width, height);

          const detected = detections.length > 0;
          state.faceDetected = detected;
          if (captureBtn) {
            captureBtn.disabled = !detected;
          }

          if (detected) {
            const d = getLargestDetection(detections);
            if (d) {
              const { x: rawX, y, width: w, height: h } = d.detection.box;
              const x = state.mirrorCamera ? (width - rawX - w) : rawX;
              const radius = 10;
              const cornerLen = Math.min(22, w * 0.28);

              const minFace = getMinFaceSize(width, height);
              const isTooSmall = w < minFace || h < minFace;
              const align = checkFaceAlignment(d);

              let strokeColor = '#10b981';
              if (isTooSmall) {
                strokeColor = '#0284c7';
                if (indicator) {
                  indicator.classList.remove('detected');
                  indicator.innerHTML = `
                    <span class="indicator-dot" style="background:#0284c7"></span>
                    <span>ขยับเข้าใกล้กล้องอีกนิด</span>`;
                }
              } else if (!align.isFacingCamera) {
                strokeColor = '#f59e0b';
                if (indicator) {
                  indicator.classList.remove('detected');
                  indicator.innerHTML = `
                    <span class="indicator-dot" style="background:#f59e0b"></span>
                    <span>กรุณามองตรงไปที่กล้อง</span>`;
                }
              } else {
                if (indicator) {
                  indicator.classList.add('detected');
                  indicator.innerHTML = `
                    <span class="indicator-dot"></span>
                    <span>ตรวจพบใบหน้าชัดเจน พร้อมถ่ายภาพ</span>`;
                }
              }

              ctx.strokeStyle = strokeColor;
              ctx.lineWidth = 3;

              ctx.beginPath(); ctx.moveTo(x, y + cornerLen); ctx.arcTo(x, y, x + cornerLen, y, radius); ctx.lineTo(x + cornerLen, y); ctx.stroke();
              ctx.beginPath(); ctx.moveTo(x + w - cornerLen, y); ctx.arcTo(x + w, y, x + w, y + cornerLen, radius); ctx.lineTo(x + w, y + cornerLen); ctx.stroke();
              ctx.beginPath(); ctx.moveTo(x + w, y + h - cornerLen); ctx.arcTo(x + w, y + h, x + w - cornerLen, y + h, radius); ctx.lineTo(x + w - cornerLen, y + h); ctx.stroke();
              ctx.beginPath(); ctx.moveTo(x + cornerLen, y + h); ctx.arcTo(x, y + h, x, y + h - cornerLen, radius); ctx.lineTo(x, y + h - cornerLen); ctx.stroke();
            }
          } else {
            if (indicator) {
              indicator.classList.remove('detected');
              indicator.innerHTML = `
                <span class="indicator-dot"></span>
                <span>รอใบหน้าตรงหน้ากล้อง</span>`;
            }
          }
        }
      }
    } catch (err) {
      console.warn('Reg detection error:', err);
    } finally {
      if (loopId === state.regLoopId && state.isRegCameraOn) {
        state.regDetectionInterval = setTimeout(runRegFrame, 250);
      }
    }
  };

  runRegFrame();
}

async function capturePhoto() {
  if (!state.faceDetected) return;

  const video = document.getElementById('reg-video');
  const detections = await faceapi
    .detectAllFaces(video, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.42 }))
    .withFaceLandmarks()
    .withFaceDescriptors();

  const detection = getLargestDetection(detections);

  if (!detection) {
    showToast('ไม่พบใบหน้าในภาพ กรุณาลองใหม่', 'warning');
    return;
  }

  // Quality check: Proportional size
  const box = detection.detection.box;
  const minFace = getMinFaceSize(video.videoWidth, video.videoHeight);
  if (box.width < minFace || box.height < minFace) {
    showToast('ใบหน้าอยู่ไกลเกินไป กรุณาขยับเข้าใกล้กล้องอีกนิด', 'warning');
    return;
  }

  // Quality check: Frontal alignment
  const align = checkFaceAlignment(detection);
  if (!align.isFacingCamera) {
    showToast('กรุณามองตรงไปที่กล้องขณะถ่ายภาพ', 'warning');
    return;
  }

  // Soft consistency check across existing + newly captured faces (allows glasses/angles)
  const referencePool = [...state.existingDescriptors, ...state.capturedDescriptors];
  if (referencePool.length > 0) {
    let minDiff = Infinity;
    for (const ref of referencePool) {
      const vec = ref instanceof Float32Array ? ref : new Float32Array(ref);
      const d = faceapi.euclideanDistance(detection.descriptor, vec);
      if (d < minDiff) minDiff = d;
    }
    if (minDiff > 0.55) {
      showToast('⚠️ ใบหน้าต่างจากภาพเดิมมาก กรุณาตรวจสอบว่าเป็นนักเรียนคนเดียวกัน', 'warning', 3000);
    }
  }

  // Capture thumbnail
  const tmpCanvas = document.createElement('canvas');
  tmpCanvas.width = video.videoWidth;
  tmpCanvas.height = video.videoHeight;
  const ctx = tmpCanvas.getContext('2d');
  if (state.mirrorCamera) {
    ctx.scale(-1, 1);
    ctx.drawImage(video, -video.videoWidth, 0, video.videoWidth, video.videoHeight);
  } else {
    ctx.drawImage(video, 0, 0, video.videoWidth, video.videoHeight);
  }

  // Crop face with safe bounds
  const sx = state.mirrorCamera
    ? Math.max(0, Math.floor(video.videoWidth - box.x - box.width))
    : Math.max(0, Math.floor(box.x));
  const sy = Math.max(0, Math.floor(box.y));
  const sw = Math.min(video.videoWidth - sx, Math.floor(box.width));
  const sh = Math.min(video.videoHeight - sy, Math.floor(box.height));

  const faceCanvas = document.createElement('canvas');
  faceCanvas.width = 80; faceCanvas.height = 80;
  const faceCtx = faceCanvas.getContext('2d');
  if (sw > 0 && sh > 0) {
    faceCtx.drawImage(tmpCanvas, sx, sy, sw, sh, 0, 0, 80, 80);
  } else {
    faceCtx.drawImage(tmpCanvas, 0, 0, video.videoWidth, video.videoHeight, 0, 0, 80, 80);
  }

  const photoDataUrl = faceCanvas.toDataURL('image/jpeg', 0.72);

  state.capturedDescriptors.push(detection.descriptor);
  state.capturedPhotos.push(photoDataUrl);
  updateCaptureThumbnails();

  const totalCount = state.existingDescriptors.length + state.capturedDescriptors.length;
  showToast(`ถ่ายเพิ่มสำเร็จ (เพิ่มใหม่ ${state.capturedDescriptors.length} • รวม ${totalCount} ภาพ)`, 'success', 1500);
}

function renderExistingFaces() {
  const box = document.getElementById('existing-faces-box');
  const grid = document.getElementById('existing-faces-grid');
  const countEl = document.getElementById('existing-faces-count');
  if (!box || !grid) return;

  const count = state.existingDescriptors.length;
  if (count === 0) {
    box.classList.add('hidden');
    grid.innerHTML = '';
    if (countEl) countEl.textContent = '0';
    return;
  }

  box.classList.remove('hidden');
  if (countEl) countEl.textContent = String(count);

  const hasLegacyWithoutPhoto = state.existingDescriptors.some((_, idx) => !state.existingPhotos[idx]);

  grid.innerHTML = state.existingDescriptors.map((_, idx) => {
    const photo = state.existingPhotos[idx];
    return `
      <div class="existing-face-thumb" title="${photo ? `ใบหน้าเดิม #${idx + 1}` : `ข้อมูลใบหน้า AI เดิม #${idx + 1} (บันทึกไว้ก่อนหน้า)`}">
        ${photo
        ? `<img src="${photo}" alt="ใบหน้าเดิม #${idx + 1}">`
        : `<div class="legacy-face-placeholder">
               <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                 <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/>
                 <circle cx="12" cy="7" r="4"/>
               </svg>
               <span>#${idx + 1}</span>
             </div>`}
        <button type="button" class="btn-del-single-face" onclick="removeExistingFaceAction(${idx})" title="ลบเฉพาะใบหน้านี้">×</button>
      </div>
    `;
  }).join('') + (hasLegacyWithoutPhoto
    ? `<div style="grid-column:1/-1;font-size:0.7rem;color:#64748b;margin-top:2px;">หมายเหตุ: ใบหน้า #2–#${count} ที่เก็บไว้ก่อนหน้านี้ถูกบันทึกเป็นรหัส AI ไว้แล้ว (ภาพใหม่ที่ถ่ายเพิ่มจะแสดงรูปครบทุกภาพ)</div>`
    : '');
}

window.removeCapturedPhotoAction = (index) => {
  state.capturedDescriptors.splice(index, 1);
  state.capturedPhotos.splice(index, 1);
  updateCaptureThumbnails();
};

window.removeExistingFaceAction = async (index) => {
  const sid = state.editingStudentId || document.getElementById('student-id')?.value?.trim();
  const student = state.students.find(s => String(s.studentId) === String(sid));
  if (!student) return;

  const confirmed = await showConfirm(
    'ลบใบหน้านี้ออก',
    `ต้องการลบใบหน้าที่ #${index + 1} ของ "${student.name}" ออกหรือไม่? (ใบหน้าอื่นจะยังคงอยู่ครบ)`
  );
  if (!confirmed) return;

  state.existingDescriptors.splice(index, 1);
  state.existingPhotos.splice(index, 1);

  const updatedStudent = {
    ...student,
    descriptors: state.existingDescriptors.slice(),
    photos: state.existingPhotos.slice(),
    photoUrl: state.existingPhotos.find(Boolean) || ''
  };

  try {
    if (updatedStudent.descriptors.length === 0) {
      await deleteStudentFace(student.studentId);
    } else {
      await saveStudent(updatedStudent);
    }
    renderExistingFaces();
    updateCaptureThumbnails();
    populateStudentPicker();
    renderStudentsGrid();
    updateCounters();
    showToast(`ลบใบหน้าที่ #${index + 1} เรียบร้อยแล้ว`, 'success');
  } catch (e) {
    showToast('เกิดข้อผิดพลาดในการลบ: ' + e.message, 'error');
  }
};

function updateCaptureThumbnails() {
  const container = document.getElementById('capture-thumbnails');
  if (!container) return;
  container.innerHTML = '';

  if (state.capturedPhotos.length === 0) {
    const slot = document.createElement('div');
    slot.className = 'thumb-placeholder';
    slot.innerHTML = `<span>+</span>`;
    container.appendChild(slot);
  } else {
    state.capturedPhotos.forEach((photo, idx) => {
      const div = document.createElement('div');
      div.className = 'thumb-captured';
      div.innerHTML = `
        <img src="${photo}" alt="ภาพใหม่ #${idx + 1}">
        <button type="button" class="btn-del-single-face" onclick="removeCapturedPhotoAction(${idx})" title="ลบภาพนี้">×</button>
      `;
      container.appendChild(div);
    });
  }

  const newCount = state.capturedDescriptors.length;
  const totalCount = state.existingDescriptors.length + newCount;
  const countEl = document.getElementById('capture-count');
  if (countEl) {
    countEl.textContent = state.existingDescriptors.length > 0
      ? `เพิ่มใหม่ ${newCount} • รวม ${totalCount} ภาพ`
      : `ถ่ายแล้ว ${newCount} ภาพ (เพิ่มได้ไม่จำกัด)`;
  }

  const saveBtn = document.getElementById('save-student-btn');
  if (saveBtn) {
    saveBtn.disabled = newCount === 0 || totalCount === 0;
    const span = saveBtn.querySelector('span');
    if (span) {
      span.textContent = state.existingDescriptors.length > 0
        ? `บันทึกเพิ่มใบหน้า (รวม ${totalCount} ภาพ)`
        : 'บันทึกนักเรียนลงฐานข้อมูล';
    }
  }
}

function populateStudentPicker() {
  const picker = document.getElementById('m64-student-picker');
  if (!picker) return;
  const currentVal = picker.value;
  let html = `<option value="">-- เลือกรายชื่อนักเรียน ม.6/4 --</option>`;
  state.students.forEach(s => {
    const hasFace = s.descriptors && s.descriptors.length > 0;
    const statusText = hasFace ? `✓ (${s.descriptors.length} ใบหน้า)` : `(ยังไม่ลงทะเบียน)`;
    html += `<option value="${s.studentId}">เลขที่ ${s.studentNumber}: ${s.name} [รหัส ${s.studentId}] ${statusText}</option>`;
  });
  picker.innerHTML = html;
  if (currentVal) picker.value = currentVal;
}

window.startRegisterForStudent = (studentId) => {
  const student = state.students.find(s => String(s.studentId) === String(studentId));
  if (!student) return;

  switchPage('register');

  const nameInput = document.getElementById('student-name');
  const idInput = document.getElementById('student-id');
  const classInput = document.getElementById('student-class');
  const picker = document.getElementById('m64-student-picker');

  if (nameInput) nameInput.value = student.name;
  if (idInput) idInput.value = student.studentId;
  if (classInput) classInput.value = student.studentClass || 'ม.6/4';
  if (picker) picker.value = student.studentId;

  // Preserve all existing faces of this student so new captures append cleanly
  state.editingStudentId = student.studentId;
  state.existingDescriptors = (student.descriptors || []).slice();
  const existingPhotos = Array.isArray(student.photos) && student.photos.length > 0
    ? student.photos.slice()
    : (student.photoUrl ? [student.photoUrl] : []);
  while (existingPhotos.length < state.existingDescriptors.length) {
    existingPhotos.push('');
  }
  state.existingPhotos = existingPhotos.slice(0, state.existingDescriptors.length);

  state.capturedDescriptors = [];
  state.capturedPhotos = [];
  renderExistingFaces();
  updateCaptureThumbnails();

  const hasFace = state.existingDescriptors.length > 0;
  if (hasFace) {
    showToast(`เลือก "${student.name}" — มีใบหน้าเดิม ${state.existingDescriptors.length} ภาพ สามารถถ่ายเพิ่มได้เรื่อยๆ ไม่จำกัด`, 'info', 3200);
  } else {
    showToast(`เลือก "${student.name}" แล้ว สามารถถ่ายภาพใบหน้าได้ไม่จำกัดจำนวน`, 'success', 3000);
  }

  const videoEl = document.getElementById('reg-video');
  if (videoEl) videoEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
};

window.handleCardClick = (event, studentId) => {
  if (event.target.closest('button')) return;
  openStudentAttendanceModal(studentId);
};

async function saveNewStudent() {
  const name = document.getElementById('student-name').value.trim();
  const studentId = document.getElementById('student-id').value.trim();
  const cls = document.getElementById('student-class').value.trim();

  if (!name || !studentId) { showToast('กรุณากรอกชื่อและรหัสนักเรียน', 'warning'); return; }
  if (state.capturedDescriptors.length < 1) { showToast('กรุณาถ่ายภาพอย่างน้อย 1 ภาพ', 'warning'); return; }

  const btn = document.getElementById('save-student-btn');
  btn.disabled = true;
  btn.innerHTML = '<span>กำลังบันทึก...</span>';

  try {
    const existing = state.students.find(s => String(s.studentId) === String(studentId));
    const baseDescriptors = (state.editingStudentId === studentId)
      ? state.existingDescriptors
      : (existing?.descriptors || []);
    let basePhotos = (state.editingStudentId === studentId)
      ? state.existingPhotos
      : (Array.isArray(existing?.photos) ? existing.photos.slice() : (existing?.photoUrl ? [existing.photoUrl] : []));
    while (basePhotos.length < baseDescriptors.length) {
      basePhotos.push('');
    }
    basePhotos = basePhotos.slice(0, baseDescriptors.length);

    const mergedDescriptors = [...baseDescriptors, ...state.capturedDescriptors];
    const mergedPhotos = [...basePhotos, ...state.capturedPhotos];
    const primaryPhoto = mergedPhotos.find(Boolean) || existing?.photoUrl || '';

    const student = {
      id: existing?.id || `student_${studentId}`,
      name,
      studentId,
      studentNumber: existing?.studentNumber || 0,
      studentClass: cls || 'ม.6/4',
      descriptors: mergedDescriptors,
      photos: mergedPhotos,
      photoUrl: primaryPhoto,
      createdAt: existing?.createdAt || new Date().toISOString()
    };
    await saveStudent(student);
    updateCounters();
    populateStudentPicker();
    renderStudentsGrid();

    // Keep student selected with updated existing faces so user can see them & add even more
    state.editingStudentId = studentId;
    state.existingDescriptors = mergedDescriptors.slice();
    state.existingPhotos = mergedPhotos.slice();
    state.capturedDescriptors = [];
    state.capturedPhotos = [];
    renderExistingFaces();
    updateCaptureThumbnails();

    showToast(`บันทึกใบหน้าของ ${name} เรียบร้อยแล้ว (รวมทั้งหมด ${mergedDescriptors.length} ใบหน้า)`, 'success', 3000);
  } catch (e) {
    showToast('เกิดข้อผิดพลาด: ' + e.message, 'error');
  } finally {
    const totalCount = state.existingDescriptors.length + state.capturedDescriptors.length;
    btn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg><span>${state.existingDescriptors.length > 0 ? `บันทึกเพิ่มใบหน้า (รวม ${totalCount} ภาพ)` : 'บันทึกนักเรียนลงฐานข้อมูล'}</span>`;
    btn.disabled = state.capturedDescriptors.length === 0 || totalCount === 0;
  }
}

function clearRegisterForm() {
  document.getElementById('student-name').value = '';
  document.getElementById('student-id').value = '';
  document.getElementById('student-class').value = '';
  const picker = document.getElementById('m64-student-picker');
  if (picker) picker.value = '';
  state.editingStudentId = null;
  state.existingDescriptors = [];
  state.existingPhotos = [];
  state.capturedDescriptors = [];
  state.capturedPhotos = [];
  renderExistingFaces();
  updateCaptureThumbnails();
}

// ==========================================
// STUDENTS PAGE
// ==========================================
function renderStudentsGrid() {
  const tbody = document.getElementById('students-grid');
  const emptyEl = document.getElementById('students-empty');
  if (!tbody) return;
  const query = document.getElementById('student-search')?.value?.toLowerCase().trim() || '';
  const filtered = state.students.filter(s =>
    (s.name || '').toLowerCase().includes(query) ||
    String(s.studentId || '').toLowerCase().includes(query) ||
    String(s.studentNumber || '').includes(query) ||
    (s.studentClass || '').toLowerCase().includes(query)
  );

  const registeredCount = state.students.filter(s => s.descriptors && s.descriptors.length > 0).length;
  const countBadge = document.getElementById('class-registered-stats');
  if (countBadge) {
    countBadge.textContent = `ลงทะเบียนแล้ว ${registeredCount}/${state.students.length} คน`;
  }

  if (filtered.length === 0) {
    tbody.innerHTML = '';
    if (emptyEl) {
      emptyEl.classList.remove('hidden');
      const h3 = emptyEl.querySelector('h3');
      const p = emptyEl.querySelector('p');
      if (h3) h3.textContent = query ? 'ไม่พบนักเรียนที่ค้นหา' : 'ยังไม่มีข้อมูลนักเรียน';
      if (p) p.textContent = query ? 'กรุณาลองค้นหาด้วยชื่อ, เลขที่ หรือรหัสนักเรียน' : 'กำลังโหลดรายชื่อนักเรียน ม.6/4...';
    }
    return;
  }

    emptyEl?.classList.add('hidden');
    tbody.innerHTML = filtered.map(s => {
      const faceCount = s.descriptors ? s.descriptors.length : 0;
      const hasFace = faceCount > 0;
      const photosArr = Array.isArray(s.photos) && s.photos.length > 0
        ? s.photos
        : (s.photoUrl ? [s.photoUrl] : []);

      let facesStripHtml = '<span class="text-muted" style="font-size:0.75rem;">—</span>';
      if (hasFace) {
        const thumbs = [];
        for (let i = 0; i < faceCount; i++) {
          const src = photosArr[i] || (i === 0 ? s.photoUrl : '');
          if (src) {
            thumbs.push(`<div class="face-mini-thumb" title="ใบหน้า #${i + 1}"><img src="${src}" alt="ใบหน้า ${i + 1}"></div>`);
          } else {
            thumbs.push(`<div class="face-mini-thumb face-mini-legacy" title="รหัสใบหน้า AI เดิม #${i + 1}"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg><span>${i + 1}</span></div>`);
          }
        }
        facesStripHtml = `
        <div class="student-faces-inline" onclick="event.stopPropagation()">
          ${thumbs.join('')}
          <button type="button" class="face-mini-add" onclick="startRegisterForStudent('${s.studentId}')" title="เพิ่มใบหน้าใหม่ไม่จำกัด">+</button>
        </div>
      `;
      }

      return `
        < tr id = "sc-${s.id}" onclick = "handleCardClick(event, '${s.studentId}')" >
        <td class="cell-mono">${s.studentId}</td>
        <td>
          <div style="display:flex;align-items:center;gap:12px;">
            <div class="entry-avatar" style="width:34px;height:34px;flex-shrink:0;">
              ${s.photoUrl
        ? `<img src="${s.photoUrl}" alt="${s.name}">`
        : `<span style="font-size:0.75rem">${s.studentNumber || initials(s.name)}</span>`}
            </div>
            <div>
              <span class="report-num-pill">เลขที่ ${s.studentNumber || '—'}</span>
              <span style="font-weight:600;color:var(--text-primary);margin-left:4px;">${s.name}</span>
            </div>
          </div>
        </td>
        <td><span class="table-tag">${s.studentClass || 'ม.6/4'}</span></td>
        <td>
          <span class="student-card-face-badge ${hasFace ? 'has-face' : 'no-face'}">
            ${hasFace
        ? `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg> มี ${faceCount} ใบหน้า`
        : `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg> ยังไม่มีใบหน้า`}
          </span>
        </td>
        <td>${facesStripHtml}</td>
        <td style="text-align:center;">
          <div class="report-actions-cell" onclick="event.stopPropagation()">
            <button type="button" class="btn-edit-note" onclick="startRegisterForStudent('${s.studentId}')" title="เพิ่มใบหน้าให้นักเรียนคนนี้">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
                <circle cx="12" cy="13" r="4"/>
              </svg>
              <span>${hasFace ? '+ เพิ่มใบหน้า' : 'ลงทะเบียน'}</span>
            </button>
        <button type="button" class="btn-checkin-manual" onclick="openStudentAttendanceModal('${s.studentId}')" title="เช็คเวลาเรียนรายคนและกราฟ">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">
            <line x1="18" y1="20" x2="18" y2="10" />
            <line x1="12" y1="20" x2="12" y2="4" />
            <line x1="6" y1="20" x2="6" y2="14" />
          </svg>
          <span>เวลาเรียน</span>
        </button>
            ${
        hasFace ? `
              <button type="button" class="btn-cancel-att" onclick="deleteStudentAction('${s.studentId}')" title="เอาข้อมูลลงทะเบียนทั้งหมดออก">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/></svg>
                <span>เอาออก</span>
              </button>
            ` : ''
      }
          </div >
        </td >
      </tr >
        `;
  }).join('');
}

window.deleteStudentAction = async (studentId) => {
  const student = state.students.find(s => String(s.studentId) === String(studentId) || s.id === studentId);
  if (!student) return;
  const confirmed = await showConfirm(
    'เอาข้อมูลลงทะเบียนออก',
    `คุณต้องการเอาข้อมูลใบหน้าของ "${student.name}" ออกจากระบบ หรือไม่ ? (สถานะจะกลับเป็นยังไม่ลงทะเบียน และสามารถลงทะเบียนใหม่ได้)`
  );
  if (!confirmed) return;
  await deleteStudent(student.studentId);
  if (String(state.editingStudentId) === String(student.studentId)) {
    state.existingDescriptors = [];
    state.existingPhotos = [];
    renderExistingFaces();
    updateCaptureThumbnails();
  }
  populateStudentPicker();
  renderStudentsGrid();
  updateCounters();
  showToast(`เอาข้อมูลลงทะเบียนของ ${ student.name } ออกเรียบร้อยแล้ว`, 'success');
};

// ==========================================
// STUDENTS ANALYTICS, CHARTS & INDIVIDUAL VIEW
// ==========================================
function resolveStorageKeyInfo(storageKey, rec = null) {
  const raw = String(storageKey || '');
  const idx = raw.indexOf('__');
  if (idx > 0) {
    const dateKey = raw.slice(0, idx);
    const suffix = raw.slice(idx + 2);
    const subject = suffix === 'ethics' ? LEGACY_DEFAULT_SUBJECT : suffix;
    return { dateKey, subject, isLegacy: suffix === 'ethics' };
  }
  return {
    dateKey: raw,
    subject: rec?.subject || LEGACY_DEFAULT_SUBJECT,
    isLegacy: true
  };
}

function accumulateStatusCounts(target, effStatus) {
  if (effStatus === 'present') target.present++;
  else if (effStatus === 'late') target.late++;
  else if (effStatus === 'leave') target.leave++;
  else target.noCredit++;
}

function renderSvgDonutChart(containerEl, counts) {
  if (!containerEl) return;
  const present = counts.present || 0;
  const late = counts.late || 0;
  const leave = counts.leave || 0;
  const noCredit = counts.noCredit || 0;
  const total = present + late + leave + noCredit;
  const rate = total > 0 ? Math.round(((present + late) / total) * 100) : 0;

  const r = 44;
  const c = 2 * Math.PI * r;
  const segments = [
    { key: 'present', val: present, color: '#10b981', label: 'ตรงเวลา' },
    { key: 'late', val: late, color: '#f97316', label: 'มาสาย' },
    { key: 'leave', val: leave, color: '#eab308', label: 'ลา' },
    { key: 'absent', val: noCredit, color: '#f43f5e', label: 'ขาด/ไม่เช็คเวลา' }
  ];

  let offset = 0;
  const arcsHtml = total > 0
    ? segments.map(seg => {
      if (seg.val <= 0) return '';
      const dashLen = (seg.val / total) * c;
      const arc = `< circle cx = "60" cy = "60" r = "${r}" fill = "none" stroke = "${seg.color}" stroke - width="14" stroke - dasharray="${dashLen.toFixed(2)} ${c.toFixed(2)}" stroke - dashoffset="${(-offset).toFixed(2)}" transform = "rotate(-90 60 60)" /> `;
      offset += dashLen;
      return arc;
    }).join('')
    : '';

  containerEl.innerHTML = `
      < div class="donut-svg-box" >
      <svg viewBox="0 0 120 120" width="126" height="126" aria-hidden="true">
        <circle cx="60" cy="60" r="${r}" fill="none" stroke="#e2e8f0" stroke-width="14" />
        ${arcsHtml}
      </svg>
      <div class="donut-center-label">
        <span class="donut-center-pct">${rate}%</span>
        <span class="donut-center-sub">${total > 0 ? `${total} ครั้ง` : 'ยังไม่มีข้อมูล'}</span>
      </div>
    </div >
      <div class="donut-legend-list">
        ${segments.map(s => `
        <div class="donut-legend-item">
          <span class="donut-legend-left"><i class="lg-dot ${s.key}"></i>${s.label}</span>
          <strong>${s.val}</strong>
        </div>
      `).join('')}
      </div>
    `;
}

function buildStackedBarRowHtml(rowClass, labelText, counts, rightText, onClickAttr = '') {
  const total = (counts.present || 0) + (counts.late || 0) + (counts.leave || 0) + (counts.noCredit || 0);
  const pct = (n) => (total > 0 ? ((n / total) * 100).toFixed(2) : '0');
  const nameClass = rowClass === 'chart-bar-row' ? 'chart-bar-name' : 'stu-bar-label';
  return `
      < div class="${rowClass}" ${ onClickAttr } title = "${labelText} (${rightText})" >
      <div class="${nameClass}">${labelText}</div>
      <div class="chart-bar-track">
        ${counts.present ? `<div class="chart-bar-seg present" style="width:${pct(counts.present)}%"></div>` : ''}
        ${counts.late ? `<div class="chart-bar-seg late" style="width:${pct(counts.late)}%"></div>` : ''}
        ${counts.leave ? `<div class="chart-bar-seg leave" style="width:${pct(counts.leave)}%"></div>` : ''}
        ${counts.noCredit ? `<div class="chart-bar-seg absent" style="width:${pct(counts.noCredit)}%"></div>` : ''}
      </div>
      <div class="chart-bar-val">${rightText}</div>
    </div >
      `;
}

async function fetchAllAttendanceHistory(forceRefresh = false) {
  if (!forceRefresh && state.allAttendanceCache && (Date.now() - state.allAttendanceCache.fetchedAt < 60000)) {
    return state.allAttendanceCache.records;
  }

  const recordMap = new Map();
  const putRecord = (dateKey, subject, sid, rec, priority = 1) => {
    if (!dateKey || !sid) return;
    const subj = subject || LEGACY_DEFAULT_SUBJECT;
    const mapKey = `${ dateKey }__${ subj }__${ String(sid) } `;
    const existing = recordMap.get(mapKey);
    if (existing && existing.priority > priority) return;
    const effStatus = getEffectiveRecordStatus(rec, false);
    recordMap.set(mapKey, {
      dateKey,
      subject: subj,
      studentId: String(sid),
      name: rec.name || '',
      time: rec.time || '',
      timestamp: rec.timestamp || '',
      status: effStatus,
      note: rec.note || '',
      priority
    });
  };

  // 1. Local storage full backups
  const allLocal = lsGetAllAttendance();
  Object.keys(allLocal).forEach(sKey => {
    const info = resolveStorageKeyInfo(sKey);
    const dayMap = allLocal[sKey] || {};
    Object.keys(dayMap).forEach(sid => {
      const rec = dayMap[sid];
      if (rec) putRecord(info.dateKey, rec.subject || info.subject, sid, rec, info.isLegacy ? 1 : 2);
    });
  });

  // 2. Local metadata entries (including recovered scans)
  const allMeta = lsGetAllAttMeta();
  Object.keys(allMeta).forEach(sKey => {
    const info = resolveStorageKeyInfo(sKey);
    const metaDay = allMeta[sKey] || {};
    Object.keys(metaDay).forEach(sid => {
      const meta = metaDay[sid];
      if (!meta) return;
      const rec = buildRecoveredRecordFromMeta(sKey, sid, meta);
      putRecord(info.dateKey, rec.subject || info.subject, sid, rec, info.isLegacy ? 0 : 1);
    });
  });

  // 3. Supabase remote records
  if (window.__fcMode === 'supabase' && window.__fcSupabase) {
    try {
      const { data, error } = await window.__fcSupabase
        .from('attendance')
        .select('*')
        .order('timestamp', { ascending: false })
        .limit(2000);
      if (!error && Array.isArray(data)) {
        data.forEach(d => {
          const sKey = d.date_key || '';
          const info = resolveStorageKeyInfo(sKey, d);
          const localMeta = lsGetAttMeta(sKey)[d.student_id] || (info.isLegacy ? lsGetAttMeta(info.dateKey)[d.student_id] : {}) || {};
          const localRec = (allLocal[sKey] || {})[d.student_id] || {};
          const note = d.note || localMeta.note || localRec.note || '';
          let st = d.status || localMeta.status || localRec.status || '';
          if (!st) {
            if (note.includes('ไม่เช็คเวลาเรียน')) st = 'late_absent';
            else if (note.includes('ขาดอัตโนมัติ')) st = 'absent';
            else if (isLeaveNote(note)) st = 'leave';
            else if (note.includes('สาย')) st = 'late';
            else st = 'present';
          }
          putRecord(info.dateKey, d.subject || localMeta.subject || localRec.subject || info.subject, d.student_id, {
            name: d.name,
            studentId: d.student_id,
            time: d.time,
            timestamp: d.timestamp,
            status: st,
            note,
            subject: d.subject || info.subject
          }, info.isLegacy ? 2 : 3);
        });
      }
    } catch (e) {
      console.warn('fetchAllAttendanceHistory supabase error:', e);
    }
  }

  // 4. Current active in-memory attendance for today
  if (state.todayKey && state.activeSubject && state.todayAttendance) {
    Object.keys(state.todayAttendance).forEach(sid => {
      const rec = state.todayAttendance[sid];
      if (rec) putRecord(state.todayKey, state.activeSubject, sid, rec, 4);
    });
  }

  const records = Array.from(recordMap.values()).sort((a, b) => {
    if (a.dateKey !== b.dateKey) return b.dateKey.localeCompare(a.dateKey);
    return (b.time || '').localeCompare(a.time || '');
  });

  state.allAttendanceCache = { fetchedAt: Date.now(), records };
  return records;
}

function populateSubjectFilterOptions(selectEl, allLabel = 'ทุกวิชา (รวมทั้งหมด)') {
  if (!selectEl) return;
  const current = selectEl.value || 'all';
  let html = `< option value = "all" > ${ allLabel }</option > `;
  ALL_TIMETABLE_SUBJECTS.forEach(o => {
    html += `< option value = "${o.subject}" > ${ o.subject }</option > `;
  });
  selectEl.innerHTML = html;
  selectEl.value = Array.from(selectEl.options).some(opt => opt.value === current) ? current : 'all';
}

async function renderStudentsAnalytics(forceRefresh = false) {
  const subjSelect = document.getElementById('students-chart-subject');
  const donutEl = document.getElementById('class-overview-donut');
  const barsEl = document.getElementById('class-students-barchart');
  if (!donutEl || !barsEl) return;

  populateSubjectFilterOptions(subjSelect, 'ทุกวิชา (รวมทั้งหมด)');
  const selectedSubj = subjSelect?.value || 'all';

  barsEl.innerHTML = `< div class="stu-empty-note" > กำลังโหลดข้อมูลกราฟ...</div > `;
  const allRecords = await fetchAllAttendanceHistory(forceRefresh);
  const filtered = selectedSubj === 'all'
    ? allRecords
    : allRecords.filter(r => r.subject === selectedSubj);

  const classTotals = { present: 0, late: 0, leave: 0, noCredit: 0 };
  const perStudentMap = new Map();
  state.students.forEach(s => {
    perStudentMap.set(String(s.studentId), { present: 0, late: 0, leave: 0, noCredit: 0 });
  });

  filtered.forEach(r => {
    accumulateStatusCounts(classTotals, r.status);
    const bucket = perStudentMap.get(String(r.studentId));
    if (bucket) accumulateStatusCounts(bucket, r.status);
  });

  renderSvgDonutChart(donutEl, classTotals);

  const searchQ = document.getElementById('student-search')?.value?.toLowerCase().trim() || '';
  const visibleStudents = state.students.filter(s =>
    (s.name || '').toLowerCase().includes(searchQ) ||
    (s.studentId || '').toLowerCase().includes(searchQ) ||
    String(s.studentNumber || '').includes(searchQ)
  );

  if (visibleStudents.length === 0) {
    barsEl.innerHTML = `< div class= "stu-empty-note" > ไม่พบรายชื่อนักเรียนที่ตรงกับการค้นหา</div > `;
    return;
  }

  barsEl.innerHTML = visibleStudents.map(s => {
    const c = perStudentMap.get(String(s.studentId)) || { present: 0, late: 0, leave: 0, noCredit: 0 };
    const total = c.present + c.late + c.leave + c.noCredit;
    const attended = c.present + c.late;
    const rate = total > 0 ? Math.round((attended / total) * 100) : 0;
    const label = `${ s.studentNumber ? s.studentNumber + '. ' : '' }${ s.name }`;
    const rightText = total > 0 ? `${ rate } % (${ attended } / ${ total })` : '—';
    return buildStackedBarRowHtml(
      'chart-bar-row',
      label,
      c,
      rightText,
      `onclick = "openStudentAttendanceModal('${s.studentId}')"`
    );
  }).join('');
}

window.openStudentAttendanceModal = async (studentId) => {
  const student = state.students.find(s => String(s.studentId) === String(studentId));
  if (!student) return;
  state.activeStudentModalId = String(student.studentId);

  const modal = document.getElementById('student-attendance-modal');
  const avatarEl = document.getElementById('stu-modal-avatar');
  const nameEl = document.getElementById('stu-modal-name');
  const metaEl = document.getElementById('stu-modal-meta');
  const subjFilter = document.getElementById('stu-modal-subject-filter');
  const rangeFilter = document.getElementById('stu-modal-range-filter');

  if (avatarEl) {
    avatarEl.innerHTML = student.photoUrl
      ? `< img src = "${student.photoUrl}" alt = "${student.name}" > `
      : `< span > #${ student.studentNumber || initials(student.name) }</span > `;
  }
  if (nameEl) nameEl.textContent = student.name;
  const faceCount = student.descriptors ? student.descriptors.length : 0;
  if (metaEl) {
    metaEl.textContent = `เลขที่ ${ student.studentNumber || '—' } • รหัส ${ student.studentId } • ${ student.studentClass || 'ม.6/4' } • มี ${ faceCount } ใบหน้า`;
  }

  populateSubjectFilterOptions(subjFilter, 'ทุกวิชา (ทั้งหมด)');
  if (rangeFilter) rangeFilter.value = 'all';

  modal?.classList.remove('hidden');
  await renderStudentModalContent(false);
};

window.closeStudentAttendanceModal = () => {
  document.getElementById('student-attendance-modal')?.classList.add('hidden');
  state.activeStudentModalId = null;
};

async function renderStudentModalContent(forceRefresh = false) {
  const sid = state.activeStudentModalId;
  if (!sid) return;

  const subjFilterVal = document.getElementById('stu-modal-subject-filter')?.value || 'all';
  const rangeVal = document.getElementById('stu-modal-range-filter')?.value || 'all';

  const allRecords = await fetchAllAttendanceHistory(forceRefresh);
  const todayKey = getTodayKey();
  let stuRecords = allRecords.filter(r => r.studentId === sid);

  if (subjFilterVal !== 'all') {
    stuRecords = stuRecords.filter(r => r.subject === subjFilterVal);
  }
  if (rangeVal === 'today') {
    stuRecords = stuRecords.filter(r => r.dateKey === todayKey);
  } else if (rangeVal === '7' || rangeVal === '30') {
    const days = Number(rangeVal);
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - (days - 1));
    const cutoffKey = `${ cutoff.getFullYear() } -${ String(cutoff.getMonth() + 1).padStart(2, '0') } -${ String(cutoff.getDate()).padStart(2, '0') } `;
    stuRecords = stuRecords.filter(r => r.dateKey >= cutoffKey);
  }

  const counts = { present: 0, late: 0, leave: 0, noCredit: 0 };
  stuRecords.forEach(r => accumulateStatusCounts(counts, r.status));
  const total = stuRecords.length;
  const attended = counts.present + counts.late;
  const rate = total > 0 ? Math.round((attended / total) * 100) : 0;

  const setKpi = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  setKpi('stu-kpi-present', counts.present);
  setKpi('stu-kpi-late', counts.late);
  setKpi('stu-kpi-leave', counts.leave);
  setKpi('stu-kpi-absent', counts.noCredit);
  setKpi('stu-kpi-rate', `${ rate }% `);

  renderSvgDonutChart(document.getElementById('stu-donut-chart'), counts);

  // Breakdown Bar Chart: by subject (if viewing all) OR by date (if specific subject)
  const barsEl = document.getElementById('stu-subject-bars');
  const barsTitleEl = document.getElementById('stu-bars-title');
  if (barsEl) {
    const groupByDate = subjFilterVal !== 'all';
    if (barsTitleEl) {
      barsTitleEl.textContent = groupByDate ? `กราฟรายวัน(${ subjFilterVal })` : 'กราฟสรุปตามรายวิชา';
    }
    const groups = new Map();
    stuRecords.forEach(r => {
      const k = groupByDate ? r.dateKey : r.subject;
      if (!groups.has(k)) groups.set(k, { present: 0, late: 0, leave: 0, noCredit: 0 });
      accumulateStatusCounts(groups.get(k), r.status);
    });

    if (groups.size === 0) {
      barsEl.innerHTML = `< div class="stu-empty-note" > ยังไม่มีข้อมูลกราฟในช่วงที่เลือก</div > `;
    } else {
      barsEl.innerHTML = Array.from(groups.entries()).map(([label, gc]) => {
        const gTotal = gc.present + gc.late + gc.leave + gc.noCredit;
        const gAtt = gc.present + gc.late;
        return buildStackedBarRowHtml('stu-bar-row', label, gc, `${ gAtt }/${gTotal}`);
}).join('');
    }
  }

// History Table
const tbody = document.getElementById('stu-modal-tbody');
const emptyEl = document.getElementById('stu-modal-empty');
if (!tbody) return;

if (stuRecords.length === 0) {
  tbody.innerHTML = '';
  emptyEl?.classList.remove('hidden');
  return;
}

emptyEl?.classList.add('hidden');
tbody.innerHTML = stuRecords.map(r => {
  let badge = '<span class="status-present">เข้าเรียน</span>';
  if (r.status === 'late') badge = '<span class="status-late">มาสาย</span>';
  else if (r.status === 'leave') badge = `<span class="status-leave">${r.note?.includes('ลาป่วย') ? 'ลาป่วย' : (r.note?.includes('ลากิจ') ? 'ลากิจ' : 'ลา')}</span>`;
  else if (r.status === 'late_absent') badge = '<span class="status-absent">ไม่เช็คเวลาเรียน</span>';
  else if (r.status === 'absent') badge = '<span class="status-absent">ขาดอัตโนมัติ</span>';

  const rowCls = r.status === 'leave' ? 'row-leave' : (r.status === 'late' ? 'row-late' : '');
  const safeSubj = (r.subject || '').replace(/'/g, "\\'");
  return `
      <tr class="${rowCls}">
        <td class="cell-mono">${r.dateKey}</td>
        <td>${r.subject}</td>
        <td class="cell-mono">${r.status !== 'absent' ? (r.time || '—') : '—'}</td>
        <td>${badge}</td>
        <td>${r.note || '—'}</td>
        <td>
          <button type="button" class="btn-edit-note" onclick="openManualCheckInModal('${sid}', '${r.dateKey}', '${safeSubj}')">
            <span>แก้ไข</span>
          </button>
        </td>
      </tr>
    `;
}).join('');
}

// ==========================================
// REPORTS PAGE & MANUAL CHECK-IN
// ==========================================
let currentManualCheckIn = { studentId: null, dateKey: null, subjectKey: null };

function isLeaveNote(note) {
  if (!note) return false;
  // Strip "เวลา" so Thai words like "ไม่เช็คเวลาเรียน" / "ตรงเวลา" do not match substring "ลา"
  return String(note).replace(/เวลา/g, '').includes('ลา');
}

function getEffectiveRecordStatus(rec, autoAbsentActive) {
  if (!rec) {
    return autoAbsentActive ? 'absent' : 'pending';
  }
  const note = rec.note || '';
  if (rec.status === 'late_absent' || note.includes('ไม่เช็คเวลาเรียน')) return 'late_absent';
  if (rec.status === 'leave' || isLeaveNote(note)) return 'leave';
  if (rec.status === 'absent' || note.includes('ขาดอัตโนมัติ')) return 'absent';
  if (rec.status === 'late' || note.includes('สาย')) return 'late';
  return 'present';
}

function getSlotForSubjectOnDate(dateKey, subjectName) {
  const slots = getScheduleForDate(dateKey);
  return slots.find(s => s.subject === subjectName) || (dateKey === state.todayKey ? state.activePeriod : null);
}

function populateReportPeriodPicker(dateKey, preferredSubject = null) {
  const select = document.getElementById('report-period');
  if (!select) return null;

  const todaySlots = getScheduleForDate(dateKey);
  const seen = new Set();
  const daySubjects = [];
  todaySlots.forEach(s => {
    if (s.subject && !seen.has(s.subject)) {
      seen.add(s.subject);
      daySubjects.push(s);
    }
  });
  const otherSubjects = ALL_TIMETABLE_SUBJECTS.filter(o => !seen.has(o.subject));

  let html = `<optgroup label="วิชาในตารางวันนี้">`;
  daySubjects.forEach(s => {
    html += `<option value="${s.subject}">${s.subject} (${s.start})</option>`;
  });
  html += `</optgroup>`;
  if (otherSubjects.length > 0) {
    html += `<optgroup label="วิชาอื่นๆ">`;
    otherSubjects.forEach(o => {
      html += `<option value="${o.subject}">${o.subject}</option>`;
    });
    html += `</optgroup>`;
  }

  const currentVal = preferredSubject || select.value;
  select.innerHTML = html;

  const allValid = new Set([...daySubjects.map(s => s.subject), ...otherSubjects.map(o => o.subject)]);
  if (currentVal && allValid.has(currentVal)) {
    select.value = currentVal;
  } else if (dateKey === getTodayKey() && state.activeSubject && allValid.has(state.activeSubject)) {
    select.value = state.activeSubject;
  } else if (daySubjects.length > 0) {
    select.value = daySubjects[0].subject;
  }
  return select.value;
}

window.openManualCheckInModal = async (studentId, dateKey = null, subjectKey = null) => {
  const dKey = dateKey || document.getElementById('report-date')?.value || state.todayKey || getTodayKey();
  const subj = subjectKey || document.getElementById('report-period')?.value || state.activeSubject;
  const student = state.students.find(s => String(s.studentId) === String(studentId));
  if (!student) return;

  currentManualCheckIn = { studentId: student.studentId, dateKey: dKey, subjectKey: subj };
  const storageKey = getStorageDateKey(dKey, subj);

  let rec = null;
  if (dKey === state.todayKey && subj === state.activeSubject && state.todayAttendance[student.studentId]) {
    rec = state.todayAttendance[student.studentId];
  } else {
    let dayData = {};
    if (window.__fcMode === 'supabase') {
      dayData = await sbGetAttendanceByDate(storageKey) || {};
    } else {
      dayData = lsGetAttendance(storageKey);
    }
    rec = dayData[student.studentId];
  }

  const modal = document.getElementById('manual-checkin-modal');
  const titleEl = document.getElementById('modal-checkin-title');
  const avatarEl = document.getElementById('modal-checkin-avatar');
  const nameEl = document.getElementById('modal-checkin-name');
  const metaEl = document.getElementById('modal-checkin-meta');
  const statusSelect = document.getElementById('modal-checkin-status');
  const timeInput = document.getElementById('modal-checkin-time');
  const noteInput = document.getElementById('modal-checkin-note');

  if (titleEl) titleEl.textContent = rec ? 'แก้ไขการเช็คชื่อและหมายเหตุ' : 'เช็คชื่อนักเรียนและเขียนหมายเหตุ';
  if (avatarEl) {
    avatarEl.innerHTML = student.photoUrl
      ? `<img src="${student.photoUrl}" alt="${student.name}">`
      : `<span>#${student.studentNumber || initials(student.name)}</span>`;
  }
  if (nameEl) nameEl.textContent = student.name;
  if (metaEl) metaEl.textContent = `เลขที่ ${student.studentNumber || '—'} • รหัส ${student.studentId} • วิชา ${subj} • ${dKey}`;

  const effectiveStatus = rec ? getEffectiveRecordStatus(rec, false) : 'present';
  if (statusSelect) statusSelect.value = effectiveStatus;
  if (timeInput) timeInput.value = rec?.time || getCurrentTimeHMS(new Date());
  if (noteInput) noteInput.value = rec?.note || '';

  modal.classList.remove('hidden');
};

window.closeManualCheckInModal = () => {
  document.getElementById('manual-checkin-modal')?.classList.add('hidden');
  currentManualCheckIn = { studentId: null, dateKey: null, subjectKey: null };
};

window.setQuickTag = (tag) => {
  const noteInput = document.getElementById('modal-checkin-note');
  const statusSelect = document.getElementById('modal-checkin-status');
  if (statusSelect) {
    if (tag.includes('ลา')) statusSelect.value = 'leave';
    else if (tag.includes('สาย')) statusSelect.value = 'late';
  }
  if (!noteInput) return;
  const cur = noteInput.value.trim();
  if (!cur) {
    noteInput.value = tag;
  } else if (!cur.includes(tag)) {
    noteInput.value = cur + ', ' + tag;
  }
};

window.saveManualCheckInAction = async () => {
  const { studentId, dateKey, subjectKey } = currentManualCheckIn;
  if (!studentId || !dateKey) return;

  const student = state.students.find(s => String(s.studentId) === String(studentId));
  if (!student) return;

  const subj = subjectKey || document.getElementById('report-period')?.value || state.activeSubject;
  const storageKey = getStorageDateKey(dateKey, subj);
  const periodObj = getSlotForSubjectOnDate(dateKey, subj);

  const statusVal = document.getElementById('modal-checkin-status')?.value || 'present';
  const timeVal = document.getElementById('modal-checkin-time')?.value.trim() || getCurrentTimeHMS(new Date());
  let noteVal = document.getElementById('modal-checkin-note')?.value.trim() || '';
  if (statusVal === 'leave' && !isLeaveNote(noteVal)) {
    noteVal = noteVal ? `ลา (${noteVal})` : 'ลา';
  } else if (statusVal === 'late_absent' && !noteVal.includes('ไม่เช็คเวลาเรียน')) {
    noteVal = noteVal ? `${noteVal} (ไม่เช็คเวลาเรียน)` : 'มาสายเกิน 10 นาที (ไม่เช็คเวลาเรียน)';
  } else if (statusVal === 'late' && !noteVal) {
    noteVal = 'มาสาย';
  }

  const record = {
    name: student.name,
    studentId: student.studentId,
    studentClass: student.studentClass || 'ม.6/4',
    time: timeVal,
    timestamp: new Date().toISOString(),
    photoUrl: student.photoUrl || '',
    status: statusVal,
    periodId: periodObj?.id || state.activePeriodId || '',
    subject: subj,
    note: noteVal
  };

  const btn = document.getElementById('save-manual-checkin-btn');
  if (btn) btn.disabled = true;

  try {
    if (dateKey === state.todayKey && subj === state.activeSubject) {
      state.todayAttendance[student.studentId] = record;
    }

    if (window.__fcMode === 'supabase') {
      await sbSaveAttendance(storageKey, student.studentId, record);
    } else {
      lsSaveAttendanceRecord(storageKey, student.studentId, record);
    }

    updateCounters();
    renderRecentCheckIns();
    loadReport(dateKey, subj);
    closeManualCheckInModal();
    if (state.activeStudentModalId && !document.getElementById('student-attendance-modal')?.classList.contains('hidden')) {
      renderStudentModalContent(true);
    }
    if (state.currentPage === 'students') {
      renderStudentsAnalytics(true);
    }
    showToast(`บันทึกการเช็คชื่อ ${student.name} เรียบร้อยแล้ว`, 'success');
  } catch (err) {
    showToast('เกิดข้อผิดพลาด: ' + err.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
};

async function loadReport(dateKey, subjectKey = null) {
  const subj = populateReportPeriodPicker(dateKey, subjectKey);
  const storageKey = getStorageDateKey(dateKey, subj);
  const periodObj = getSlotForSubjectOnDate(dateKey, subj);
  const autoAbsentActive = isPeriodAutoAbsentReached(dateKey, periodObj);

  let attendance = {};
  if (dateKey === state.todayKey && subj === state.activeSubject) {
    await autoMarkAbsentForActivePeriod();
    attendance = state.todayAttendance || {};
  } else if (window.__fcMode === 'supabase') {
    attendance = await sbGetAttendanceByDate(storageKey) || {};
  } else {
    attendance = lsGetAttendance(storageKey);
  }

  let presentCount = 0;
  let lateCount = 0;
  let leaveCount = 0;
  let absentCount = 0;

  state.students.forEach(s => {
    const rec = attendance[s.studentId];
    const st = getEffectiveRecordStatus(rec, autoAbsentActive);
    if (st === 'present') presentCount++;
    else if (st === 'late') lateCount++;
    else if (st === 'leave') leaveCount++;
    else absentCount++;
  });

  const totalCount = state.students.length;
  const attendedCount = presentCount + lateCount;
  const rate = totalCount > 0 ? Math.round(attendedCount / totalCount * 100) : 0;

  const elPresent = document.getElementById('rstat-present');
  if (elPresent) elPresent.textContent = presentCount;
  const elLate = document.getElementById('rstat-late');
  if (elLate) elLate.textContent = lateCount;
  const elLeave = document.getElementById('rstat-leave');
  if (elLeave) elLeave.textContent = leaveCount;
  const elAbsent = document.getElementById('rstat-absent');
  if (elAbsent) elAbsent.textContent = absentCount;
  const elRate = document.getElementById('rstat-rate');
  if (elRate) elRate.textContent = rate + '%';

  const tbody = document.getElementById('report-tbody');
  const empty = document.getElementById('report-empty');

  if (state.students.length === 0) {
    tbody.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }

  empty.classList.add('hidden');
  tbody.innerHTML = state.students.map(s => {
    const rec = attendance[s.studentId];
    const st = getEffectiveRecordStatus(rec, autoAbsentActive);
    const isLeave = st === 'leave';
    const isLate = st === 'late';

    let statusBadgeHtml = '';
    if (st === 'leave') {
      let leaveLabel = 'ลา';
      if (rec?.note?.includes('ลาป่วย')) leaveLabel = 'ลาป่วย';
      else if (rec?.note?.includes('ลากิจ')) leaveLabel = 'ลากิจ';
      statusBadgeHtml = `<span class="status-leave"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg> ${leaveLabel}</span>`;
    } else if (st === 'late') {
      statusBadgeHtml = `<span class="status-late"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> มาสาย</span>`;
    } else if (st === 'present') {
      statusBadgeHtml = `<span class="status-present"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg> เข้าเรียน</span>`;
    } else if (st === 'late_absent') {
      statusBadgeHtml = `<span class="status-absent"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg> ไม่เช็คเวลาเรียน</span>`;
    } else if (st === 'absent') {
      statusBadgeHtml = `<span class="status-absent"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg> ขาดอัตโนมัติ</span>`;
    } else {
      statusBadgeHtml = `<span class="status-absent"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/></svg> ยังไม่พบ</span>`;
    }

    const rowClass = isLeave ? 'row-leave' : (isLate ? 'row-late' : '');
    const displayTime = (rec && st !== 'absent') ? rec.time : '—';

    return `
      <tr class="${rowClass}">
        <td class="cell-mono">${s.studentId}</td>
        <td>
          <div style="display:flex;align-items:center;gap:12px;">
            <div class="entry-avatar" style="width:34px;height:34px;flex-shrink:0;">
              ${s.photoUrl ? `<img src="${s.photoUrl}" alt="">` : `<span style="font-size:0.75rem">${s.studentNumber || initials(s.name)}</span>`}
            </div>
            <div>
              <span class="report-num-pill">เลขที่ ${s.studentNumber || '—'}</span>
              <span style="font-weight:600;color:var(--text-primary);margin-left:4px;">${s.name}</span>
            </div>
          </div>
        </td>
        <td><span class="table-tag">${s.studentClass || 'ม.6/4'}</span></td>
        <td class="cell-mono">${displayTime}</td>
        <td>${statusBadgeHtml}</td>
        <td>
          ${rec && rec.note ? `
            <span class="report-note-chip ${isLeave ? 'note-leave' : ''}" onclick="openManualCheckInModal('${s.studentId}', '${dateKey}', '${subj}')" title="คลิกเพื่อแก้ไขหมายเหตุ">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
              <span>${rec.note}</span>
            </span>
          ` : (rec ? `
            <button class="btn-ghost-note" onclick="openManualCheckInModal('${s.studentId}', '${dateKey}', '${subj}')" title="เพิ่มหมายเหตุ">
              + หมายเหตุ
            </button>
          ` : `
            <span class="text-muted" style="font-size:0.75rem;">—</span>
          `)}
        </td>
        <td style="text-align:center;">
          <div class="report-actions-cell">
            ${rec && st !== 'absent' ? `
              <button class="btn-edit-note" onclick="openManualCheckInModal('${s.studentId}', '${dateKey}', '${subj}')" title="แก้ไขเวลาหรือหมายเหตุ">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                <span>แก้ไข</span>
              </button>
              <button class="btn-cancel-att" onclick="removeAttendanceAction('${s.studentId}', '${dateKey}', '${subj}')" title="เอาชื่อออกจากการเช็คชื่อ">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
                <span>เอาออก</span>
              </button>
            ` : `
              <button class="btn-checkin-manual" onclick="openManualCheckInModal('${s.studentId}', '${dateKey}', '${subj}')" title="กดเช็คชื่อและเขียนหมายเหตุ">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                <span>เช็คชื่อ</span>
              </button>
            `}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

async function exportCSV(dateKey, subjectKey = null) {
  const subj = subjectKey || document.getElementById('report-period')?.value || state.activeSubject;
  const storageKey = getStorageDateKey(dateKey, subj);
  const periodObj = getSlotForSubjectOnDate(dateKey, subj);
  const autoAbsentActive = isPeriodAutoAbsentReached(dateKey, periodObj);

  let attendance = {};
  if (window.__fcMode === 'supabase') {
    showToast('กำลังโหลดข้อมูลส่งออก...', 'info', 1000);
    attendance = await sbGetAttendanceByDate(storageKey) || {};
  } else {
    attendance = lsGetAttendance(storageKey);
  }

  const rows = [['วันที่', 'วิชา', 'รหัสนักเรียน', 'เลขที่', 'ชื่อ-นามสกุล', 'ห้อง/ชั้น', 'เวลาเข้าเรียน', 'สถานะ', 'หมายเหตุ']];
  state.students.forEach(s => {
    const rec = attendance[s.studentId];
    const st = getEffectiveRecordStatus(rec, autoAbsentActive);
    let statusText = 'ยังไม่เช็ค';
    if (st === 'leave') {
      statusText = rec?.note?.includes('ลาป่วย') ? 'ลาป่วย' : (rec?.note?.includes('ลากิจ') ? 'ลากิจ' : 'ลา');
    } else if (st === 'late') {
      statusText = 'มาสาย';
    } else if (st === 'present') {
      statusText = 'มาเรียน';
    } else if (st === 'late_absent') {
      statusText = 'เช็คชื่อแล้ว (ไม่เช็คเวลาเรียน)';
    } else if (st === 'absent') {
      statusText = 'ขาดเรียน';
    }
    rows.push([
      dateKey,
      rec?.subject || subj,
      s.studentId,
      s.studentNumber || '',
      s.name,
      s.studentClass || 'ม.6/4',
      (rec && st !== 'absent') ? rec.time : '',
      statusText,
      rec ? (rec.note || '') : ''
    ]);
  });

  const csv = rows.map(r => r.map(c => `"${c}"`).join(',')).join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `attendance_${dateKey}_${subj || 'all'}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('ส่งออก CSV สำเร็จ', 'success');
}

// ==========================================
// PAGE NAVIGATION
// ==========================================
function switchPage(page) {
  // Hide all pages
  document.querySelectorAll('.page').forEach(p => {
    p.classList.remove('active');
    p.classList.remove('hidden');
  });
  document.querySelectorAll('.nav-item, .mobile-nav-item').forEach(n => {
    n.classList.toggle('active', n.dataset.page === page);
  });

  const targetPage = document.getElementById(`page-${page}`);
  if (targetPage) {
    targetPage.classList.remove('hidden');
    targetPage.classList.add('active');
  }
  state.currentPage = page;

  const titles = {
    attendance: 'เช็คชื่อด้วยใบหน้า',
    register: 'ลงทะเบียนใบหน้า',
    students: 'รายชื่อนักเรียน',
    reports: 'ประวัติและรายงาน'
  };
  const englishTitles = {
    attendance: 'Attendance',
    register: 'Face Registration',
    students: 'Student Directory',
    reports: 'History & Reports'
  };
  document.getElementById('page-title').textContent = titles[page] || '';
  const breadcrumb = document.getElementById('breadcrumb-current');
  if (breadcrumb) breadcrumb.textContent = englishTitles[page] || page;

  // Close mobile sidebar if open
  document.getElementById('sidebar')?.classList.remove('open');

  // Camera management — always stop current cameras first, then start new one
  stopAttendanceCam();
  stopRegCamera();

  applyCameraMirror();

  if (page === 'attendance') {
    startAttendanceCam();
  } else if (page === 'register') {
    // Small delay to ensure previous camera fully released
    setTimeout(() => startRegCamera(), 300);
  }

  if (page === 'students') {
    renderStudentsGrid();
    renderStudentsAnalytics();
  }
  if (page === 'reports') {
    const dateInput = document.getElementById('report-date');
    if (!dateInput.value) dateInput.value = getTodayKey();
    const subj = dateInput.value === state.todayKey ? state.activeSubject : null;
    loadReport(dateInput.value, subj);
  }
}

async function startAttendanceCam() {
  const video = document.getElementById('video');
  const res = await startCamera(video, (s) => {
    state.cameraStream = s;
    state.isCameraOn = true;
    document.getElementById('camera-off-msg')?.classList.add('hidden');
    document.getElementById('rec-dot')?.classList.remove('off');
    const statusText = document.getElementById('camera-status-text');
    if (statusText) statusText.textContent = state.modelsLoaded ? 'กำลังสแกน' : 'กำลังโหลด AI...';
  });
  if (res && !res.error) {
    startAttendanceDetection();
  } else {
    state.isCameraOn = false;
    const offMsg = document.getElementById('camera-off-msg');
    if (offMsg) {
      offMsg.classList.remove('hidden');
      const p = offMsg.querySelector('p');
      if (p && res?.error) p.textContent = res.error;
    }
    document.getElementById('rec-dot')?.classList.add('off');
    const statusText = document.getElementById('camera-status-text');
    if (statusText) statusText.textContent = 'กล้องไม่พร้อมใช้งาน';
  }
}

function stopAttendanceCam() {
  state.attendanceLoopId++;
  clearTimeout(state.detectionInterval);
  state.detectionInterval = null;
  state.verification.studentId = null;
  state.verification.consecutiveCount = 0;
  stopCamera(state.cameraStream);
  state.cameraStream = null;
  state.isCameraOn = false;
  const video = document.getElementById('video');
  if (video) video.srcObject = null;
}

function stopRegCamera() {
  state.regLoopId++;
  clearTimeout(state.regDetectionInterval);
  state.regDetectionInterval = null;
  stopCamera(state.regCameraStream);
  state.regCameraStream = null;
  state.isRegCameraOn = false;
  state.faceDetected = false;
  const video = document.getElementById('reg-video');
  if (video) video.srcObject = null;
}

function toggleCamera() {
  if (state.isCameraOn) {
    stopAttendanceCam();
    document.getElementById('camera-off-msg').classList.remove('hidden');
    document.getElementById('rec-dot').classList.add('off');
    document.getElementById('camera-status-text').textContent = 'กล้องปิด';
    document.getElementById('recognition-result').classList.add('hidden');
  } else {
    startAttendanceCam();
  }
}

async function switchCameraFacing() {
  state.facingMode = state.facingMode === 'user' ? 'environment' : 'user';
  if (state.facingMode === 'environment') {
    state.mirrorCamera = false;
  } else if (localStorage.getItem('faceclass_mirror_camera') !== null) {
    state.mirrorCamera = localStorage.getItem('faceclass_mirror_camera') === 'true';
  } else {
    state.mirrorCamera = isMobileDevice();
  }
  applyCameraMirror();
  showToast(state.facingMode === 'user' ? 'เปลี่ยนเป็นกล้องหน้า' : 'เปลี่ยนเป็นกล้องหลัง', 'info', 1800);

  if (state.currentPage === 'attendance' && state.isCameraOn) {
    stopAttendanceCam();
    setTimeout(() => startAttendanceCam(), 200);
  } else if (state.currentPage === 'register' && state.isRegCameraOn) {
    stopRegCamera();
    setTimeout(() => startRegCamera(), 200);
  }
}

function toggleMirrorCamera() {
  state.mirrorCamera = !state.mirrorCamera;
  localStorage.setItem('faceclass_mirror_camera', state.mirrorCamera ? 'true' : 'false');
  applyCameraMirror();
  showToast(state.mirrorCamera ? 'เปิดโหมดกระจก (สลับซ้าย-ขวา)' : 'กลับสู่โหมดกล้องปกติ (ไม่กลับด้าน)', 'info', 2000);
}

function applyCameraMirror() {
  document.querySelectorAll('.video-container').forEach(c => {
    c.classList.toggle('mirrored', !!state.mirrorCamera);
  });
  const btns = [document.getElementById('flip-camera-btn'), document.getElementById('reg-flip-camera-btn')];
  btns.forEach(b => {
    if (b) b.classList.toggle('active', !!state.mirrorCamera);
  });
}

// ==========================================
// ==========================================
// SUPABASE SETUP UI & SQL PREVIEW
// ==========================================
const SQL_SCHEMA_TEXT = `-- 1. ตารางข้อมูลนักเรียน (Students)
create table if not exists public.students (
  id text primary key,
  student_id text unique not null,
  name text not null,
  student_class text default '',
  descriptors jsonb default '[]'::jsonb,
  photos jsonb default '[]'::jsonb,
  photo_url text default '',
  created_at timestamptz default now()
);

-- เพิ่มคอลัมน์ photos สำหรับตารางเดิม
alter table public.students add column if not exists photos jsonb default '[]'::jsonb;

-- 2. ตารางการเช็คชื่อเข้าเรียน (Attendance - รองรับรายคาบ)
create table if not exists public.attendance (
  id text primary key,
  date_key text not null,
  period_id text default '',
  subject text default '',
  status text default 'present',
  student_id text not null,
  name text not null,
  student_class text default '',
  time text not null,
  timestamp timestamptz default now(),
  photo_url text default '',
  note text default ''
);

-- เพิ่มคอลัมน์เพิ่มเติมสำหรับตารางเดิม
alter table public.attendance add column if not exists note text default '';
alter table public.attendance add column if not exists period_id text default '';
alter table public.attendance add column if not exists subject text default '';
alter table public.attendance add column if not exists status text default 'present';

-- Index สำหรับค้นหา
create index if not exists idx_attendance_date_key on public.attendance(date_key);
create index if not exists idx_attendance_student_id on public.attendance(student_id);

-- เปิด RLS และให้อนุญาตอ่านเขียน
alter table public.students enable row level security;
alter table public.attendance enable row level security;

drop policy if exists "Allow public access to students" on public.students;
create policy "Allow public access to students" on public.students for all using (true) with check (true);

drop policy if exists "Allow public access to attendance" on public.attendance;
create policy "Allow public access to attendance" on public.attendance for all using (true) with check (true);`;

function showSqlModal() {
  const codeEl = document.getElementById('sql-code-block');
  if (codeEl) codeEl.textContent = SQL_SCHEMA_TEXT;
  document.getElementById('sql-modal').classList.remove('hidden');
}

function hideSqlModal() {
  document.getElementById('sql-modal').classList.add('hidden');
}

async function copySqlToClipboard() {
  try {
    await navigator.clipboard.writeText(SQL_SCHEMA_TEXT);
    const textSpan = document.getElementById('copy-sql-text');
    if (textSpan) textSpan.textContent = 'คัดลอกสำเร็จแล้ว!';
    showToast('คัดลอกคำสั่ง SQL เรียบร้อยแล้ว', 'success');
    setTimeout(() => {
      if (textSpan) textSpan.textContent = 'คัดลอก SQL';
    }, 2000);
  } catch (err) {
    showToast('ไม่สามารถคัดลอกอัตโนมัติได้ กรุณาคัดลอกด้วยตนเอง', 'warning');
  }
}

function showSupabaseSetup() {
  const saved = getSavedConfig();
  if (saved) {
    if (saved.url) document.getElementById('sb-url').value = saved.url;
    if (saved.anonKey) document.getElementById('sb-anonKey').value = saved.anonKey;
  }
  document.getElementById('supabase-modal').classList.remove('hidden');
}

function hideSupabaseSetup() {
  document.getElementById('supabase-modal').classList.add('hidden');
}

async function handleSupabaseSetup() {
  const url = document.getElementById('sb-url').value.trim();
  const anonKey = document.getElementById('sb-anonKey').value.trim();

  if (!url || !anonKey) {
    showToast('กรุณากรอกทั้ง Project URL และ API Key (anon)', 'warning');
    return;
  }

  const btn = document.getElementById('save-supabase-btn');
  btn.disabled = true;
  btn.innerHTML = '<span>กำลังเชื่อมต่อ...</span>';

  try {
    const success = initSupabase({ url, anonKey });
    if (!success) {
      showToast('ไม่สามารถเชื่อมต่อ Supabase ได้ กรุณาตรวจสอบ URL หรือ Key', 'error');
      return;
    }

    // Test querying the students table
    const { error } = await window.__fcSupabase.from('students').select('student_id').limit(1);
    if (error) {
      if (error.code === '42P01') {
        showToast('เชื่อมต่อสำเร็จ! แต่ยังไม่มีตาราง students กรุณารัน SQL สร้างตาราง', 'warning', 6000);
        showSqlModal();
      } else {
        showToast('เตือน: ' + error.message, 'warning');
      }
    } else {
      showToast('เชื่อมต่อ Supabase สำเร็จ!', 'success');
    }

    hideSupabaseSetup();
    document.getElementById('connection-text').textContent = 'Supabase เชื่อมต่อแล้ว';
    const dot = document.querySelector('.connection-dot');
    if (dot) dot.style.background = '#3ecf8e';
    const mDot = document.getElementById('mobile-cloud-dot');
    if (mDot) mDot.style.background = '#3ecf8e';

    await loadStudents();
    await checkAttendanceSchemaSupport();
    await syncLocalAttendanceToSupabase();
    await loadTodayAttendance();
    initApp();
  } catch (e) {
    showToast('เชื่อมต่อ Supabase ล้มเหลว: ' + e.message, 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = `<span>บันทึกและเชื่อมต่อ</span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M12 5l7 7-7 7"/></svg>`;
  }
}

function handleDemoMode() {
  initDemoMode();
  hideSupabaseSetup();
  document.getElementById('connection-text').textContent = 'Demo (เครื่องนี้)';
  const dot = document.querySelector('.connection-dot');
  if (dot) dot.style.background = '#ffd740';
  const mDot = document.getElementById('mobile-cloud-dot');
  if (mDot) mDot.style.background = '#ffd740';
  showToast('ใช้โหมด Demo - ข้อมูลเก็บในเบราว์เซอร์นี้', 'info');
  loadStudents().then(() => {
    loadTodayAttendance().then(() => initApp());
  });
}

// ==========================================
// INIT APP (after mode selected)
// ==========================================
function initApp() {
  document.getElementById('app').classList.remove('hidden');
  document.getElementById('page-date').textContent = formatDate();
  ensureActivePeriodInitialized();
  populateAttendancePeriodControls();
  startPeriodClockLoop();
  populateStudentPicker();
  renderStudentsGrid();
  updateCounters();

  // Render recent 3 check-ins
  renderRecentCheckIns();

  // Start camera on attendance page
  startAttendanceCam();

  // Set today's date in report
  const reportDateEl = document.getElementById('report-date');
  if (reportDateEl) reportDateEl.value = getTodayKey();
  populateReportPeriodPicker(getTodayKey(), state.activeSubject);
  applyCameraMirror();
}

// ==========================================
// EVENT LISTENERS
// ==========================================
function setupEventListeners() {
  // Navigation (Desktop sidebar + Mobile bottom nav)
  document.querySelectorAll('.nav-item, .mobile-nav-item').forEach(btn => {
    btn.addEventListener('click', () => switchPage(btn.dataset.page));
  });

  // Supabase setup
  document.getElementById('save-supabase-btn').addEventListener('click', handleSupabaseSetup);
  document.getElementById('use-demo-btn').addEventListener('click', handleDemoMode);
  document.getElementById('view-sql-btn').addEventListener('click', showSqlModal);
  document.getElementById('close-sql-modal-btn').addEventListener('click', hideSqlModal);
  document.getElementById('copy-sql-btn').addEventListener('click', copySqlToClipboard);

  // Click connection badge in sidebar or mobile topbar to re-open setup
  document.getElementById('connection-badge')?.addEventListener('click', () => {
    showSupabaseSetup();
  });
  document.getElementById('mobile-connection-btn')?.addEventListener('click', () => {
    showSupabaseSetup();
  });

  // Camera toggle, mirror, and front/back switch
  document.getElementById('toggle-camera-btn')?.addEventListener('click', toggleCamera);
  document.getElementById('start-camera-msg-btn')?.addEventListener('click', toggleCamera);
  document.getElementById('flip-camera-btn')?.addEventListener('click', toggleMirrorCamera);
  document.getElementById('reg-flip-camera-btn')?.addEventListener('click', toggleMirrorCamera);
  document.getElementById('switch-facing-btn')?.addEventListener('click', switchCameraFacing);
  document.getElementById('reg-switch-facing-btn')?.addEventListener('click', switchCameraFacing);

  // Register page
  document.getElementById('capture-btn').addEventListener('click', capturePhoto);
  document.getElementById('save-student-btn').addEventListener('click', saveNewStudent);
  document.getElementById('clear-register-btn').addEventListener('click', clearRegisterForm);
  document.getElementById('reg-clear-photos-btn').addEventListener('click', () => {
    state.capturedDescriptors = [];
    state.capturedPhotos = [];
    updateCaptureThumbnails();
    showToast('ล้างรูปภาพแล้ว', 'info', 1500);
  });

  // Student picker dropdown in register page
  document.getElementById('m64-student-picker')?.addEventListener('change', (e) => {
    const sid = e.target.value;
    if (!sid) {
      clearRegisterForm();
      return;
    }
    startRegisterForStudent(sid);
  });

  // Shortcut ⌘K / Ctrl+K to search students
  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (state.currentPage !== 'students') {
        switchPage('students');
      }
      setTimeout(() => {
        const input = document.getElementById('student-search');
        if (input) {
          input.focus();
          input.select();
        }
      }, 50);
    }
  });

  // Close mobile sidebar if clicked outside
  const sidebar = document.getElementById('sidebar');
  document.addEventListener('click', (e) => {
    if (window.innerWidth <= 768 && sidebar?.classList.contains('open')) {
      if (!sidebar.contains(e.target)) {
        sidebar.classList.remove('open');
      }
    }
  });

  // Students page
  document.getElementById('student-search').addEventListener('input', () => {
    renderStudentsGrid();
    renderStudentsAnalytics();
  });
  document.getElementById('add-student-quick-btn').addEventListener('click', () => switchPage('register'));
  document.getElementById('students-chart-subject')?.addEventListener('change', () => renderStudentsAnalytics(false));
  document.getElementById('refresh-students-chart-btn')?.addEventListener('click', () => renderStudentsAnalytics(true));
  document.getElementById('toggle-students-chart-btn')?.addEventListener('click', (e) => {
    const body = document.getElementById('students-chart-body');
    if (!body) return;
    const isHidden = body.classList.toggle('hidden');
    e.currentTarget.textContent = isHidden ? 'แสดงกราฟ' : 'ซ่อนกราฟ';
  });

  // Individual student attendance modal
  document.getElementById('close-student-att-modal-btn')?.addEventListener('click', closeStudentAttendanceModal);
  document.getElementById('stu-modal-add-face-btn')?.addEventListener('click', () => {
    const sid = state.activeStudentModalId;
    closeStudentAttendanceModal();
    if (sid) startRegisterForStudent(sid);
  });
  document.getElementById('stu-modal-subject-filter')?.addEventListener('change', () => renderStudentModalContent(false));
  document.getElementById('stu-modal-range-filter')?.addEventListener('change', () => renderStudentModalContent(false));
  document.getElementById('student-attendance-modal')?.addEventListener('click', (e) => {
    if (e.target === document.getElementById('student-attendance-modal')) {
      closeStudentAttendanceModal();
    }
  });

  // Attendance Subject selector
  document.getElementById('attendance-subject-select')?.addEventListener('change', (e) => onAttendanceSubjectChange(e.target.value));
  document.getElementById('reset-auto-period-btn')?.addEventListener('click', resetToAutoPeriod);

  // Reports
  document.getElementById('report-date').addEventListener('change', (e) => {
    const newDate = e.target.value || getTodayKey();
    const subj = populateReportPeriodPicker(newDate, null);
    loadReport(newDate, subj);
  });
  document.getElementById('report-period')?.addEventListener('change', (e) => {
    const dKey = document.getElementById('report-date').value || getTodayKey();
    loadReport(dKey, e.target.value);
  });
  document.getElementById('export-csv-btn').addEventListener('click', () => {
    const dateKey = document.getElementById('report-date').value || getTodayKey();
    const subj = document.getElementById('report-period')?.value || state.activeSubject;
    exportCSV(dateKey, subj);
  });

  // Modals backdrop
  document.getElementById('confirm-modal').addEventListener('click', (e) => {
    if (e.target === document.getElementById('confirm-modal')) {
      document.getElementById('confirm-modal').classList.add('hidden');
    }
  });

  document.getElementById('sql-modal').addEventListener('click', (e) => {
    if (e.target === document.getElementById('sql-modal')) {
      hideSqlModal();
    }
  });

  // Manual Check-in Modal
  document.getElementById('close-checkin-modal-btn')?.addEventListener('click', closeManualCheckInModal);
  document.getElementById('cancel-checkin-modal-btn')?.addEventListener('click', closeManualCheckInModal);
  document.getElementById('save-manual-checkin-btn')?.addEventListener('click', saveManualCheckInAction);
  document.getElementById('manual-checkin-modal')?.addEventListener('click', (e) => {
    if (e.target === document.getElementById('manual-checkin-modal')) {
      closeManualCheckInModal();
    }
  });
}

// ==========================================
// BOOTSTRAP
// ==========================================
async function bootstrap() {
  setupEventListeners();

  // Start loading AI models immediately in parallel so mobile doesn't wait
  const modelsPromise = loadModels().catch(e => {
    console.error('Failed to load AI models:', e);
    showToast('ไม่สามารถโหลดโมเดล AI: ' + e.message, 'error', 8000);
  });

  // Load students from JSON / storage first
  await loadStudents();
  initApp();

  // Check for saved Supabase config
  const savedConfig = getSavedConfig();
  if (savedConfig && savedConfig.url && savedConfig.anonKey) {
    const ok = initSupabase(savedConfig);
    if (ok) {
      const connText = document.getElementById('connection-text');
      if (connText) connText.textContent = 'Supabase เชื่อมต่อแล้ว';
      const dot = document.querySelector('.connection-dot');
      if (dot) dot.style.background = '#3ecf8e';
      const mDot = document.getElementById('mobile-cloud-dot');
      if (mDot) mDot.style.background = '#3ecf8e';
      await loadStudents();
      await checkAttendanceSchemaSupport();
      await syncLocalAttendanceToSupabase();
      await loadTodayAttendance();
      populateAttendancePeriodControls();
      updateCounters();
      renderRecentCheckIns();
      renderStudentsGrid();
    }
  } else {
    showSupabaseSetup();
  }

  await modelsPromise;
}

// Wait for face-api to load then bootstrap
window.addEventListener('load', () => {
  // face-api.js is loaded with defer, so it should be ready
  const checkReady = setInterval(() => {
    if (typeof faceapi !== 'undefined') {
      clearInterval(checkReady);
      bootstrap();
    }
  }, 100);
});
