/* ==========================================================================
   يومي — app logic
   بيانات محلية على الجهاز + تصدير/استيراد JSON + تذكيرات + خدمة إشعارات
   ========================================================================== */
'use strict';

const STORE_KEY = 'lawha.mohamed.v1';
const CONFIG = Object.assign({ pushEndpoint: '', vapidPublicKey: '' }, window.LAWHA_CONFIG || {});

/* ---------------- helpers ---------------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const pad = (n) => String(n).padStart(2, '0');
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const nf = (n) => new Intl.NumberFormat('en-US').format(n);
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (a, b) => (b ? clamp(Math.round((a / b) * 100), 0, 100) : 0);
const money = (n) => nf(Math.round(n)) + ' ج.م';
const AR_DIGITS = new Intl.NumberFormat('ar-EG-u-nu-latn');

const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const keyToDate = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const todayKey = () => dateKey(new Date());
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

const fmtLongDate = (d) => `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
const fmtShortDate = (d) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
const fmtHijri = (d) => {
  try {
    return new Intl.DateTimeFormat('ar-EG-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  } catch (e) { return ''; }
};
const to12 = (mins) => {
  const m = ((mins % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60), mm = Math.round(m % 60);
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${pad(mm)} ${h24 < 12 ? 'ص' : 'م'}`;
};
const timeToMins = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };

/* ---------------- prayer times (Egyptian General Authority) ---------------- */
const CITIES = {
  'abu-qurqas': { name: 'أبو قرقاص، المنيا', lat: 28.6736, lng: 30.7064 },
  asyut: { name: 'أسيوط', lat: 27.1809, lng: 31.1837 },
  cairo: { name: 'القاهرة', lat: 30.0444, lng: 31.2353 }
};
const D2R = Math.PI / 180;
const dsin = (d) => Math.sin(d * D2R), dcos = (d) => Math.cos(d * D2R), dtan = (d) => Math.tan(d * D2R);
const dasin = (x) => Math.asin(x) / D2R, dacos = (x) => Math.acos(x) / D2R, datan = (x) => Math.atan(x) / D2R;
const datan2 = (y, x) => Math.atan2(y, x) / D2R;
const fixAngle = (a) => { a = a - 360 * Math.floor(a / 360); return a < 0 ? a + 360 : a; };
const fixHour = (a) => { a = a - 24 * Math.floor(a / 24); return a < 0 ? a + 24 : a; };

function julianDay(y, m, d) {
  if (m <= 2) { y -= 1; m += 12; }
  const A = Math.floor(y / 100), B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
}
function sunPosition(jd) {
  const D = jd - 2451545.0;
  const g = fixAngle(357.529 + 0.98560028 * D);
  const q = fixAngle(280.459 + 0.98564736 * D);
  const L = fixAngle(q + 1.915 * dsin(g) + 0.020 * dsin(2 * g));
  const e = 23.439 - 0.00000036 * D;
  const RA = fixHour(datan2(dcos(e) * dsin(L), dcos(L)) / 15);
  return { decl: dasin(dsin(e) * dsin(L)), eqt: fixHour(q / 15 - RA + 12) - 12 };
}

function prayerTimes(date, cityKey) {
  const c = CITIES[cityKey] || CITIES['abu-qurqas'];
  const tz = -date.getTimezoneOffset() / 60;
  const jd = julianDay(date.getFullYear(), date.getMonth() + 1, date.getDate()) - c.lng / (15 * 24);
  const { decl, eqt } = sunPosition(jd);
  const dhuhr = 12 + tz - c.lng / 15 - eqt;
  const hourAngle = (angle) => {
    const cosH = (-dsin(angle) - dsin(decl) * dsin(c.lat)) / (dcos(decl) * dcos(c.lat));
    if (cosH > 1 || cosH < -1) return null;
    return dacos(cosH) / 15;
  };
  const asrAngle = -datan(1 / (1 + dtan(Math.abs(c.lat - decl))));
  const t = (angle, fallback) => { const v = hourAngle(angle); return v == null ? fallback : v; };
  const times = {
    fajr: dhuhr - t(19.5, 1.2),
    sunrise: dhuhr - t(0.833, 0.9),
    dhuhr: dhuhr + 1 / 60,
    asr: dhuhr + t(asrAngle, 3.5),
    maghrib: dhuhr + t(0.833, 6.1),
    isha: dhuhr + t(17.5, 1.4)
  };
  const out = {};
  Object.keys(times).forEach((k) => { out[k] = Math.round(times[k] * 60); });
  return out;
}

const PRAYERS = [
  { key: 'fajr', name: 'الفجر', sub: 'قبل الشروق' },
  { key: 'dhuhr', name: 'الظهر', sub: 'بعد الزوال' },
  { key: 'asr', name: 'العصر', sub: 'العصر' },
  { key: 'maghrib', name: 'المغرب', sub: 'بعد الغروب' },
  { key: 'isha', name: 'العشاء', sub: 'آخر اليوم' }
];

function prayerSchedule(date) {
  const raw = prayerTimes(date, state.profile.city);
  const map = {};
  PRAYERS.forEach((p) => {
    map[p.key] = { name: p.name, mins: raw[p.key], label: to12(raw[p.key]) };
  });
  return map;
}

/* ---------------- seed (his real starting data) ---------------- */
function seedState() {
  const t = todayKey();
  return {
    version: 1,
    createdAt: t,
    theme: 'light',
    profile: { name: 'محمد علي', city: 'abu-qurqas' },
    college: { faculty: 'كلية الحاسبات والذكاء الاصطناعي', university: 'Badr University Assiut', year: 'الفرقة الرابعة' },
    settings: { waterGoal: 2.5, sleepGoal: 7.5, studyGoal: 3, sleepAt: '01:00', wakeAt: '08:00' },
    quran: { surah: 'الزمر', surahNo: 39, ayah: 10, lastDone: '', streak: 0 },
    days: {},
    goals: [
      { id: uid(), title: 'أكسب فلوس أونلاين (Outlier)', category: 'فلوس', progress: 35, due: '', note: 'شغل منتظم أسبوعيًا — 600 ج.م في الأسبوع', pinned: true },
      { id: uid(), title: 'مشروع التخرج SiteMind', category: 'دراسة', progress: 20, due: '', note: 'التصميم والمراحل في بطاقة المشروع تحت', pinned: false },
      { id: uid(), title: 'البورتفوليو الشخصي', category: 'شغل', progress: 45, due: '', note: 'صفحة فيها المشاريع + ONS', pinned: false },
      { id: uid(), title: 'التحضير لمقابلة Python', category: 'تطوير', progress: 15, due: '', note: 'أساسيات + أسئلة مقابلات + تمارين', pinned: false }
    ],
    project: {
      title: 'SiteMind',
      subtitle: 'مشروع التخرج — منصة ذكاء اصطناعي لتحليل المواقع',
      stages: [
        { id: uid(), title: 'تحديد الفكرة ومتطلبات المشروع', done: true, due: '' },
        { id: uid(), title: 'دراسة الأدوات والبيانات المتاحة', done: true, due: '' },
        { id: uid(), title: 'تصميم المعمارية وقاعدة البيانات', done: false, due: '' },
        { id: uid(), title: 'بناء الـ Backend وواجهة الـ API', done: false, due: '' },
        { id: uid(), title: 'واجهة المستخدم (Frontend)', done: false, due: '' },
        { id: uid(), title: 'التدريب والاختبار على بيانات حقيقية', done: false, due: '' },
        { id: uid(), title: 'التوثيق والتجهيز للمناقشة', done: false, due: '' }
      ]
    },
    monthFocus: [
      { id: uid(), text: 'أخلّص شيتات الكلية أول بأول', done: false },
      { id: uid(), text: 'أحافظ على الورد اليومي', done: true },
      { id: uid(), text: 'أشتغل على SiteMind مرتين في الأسبوع', done: false }
    ],
    subjects: [
      { id: uid(), name: 'Robotics Lab', lectures: [0, 0], sections: [0, 0], sheets: [0, 0], quizzes: [0, 0], due: '' },
      { id: uid(), name: 'Robotics Arm', lectures: [0, 0], sections: [0, 0], sheets: [0, 0], quizzes: [0, 0], due: '' },
      { id: uid(), name: 'Machine Learning 2', lectures: [0, 0], sections: [0, 0], sheets: [0, 0], quizzes: [0, 0], due: '' },
      { id: uid(), name: 'Database', lectures: [0, 0], sections: [0, 0], sheets: [0, 0], quizzes: [0, 0], due: '' },
      { id: uid(), name: 'Computer Architecture', lectures: [0, 0], sections: [0, 0], sheets: [0, 0], quizzes: [0, 0], due: '' }
    ],
    routineTemplate: [
      { id: uid(), text: 'مذاكرة الكلية — مراجعة شيت 4', time: '17:00', hours: 2, days: [] },
      { id: uid(), text: 'شغل Outlier — ساعتين', time: '15:00', hours: 2, days: [] },
      { id: uid(), text: 'سكشن الدبلومة ML / Data', time: '19:30', hours: 2, days: [0, 3] },
      { id: uid(), text: 'بريفكتس الدبلومة', time: '19:00', hours: 2, days: [6] },
      { id: uid(), text: 'ورد القرآن', time: '21:30', hours: 0.5, days: [] },
      { id: uid(), text: 'مراجعة سريعة لليوم قبل النوم', time: '22:30', hours: 0.25, days: [] }
    ],
    projects: [
      { id: uid(), title: 'أُنس | ONS — تطبيق القرآن', desc: 'مصحف كامل أوفلاين، تفسير، قراء، خطط ختمة، ومسابقة حفظ — شغال لايف.', status: 'done', link: 'https://ons-quran.onrender.com', tags: ['FastAPI', 'React', 'PostgreSQL', 'PWA'], when: 'نوفمبر 2026' },
      { id: uid(), title: 'البورتفوليو الشخصي', desc: 'موقع فيه كارت لكل مشروع، مستضاف على GitHub Pages.', status: 'done', link: 'https://ma2803575-cyber.github.io/Portfolio-Website/', tags: ['HTML', 'CSS', 'JS'], when: 'نوفمبر 2026' },
      { id: uid(), title: 'كابستون ML — Telecom Customer Intelligence', desc: 'تحليل بيانات عملاء اتصالات: توقع التسريب (F1 ≈ 0.72) وتوقع الفاتورة (R² ≈ 0.96) + تقرير للـ CEO.', status: 'done', link: '', tags: ['Python', 'pandas', 'scikit-learn'], when: 'نوفمبر 2026' },
      { id: uid(), title: 'SiteMind AI — مشروع تخرج الكورس', desc: 'منصة رؤية حاسوبية لمتابعة تقدم مواقع البناء وتوقع التأخير. الفكرة والـ deck خلصوا، الـ prototype لسه.', status: 'wip', link: '', tags: ['YOLO', 'CV', 'ML'], when: 'ديسمبر 2026' },
      { id: uid(), title: 'يومي — Life Dashboard', desc: 'اللوحة دي: صلاة وورد وأهداف وفلوس وشغل وتطوير — أوفلاين PWA.', status: 'done', link: 'https://ma2803575-cyber.github.io/Portfolio-Website/lawha/', tags: ['HTML', 'CSS', 'JS', 'PWA'], when: 'ديسمبر 2026' }
    ],
    weekly: [
      { id: uid(), day: 0, time: '19:30', text: 'سكشن دبلومة ML / Data' },
      { id: uid(), day: 3, time: '19:30', text: 'سكشن دبلومة ML / Data' },
      { id: uid(), day: 6, time: '19:00', text: 'بريفكتس الدبلومة' }
    ],
    events: [
      { id: uid(), date: '2026-12-08', time: '11:00', text: 'ديسكشن Database', kind: 'discussion' },
      { id: uid(), date: '2026-12-08', time: '13:00', text: 'كويز روبوتكس — شيت 4', kind: 'quiz' },
      { id: uid(), date: '2026-12-09', time: '09:00', text: 'مؤتمر GDG أسيوط', kind: 'event' }
    ],
    learning: [
      { id: uid(), title: 'Python & ML', note: 'أساسيات بايثون ثم موديلات ML عملية', progress: 40, steps: [{ id: uid(), text: 'مراجعة أساسيات Python', done: true }, { id: uid(), text: 'NumPy و Pandas', done: true }, { id: uid(), text: 'Scikit-learn: تدريب وتقييم موديل', done: false }, { id: uid(), text: 'مشروع صغير end-to-end', done: false }] },
      { id: uid(), title: 'كورس Be Ready', note: 'كورس التأهيل للشغل — سكشن الأحد والأربعاء 7:30 م', progress: 30, steps: [{ id: uid(), text: 'حضور السكشن الأسبوعي', done: true }, { id: uid(), text: 'حل الشيتات', done: false }] },
      { id: uid(), title: 'مقابلة Python', note: 'تحضير أسئلة المقابلات والـ problem solving', progress: 15, steps: [{ id: uid(), text: 'تجميع أسئلة المقابلات', done: false }, { id: uid(), text: 'حل 20 سؤال', done: false }] },
      { id: uid(), title: 'البورتفوليو', note: 'صفحة شخصية + كارت لكل مشروع', progress: 45, steps: [{ id: uid(), text: 'صفحة البورتفوليو', done: true }, { id: uid(), text: 'إضافة كارت ONS', done: true }, { id: uid(), text: 'إضافة كارت لوحة الحياة', done: false }] }
    ],
    work: { hoursWeek: 0, apps: [] },
    money: {
      target: 2400,
      weekly: 600,
      currency: 'EGP',
      entries: [{ id: uid(), type: 'in', label: 'دخل الأسبوع (Outlier)', amount: 600, date: t }]
    },
    log: [],
    reminders: [
      { id: uid(), time: '21:30', text: 'ورد القرآن — كمّل من الزمر', repeat: 'daily', days: [], date: '', enabled: true, lastFired: '' },
      { id: uid(), time: '19:15', text: 'سكشن الدبلومة بعد شوية', repeat: 'weekdays', days: [0, 3], date: '', enabled: true, lastFired: '' },
      { id: uid(), time: '18:00', text: 'مراجعة سريعة لأسبوعك', repeat: 'weekdays', days: [5], date: '', enabled: true, lastFired: '' }
    ],
    ui: {
      pinned: 'أهم حاجة النهاردة: أخلّص شيت 4 للروبوتكس قبل الكويز.',
      selectedDate: t,
      monthCursor: t.slice(0, 7)
    }
  };
}

/* ---------------- store ---------------- */
let state = loadState();
const DEMO = new URLSearchParams(location.search).has('demo');

function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return seedState();
    const parsed = JSON.parse(raw);
    return mergeDeep(seedState(), parsed);
  } catch (e) {
    console.warn('تعذر قراءة البيانات، هنبدأ من جديد', e);
    return seedState();
  }
}
function mergeDeep(base, extra) {
  if (Array.isArray(base)) return Array.isArray(extra) ? extra : base;
  if (base && typeof base === 'object') {
    const out = Object.assign({}, base);
    if (extra && typeof extra === 'object') {
      Object.keys(extra).forEach((k) => { out[k] = k in base ? mergeDeep(base[k], extra[k]) : extra[k]; });
    }
    return out;
  }
  return extra === undefined ? base : extra;
}
function save() {
  if (DEMO) return;
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { console.warn(e); }
}

function getDay(key = todayKey()) {
  if (!state.days[key]) {
    state.days[key] = {
      prayers: { fajr: false, dhuhr: false, asr: false, maghrib: false, isha: false },
      wird: false, water: 0, sleep: 0, study: 0, routine: [], note: ''
    };
  }
  const d = state.days[key];
  if (!d.prayers) d.prayers = { fajr: false, dhuhr: false, asr: false, maghrib: false, isha: false };
  if (!Array.isArray(d.routine)) d.routine = [];
  if (!d.sleepAt) d.sleepAt = state.settings.sleepAt || '01:00';
  if (!d.wakeAt) d.wakeAt = state.settings.wakeAt || '08:00';
  if (!d.sleepTouched) { const _sp = sleepSpan(d.sleepAt, d.wakeAt); if (_sp) d.sleep = _sp; }
  if (d.routineV !== 2) {
    if (!d.routine.length) d.routine = routineForDate(key);
    else {
      const have = new Set(d.routine.filter((r) => r.prayerKey).map((r) => r.prayerKey));
      routineForDate(key).filter((t) => t.prayerKey && !have.has(t.prayerKey)).forEach((t) => d.routine.push(t));
    }
    d.routineV = 2; d.routineSeeded = true;
  }
  return d;
}
const donePrayers = (d) => PRAYERS.filter((p) => d.prayers[p.key]).length;
const routineItemDone = (d, r) => (r.prayerKey ? !!d.prayers[r.prayerKey] : !!r.done);
const doneRoutine = (d) => d.routine.filter((r) => routineItemDone(d, r)).length;
const minsToHHMM = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
function sleepSpan(sleptAt, wokeAt) {
  if (!sleptAt || !wokeAt) return 0;
  const s = timeToMins(sleptAt); const w = timeToMins(wokeAt);
  const diff = (w - s + 1440) % 1440;
  return diff / 60;
}

function routineForDate(key) {
  const weekday = keyToDate(key).getDay();
  const sched = prayerSchedule(keyToDate(key));
  const prayers = PRAYERS.map((p) => ({
    id: uid(), text: `صلاة ${p.name}`, time: minsToHHMM(sched[p.key].mins), hours: 0, prayerKey: p.key, done: false
  }));
  const tasks = (state.routineTemplate || [])
    .filter((t) => !t.days || !t.days.length || t.days.includes(weekday))
    .map((t) => ({ id: uid(), text: t.text, time: t.time, hours: t.hours || 0, done: false, templateId: t.id }));
  return prayers.concat(tasks);
}

/* ---------------- icons ---------------- */
const I = {
  check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9.5 7V4.8h5V7M7 7l1 13h8l1-13"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5v5.5M8.5 9h7l-1 5h-5l-1-5ZM12 14v6"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  bell: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9.5a6 6 0 0 1 12 0c0 4.6 1.8 5.5 1.8 5.5H4.2S6 14.1 6 9.5ZM10 18.5a2 2 0 0 0 4 0"/></svg>',
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 1.8"/></svg>',
  pen: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l4-1 10-10-3-3L5 16l-1 4Z"/></svg>',
  target: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.4"/></svg>',
  moon: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 13.2A8 8 0 1 1 10.8 4a6.4 6.4 0 0 0 9.2 9.2Z"/></svg>',
  water: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5s6 6.6 6 10.4a6 6 0 0 1-12 0C6 10.1 12 3.5 12 3.5Z"/></svg>',
  book: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5c3-1 5.5-.5 8 1 2.5-1.5 5-2 8-1v13c-3-1-5.5-.5-8 1-2.5-1.5-5-2-8-1v-13Z"/><path d="M12 6.5v13"/></svg>',
  spark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"/></svg>',
  up: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg>',
  download: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v10M8 11l4 4 4-4M5 19h14"/></svg>',
  pin2: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6l-1 6 3 2v2H7v-2l3-2-1-6ZM12 13v7"/></svg>'
};

/* ---------------- cover art ---------------- */
function coverArt(kind) {
  const art = {
    goals: { a: '#2A6350', b: '#0F3128', motif: '<circle cx="330" cy="55" r="46" fill="none" stroke="rgba(255,255,255,.28)" stroke-width="1.5"/><circle cx="330" cy="55" r="30" fill="none" stroke="rgba(216,180,120,.6)" stroke-width="1.5"/><circle cx="330" cy="55" r="13" fill="rgba(216,180,120,.55)"/><path d="M0 96h400" stroke="rgba(255,255,255,.14)"/>' },
    month: { a: '#8A6330', b: '#3B2A13', motif: '<g stroke="rgba(255,255,255,.3)" stroke-width="1.4"><rect x="250" y="22" width="26" height="22" rx="5"/><rect x="284" y="22" width="26" height="22" rx="5" fill="rgba(255,255,255,.18)"/><rect x="318" y="22" width="26" height="22" rx="5"/><rect x="250" y="52" width="26" height="22" rx="5"/><rect x="284" y="52" width="26" height="22" rx="5"/><rect x="318" y="52" width="26" height="22" rx="5" fill="rgba(255,255,255,.18)"/></g>' },
    health: { a: '#4A7C6A', b: '#1B3A31', motif: '<path d="M20 62h58l12-26 14 50 16-38 12 14h44l14-22 14 40 12-18h60" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>' },
    dev: { a: '#3A5E7A', b: '#17293A', motif: '<g fill="rgba(255,255,255,.22)"><rect x="248" y="62" width="20" height="30" rx="4"/><rect x="276" y="48" width="20" height="44" rx="4"/><rect x="304" y="34" width="20" height="58" rx="4"/><rect x="332" y="22" width="20" height="70" rx="4" fill="rgba(216,180,120,.55)"/></g>' },
    work: { a: '#7A4E38', b: '#33201A', motif: '<g stroke="rgba(255,255,255,.3)" stroke-width="1.4"><rect x="252" y="30" width="96" height="20" rx="5"/><rect x="252" y="56" width="60" height="20" rx="5" fill="rgba(255,255,255,.16)"/><rect x="318" y="56" width="30" height="20" rx="5"/><rect x="252" y="82" width="96" height="10" rx="4" fill="rgba(216,180,120,.35)" stroke="none"/></g>' },
    money: { a: '#8C6B2F', b: '#3A2C12', motif: '<g fill="none" stroke="rgba(255,255,255,.35)" stroke-width="1.6"><circle cx="286" cy="58" r="30"/><circle cx="320" cy="44" r="22"/><circle cx="346" cy="66" r="16"/><path d="M286 44v28M278 52h12a6 6 0 0 1 0 12h-8" stroke="rgba(216,180,120,.8)"/></g>' },
    log: { a: '#4B4A52', b: '#232227', motif: '<g stroke="rgba(255,255,255,.3)" stroke-width="1.6" stroke-linecap="round"><path d="M248 32h104M248 48h84M248 64h96M248 80h60"/><path d="M366 26v64" stroke="rgba(216,180,120,.6)"/></g>' },
    faith: { a: '#1F5A48', b: '#0C2A22', motif: '<path d="M330 18c-26 20-40 38-40 56a40 40 0 0 0 80 0c0-18-14-36-40-56Z" fill="none" stroke="rgba(255,255,255,.4)" stroke-width="1.6"/><circle cx="330" cy="74" r="14" fill="none" stroke="rgba(216,180,120,.75)" stroke-width="1.6"/><path d="M252 96h156" stroke="rgba(255,255,255,.2)"/>' }
  }[kind] || { a: '#2A6350', b: '#0F3128', motif: '' };
  return `<svg viewBox="0 0 400 110" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs><linearGradient id="cg-${kind}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${art.a}"/><stop offset="1" stop-color="${art.b}"/></linearGradient></defs>
    <rect width="400" height="110" fill="url(#cg-${kind})"/>
    <g opacity=".9">${art.motif}</g>
  </svg>`;
}

/* ---------------- dashboard ---------------- */
const SECTIONS = [
  { view: 'goals', title: 'الأهداف', desc: 'أهدافك الكبيرة ونسبة إنجاز كل واحدة', art: 'goals', meta: () => `${state.goals.length} أهداف` },
  { view: 'month', title: 'الشهر', desc: 'الأيام، المواعيد، وأولويات الشهر', art: 'month', meta: () => `${monthEvents(state.ui.monthCursor).length} مواعيد` },
  { view: 'health', title: 'الصحة', desc: 'النوم، المية، وساعات المذاكرة', art: 'health', meta: () => `${fmtNum(getDay().water, 1)} لتر مية` },
  { view: 'dev', title: 'التطوير', desc: 'Python و ML والكورسات والمقابلة', art: 'dev', meta: () => `${avgProgress(state.learning)}% متوسط` },
  { view: 'work', title: 'الشغل', desc: 'الكلية، المواد، والشغل الأونلاين', art: 'work', meta: () => `${state.subjects.length} مواد` },
  { view: 'money', title: 'الفلوس', desc: 'الدخل والمصروف والهدف الشهري', art: 'money', meta: () => `${money(remainingMoney())} فاضل` },
  { view: 'log', title: 'السجل', desc: 'يومياتك ونسخة احتياطية من كل حاجة', art: 'log', meta: () => `${state.log.length} تدوينة` },
  { view: 'dashboard', title: 'الصلوات والورد', desc: 'خمس فرائض كل يوم ووردك في الختمة', art: 'faith', meta: () => `${donePrayers(getDay())}/5 النهاردة` }
];

const fmtNum = (n, d = 0) => new Intl.NumberFormat('en-US', { maximumFractionDigits: d }).format(Number(n) || 0);
const avgProgress = (arr) => (arr.length ? Math.round(arr.reduce((s, x) => s + (x.progress || 0), 0) / arr.length) : 0);
const monthEvents = (ym) => state.events.filter((e) => e.date.startsWith(ym || todayKey().slice(0, 7)));
const remainingMoney = () => Math.max(0, (state.money.target || 0) - state.money.entries.filter((e) => e.type === 'in').reduce((s, e) => s + e.amount, 0));

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'سهران لسه؟';
  if (h < 12) return 'صباح الخير';
  if (h < 17) return 'مساء الخير';
  if (h < 21) return 'مساء الخير';
  return 'ليلة هادية';
}

function nextPrayer() {
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  const today = prayerSchedule(now);
  const list = PRAYERS.map((p) => ({ key: p.key, name: today[p.key].name, mins: today[p.key].mins }));
  const upcoming = list.find((p) => p.mins > mins);
  if (upcoming) return { ...upcoming, label: to12(upcoming.mins), diff: upcoming.mins - mins };
  const tomorrow = prayerSchedule(addDays(now, 1));
  const fajr = tomorrow.fajr;
  return { key: 'fajr', name: 'الفجر', mins: fajr.mins, label: to12(fajr.mins), diff: 1440 - mins + fajr.mins };
}
function humanDiff(mins) {
  const h = Math.floor(mins / 60), m = mins % 60;
  if (h <= 0) return `باقي ${m} دقيقة`;
  return `باقي ${h} س ${m ? m + ' د' : ''}`.trim();
}

function renderClock() {
  const now = new Date();
  const np = nextPrayer();
  const timeStr = `${now.getHours() % 12 === 0 ? 12 : now.getHours() % 12}:${pad(now.getMinutes())}`;
  const ampm = now.getHours() < 12 ? 'صباحًا' : 'مساءً';
  return `<div class="card clock">
    <div class="clock-top">
      <span class="greet"><i class="dot-live"></i>${esc(greeting())} يا ${esc(state.profile.name.split(' ')[0])}</span>
      <span class="pill-ghost">${I.pin}<span>${esc((CITIES[state.profile.city] || CITIES['abu-qurqas']).name)}</span></span>
    </div>
    <div class="clock-body">
      <span class="portrait-wrap"><img class="portrait" src="assets/portrait.jpg" alt="محمد علي"></span>
      <div class="clock-main">
        <div class="clock-time" id="clockTime">${timeStr}<em>${ampm}</em></div>
        <div class="clock-date">
          <span>${esc(fmtLongDate(now))}</span>
          <span>${esc(fmtHijri(now))} هـ</span>
        </div>
      </div>
    </div>
    <div class="clock-next">
      <div>
        <div class="next-label">الصلاة الجاية</div>
        <div class="next-main">${esc(np.name)} <b>${esc(np.label)}</b></div>
      </div>
      <span class="countdown" id="countdown">${humanDiff(np.diff)}</span>
    </div>
  </div>`;
}

function renderPrayerCard() {
  const d = getDay();
  const sched = prayerSchedule(new Date());
  const rows = PRAYERS.map((p) => {
    const done = !!d.prayers[p.key];
    return `<div class="prayer-row ${done ? 'is-done' : ''}">
      <button class="check" role="checkbox" aria-checked="${done}" data-action="toggle-prayer" data-key="${p.key}" aria-label="${esc(p.name)}">${I.check}</button>
      <span class="prayer-name">${esc(p.name)}</span>
      <span class="prayer-time">${esc(sched[p.key].label)}</span>
      <span class="chip ${done ? 'chip-green' : ''}">${done ? 'تم' : 'لسه'}</span>
    </div>`;
  }).join('');
  const q = state.quran;
  const wirdDone = !!d.wird;
  return `<div class="card prayer-card">
    <div class="card-head">
      <h2 class="card-title">${I.moon}الصلوات النهاردة</h2>
      <span class="card-sub">${donePrayers(d)}/5</span>
    </div>
    <div class="prayer-list">${rows}</div>
    <div class="wird">
      <div class="wird-head">
        <div>
          <div class="card-sub">ورد القرآن</div>
          <div class="wird-pos">${esc(q.surah)}<small>آية ${esc(q.ayah)} · سورة ${esc(q.surahNo)}</small></div>
        </div>
        <button class="check-row" data-action="toggle-wird" aria-label="خلصت الورد">
          <span class="check" role="checkbox" aria-checked="${wirdDone}">${I.check}</span>
          <span>خلصت الورد</span>
        </button>
      </div>
      <div class="wird-inputs">
        <label class="field"><span>السورة</span><input type="text" value="${esc(q.surah)}" data-bind="quran.surah"></label>
        <label class="field"><span>رقم السورة</span><input type="number" min="1" max="114" value="${esc(q.surahNo)}" data-bind="quran.surahNo"></label>
        <label class="field"><span>الآية</span><input type="number" min="1" value="${esc(q.ayah)}" data-bind="quran.ayah"></label>
      </div>
    </div>
  </div>`;
}

function renderStats() {
  const d = getDay();
  const p = donePrayers(d);
  const routineTotal = d.routine.length;
  const routineDone = doneRoutine(d);
  const hoursTotal = d.routine.reduce((s, r) => s + (Number(r.hours) || 0), 0);
  const hoursDone = d.routine.reduce((s, r) => s + (routineItemDone(d, r) ? (Number(r.hours) || 0) : 0), 0);
  const items = [
    { label: 'الصلوات', icon: I.moon, val: `${p}<small>/5 فرض</small>`, percent: pct(p, 5), cls: '' },
    { label: 'ورد القرآن', icon: I.book, val: d.wird ? 'خلصت' : 'لسه', percent: d.wird ? 100 : 0, cls: 'is-gold' },
    { label: 'المية', icon: I.water, val: `${fmtNum(d.water, 1)}<small>/${fmtNum(state.settings.waterGoal, 1)} لتر</small>`, percent: pct(d.water, state.settings.waterGoal), cls: '' },
    { label: 'الروتين', icon: I.check, val: `${routineDone}<small>/${routineTotal || 0} مهام</small>`, percent: pct(routineDone, routineTotal), cls: '' },
    { label: 'الساعات', icon: I.clock, val: `${fmtNum(hoursDone, 1)}<small>/${fmtNum(hoursTotal, 1)} ساعة</small>`, percent: pct(hoursDone, hoursTotal), cls: '' }
  ];
  const focusPct = Math.round(items.reduce((s, it) => s + it.percent, 0) / items.length);
  const focusWord = focusPct >= 80 ? 'تمام' : focusPct >= 40 ? 'ماشي' : 'لسه';
  items.push({ label: 'التزام النهاردة', icon: I.spark, val: focusWord, percent: focusPct, cls: 'is-gold' });
  return `<div class="stats">${items.map((s, i) => `<div class="stat ${s.cls}" style="animation-delay:${i * 40}ms">
    <div class="stat-top"><span class="stat-label">${s.icon}${s.label}</span><span class="stat-pct">${s.percent}%</span></div>
    <div class="stat-val">${s.val}</div>
    <div class="stat-bar"><i style="width:${s.percent}%"></i></div>
  </div>`).join('')}</div>`;
}

function renderSections() {
  return `<div class="sections-wrap">
    <div class="card-head" style="margin:0 2px 10px">
      <h2 class="card-title">${I.spark}الأقسام</h2>
      <span class="card-sub">كل حاجة في مكانها</span>
    </div>
    <div class="sections">${SECTIONS.map((s) => `<button class="section-card" data-view-link="${s.view}">
      <span class="cover">${coverArt(s.art)}<span class="cover-glow"></span></span>
      <span class="section-body">
        <span class="section-title">${esc(s.title)}</span>
        <span class="section-desc">${esc(s.desc)}</span>
        <span class="section-meta">${esc(s.meta())} ${I.arrow}</span>
      </span>
    </button>`).join('')}</div>
  </div>`;
}

function timelineItems() {
  const now = new Date();
  const d = getDay();
  const sched = prayerSchedule(now);
  const items = [];
  PRAYERS.forEach((p) => items.push({ mins: sched[p.key].mins, title: p.name, kind: 'prayer', done: !!d.prayers[p.key] }));
  d.routine.forEach((r) => { if (r.time && !r.prayerKey) items.push({ mins: timeToMins(r.time), title: r.text, kind: 'task', done: !!r.done }); });
  state.events.filter((e) => e.date === todayKey()).forEach((e) => items.push({ mins: timeToMins(e.time || '09:00'), title: e.text, kind: 'event', done: false }));
  items.sort((a, b) => a.mins - b.mins);
  const nowMins = now.getHours() * 60 + now.getMinutes();
  let lastIdx = -1;
  items.forEach((it, i) => { if (it.mins <= nowMins) lastIdx = i; });
  return items.map((it, i) => ({ ...it, isNow: i === lastIdx }));
}

function renderTimeline() {
  const items = timelineItems();
  const body = items.length ? items.map((it) => `<div class="tl-item ${it.kind === 'prayer' ? 'is-prayer' : ''} ${it.done ? 'is-done' : ''} ${it.isNow ? 'is-now' : ''}">
      <span class="tl-dot"></span>
      <div class="tl-time">${to12(it.mins)}</div>
      <div class="tl-title">${esc(it.title)}</div>
    </div>`).join('') : '<p class="tl-empty">مفيش حاجة متسجلة النهاردة. ضيف مهامك من روتين النهاردة.</p>';
  return `<div class="card timeline-card">
    <div class="card-head">
      <h2 class="card-title">${I.clock}رسمة اليوم</h2>
      <span class="card-sub">${esc(fmtLongDate(new Date()))}</span>
    </div>
    <div class="timeline-wrap"><div class="timeline">${body}</div></div>
  </div>`;
}

function renderRoutine() {
  const d = getDay();
  const done = doneRoutine(d);
  const hoursDone = d.routine.reduce((s, r) => s + (routineItemDone(d, r) ? (Number(r.hours) || 0) : 0), 0);
  const sorted = d.routine.slice().sort((a, b) => timeToMins(a.time || '23:59') - timeToMins(b.time || '23:59'));
  const list = sorted.length ? sorted.map((r) => `<div class="routine-item ${routineItemDone(d, r) ? 'is-done' : ''}">
      <button class="check" role="checkbox" aria-checked="${routineItemDone(d, r)}" data-action="toggle-routine" data-id="${r.id}" aria-label="${esc(r.text)}">${I.check}</button>
      <span class="routine-text">${esc(r.text)}</span>
      <span class="routine-time">${r.time ? esc(to12(timeToMins(r.time))) : '—'}</span>
      <button class="mini-btn" data-action="del-routine" data-id="${r.id}" aria-label="مسح">${I.trash}</button>
    </div>`).join('') : '<p class="empty">الروتين فاضي — ابدأ بمهمة واحدة صغيرة.</p>';
  return `<div class="card routine-card">
    <div class="card-head">
      <h2 class="card-title">${I.check}روتين النهاردة</h2>
      <span class="card-sub">${done}/${d.routine.length} · ${fmtNum(hoursDone, 1)} ساعة</span>
    </div>
    <div class="routine-list">${list}</div>
    <div class="routine-progress"><div class="stat-bar"><i style="width:${pct(done, d.routine.length)}%"></i></div><span>${pct(done, d.routine.length)}%</span></div>
    <form class="add-row" data-form="routine">
      <input type="text" name="text" placeholder="مهمة جديدة…" autocomplete="off">
      <input type="time" name="time" aria-label="الوقت">
      <button class="btn btn-sm btn-green" type="submit">${I.plus}ضيف</button>
    </form>
  </div>`;
}

function renderNotes() {
  const d = getDay();
  return `<div class="card notes-card">
    <div class="card-head">
      <h2 class="card-title">${I.pen}ملاحظات النهاردة</h2>
      <span class="card-sub">بتتحفظ لوحدها</span>
    </div>
    <textarea class="notes-area" data-bind="note" placeholder="اكتب أي حاجة في دماغك…">${esc(d.note)}</textarea>
    <div class="saved-hint">${I.check}<span id="noteSaved">محفوظ على الجهاز</span></div>
  </div>`;
}

function renderReminders() {
  const list = state.reminders.length ? state.reminders.map((r) => `<div class="reminder-item">
      <span class="reminder-time">${esc(to12(timeToMins(r.time)))}</span>
      <span class="reminder-text">${esc(r.text)}<small>${repeatLabel(r)}</small></span>
      <button class="switch" role="switch" aria-checked="${!!r.enabled}" data-action="toggle-reminder" data-id="${r.id}" aria-label="تشغيل"></button>
      <button class="mini-btn" data-action="del-reminder" data-id="${r.id}" aria-label="مسح">${I.trash}</button>
    </div>`).join('') : '<p class="empty">مفيش تذكيرات. ضيف واحد تحت.</p>';
  const perm = ('Notification' in window) ? Notification.permission : 'unsupported';
  const hint = perm === 'granted' ? 'الإشعارات شغالة' : perm === 'denied' ? 'الإشعارات مرفوضة من المتصفح' : 'فعّل الإشعارات من الإعدادات';
  return `<div class="card reminders-card">
    <div class="card-head">
      <h2 class="card-title">${I.bell}التذكيرات</h2>
      <button class="card-link" data-action="enable-notifications">${esc(hint)} ${I.arrow}</button>
    </div>
    <div class="reminders-list">${list}</div>
    <form class="add-row" data-form="reminder">
      <input type="text" name="text" placeholder="فاكرني بإيه؟" autocomplete="off">
      <input type="time" name="time" aria-label="الوقت" required>
      <button class="btn btn-sm btn-green" type="submit">${I.plus}ضيف</button>
    </form>
    <p class="hint" style="margin-top:8px">التنبيه بيوصل والتطبيق مفتوح أو متثبت. الإشعار والتطبيق مقفول بيتجهز مع الاستضافة.</p>
  </div>`;
}

function kindLabel(kind) {
  return kind === 'quiz' ? 'كويز' : kind === 'discussion' ? 'ديسكشن' : kind === 'exam' ? 'امتحان' : 'موعد';
}
function repeatLabel(r) {
  if (r.repeat === 'daily') return 'كل يوم';
  if (r.repeat === 'weekdays') return 'أيام: ' + (r.days || []).map((d) => DAYS[d]).join('، ');
  if (r.repeat === 'once') return 'مرة واحدة' + (r.date ? ' · ' + r.date : '');
  return '';
}

function renderPinned() {
  return `<div class="card pinned-card">
    <div class="card-head">
      <h2 class="card-title">${I.pin}بطاقة مثبتة</h2>
      <span class="pin-badge">${I.pin2}</span>
    </div>
    <textarea class="pinned-area" rows="2" data-bind="pinned" placeholder="أهم حاجة النهاردة…">${esc(state.ui.pinned)}</textarea>
  </div>`;
}

function renderDashboard() {
  $('#dashGrid').innerHTML = [
    renderClock(), renderPrayerCard(), renderStats(), renderSections(),
    renderTimeline(), renderRoutine(), renderNotes(), renderReminders(), renderPinned()
  ].join('');
}

/* ---------------- goals ---------------- */
function renderGoals() {
  const goals = state.goals.length ? state.goals.map((g) => `<div class="goal">
      <div class="goal-top">
        <div>
          <div class="goal-title">${esc(g.title)}</div>
          <div class="goal-meta" style="margin-top:5px">
            <span class="chip ${g.category === 'فلوس' ? 'chip-gold' : 'chip-green'}">${esc(g.category || 'عام')}</span>
            ${g.due ? `<span>${esc(g.due)}</span>` : ''}
            ${g.note ? `<span>${esc(g.note)}</span>` : ''}
          </div>
        </div>
        <div class="goal-actions">
          <button class="mini-btn" data-action="pin-goal" data-id="${g.id}" aria-label="ثبت" style="opacity:${g.pinned ? 1 : .45};color:${g.pinned ? 'var(--gold)' : 'inherit'}">${I.pin2}</button>
          <button class="mini-btn" data-action="del-goal" data-id="${g.id}" aria-label="مسح">${I.trash}</button>
        </div>
      </div>
      <div class="goal-bar-row">
        <div class="bar"><i style="width:${clamp(g.progress, 0, 100)}%"></i></div>
      </div>
      <div class="spread">
        <span class="card-sub">آخر تحديث</span>
        <div class="stepper">
          <button data-action="goal-step" data-id="${g.id}" data-delta="-10" aria-label="ناقص">−</button>
          <output>${clamp(g.progress, 0, 100)}%</output>
          <button data-action="goal-step" data-id="${g.id}" data-delta="10" aria-label="زايد">+</button>
        </div>
      </div>
    </div>`).join('') : '<p class="empty">مفيش أهداف لسه.</p>';

  const stages = state.project.stages.map((s, i) => {
    const next = !s.done && (i === 0 || state.project.stages[i - 1].done);
    return `<div class="stage ${s.done ? 'is-done' : ''} ${next ? 'is-current' : ''}">
      <button class="stage-dot" data-action="toggle-stage" data-id="${s.id}" aria-label="${esc(s.title)}">${I.check}</button>
      <div><div class="stage-title">${esc(s.title)}</div>${s.due ? `<div class="stage-note">${esc(s.due)}</div>` : ''}</div>
      <span class="stage-due">${s.done ? 'خلصت' : next ? 'دلوقتي' : 'بعدين'}</span>
    </div>`;
  }).join('');

  $('#goalsBody').innerHTML = `
    <div class="page-head">
      <div><div class="eyebrow">الأهداف</div><h1>اللي بتحاول توصله</h1><p>كل هدف بيتقاس بنسبة، مش بكلام.</p></div>
      <div class="chip chip-gold">${state.goals.filter((g) => g.progress >= 100).length} مكتمل من ${state.goals.length}</div>
    </div>
    <div class="subjects">${goals}</div>
    <form class="card" data-form="goal">
      <div class="card-head"><h2 class="card-title">${I.plus}هدف جديد</h2></div>
      <div class="add-row" style="margin-top:0;flex-wrap:wrap">
        <input type="text" name="title" placeholder="اسم الهدف" required autocomplete="off" style="flex:1 1 200px">
        <select name="category" class="field" style="background:var(--cream-2);border:1px solid var(--line);border-radius:11px;padding:8px 11px;font-size:12.5px">
          <option>دراسة</option><option>شغل</option><option>فلوس</option><option>تطوير</option><option>صحة</option><option>دين</option>
        </select>
        <button class="btn btn-sm btn-green" type="submit">${I.plus}ضيف</button>
      </div>
    </form>
    <div class="card">
      <div class="card-head">
        <div><h2 class="card-title">${I.target}${esc(state.project.title)}</h2><div class="card-sub">${esc(state.project.subtitle)}</div></div>
        <span class="chip">${state.project.stages.filter((s) => s.done).length}/${state.project.stages.length} مراحل</span>
      </div>
      <div class="stages">${stages}</div>
    </div>`;
}

/* ---------------- month ---------------- */
function renderMonth() {
  const cursor = state.ui.monthCursor || todayKey().slice(0, 7);
  const [y, m] = cursor.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const daysInMonth = new Date(y, m, 0).getDate();
  const startPad = (first.getDay() + 1) % 7; // Saturday-first grid
  const selected = state.ui.selectedDate;
  const cells = [];
  for (let i = 0; i < startPad; i++) {
    const d = addDays(first, i - startPad);
    cells.push({ date: d, out: true });
  }
  for (let i = 1; i <= daysInMonth; i++) cells.push({ date: new Date(y, m - 1, i), out: false });
  while (cells.length % 7 !== 0) cells.push({ date: addDays(first, cells.length - startPad), out: true });

  const dayHTML = cells.map(({ date, out }) => {
    const key = dateKey(date);
    const d = state.days[key];
    const p = d ? donePrayers(d) : 0;
    const evs = state.events.filter((e) => e.date === key).length;
    const weeklyCount = state.weekly.filter((w) => w.day === date.getDay()).length;
    const isToday = key === todayKey();
    return `<button class="cal-day ${out ? 'is-out' : ''} ${isToday ? 'is-today' : ''} ${key === selected ? 'is-selected' : ''}" data-action="select-day" data-date="${key}">
      ${evs || weeklyCount ? '<i class="cal-flag"></i>' : ''}
      <span class="cal-num">${date.getDate()}</span>
      <span class="dots">${[0, 1, 2, 3, 4].map((i) => `<i class="${i < p ? 'on' : ''}"></i>`).join('')}</span>
    </button>`;
  }).join('');

  const selDate = keyToDate(selected);
  const selDay = getDay(selected);
  const selEvents = state.events.filter((e) => e.date === selected);
  const selWeekly = state.weekly.filter((w) => w.day === selDate.getDay());
  const monthKeys = Object.keys(state.days).filter((k) => k.startsWith(cursor));
  const fullDays = monthKeys.filter((k) => donePrayers(state.days[k]) === 5).length;
  const avgSleep = monthKeys.length ? (monthKeys.reduce((s, k) => s + (state.days[k].sleep || 0), 0) / monthKeys.length) : 0;
  const studyHours = monthKeys.reduce((s, k) => s + (state.days[k].study || 0), 0);

  const focus = state.monthFocus.map((f) => `<div class="routine-item ${f.done ? 'is-done' : ''}">
      <button class="check" role="checkbox" aria-checked="${!!f.done}" data-action="toggle-focus" data-id="${f.id}" aria-label="${esc(f.text)}">${I.check}</button>
      <span class="routine-text">${esc(f.text)}</span>
      <span class="routine-time">أولوية</span>
      <button class="mini-btn" data-action="del-focus" data-id="${f.id}" aria-label="مسح">${I.trash}</button>
    </div>`).join('');

  $('#monthBody').innerHTML = `
    <div class="page-head">
      <div><div class="eyebrow">الشهر</div><h1>${MONTHS[m - 1]} ${y}</h1><p>صلواتك، مواعيدك، وأولوياتك في نظرة واحدة.</p></div>
      <div class="row gap">
        <button class="btn btn-sm" data-action="month-prev">${I.arrow}</button>
        <button class="btn btn-sm" data-action="month-today">الشهر ده</button>
        <button class="btn btn-sm" data-action="month-next" style="transform:scaleX(-1)">${I.arrow}</button>
      </div>
    </div>
    <div class="split">
      <div class="card cal-card">
        <div class="cal-head">${['سبت', 'حد', 'اثنين', 'ثلاثاء', 'أربع', 'خميس', 'جمعة'].map((d) => `<span>${d}</span>`).join('')}</div>
        <div class="cal">${dayHTML}</div>
        <div class="cal-legend"><span><i></i>صلوات اليوم</span><span><i class="gold"></i>موعد أو سكشن</span></div>
      </div>
      <div class="card">
        <div class="card-head">
          <h2 class="card-title">${esc(fmtLongDate(selDate))}</h2>
          <span class="chip ${donePrayers(selDay) === 5 ? 'chip-green' : ''}">${donePrayers(selDay)}/5</span>
        </div>
        <div class="prayer-list">${PRAYERS.map((p) => `<div class="prayer-row ${selDay.prayers[p.key] ? 'is-done' : ''}">
          <button class="check" role="checkbox" aria-checked="${!!selDay.prayers[p.key]}" data-action="toggle-prayer" data-key="${p.key}" data-date="${selected}" aria-label="${esc(p.name)}">${I.check}</button>
          <span class="prayer-name">${esc(p.name)}</span>
          <span class="prayer-time">${esc(prayerSchedule(selDate)[p.key].label)}</span>
          <span class="chip">${selDay.prayers[p.key] ? 'تم' : 'لسه'}</span>
        </div>`).join('')}</div>
        ${selEvents.length ? `<div style="margin-top:12px">${selEvents.map((e) => `<div class="routine-item"><span class="routine-time">${esc(to12(timeToMins(e.time)))}</span><span class="routine-text">${esc(e.text)}</span><span class="chip ${e.kind === 'quiz' ? 'chip-terra' : 'chip-gold'}">${kindLabel(e.kind)}</span></div>`).join('')}</div>` : ''}
        ${selWeekly.length ? `<div style="margin-top:10px">${selWeekly.map((w) => `<div class="routine-item"><span class="routine-time">${esc(to12(timeToMins(w.time)))}</span><span class="routine-text">${esc(w.text)}</span><span class="chip">أسبوعي</span></div>`).join('')}</div>` : ''}
        <textarea class="notes-area" style="min-height:70px;margin-top:12px" data-bind="day-note" data-date="${selected}" placeholder="ملاحظة على اليوم ده…">${esc(selDay.note)}</textarea>
      </div>
    </div>
    <div class="split">
      <div class="card">
        <div class="card-head"><h2 class="card-title">${I.spark}أولويات الشهر</h2><span class="card-sub">${state.monthFocus.filter((f) => f.done).length}/${state.monthFocus.length}</span></div>
        <div class="routine-list">${focus || '<p class="empty">حدد أولوياتك للشهر.</p>'}</div>
        <form class="add-row" data-form="focus"><input type="text" name="text" placeholder="أولوية الشهر…" autocomplete="off"><button class="btn btn-sm btn-green" type="submit">${I.plus}ضيف</button></form>
      </div>
      <div class="card">
        <div class="card-head"><h2 class="card-title">${I.up}أرقام الشهر</h2></div>
        <div class="month-stats">
          <div class="month-stat"><b>${fullDays}</b><span>يوم بـ5 صلوات</span></div>
          <div class="month-stat"><b>${fmtNum(avgSleep, 1)}</b><span>متوسط النوم</span></div>
          <div class="month-stat"><b>${fmtNum(studyHours, 1)}</b><span>ساعات مذاكرة</span></div>
        </div>
      </div>
    </div>`;
}

/* ---------------- health ---------------- */
function miniChart(values, labels, color, unit) {
  const max = Math.max(1, ...values);
  const w = 320, h = 96, bw = w / values.length;
  const bars = values.map((v, i) => {
    const bh = Math.max(2, (v / max) * (h - 22));
    return `<rect x="${i * bw + 6}" y="${h - 16 - bh}" width="${bw - 12}" height="${bh}" rx="4" fill="${color}" opacity="${v ? .85 : .25}"/>
      <text x="${i * bw + bw / 2}" y="${h - 4}" text-anchor="middle">${labels[i]}</text>
      ${v ? `<text x="${i * bw + bw / 2}" y="${h - 20 - bh}" text-anchor="middle" style="fill:var(--ink-2)">${fmtNum(v, 1)}</text>` : ''}`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${esc(unit)}">${bars}</svg>`;
}

function renderHealth() {
  const d = getDay();
  const span = sleepSpan(d.sleepAt, d.wakeAt);
  const days = Array.from({ length: 7 }, (_, i) => addDays(new Date(), i - 6));
  const labels = days.map((x) => DAYS[x.getDay()].slice(0, 3));
  const waterVals = days.map((x) => (state.days[dateKey(x)] || {}).water || 0);
  const studyVals = days.map((x) => (state.days[dateKey(x)] || {}).study || 0);
  const sleepVals = days.map((x) => (state.days[dateKey(x)] || {}).sleep || 0);
  const logRows = days.slice().reverse().filter((x) => { const dd = state.days[dateKey(x)] || {}; return dateKey(x) === todayKey() || dd.sleepAt || dd.wakeAt; }).map((x) => {
    const k = dateKey(x); const dd = state.days[k] || {};
    const sp = sleepSpan(dd.sleepAt, dd.wakeAt);
    const label = k === todayKey() ? 'النهاردة' : DAYS[x.getDay()];
    return `<div class="sleep-row"><b>${label}</b><span>${dd.sleepAt ? to12(timeToMins(dd.sleepAt)) : '—'}</span><span>${dd.wakeAt ? to12(timeToMins(dd.wakeAt)) : '—'}</span><span>${sp ? fmtNum(sp, 1) + ' س' : '—'}</span></div>`;
  }).join('');
  const metric = (key, label, icon, value, step, unit, extra = '') => `<div class="metric">
      <span class="metric-label">${icon}${label}</span>
      <span class="metric-val">${fmtNum(value, 1)}<small> ${unit}</small></span>
      <div class="stepper">
        <button data-action="health-step" data-metric="${key}" data-delta="${-step}" aria-label="ناقص">−</button>
        <output>${extra || 'اليوم'}</output>
        <button data-action="health-step" data-metric="${key}" data-delta="${step}" aria-label="زايد">+</button>
      </div>
    </div>`;
  $('#healthBody').innerHTML = `
    <div class="page-head">
      <div><div class="eyebrow">الصحة</div><h1>جسمك قبل شغلك</h1><p>النوم، المية، وساعات المذاكرة — أرقام بتتسجل كل يوم.</p></div>
      <span class="chip chip-green">هدف النوم ${fmtNum(state.settings.sleepGoal, 1)} س · المية ${fmtNum(state.settings.waterGoal, 1)} لتر</span>
    </div>
    <div class="metrics">
      ${metric('sleep', 'النوم', I.moon, d.sleep, .5, 'ساعة')}
      ${metric('water', 'المية', I.water, d.water, .25, 'لتر', `${pct(d.water, state.settings.waterGoal)}% من الهدف`)}
      ${metric('study', 'المذاكرة', I.book, d.study, .5, 'ساعة', `${pct(d.study, state.settings.studyGoal)}% من الهدف`)}
    </div>
    <div class="card chart-card">
      <div class="card-head"><h2 class="card-title">${I.up}آخر 7 أيام</h2><span class="card-sub">المية باللتر</span></div>
      ${miniChart(waterVals, labels, 'var(--sage)', 'المية آخر أسبوع')}
      <div class="card-head" style="margin:14px 0 6px"><span class="card-sub">ساعات المذاكرة</span></div>
      ${miniChart(studyVals, labels, 'var(--green)', 'المذاكرة آخر أسبوع')}
      <div class="card-head" style="margin:14px 0 6px"><span class="card-sub">ساعات النوم</span></div>
      ${miniChart(sleepVals, labels, 'var(--gold-2)', 'النوم آخر أسبوع')}
    </div>
    <div class="card sleep-card">
      <div class="card-head"><h2 class="card-title">${I.moon}النوم والاستيقاظ</h2>
        <span class="card-sub">${span ? `نمت ${fmtNum(span, 1)} ساعة` : 'حدد وقت النوم والاستيقاظ'}</span></div>
      <div class="sleep-inputs">
        <label class="field"><span>نمت الساعة</span><input type="time" value="${esc(d.sleepAt || '01:00')}" data-bind="sleep-at" aria-label="وقت النوم"></label>
        <label class="field"><span>صحيت الساعة</span><input type="time" value="${esc(d.wakeAt || '08:00')}" data-bind="wake-at" aria-label="وقت الاستيقاظ"></label>
        <div class="field"><span>مدة النوم</span><b class="sleep-total">${span ? fmtNum(span, 1) + ' ساعة' : '—'}</b></div>
      </div>
      <div class="card-head" style="margin:14px 0 4px"><span class="card-sub">سجل النوم — آخر 7 أيام</span></div>
      <div class="sleep-log">
        <div class="sleep-row is-head"><b>اليوم</b><span>نمت</span><span>صحيت</span><span>المدة</span></div>
        ${logRows}
      </div>
    </div>`;
}

/* ---------------- dev ---------------- */
function renderProjects() {
  const list = state.projects || [];
  const doneN = list.filter((p) => p.status === 'done').length;
  const cards = list.map((p) => `<article class="proj-card">
      <div class="proj-top">
        <h3 class="proj-title">${esc(p.title)}</h3>
        <span class="chip ${p.status === 'done' ? 'chip-green' : 'chip-gold'}">${p.status === 'done' ? 'خلص' : 'شغال عليه'}</span>
      </div>
      <p class="proj-desc">${esc(p.desc)}</p>
      <div class="proj-tags">${(p.tags || []).map((t) => `<span class="chip">${esc(t)}</span>`).join('')}${p.when ? `<span class="proj-when">${esc(p.when)}</span>` : ''}</div>
      <div class="proj-actions">
        ${p.link ? `<a class="btn btn-sm" href="${esc(p.link)}" target="_blank" rel="noopener">افتح</a>` : ''}
        <button class="mini-btn" data-action="toggle-project" data-id="${p.id}" aria-label="تغيير الحالة">${I.check}</button>
        <button class="mini-btn" data-action="del-project" data-id="${p.id}" aria-label="مسح">${I.trash}</button>
      </div>
    </article>`).join('');
  return `<div class="card projects-card">
    <div class="card-head"><h2 class="card-title">${I.spark}المشاريع والإنجازات</h2>
      <span class="card-sub">${doneN} خلصوا · ${list.length - doneN} شغال عليهم</span></div>
    <div class="proj-grid">${cards || '<p class="empty">مفيش مشاريع مسجلة.</p>'}</div>
  </div>`;
}

function renderDev() {
  const tracks = state.learning.map((t) => `<div class="track">
      <div class="track-top">
        <div><div class="track-title">${esc(t.title)}</div><div class="track-note">${esc(t.note || '')}</div></div>
        <div class="goal-actions">
          <span class="chip chip-green">${t.progress}%</span>
          <button class="mini-btn" data-action="del-track" data-id="${t.id}" aria-label="مسح">${I.trash}</button>
        </div>
      </div>
      <div class="bar"><i style="width:${t.progress}%"></i></div>
      <div class="steps">${(t.steps || []).map((s) => `<div class="step ${s.done ? 'is-done' : ''}">
        <button class="check" role="checkbox" aria-checked="${!!s.done}" data-action="toggle-step" data-id="${t.id}" data-step="${s.id}" aria-label="${esc(s.text)}">${I.check}</button>
        <span>${esc(s.text)}</span>
      </div>`).join('') || '<span class="card-sub">مفيش خطوات لسه.</span>'}</div>
      <form class="add-row" data-form="step" data-id="${t.id}">
        <input type="text" name="text" placeholder="خطوة جديدة…" autocomplete="off">
        <button class="btn btn-sm" type="submit">${I.plus}</button>
      </form>
    </div>`).join('');

  $('#devBody').innerHTML = `
    <div class="page-head">
      <div><div class="eyebrow">التطوير</div><h1>اللي بتتعلمه دلوقتي</h1><p>Python و ML، الكورسات، والمقابلة الجاية.</p></div>
      <span class="chip chip-gold">متوسط التقدم ${avgProgress(state.learning)}%</span>
    </div>
    ${renderProjects()}
    <div class="split">${tracks}</div>
    <form class="card" data-form="track">
      <div class="card-head"><h2 class="card-title">${I.plus}مسار جديد</h2></div>
      <div class="add-row" style="margin-top:0;flex-wrap:wrap">
        <input type="text" name="title" placeholder="اسم المسار (كورس، كتاب، مهارة)" required autocomplete="off" style="flex:1 1 200px">
        <input type="text" name="note" placeholder="ملاحظة قصيرة" autocomplete="off" style="flex:1 1 160px">
        <button class="btn btn-sm btn-green" type="submit">${I.plus}ضيف</button>
      </div>
    </form>`;
}

/* ---------------- work ---------------- */
function renderWork() {
  const kinds = [['lectures', 'محاضرات'], ['sections', 'سكاشن'], ['sheets', 'شيتات'], ['quizzes', 'كويزات']];
  const subjectCards = state.subjects.map((s) => {
    const total = s.lectures[1] + s.sections[1] + s.sheets[1] + s.quizzes[1];
    const done = s.lectures[0] + s.sections[0] + s.sheets[0] + s.quizzes[0];
    return `<div class="subject">
      <div class="subject-top"><span class="subject-name">${esc(s.name)}</span>
        <button class="mini-btn" data-action="del-subject" data-id="${s.id}" aria-label="مسح">${I.trash}</button></div>
      <div class="counters">${kinds.map(([k, label]) => `<div class="counter">
        <span>${label}</span>
        <div class="row" style="justify-content:center;gap:2px;margin-top:1px">
          <button data-action="subject-step" data-id="${s.id}" data-kind="${k}" data-delta="-1" style="color:var(--muted);font-size:12px">−</button>
          <b>${s[k][0]}/${s[k][1]}</b>
          <button data-action="subject-step" data-id="${s.id}" data-kind="${k}" data-delta="1" style="color:var(--green);font-size:12px">+</button>
        </div></div>`).join('')}</div>
      <div class="bar"><i style="width:${pct(done, total)}%"></i></div>
      <div class="spread"><span class="card-sub">${total ? pct(done, total) + '% خلص' : 'حدد الأعداد من + و −'}</span>
        <input type="date" value="${esc(s.due || '')}" data-bind="subject-due" data-id="${s.id}" aria-label="آخر ميعاد" style="background:var(--cream-2);border:1px solid var(--line);border-radius:8px;padding:3px 6px;font-size:10.5px"></div>
    </div>`;
  }).join('');

  const upcoming = state.events.filter((e) => e.date >= todayKey()).sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1));
  const upcomingHTML = upcoming.length ? upcoming.map((e) => `<div class="routine-item">
      <span class="routine-time">${esc(fmtShortDate(keyToDate(e.date)))}</span>
      <span class="routine-text">${esc(e.text)}</span>
      <span class="routine-time">${esc(to12(timeToMins(e.time)))}</span>
      <span class="chip ${e.kind === 'quiz' ? 'chip-terra' : 'chip-gold'}">${kindLabel(e.kind)}</span>
    </div>`).join('') : '<p class="empty">مفيش مواعيد مسجلة.</p>';

  const weekly = state.weekly.slice().sort((a, b) => a.day - b.day).map((w) => `<div class="routine-item">
      <span class="routine-time">${DAYS[w.day]}</span>
      <span class="routine-text">${esc(w.text)}</span>
      <span class="routine-time">${esc(to12(timeToMins(w.time)))}</span>
      <button class="mini-btn" data-action="del-weekly" data-id="${w.id}" aria-label="مسح">${I.trash}</button>
    </div>`).join('');

  const apps = state.work.apps.length ? state.work.apps.map((a) => `<div class="app">
      <span class="app-role">${esc(a.role)}<small>${esc(a.company || '')} ${a.date ? '· ' + a.date : ''}</small></span>
      <button class="chip ${a.status === 'عرض' ? 'chip-green' : a.status === 'مرفوض' ? 'chip-terra' : 'chip-gold'}" data-action="app-status" data-id="${a.id}">${esc(a.status)}</button>
      <button class="mini-btn" data-action="del-app" data-id="${a.id}" aria-label="مسح">${I.trash}</button>
    </div>`).join('') : '<p class="empty">مفيش تقديمات مسجلة. أول ما تقدم على حاجة سجّلها هنا.</p>';

  $('#workBody').innerHTML = `
    <div class="page-head">
      <div><div class="eyebrow">الشغل</div><h1>الكلية والدبلومة والشغل</h1><p>${esc(state.college.university)} · ${esc(state.college.faculty)} · ${esc(state.college.year)}</p></div>
      <span class="chip chip-green">${state.subjects.length} مواد</span>
    </div>
    <div class="card">
      <div class="card-head">
        <div><h2 class="card-title">${I.book}الكلية</h2><div class="card-sub">مواد الترم والمواعيد الجاية — دوس + و − على كل عدّاد</div></div>
      </div>
      <div class="subjects">${subjectCards || '<p class="empty">ضيف موادك.</p>'}</div>
      <form class="add-row" data-form="subject"><input type="text" name="name" placeholder="اسم المادة" required autocomplete="off"><button class="btn btn-sm btn-green" type="submit">${I.plus}ضيف مادة</button></form>
      <div class="card-head" style="margin:20px 0 4px"><h2 class="card-title">${I.bell}المواعيد الجاية</h2></div>
      <div class="routine-list">${upcomingHTML}</div>
    </div>
    <div class="split">
      <div class="card">
        <div class="card-head"><h2 class="card-title">${I.clock}دبلومة ML / Data Analytics</h2><span class="card-sub">السكشن والبريفكتس</span></div>
        <div class="routine-list">${weekly || '<p class="empty">مفيش مواعيد أسبوعية.</p>'}</div>
        <form class="add-row" data-form="weekly">
          <input type="text" name="text" placeholder="مثلاً: سكشن الدبلومة" required autocomplete="off">
          <select name="day" aria-label="اليوم" style="background:var(--cream-2);border:1px solid var(--line);border-radius:11px;padding:8px;font-size:11.5px">${DAYS.map((d, i) => `<option value="${i}">${d}</option>`).join('')}</select>
          <input type="time" name="time" required aria-label="الوقت">
          <button class="btn btn-sm" type="submit">${I.plus}</button>
        </form>
      </div>
      <div class="card">
        <div class="card-head"><h2 class="card-title">${I.up}شغل Outlier</h2><span class="chip chip-gold">${fmtNum(state.work.hoursWeek, 1)} ساعة/أسبوع</span></div>
        <div class="spread"><span class="card-sub">ساعات الأسبوع</span>
          <div class="stepper">
            <button data-action="work-step" data-delta="-1">−</button><output>${fmtNum(state.work.hoursWeek, 1)}</output><button data-action="work-step" data-delta="1">+</button>
          </div>
        </div>
        <div class="card-head" style="margin-top:16px"><h2 class="card-title">${I.pen}تقديمات الشغل</h2></div>
        <div class="apps">${apps}</div>
        <form class="add-row" data-form="app">
          <input type="text" name="role" placeholder="الوظيفة" required autocomplete="off">
          <input type="text" name="company" placeholder="الشركة" autocomplete="off">
          <button class="btn btn-sm btn-green" type="submit">${I.plus}</button>
        </form>
      </div>
    </div>`;
}

/* ---------------- money ---------------- */
function weekStart(d) { const diff = (d.getDay() + 1) % 7; return addDays(d, -diff); }
function moneyCalc() {
  const now = new Date();
  const ws = weekStart(now);
  const wsKey = dateKey(ws);
  const outWeek = state.money.entries.filter((e) => e.type === 'out' && e.date >= wsKey).reduce((s, e) => s + e.amount, 0);
  const outToday = state.money.entries.filter((e) => e.type === 'out' && e.date === todayKey()).reduce((s, e) => s + e.amount, 0);
  const daysLeft = 7 - Math.round((now - ws) / 86400000);
  const remaining = state.money.weekly - outWeek;
  const allowance = daysLeft > 0 ? remaining / daysLeft : remaining;
  const ym = todayKey().slice(0, 7);
  const inMonth = state.money.entries.filter((e) => e.type === 'in' && e.date.startsWith(ym)).reduce((s, e) => s + e.amount, 0);
  const outMonth = state.money.entries.filter((e) => e.type === 'out' && e.date.startsWith(ym)).reduce((s, e) => s + e.amount, 0);
  return { outWeek, outToday, daysLeft, remaining, allowance, inMonth, outMonth, wsKey, leftToday: allowance - outToday };
}

function renderMoney() {
  const m = moneyCalc();
  const target = state.money.target || 1;
  const progress = pct(m.inMonth, target);
  const R = 46, C = 2 * Math.PI * R;
  const ring = `<svg class="ring" viewBox="0 0 120 120" role="img" aria-label="هدف الشهر">
    <circle cx="60" cy="60" r="${R}" fill="none" stroke="var(--surface-2)" stroke-width="10"/>
    <circle cx="60" cy="60" r="${R}" fill="none" stroke="var(--gold)" stroke-width="10" stroke-linecap="round"
      stroke-dasharray="${C}" stroke-dashoffset="${C - (C * progress) / 100}" transform="rotate(-90 60 60)"/>
    <text x="60" y="56" text-anchor="middle" font-size="20" fill="var(--ink)">${progress}%</text>
    <text x="60" y="74" text-anchor="middle" font-size="10" fill="var(--muted)">من الهدف</text>
  </svg>`;

  const over = m.leftToday < 0;
  const entries = state.money.entries.slice().sort((a, b) => (a.date < b.date ? 1 : -1)).map((e) => `<div class="entry">
      <span class="entry-icon ${e.type === 'out' ? 'out' : ''}">${e.type === 'out' ? I.down : I.up}</span>
      <span class="entry-label">${esc(e.label)}<small>${esc(e.date)}</small></span>
      <span class="entry-amt ${e.type === 'out' ? 'neg' : 'pos'}">${e.type === 'out' ? '−' : '+'} ${money(e.amount)}</span>
      <button class="mini-btn" data-action="del-entry" data-id="${e.id}" aria-label="مسح">${I.trash}</button>
    </div>`).join('');

  $('#moneyBody').innerHTML = `
    <div class="page-head">
      <div><div class="eyebrow">الفلوس</div><h1>دخلك ومصروفك</h1><p>600 في الأسبوع · هدف شهري ${money(state.money.target)}</p></div>
      <span class="chip ${over ? 'chip-terra' : 'chip-green'}">${over ? 'تعديت متاح النهاردة' : 'ماشي في المتاح'}</span>
    </div>
    <div class="card">
      <div class="money-top">
        ${ring}
        <div class="money-sum">
          <div class="money-cell pos"><span>دخل الشهر</span><b>${money(m.inMonth)}</b></div>
          <div class="money-cell neg"><span>مصروف الشهر</span><b>${money(m.outMonth)}</b></div>
          <div class="money-cell"><span>فاضل للهدف</span><b>${money(Math.max(0, target - m.inMonth))}</b></div>
        </div>
      </div>
    </div>
    <div class="card">
      <div class="card-head">
        <h2 class="card-title">${I.target}فلوس الأسبوع</h2>
        <span class="card-sub">بيتوزّع على الأيام الفاضلة لوحده</span>
      </div>
      <div class="spread" style="margin-bottom:10px">
        <span class="card-sub">فاضل من ${money(state.money.weekly)}</span>
        <b style="font-family:var(--display);font-size:16px">${money(m.remaining)}</b>
      </div>
      <div class="bar gold"><i style="width:${pct(state.money.weekly - m.remaining, state.money.weekly)}%"></i></div>
      <div class="money-sum" style="margin-top:14px">
        <div class="money-cell ${over ? 'neg' : ''}"><span>متاح النهاردة</span><b>${money(Math.max(0, m.allowance))}</b></div>
        <div class="money-cell neg"><span>صرفت النهاردة</span><b>${money(m.outToday)}</b></div>
        <div class="money-cell ${over ? 'neg' : 'pos'}"><span>${over ? 'زيادة' : 'فاضل النهاردة'}</span><b>${money(Math.abs(m.leftToday))}</b></div>
      </div>
      <p class="hint" style="margin-top:10px">${m.daysLeft} أيام فاضلة في الأسبوع. لو سجّلت مواصلات أسيوط (240 ذهاب وعودة) المتاح اليومي بينزل لوحده — 600 ÷ 7 ≈ 85 في الأسبوع العادي، وقريب من 50 في أسبوع السفر.</p>
    </div>
    <div class="card">
      <div class="card-head"><h2 class="card-title">${I.pen}الحركة</h2><span class="card-sub">${state.money.entries.length} حركة</span></div>
      <div>${entries || '<p class="empty">مفيش حركات مسجلة.</p>'}</div>
      <form class="add-row" data-form="entry">
        <select name="type" style="background:var(--cream-2);border:1px solid var(--line);border-radius:11px;padding:8px;font-size:12px"><option value="out">مصروف</option><option value="in">دخل</option></select>
        <input type="text" name="label" placeholder="على إيه؟ (مواصلات، أكل…)" required autocomplete="off">
        <input type="number" name="amount" placeholder="المبلغ" min="1" required style="flex:0 0 90px">
        <button class="btn btn-sm btn-green" type="submit">${I.plus}</button>
      </form>
    </div>`;
}

/* ---------------- log ---------------- */
function renderLog() {
  const entries = state.log.slice().sort((a, b) => (a.date < b.date ? 1 : -1)).map((l) => `<div class="log-entry">
      <div class="log-top"><span class="log-date">${esc(l.date)}</span><button class="mini-btn" data-action="del-log" data-id="${l.id}" aria-label="مسح">${I.trash}</button></div>
      <div class="log-text">${esc(l.text)}</div>
    </div>`).join('');
  $('#logBody').innerHTML = `
    <div class="page-head">
      <div><div class="eyebrow">السجل</div><h1>يومياتك</h1><p>اكتب اللي حصل، وارجع له بعدين.</p></div>
      <span class="chip">${state.log.length} تدوينة</span>
    </div>
    <form class="card" data-form="log">
      <div class="card-head"><h2 class="card-title">${I.pen}تدوينة النهاردة</h2><span class="card-sub">${esc(fmtLongDate(new Date()))}</span></div>
      <textarea class="notes-area" name="text" placeholder="إيه اللي حصل النهاردة؟ إيه اللي نفسك تعمله بكرة؟" required></textarea>
      <div class="row gap" style="margin-top:10px;justify-content:flex-end"><button class="btn btn-sm btn-green" type="submit">${I.plus}احفظ</button></div>
    </form>
    <div class="page">${entries || '<p class="empty">لسه مفيش تدوينات.</p>'}</div>
    <div class="card data-card">
      <div class="card-head"><h2 class="card-title">${I.download}النسخة الاحتياطية</h2><span class="card-sub">كل حاجة على جهازك</span></div>
      <p class="hint">نزّل ملف JSON فيه كل بياناتك، وارجعه في أي وقت أو على أي جهاز. مفيش سيرفر ومفيش حساب.</p>
      <div class="row gap">
        <button class="btn" data-action="export">${I.download}تصدير JSON</button>
        <label class="btn btn-ghost">استيراد JSON<input type="file" id="importFile2" accept="application/json,.json" hidden></label>
      </div>
    </div>`;
}

/* ---------------- notifications + push hook ---------------- */
let toastTimer = null;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  requestAnimationFrame(() => t.classList.add('is-on'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.classList.remove('is-on'); setTimeout(() => { t.hidden = true; }, 300); }, 4200);
}

function notifyPermission() {
  const os = window.LawhaOneSignal;
  if (os && os.Notifications && os.Notifications.permission) return os.Notifications.permission;
  return ('Notification' in window) ? Notification.permission : 'unsupported';
}

function updateNotifyState() {
  const el = $('#notifyState');
  if (!el) return;
  const perm = notifyPermission();
  const btn = $('#notifyBtn');
  if (perm === 'granted') { el.textContent = 'الإشعارات مفعّلة على المتصفح ده.'; if (btn) btn.textContent = 'الإشعارات مفعّلة ✓'; }
  else if (perm === 'denied') { el.textContent = 'المتصفح رافض الإشعارات — فعّلها من إعدادات الموقع في المتصفح.'; if (btn) btn.textContent = 'الإشعارات مرفوضة'; }
  else if (perm === 'unsupported') { el.textContent = 'المتصفح ده مش بيدعم الإشعارات.'; }
  else { el.textContent = 'الإشعارات لسه مش مفعّلة.'; }
}

async function enableNotifications() {
  const os = window.LawhaOneSignal;
  if (os && os.Notifications && os.Notifications.requestPermission) {
    try {
      await os.Notifications.requestPermission();
      const ok = os.Notifications.permission === 'granted';
      updateNotifyState();
      if (ok) {
        toast('تم تفعيل الإشعارات');
        try { await os.User.push({ tags: { app: 'yawmi' } }); } catch (e) {}
      } else { toast('الإشعارات مش مفعّلة'); }
      return;
    } catch (e) { console.warn('OneSignal permission failed', e); }
  }
  if (!('Notification' in window)) { toast('المتصفح مش بيدعم الإشعارات'); return; }
  const perm = await Notification.requestPermission();
  updateNotifyState();
  if (perm === 'granted') {
    toast('تم تفعيل الإشعارات');
    try { const reg = await navigator.serviceWorker.getRegistration(); if (reg && reg.showNotification) reg.showNotification('يومي', { body: 'الإشعارات شغالة. هنفكرك بصلواتك ووردك.', icon: 'assets/icon.svg' }); } catch (e) {}
    LawhaPush.syncReminders();
  } else { toast('الإشعارات مش مفعّلة'); }
}

async function fireReminder(r) {
  const opts = { body: r.text, icon: 'assets/icon.svg', badge: 'assets/icon.svg', tag: r.id, dir: 'rtl', lang: 'ar' };
  if (notifyPermission() === 'granted') {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg && reg.showNotification) await reg.showNotification('يومي', opts);
      else new Notification('يومي', opts);
    } catch (e) { try { new Notification('يومي', opts); } catch (err) {} }
  }
  toast('تذكير: ' + r.text);
}

function matchesRepeat(r, d) {
  if (r.repeat === 'daily') return true;
  if (r.repeat === 'weekdays') return (r.days || []).includes(d.getDay());
  if (r.repeat === 'once') return r.date === dateKey(d);
  return false;
}

function checkReminders() {
  const now = new Date();
  const key = dateKey(now);
  const hhmm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  let changed = false;
  state.reminders.forEach((r) => {
    if (!r.enabled || r.lastFired === key) return;
    if (!matchesRepeat(r, now)) return;
    if (hhmm >= r.time) { r.lastFired = key; fireReminder(r); changed = true; }
  });
  if (changed) save();
}

/* Push hook: يشتغل لما نضيف مزوّد الإشعارات وقت النشر (OneSignal / Cloudflare Worker).
   التطبيق جاهز: service worker + الاشتراك + مزامنة التذكيرات. */
window.LawhaPush = {
  supported() { return 'serviceWorker' in navigator && 'PushManager' in window; },
  async registration() { return ('serviceWorker' in navigator) ? navigator.serviceWorker.getRegistration() : null; },
  urlB64ToUint8Array(base64) {
    const padding = '='.repeat((4 - (base64.length % 4)) % 4);
    const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
  },
  async subscribe() {
    if (!this.supported()) return { ok: false, reason: 'unsupported' };
    const reg = await this.registration();
    if (!reg) return { ok: false, reason: 'no-registration' };
    if (!CONFIG.vapidPublicKey) return { ok: false, reason: 'no-vapid-key' };
    const existing = await reg.pushManager.getSubscription();
    const sub = existing || await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: this.urlB64ToUint8Array(CONFIG.vapidPublicKey)
    });
    return { ok: true, subscription: sub.toJSON() };
  },
  async syncReminders() {
    if (!CONFIG.pushEndpoint) return { ok: false, reason: 'no-endpoint' };
    try {
      const res = await this.subscribe();
      if (!res.ok) return res;
      const r = await fetch(CONFIG.pushEndpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subscription: res.subscription, reminders: state.reminders, tz: Intl.DateTimeFormat().resolvedOptions().timeZone })
      });
      return { ok: r.ok };
    } catch (e) { return { ok: false, reason: String(e) }; }
  }
};

/* ---------------- backup ---------------- */
function exportData() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `lawha-backup-${todayKey()}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast('نزّلنا ملف النسخة الاحتياطية');
}
function importData(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(String(reader.result));
      state = mergeDeep(seedState(), parsed);
      save(); renderAll(); toast('تم استيراد البيانات');
    } catch (e) { toast('الملف مش JSON صالح'); }
  };
  reader.readAsText(file);
}

/* ---------------- router ---------------- */
const VIEWS = ['dashboard', 'goals', 'month', 'health', 'dev', 'work', 'money', 'log'];
const RENDERERS = { dashboard: renderDashboard, goals: renderGoals, month: renderMonth, health: renderHealth, dev: renderDev, work: renderWork, money: renderMoney, log: renderLog };
let currentView = 'dashboard';

function setView(name, scroll = true) {
  if (!VIEWS.includes(name)) name = 'dashboard';
  currentView = name;
  $$('.view').forEach((v) => v.classList.toggle('is-active', v.id === `view-${name}`));
  $$('.tab').forEach((t) => t.classList.toggle('is-active', t.dataset.viewLink === name));
  if (history.replaceState) history.replaceState(null, '', name === 'dashboard' ? location.pathname : '#' + name);
  renderView(name);
  if (scroll) window.scrollTo({ top: 0, behavior: 'smooth' });
}
function renderView(name) { const fn = RENDERERS[name]; if (fn) fn(); }
function renderAll() { Object.keys(RENDERERS).forEach((k) => renderView(k)); }

/* ---------------- clock tick ---------------- */
function tick() {
  const el = $('#clockTime');
  if (el) {
    const now = new Date();
    const t = `${now.getHours() % 12 === 0 ? 12 : now.getHours() % 12}:${pad(now.getMinutes())}`;
    el.innerHTML = `${t}<em>${now.getHours() < 12 ? 'صباحًا' : 'مساءً'}</em>`;
    const cd = $('#countdown');
    if (cd) cd.textContent = humanDiff(nextPrayer().diff);
  }
  if (state.ui.today !== todayKey()) { state.ui.today = todayKey(); renderView('dashboard'); }
}

/* ---------------- events ---------------- */
function onChange(action, node) {
  const id = node.dataset.id;
  switch (action) {
    case 'toggle-theme': {
      state.theme = (document.documentElement.getAttribute('data-theme') === 'dark') ? 'light' : 'dark';
      applyTheme(state.theme);
      save(); break;
    }
    case 'open-drawer': openDrawer(true); break;
    case 'close-drawer': openDrawer(false); break;
    case 'enable-notifications': enableNotifications(); break;
    case 'export': exportData(); break;
    case 'reset-all':
      if (confirm('متأكد؟ هنمسح كل البيانات من الجهاز.')) { state = seedState(); save(); renderAll(); toast('بدأنا من جديد'); }
      break;
    case 'toggle-prayer': {
      const key = node.dataset.key;
      const d = getDay(node.dataset.date || todayKey());
      d.prayers[key] = !d.prayers[key];
      save(); renderView(currentView); if (currentView !== 'dashboard') renderView('dashboard'); break;
    }
    case 'toggle-wird': {
      const d = getDay(); d.wird = !d.wird;
      if (d.wird) { state.quran.lastDone = todayKey(); state.quran.streak = (state.quran.streak || 0) + 1; }
      save(); renderView('dashboard'); break;
    }
    case 'toggle-project': {
      const pr = state.projects.find((x) => x.id === id); if (pr) pr.status = pr.status === 'done' ? 'wip' : 'done';
      save(); renderView('dev'); break;
    }
    case 'del-project': state.projects = state.projects.filter((x) => x.id !== id); save(); renderView('dev'); break;
    case 'toggle-routine': {
      const d = getDay(); const it = d.routine.find((r) => r.id === id);
      if (it) { if (it.prayerKey) d.prayers[it.prayerKey] = !d.prayers[it.prayerKey]; else it.done = !it.done; }
      save(); renderView('dashboard'); break;
    }
    case 'del-routine': {
      const d = getDay(); d.routine = d.routine.filter((r) => r.id !== id);
      save(); renderView('dashboard'); break;
    }
    case 'toggle-reminder': {
      const r = state.reminders.find((x) => x.id === id); if (r) r.enabled = !r.enabled;
      save(); renderView('dashboard'); LawhaPush.syncReminders(); break;
    }
    case 'del-reminder': state.reminders = state.reminders.filter((x) => x.id !== id); save(); renderView('dashboard'); LawhaPush.syncReminders(); break;
    case 'pin-goal': { const g = state.goals.find((x) => x.id === id); if (g) g.pinned = !g.pinned; save(); renderView('goals'); break; }
    case 'del-goal': state.goals = state.goals.filter((x) => x.id !== id); save(); renderView('goals'); break;
    case 'goal-step': {
      const g = state.goals.find((x) => x.id === id);
      if (g) g.progress = clamp((g.progress || 0) + Number(node.dataset.delta), 0, 100);
      save(); renderView('goals'); break;
    }
    case 'toggle-stage': { const s = state.project.stages.find((x) => x.id === id); if (s) s.done = !s.done; save(); renderView('goals'); break; }
    case 'month-prev':
    case 'month-next': {
      const [y, m] = state.ui.monthCursor.split('-').map(Number);
      const d = new Date(y, m - 1 + (action === 'month-next' ? 1 : -1), 1);
      state.ui.monthCursor = dateKey(d).slice(0, 7); save(); renderView('month'); break;
    }
    case 'month-today': state.ui.monthCursor = todayKey().slice(0, 7); state.ui.selectedDate = todayKey(); save(); renderView('month'); break;
    case 'select-day': state.ui.selectedDate = node.dataset.date; save(); renderView('month'); break;
    case 'toggle-focus': { const f = state.monthFocus.find((x) => x.id === id); if (f) f.done = !f.done; save(); renderView('month'); break; }
    case 'del-focus': state.monthFocus = state.monthFocus.filter((x) => x.id !== id); save(); renderView('month'); break;
    case 'health-step': {
      const d = getDay(); const k = node.dataset.metric; const delta = Number(node.dataset.delta);
      d[k] = Math.max(0, Math.round(((d[k] || 0) + delta) * 100) / 100);
      if (k === 'sleep') d.sleepTouched = true;
      save(); renderView('health'); break;
    }
    case 'subject-step': {
      const s = state.subjects.find((x) => x.id === id); const kind = node.dataset.kind; const delta = Number(node.dataset.delta);
      if (s) {
        const [done, total] = s[kind];
        const nextDone = Math.max(0, done + delta);
        s[kind] = [nextDone, Math.max(total, nextDone)];
      }
      save(); renderView('work'); break;
    }
    case 'del-subject': state.subjects = state.subjects.filter((x) => x.id !== id); save(); renderView('work'); break;
    case 'del-weekly': state.weekly = state.weekly.filter((x) => x.id !== id); save(); renderView('work'); break;
    case 'work-step': state.work.hoursWeek = Math.max(0, (state.work.hoursWeek || 0) + Number(node.dataset.delta)); save(); renderView('work'); break;
    case 'app-status': {
      const a = state.work.apps.find((x) => x.id === id);
      if (a) { const order = ['تقديم', 'مقابلة', 'عرض', 'مرفوض']; a.status = order[(order.indexOf(a.status) + 1) % order.length]; }
      save(); renderView('work'); break;
    }
    case 'del-app': state.work.apps = state.work.apps.filter((x) => x.id !== id); save(); renderView('work'); break;
    case 'del-entry': state.money.entries = state.money.entries.filter((x) => x.id !== id); save(); renderView('money'); break;
    case 'del-log': state.log = state.log.filter((x) => x.id !== id); save(); renderView('log'); break;
    case 'toggle-step': {
      const t = state.learning.find((x) => x.id === id);
      const s = t && t.steps.find((x) => x.id === node.dataset.step);
      if (s) { s.done = !s.done; t.progress = pct(t.steps.filter((x) => x.done).length, t.steps.length); }
      save(); renderView('dev'); break;
    }
    case 'del-track': state.learning = state.learning.filter((x) => x.id !== id); save(); renderView('dev'); break;
  }
}

document.addEventListener('click', (e) => {
  const nav = e.target.closest('[data-view-link]');
  if (nav) { setView(nav.dataset.viewLink); return; }
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  e.preventDefault();
  onChange(btn.dataset.action, btn);
});

document.addEventListener('submit', (e) => {
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  const f = new FormData(form);
  const kind = form.dataset.form;
  const get = (k) => String(f.get(k) || '').trim();
  switch (kind) {
    case 'routine': {
      if (!get('text')) return;
      getDay().routine.push({ id: uid(), text: get('text'), time: get('time'), done: false });
      save(); renderView('dashboard'); break;
    }
    case 'reminder': {
      if (!get('text') || !get('time')) return;
      state.reminders.push({ id: uid(), time: get('time'), text: get('text'), repeat: 'daily', days: [], date: '', enabled: true, lastFired: '' });
      save(); renderView('dashboard'); LawhaPush.syncReminders(); break;
    }
    case 'goal': {
      if (!get('title')) return;
      state.goals.push({ id: uid(), title: get('title'), category: get('category') || 'عام', progress: 0, due: '', note: '', pinned: false });
      save(); renderView('goals'); break;
    }
    case 'focus': {
      if (!get('text')) return;
      state.monthFocus.push({ id: uid(), text: get('text'), done: false });
      save(); renderView('month'); break;
    }
    case 'subject': {
      if (!get('name')) return;
      state.subjects.push({ id: uid(), name: get('name'), lectures: [0, 0], sections: [0, 0], sheets: [0, 0], quizzes: [0, 0], due: '' });
      save(); renderView('work'); break;
    }
    case 'weekly': {
      if (!get('text') || !get('time')) return;
      state.weekly.push({ id: uid(), day: Number(get('day')), time: get('time'), text: get('text') });
      save(); renderView('work'); break;
    }
    case 'app': {
      if (!get('role')) return;
      state.work.apps.push({ id: uid(), role: get('role'), company: get('company'), status: 'تقديم', date: todayKey() });
      save(); renderView('work'); break;
    }
    case 'entry': {
      const amount = Number(f.get('amount') || 0);
      if (!get('label') || !amount) return;
      state.money.entries.push({ id: uid(), type: get('type') === 'in' ? 'in' : 'out', label: get('label'), amount, date: todayKey() });
      save(); renderView('money'); break;
    }
    case 'log': {
      if (!get('text')) return;
      state.log.push({ id: uid(), date: todayKey(), text: get('text') });
      save(); renderView('log'); break;
    }
    case 'track': {
      if (!get('title')) return;
      state.learning.push({ id: uid(), title: get('title'), note: get('note'), progress: 0, steps: [] });
      save(); renderView('dev'); break;
    }
    case 'step': {
      const t = state.learning.find((x) => x.id === form.dataset.id);
      if (t && get('text')) { t.steps.push({ id: uid(), text: get('text'), done: false }); t.progress = pct(t.steps.filter((s) => s.done).length, t.steps.length); }
      save(); renderView('dev'); break;
    }
  }
});

document.addEventListener('input', (e) => {
  const node = e.target.closest('[data-bind]');
  if (!node) return;
  const bind = node.dataset.bind;
  const val = node.value;
  if (bind === 'note') { getDay().note = val; save(); const hint = $('#noteSaved'); if (hint) hint.textContent = 'اتحفظ ' + new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }); }
  else if (bind === 'pinned') { state.ui.pinned = val; save(); }
  else if (bind === 'day-note') { getDay(node.dataset.date).note = val; save(); }
  else if (bind === 'quran.surah') { state.quran.surah = val; save(); }
  else if (bind === 'quran.surahNo') { state.quran.surahNo = Number(val) || ''; save(); }
  else if (bind === 'quran.ayah') { state.quran.ayah = Number(val) || ''; save(); }
  else if (bind === 'subject-due') { const s = state.subjects.find((x) => x.id === node.dataset.id); if (s) { s.due = val; save(); } }
});

document.addEventListener('change', (e) => {
  if (e.target.id === 'importFile' || e.target.id === 'importFile2') { if (e.target.files[0]) importData(e.target.files[0]); }
  if (e.target.id === 'citySelect') { state.profile.city = e.target.value; save(); renderView('dashboard'); renderView('month'); }
  const bn = e.target.closest('[data-bind]');
  if (bn && (bn.dataset.bind === 'sleep-at' || bn.dataset.bind === 'wake-at')) {
    const dd = getDay();
    if (bn.dataset.bind === 'sleep-at') dd.sleepAt = bn.value; else dd.wakeAt = bn.value;
    const sp = sleepSpan(dd.sleepAt, dd.wakeAt);
    if (sp) dd.sleep = sp;
    save(); renderView('health');
  }
});

window.addEventListener('hashchange', () => {
  const v = location.hash.replace('#', '');
  if (VIEWS.includes(v) && v !== currentView) setView(v);
});

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#111310' : '#F6F1E6');
}

function openDrawer(open) {
  $('#drawer').hidden = !open;
  $('#scrim').hidden = !open;
  document.body.style.overflow = open ? 'hidden' : '';
  if (open) updateNotifyState();
}

/* ---------------- demo paint (for screenshots only) ---------------- */
function applyDemo() {
  const d = getDay();
  d.prayers = { fajr: true, dhuhr: true, asr: true, maghrib: false, isha: false };
  d.water = 1.4; d.sleep = 6.5; d.study = 2.2; d.wird = false;
  d.routine = routineForDate(todayKey());
  d.routineSeeded = true; d.routineV = 2;
  const tasks = d.routine.filter((r) => !r.prayerKey);
  if (tasks[0]) tasks[0].done = true;
  if (tasks[1]) tasks[1].done = true;
  d.note = 'الروبوتكس محتاج مراجعة تانية قبل الكويز. المذاكرة ماشية كويس.';
  state.work.hoursWeek = 7;
  state.work.apps = [{ id: uid(), role: 'AI Trainer (Remote)', company: 'Outlier', status: 'مقابلة', date: '2026-12-03' }];
  state.money.entries = [
    { id: uid(), type: 'in', label: 'دخل الأسبوع (Outlier)', amount: 600, date: todayKey() },
    { id: uid(), type: 'out', label: 'مواصلات أسيوط', amount: 240, date: todayKey() },
    { id: uid(), type: 'out', label: 'أكل ومشروبات', amount: 35, date: todayKey() }
  ];
  state.log = [
    { id: uid(), date: todayKey(), text: 'قعدت مع نفسي شوية النهاردة ورتبت أولويات الأسبوع. الكويز يوم الثلاثاء والمؤتمر الأربع. خدت قرار إني أخلص شيت 4 قبل أي حاجة.' },
    { id: uid(), date: dateKey(addDays(new Date(), -1)), text: 'خلصت جزء من SiteMind واشتغلت على الـ API. حسيت إن المشروع بدأ يبان.' }
  ];
  state.subjects[0].quizzes = [0, 1]; state.subjects[0].sheets = [3, 5];
  state.subjects[2].lectures = [6, 8]; state.subjects[2].sections = [4, 6];
  state.subjects[3].lectures = [5, 7]; state.subjects[3].sheets = [2, 4];
  state.subjects[4].lectures = [4, 6];
  state.subjects[1].sections = [2, 4];
  for (let i = 1; i <= 6; i++) {
    const k = dateKey(addDays(new Date(), -i));
    state.days[k] = {
      prayers: { fajr: i % 3 !== 0, dhuhr: true, asr: i % 2 === 0, maghrib: true, isha: i % 4 !== 0 },
      wird: i % 2 === 0, water: [2.1, 1.7, 2.5, 1.2, 2.3, 1.9][i - 1],
      sleep: [7, 6, 7.5, 5.5, 8, 6.5][i - 1], study: [2, 3, 1.5, 2.5, 1, 3.5][i - 1],
      sleepAt: ['01:00', '01:30', '00:45', '02:00', '01:15', '01:00'][i - 1], wakeAt: ['08:00', '08:30', '07:45', '09:00', '08:15', '08:00'][i - 1],
      routine: [], note: ''
    };
  }
  state.ui.today = todayKey();
}

/* ---------------- init ---------------- */
(function init() {
  applyTheme(state.theme || 'light');
  if (DEMO) applyDemo();
  const hash = location.hash.replace('#', '');
  const startView = VIEWS.includes(hash) ? hash : 'dashboard';
  $$('.view').forEach((v) => v.classList.toggle('is-active', v.id === `view-${startView}`));
  $$('.tab').forEach((t) => t.classList.toggle('is-active', t.dataset.viewLink === startView));
  currentView = startView;
  renderAll();
  tick();
  setInterval(tick, 20000);
  setInterval(checkReminders, 30000);
  setTimeout(checkReminders, 2500);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  updateNotifyState();
  const city = $('#citySelect');
  if (city) city.value = state.profile.city;
  state.ui.today = todayKey();
})();
