// ==UserScript==
// @name         厦大选课课表助手
// @namespace    workbuddy.xmu.timetable
// @version      1.5.0
// @description  在厦门大学选课页面一键读取当前批次课程并自动载入已选上/预选课程，直接在当前标签页盖上课表；点教学班「＋ 加入」进课表（冲突先弹窗、冲突格拉长标红）
// @author       WorkBuddy
// @match        https://xk.xmu.edu.cn/*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

/* ============================================================
 * 厦大选课课表助手 · 核心代码（浏览器内运行）
 * 作用：在 xk.xmu.edu.cn 的选课页面上，读取当前批次的全部课程，
 *       按“星期 × 节次”生成一张可交互的课表。
 * 运行环境：选课页面上下文（Tampermonkey @grant none / 书签脚本）
 * ============================================================ */
(function () {
  'use strict';
  var TOOL_VERSION = '1.5.0';
  // 同版本重复执行（比如连续点两次书签）直接复用已注入的工具；版本更新后则覆盖旧代码
  if (window.__XK_TIMETABLE_TOOL__ && window.__XK_TIMETABLE_TOOL__.version === TOOL_VERSION) return;
  window.__XK_TIMETABLE_READY__ = true;
  var DAYS = ['星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'];
  var DAY_SHORT = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

  var PALETTE = [
    { c: '#92400e', bg: '#fef3c7', bd: '#f59e0b' },
    { c: '#7c2d12', bg: '#ffedd5', bd: '#fb923c' },
    { c: '#7f1d1d', bg: '#fee2e2', bd: '#f87171' },
    { c: '#9d174d', bg: '#fce7f3', bd: '#f472b6' },
    { c: '#4c1d95', bg: '#ede9fe', bd: '#a78bfa' },
    { c: '#312e81', bg: '#e0e7ff', bd: '#818cf8' },
    { c: '#1e3a8a', bg: '#dbeafe', bd: '#60a5fa' },
    { c: '#164e63', bg: '#cffafe', bd: '#22d3ee' },
    { c: '#064e3b', bg: '#d1fae5', bd: '#34d399' },
    { c: '#14532d', bg: '#dcfce7', bd: '#4ade80' },
    { c: '#365314', bg: '#ecfccb', bd: '#a3e635' },
    { c: '#713f12', bg: '#fef9c3', bd: '#facc15' },
    { c: '#881337', bg: '#ffe4e6', bd: '#fb7185' },
    { c: '#0f766e', bg: '#ccfbf1', bd: '#2dd4bf' },
    { c: '#581c87', bg: '#f3e8ff', bd: '#c084fc' },
    { c: '#831843', bg: '#fdf2f8', bd: '#f9a8d4' },
    { c: '#334155', bg: '#e2e8f0', bd: '#94a3b8' },
    { c: '#3f6212', bg: '#f7fee7', bd: '#bef264' }
  ];

  /* ================= 小工具 ================= */

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  }

  function pickVal(obj, keys) {
    if (!obj || typeof obj !== 'object') return undefined;
    for (var i = 0; i < keys.length; i++) {
      var v = obj[keys[i]];
      if (v !== undefined && v !== null && v !== '' && v !== 'null') return v;
    }
    return undefined;
  }

  function numOrNull(v) {
    if (v === undefined || v === null || v === '') return null;
    var n = Number(v);
    return isNaN(n) ? null : n;
  }

  function shortName(name) {
    var map = {
      '习近平新时代中国特色社会主义思想概论': '习概',
      '毛泽东思想和中国特色社会主义理论体系概论': '毛概',
      '思想政治理论课社会实践': '思政实践',
      '中国近现代史纲要': '纲要',
      '思想道德与法治': '思修',
      '形势与政策': '形势与政策'
    };
    if (map[name]) return map[name];
    return name.length > 10 ? name.slice(0, 9) + '…' : name;
  }

  function shortTeacher(t) {
    if (!t) return '未安排';
    var parts = String(t).split(/[、,，;；]/).map(function (s) { return s.trim(); }).filter(Boolean);
    if (parts.length > 1) return parts[0] + ' 等' + parts.length + '人';
    return parts[0] || '未安排';
  }

  /* ================= 周次处理 ================= */

  function weeksFromBit(bit) {
    if (!bit || !/^[01]+$/.test(bit)) return { text: '', tag: '' };
    var weeks = [];
    for (var i = 0; i < bit.length; i++) if (bit[i] === '1') weeks.push(i + 1);
    if (!weeks.length) return { text: '', tag: '' };
    var parts = [];
    var st = weeks[0], prev = weeks[0];
    for (var j = 1; j < weeks.length; j++) {
      if (weeks[j] === prev + 1) { prev = weeks[j]; }
      else { parts.push([st, prev]); st = weeks[j]; prev = weeks[j]; }
    }
    parts.push([st, prev]);
    var text = parts.map(function (p) { return p[0] === p[1] ? String(p[0]) : p[0] + '-' + p[1]; }).join(',') + '周';
    var allOdd = true, allEven = true;
    weeks.forEach(function (w) { if (w % 2 === 0) allOdd = false; if (w % 2 === 1) allEven = false; });
    var last = weeks[weeks.length - 1];
    var contiguous = weeks.length === last && weeks.every(function (w, k) { return w === k + 1; });
    var step2 = (allOdd || allEven) && weeks.length > 1 && weeks.every(function (w, k) { return w === weeks[0] + 2 * k; });
    var tag;
    if (contiguous) tag = '每周';
    else if (allOdd) { tag = '单'; if (step2) text = weeks[0] + '-' + last + '周(单)'; else text += '(单)'; }
    else if (allEven) { tag = '双'; if (step2) text = weeks[0] + '-' + last + '周(双)'; else text += '(双)'; }
    else tag = '多周';
    return { text: text, tag: tag };
  }

  function weekTextFromZCMC(v) {
    if (typeof v === 'string' && /周/.test(v) && v.length <= 40) return v.trim();
    return '';
  }

  function tagFromText(t) {
    if (!t) return '';
    if (/[（(]单[)）]|单周/.test(t)) return '单';
    if (/[（(]双[)）]|双周/.test(t)) return '双';
    if (/^\s*\d/.test(t) || /每周/.test(t)) return '每周';
    return '';
  }

  function weeksOverlap(a, b) {
    if (!a || !b) return true;
    var n = Math.min(a.length, b.length);
    for (var i = 0; i < n; i++) if (a[i] === '1' && b[i] === '1') return true;
    return false;
  }

  /* ================= 数据解析 ================= */

  function parseDay(v) {
    if (v === undefined || v === null) return NaN;
    var s = String(v).trim();
    if (/^[1-7]$/.test(s)) return parseInt(s, 10);
    var names = ['一', '二', '三', '四', '五', '六', '日', '天'];
    for (var i = 0; i < names.length; i++) {
      if (s.indexOf('周' + names[i]) >= 0 || s.indexOf('星期' + names[i]) >= 0) return i === 7 ? 7 : i + 1;
    }
    var m = s.match(/[1-7]/);
    return m ? parseInt(m[0], 10) : NaN;
  }

  function normalizeBit(v) {
    if (v === undefined || v === null) return '';
    if (Array.isArray(v)) {
      if (!v.length) return '';
      // 可能是周次数组 [1,2,3] 或位图数组 [1,0,1]
      var onlyBits = v.every(function (x) { return x === 0 || x === 1 || x === '0' || x === '1'; });
      if (onlyBits) return v.join('');
      var max = 0;
      v.forEach(function (x) { var n = parseInt(x, 10); if (n > max) max = n; });
      if (!max) return '';
      var arr = [];
      for (var i = 1; i <= max; i++) arr.push(v.indexOf(i) >= 0 || v.indexOf(String(i)) >= 0 ? '1' : '0');
      return arr.join('');
    }
    var s = String(v).trim();
    if (/^[01]+$/.test(s)) return s;
    if (/^\d+(\s*[-,，]\s*\d+)*$/.test(s)) {
      var weeks = [];
      s.split(/[,，]/).forEach(function (part) {
        var mm = part.trim().split('-');
        if (mm.length === 2) {
          for (var w = parseInt(mm[0], 10); w <= parseInt(mm[1], 10); w++) weeks.push(w);
        } else {
          var one = parseInt(mm[0], 10);
          if (!isNaN(one)) weeks.push(one);
        }
      });
      var mx = Math.max.apply(null, weeks.concat([0]));
      if (!mx) return '';
      var out = [];
      for (var k = 1; k <= mx; k++) out.push(weeks.indexOf(k) >= 0 ? '1' : '0');
      return out.join('');
    }
    return '';
  }

  function hasSchedule(o) {
    if (!o || typeof o !== 'object') return false;
    return !!(o.SKXQ || o.KSJC || o.SKSJ || o.skxq || o.ksjc);
  }

  function teacherOf(tc) {
    var t = pickVal(tc, ['SKJS', 'SKJSM', 'SKJSMC', 'DQJS', 'teacher', 'teachers']);
    if (Array.isArray(t)) t = t.join('、');
    if (t) return String(t).trim();
    var lb = pickVal(tc, ['SKJSLB']);
    if (lb) {
      return String(lb).split(/[,，]/).map(function (x) { return String(x).split('|')[0].trim(); }).filter(Boolean).join('、');
    }
    return '';
  }

  function findPlace(obj) {
    if (!obj || typeof obj !== 'object') return '';
    var direct = pickVal(obj, ['SKDD', 'SKDDMC', 'JXDD', 'JXDDMC', 'SKJXDD', 'SKJXDDMC', 'JASMC', 'PKSJDD', 'SKDZ', 'XQDDMC', 'DDMC', 'SKDDNAME']);
    if (direct) return String(direct).trim();
    var keys = Object.keys(obj);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (/^(SKDD|JXDD|JASMC|SKJXDD|PKSJDD|ROOM|PLACE|ADDR|LOCATION|SKDDMC|JXDDMC|DDMC)/i.test(k) || /PLACE|ROOM|ADDR|JASM/i.test(k)) {
        var v = obj[k];
        if (typeof v === 'string' && v.trim() && !/^\d+$/.test(v.trim()) && !/周/.test(v)) return v.trim();
      }
    }
    // 个别接口版本把教室放在 SKZCMC（此时值里不含“周”）
    var z = obj.SKZCMC;
    if (typeof z === 'string' && z.trim() && !/周/.test(z) && !/^[\d\-,，()（）单双]+$/.test(z.trim())) return z.trim();
    // 兜底：扫描所有字符串字段，找像地点的值
    var black = { KCM: 1, KCH: 1, KCNAME: 1, SKJS: 1, SKJSM: 1, SKJSLB: 1, KXH: 1, JXBID: 1, XF: 1, KCLB: 1, KCXZ: 1, KKDW: 1 };
    for (var j = 0; j < keys.length; j++) {
      if (black[keys[j]]) continue;
      var v2 = obj[keys[j]];
      if (typeof v2 === 'string' && v2.trim().length <= 40 && !/周/.test(v2) && /(楼|教室|教学楼|实验楼|馆|校区|操场|体育场|中心|基地|机房|实验室)/.test(v2)) return v2.trim();
    }
    return '';
  }

  function extractRows(payload) {
    if (payload == null) throw new Error('接口无响应');
    if (typeof payload === 'string') {
      try { payload = JSON.parse(payload); } catch (e) { throw new Error('接口返回了非 JSON 内容'); }
    }
    var code = payload.code;
    if (code !== undefined && code !== null && String(code) !== '200' && Number(code) !== 200) {
      // 有些网关用 status/success
      if (payload.success !== true && payload.status !== 200) {
        throw new Error(payload.msg || payload.message || ('接口返回 code=' + code));
      }
    }
    var d = payload.data !== undefined ? payload.data : payload;
    var rows = [];
    if (Array.isArray(d)) rows = d;
    else if (d && typeof d === 'object') {
      rows = d.rows || d.list || d.records || d.clazzList || d.courseList || d.items || [];
    }
    if (!Array.isArray(rows)) rows = [];
    var total = null;
    if (d && typeof d === 'object') {
      var t = d.total !== undefined ? d.total : (d.totalNumber !== undefined ? d.totalNumber : (d.totalCount !== undefined ? d.totalCount : d.totalSize));
      if (t !== undefined && t !== null && t !== '' && !isNaN(Number(t))) total = Number(t);
    }
    return { rows: rows, total: total };
  }

  function dictName(vue, dictKeys, raw) {
    if (raw === undefined || raw === null || raw === '') return '';
    var v = String(raw);
    var dict = vue && vue.sysParam && vue.sysParam.dictionary;
    if (dict) {
      for (var i = 0; i < dictKeys.length; i++) {
        var arr = dict[dictKeys[i]];
        if (Array.isArray(arr)) {
          for (var j = 0; j < arr.length; j++) {
            if (arr[j] && String(arr[j].code) === v && arr[j].name) return String(arr[j].name);
          }
        }
      }
    }
    return v;
  }

  /* ================= 已选上 / 预选课程：teachingPlace 文本解析 ================= */

  // "1-15周(单)" / "1周,5周,9周,14-15周" / "2-4周,6-8周,10-13周" / "9-15周(单)" → 周次位图（如 '101010…'）
  function bitFromWeeksText(txt) {
    if (!txt) return '';
    var have = {};
    var max = 0;
    var re = /(\d+)\s*(?:-\s*(\d+))?\s*周(?:\s*[（(]\s*([单双])\s*[)）])?/g;
    var m;
    while ((m = re.exec(String(txt)))) {
      var a = parseInt(m[1], 10);
      var b = m[2] ? parseInt(m[2], 10) : a;
      var parity = m[3] || '';
      if (!(a >= 1) || !(b >= a)) continue;
      if (b > 30) b = 30;
      for (var w = a; w <= b; w++) {
        if (parity === '单' && w % 2 === 0) continue;
        if (parity === '双' && w % 2 === 1) continue;
        have[w] = 1;
        if (w > max) max = w;
      }
    }
    if (!max) return '';
    var out = [];
    for (var i = 1; i <= max; i++) out.push(have[i] ? '1' : '0');
    return out.join('');
  }

  // 解析已选中课程接口返回的 teachingPlace 文本，例如：
  // "1-15周 星期二 第1节-第2节 西部片区2号楼108,2-14周(双) 星期四 第5节-第6节 西部片区4号楼208,1周,5周,9周,14-15周 星期五 第7节-第8节"
  function parseTeachingPlace(text) {
    var out = [];
    if (!text) return out;
    var dayMap = { '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '日': 7, '天': 7 };
    var re = /((?:\d+\s*(?:-\s*\d+)?\s*周(?:\s*[（(]\s*[单双]\s*[)）])?\s*[,，]?\s*)+)\s*(?:星期|周)\s*([一二三四五六日天])\s*第?\s*(\d+)\s*节?\s*[-—–~至]\s*第?\s*(\d+)\s*节?\s*([^,，]*)/g;
    var m;
    while ((m = re.exec(String(text)))) {
      var day = dayMap[m[2]];
      var ks = parseInt(m[3], 10);
      var js = parseInt(m[4], 10);
      if (!(day >= 1 && day <= 7) || !(ks >= 1)) continue;
      if (!(js >= ks)) js = ks;
      out.push({
        day: day, s: ks, e: js,
        bit: bitFromWeeksText(m[1]),
        place: String(m[5] || '').replace(/^[\s,，]+|[\s,，]+$/g, '')
      });
    }
    return out;
  }

  // 把原始时段（含周次位图）合并成最终显示的 sessions：同星期同节次的多条记录合并（单周+双周→每周）
  function sessionsFromRaw(rawSessions, defaultWeeksText) {
    // 接口偶尔返回“占位”时段：周次位图全为 0 或没有周次（这些时段实际上不上课）
    // 只要该教学班有有效周次的时段，就把这类无效时段过滤掉，避免多出不存在的课
    var anyValidWeek = rawSessions.some(function (x) { return x.bit.indexOf('1') >= 0; });
    if (anyValidWeek) rawSessions = rawSessions.filter(function (x) { return x.bit.indexOf('1') >= 0; });

    // 同一星期、同一节次的多条记录合并成一条（相同记录去重；单周 + 双周 → 每周）
    var mergedSessions = [];
    rawSessions.forEach(function (x) {
      var hit = null;
      for (var mi = 0; mi < mergedSessions.length; mi++) {
        if (mergedSessions[mi].day === x.day && mergedSessions[mi].s === x.s && mergedSessions[mi].e === x.e) { hit = mergedSessions[mi]; break; }
      }
      if (!hit) {
        mergedSessions.push({ day: x.day, s: x.s, e: x.e, bits: x.bit ? [x.bit] : [], ztexts: x.ztext ? [x.ztext] : [], places: x.place ? [x.place] : [] });
      } else {
        if (x.bit && hit.bits.indexOf(x.bit) < 0) hit.bits.push(x.bit);
        if (x.ztext && hit.ztexts.indexOf(x.ztext) < 0) hit.ztexts.push(x.ztext);
        if (x.place && hit.places.indexOf(x.place) < 0) hit.places.push(x.place);
      }
    });

    var sessions = [];
    mergedSessions.forEach(function (g) {
      var bit = '';
      if (g.bits.length) {
        var maxLen = 0;
        g.bits.forEach(function (b) { if (b.length > maxLen) maxLen = b.length; });
        var arr = [];
        for (var bi = 0; bi < maxLen; bi++) {
          var on = false;
          g.bits.forEach(function (b) {
            var idx2 = b.length - maxLen + bi; // 右对齐
            if (idx2 >= 0 && b.charAt(idx2) === '1') on = true;
          });
          arr.push(on ? '1' : '0');
        }
        bit = arr.join('');
      }
      var computed = weeksFromBit(bit);
      var zt = g.ztexts.length === 1 ? g.ztexts[0] : (g.ztexts.length > 1 ? g.ztexts.join(' / ') : '');
      var wtxt = computed.text || zt || defaultWeeksText || '周次以系统为准';
      var wtag = computed.tag || tagFromText(zt) || tagFromText(wtxt) || '每周';
      sessions.push({
        day: g.day, s: g.s, e: g.e,
        weeksText: wtxt, wk: wtag, bit: bit,
        place: g.places.join(' / ')
      });
    });
    return sessions;
  }

  function sessionsFromPlaceText(text) {
    var raw = [];
    parseTeachingPlace(text).forEach(function (p) {
      raw.push({ day: p.day, s: p.s, e: p.e, bit: p.bit, ztext: '', place: p.place });
    });
    return raw.length ? sessionsFromRaw(raw, '') : [];
  }

  // 已选上/预选的接口数据里，时段可能放在 teachingPlace（带地点）、YPSJDD、teachingPlaceHide（不带地点）文本里
  function sessionsFromMineObj(tc, row) {
    var tries = [];
    [tc, row].forEach(function (o) {
      if (!o || typeof o !== 'object') return;
      ['teachingPlace', 'YPSJDD', 'teachingPlaceHide'].forEach(function (k) {
        var v = o[k];
        if (typeof v === 'string' && v.trim() && tries.indexOf(v) < 0) tries.push(v);
      });
    });
    for (var i = 0; i < tries.length; i++) {
      var sess = sessionsFromPlaceText(tries[i]);
      if (sess.length) return sess;
    }
    return [];
  }

  // 兜底：如果接口带了结构化的 SKSJ 时段（没给 teachingPlace 文本），复用工整的课程解析
  function sessionsFromSchedule(tc, row, vue) {
    try {
      var fake = {};
      Object.keys(row || {}).forEach(function (k) { fake[k] = row[k]; });
      fake.tcList = [tc || row];
      var cs = normalizeCourses([fake], { type: 'MINE', name: 'MINE' }, vue);
      if (cs.length && cs[0].classes.length) return cs[0].classes[0].sessions;
    } catch (e) {}
    return [];
  }

  // 把「已选上 / 预选 / 预选校选」接口返回的一行，统一成若干条教学班记录
  function flattenMineRow(row, source, vue) {
    var out = [];
    if (!row || typeof row !== 'object') return out;
    var courseName = pickVal(row, ['KCM', 'KCNAME', 'KCMC', 'courseName']) || '';
    var courseCode = pickVal(row, ['KCH', 'KCDM', 'courseCode']) || '';
    var credit = pickVal(row, ['XF', 'credit']);
    var catRaw = pickVal(row, ['KCLBMC', 'KCLYMC']);
    var catCode = pickVal(row, ['KCLB', 'KCLY']);
    var cat = catRaw !== undefined ? String(catRaw) : (catCode !== undefined ? dictName(vue, ['KCLB', 'KCLY'], catCode) : '');
    var natureRaw = pickVal(row, ['KCXZMC']);
    var natureCode = pickVal(row, ['KCXZ']);
    var nature = natureRaw !== undefined ? String(natureRaw) : (natureCode !== undefined ? dictName(vue, ['KCXZ'], natureCode) : '');
    var dept = pickVal(row, ['KKDWMC', 'KKDW', 'KCDW']);

    function pushRec(o, tc, isCourseRow) {
      var name = String(pickVal(o, ['KCM']) || courseName || '未命名课程').trim();
      var code = String(pickVal(o, ['KCH']) || courseCode || '');
      var no = String(pickVal(o, ['KXH', 'JXBH']) || '') || '—';
      var jxbId = o.JXBID || o.jxbId || '';
      var sessions = sessionsFromMineObj(tc, isCourseRow ? row : o);
      if (!sessions.length) sessions = sessionsFromSchedule(tc, isCourseRow ? row : o, vue);
      out.push({
        source: source, name: name, code: code, credit: credit,
        cat: cat, nature: nature, dept: dept !== undefined ? String(dept) : '',
        no: no, teacher: teacherOf(tc), jxbId: jxbId,
        cap: numOrNull(pickVal(tc, ['KRL', 'KCRL', 'classCapacity'])),
        v1: numOrNull(pickVal(tc, ['DYZYRS', 'numberOfFirstVolunteer'])) || 0,
        sessions: sessions
      });
    }

    var tcs = row.tcList || row.jxbList || row.JXBList;
    if (Array.isArray(tcs) && tcs.length) {
      tcs.forEach(function (tc) {
        if (!tc || typeof tc !== 'object') return;
        if (source === 'volunteered' || source === 'xgxk') {
          var sf = tc.SFYX !== undefined && tc.SFYX !== null && tc.SFYX !== '' ? String(tc.SFYX) : '1';
          if (sf === '0') return; // 没有投志愿的教学班不算
        }
        pushRec(tc, tc, true);
      });
      return out;
    }
    if (row.JXBID || row.teachingPlace || row.YPSJDD || row.teachingPlaceHide || hasSchedule(row)) {
      pushRec(row, row, false);
    }
    return out;
  }

  function buildMineCourses(records, tabName, source) {
    var map = {};
    var list = [];
    (records || []).forEach(function (r) {
      if (!r || !r.sessions || !r.sessions.length) return;
      var key = r.code || r.name;
      var c = map[key];
      if (!c) {
        c = {
          id: 'MINE:' + source + ':' + key + ':0',
          name: r.name, short: shortName(r.name), code: r.code,
          credit: r.credit === 0 || r.credit ? String(r.credit) : '',
          cat: r.cat || '', nature: r.nature || '', dept: r.dept || '',
          tabType: 'MINE', tabName: tabName, mine: tabName, classes: []
        };
        map[key] = c;
        list.push(c);
      }
      c.classes.push({
        no: r.no || '—', teacher: r.teacher || '未安排教师', teacherShort: shortTeacher(r.teacher),
        cap: r.cap, v1: r.v1 || 0, jxbId: r.jxbId || '',
        mine: true, mineSource: source, sessions: r.sessions
      });
    });
    return list;
  }

  function normalizeCourses(rows, tab, vue) {
    var out = [];
    (rows || []).forEach(function (row, idx) {
      if (!row || typeof row !== 'object') return;
      var rawClasses = row.tcList || row.jxbList || row.JXBList || row.classes || row.jxbs || row.tcListVos;
      if (!Array.isArray(rawClasses)) rawClasses = [];
      if (!rawClasses.length && hasSchedule(row)) rawClasses = [row];
      if (!rawClasses.length) return;

      var name = String(pickVal(row, ['KCM', 'KCNAME', 'KCMC', 'courseName']) || pickVal(rawClasses[0], ['KCM', 'KCMC']) || '未命名课程').trim();
      var code = String(pickVal(row, ['KCH', 'KCDM', 'courseCode']) || pickVal(rawClasses[0], ['KCH', 'KCDM']) || '');
      var credit = pickVal(row, ['XF', 'credit']) !== undefined ? pickVal(row, ['XF', 'credit']) : pickVal(rawClasses[0], ['XF', 'credit']);
      var catName = pickVal(row, ['KCLBMC', 'KCLYMC', 'KCLB_NAME']);
      var catCode = pickVal(row, ['KCLB', 'KCLY', 'KCXZMC']);
      var natureName = pickVal(row, ['KCXZMC', 'KCLYMC']);
      var natureCode = pickVal(row, ['KCXZ', 'KCXZDM']);
      var deptRaw = pickVal(row, ['KKDWMC', 'KKDW', 'KCDW', 'YXMC', 'KKYXMC']);
      var category = catName !== undefined ? String(catName) : dictName(vue, ['KCLB', 'KCLY', 'KCXZ'], catCode);
      var nature = natureName !== undefined ? String(natureName) : dictName(vue, ['KCXZ', 'KCLB', 'KCLY'], natureCode);
      var dept = deptRaw !== undefined ? String(deptRaw) : '';
      if (category === String(nature) && catName === undefined && natureName === undefined) nature = '';

      var course = {
        id: tab.type + ':' + (code || name) + ':' + idx,
        name: name,
        short: shortName(name),
        code: code,
        credit: credit === 0 || credit ? String(credit) : '',
        cat: category,
        nature: nature,
        dept: dept,
        tabType: tab.type,
        tabName: tab.name,
        classes: []
      };

      rawClasses.forEach(function (tc) {
        if (!tc || typeof tc !== 'object') return;
        var sessRaw = tc.SKSJ || tc.sksj || tc.sessions || tc.skSjList;
        if (typeof sessRaw === 'string') {
          try { sessRaw = JSON.parse(sessRaw); } catch (e) { sessRaw = null; }
        }
        if (!Array.isArray(sessRaw)) sessRaw = hasSchedule(tc) ? [tc] : [];
        if (!sessRaw.length) return;

        var bitDefault = normalizeBit(tc.SKZC !== undefined ? tc.SKZC : tc.skzc);
        var weeksTextDefault = weekTextFromZCMC(tc.SKZCMC);
        var teacher = teacherOf(tc);
        var cls = {
          no: String(pickVal(tc, ['KXH', 'JXBH', 'classNo', 'jxbh', 'JXBMC']) || (tc.JXBID ? String(tc.JXBID).slice(-2) : '') || '—'),
          teacher: teacher || '未安排教师',
          teacherShort: shortTeacher(teacher),
          cap: numOrNull(pickVal(tc, ['KRL', 'KR', 'KCRL', 'SKRL', 'cap', 'capacity', 'KCRLS'])),
          v1: numOrNull(pickVal(tc, ['YXDDZYRS', 'YXDDZY', 'ZDZYRS', 'DYZZYRS', 'yxdyzyrs'])) || 0,
          jxbId: tc.JXBID || tc.jxbId || '',
          sessions: []
        };

        var rawSessions = [];
        sessRaw.forEach(function (s) {
          if (!s || typeof s !== 'object') return;
          var day = parseDay(pickVal(s, ['SKXQ', 'XQ', 'weekday', 'xqj']));
          var ps = parseInt(pickVal(s, ['KSJC', 'startPeriod']), 10);
          var pe = parseInt(pickVal(s, ['JSJC', 'endPeriod']), 10);
          if (!(ps >= 1)) return;
          if (!(pe >= ps)) pe = ps;
          if (!(day >= 1 && day <= 7)) return;

          var ownBit = normalizeBit(s.SKZC !== undefined ? s.SKZC : (s.skzc !== undefined ? s.skzc : ''));
          var bit = ownBit || bitDefault || '';
          rawSessions.push({
            day: day, s: ps, e: pe, bit: bit,
            ztext: weekTextFromZCMC(s.SKZCMC),
            place: String(findPlace(s) || findPlace(tc) || '').trim()
          });
        });

        // 接口偶尔返回“占位”时段（周次位图全 0 / 没有周次）要过滤；同星期同节次的多条记录要合并
        // 具体合并规则统一放在 sessionsFromRaw 里，已选上/预选课程的文本解析也复用同一套逻辑
        cls.sessions = sessionsFromRaw(rawSessions, weeksTextDefault);

        if (cls.sessions.length) course.classes.push(cls);
      });

      if (course.classes.length) out.push(course);
    });
    return out;
  }

  /* ================= 批次 / 页面信息 ================= */

  function parseAnyDate(str) {
    var m = String(str).match(/(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (!m) return null;
    var d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    var t = d.getTime();
    return isNaN(t) ? null : t;
  }

  function fmtDate(ms, withWeek) {
    if (ms == null) return '';
    var d = new Date(ms);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    var s = d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
    if (withWeek) s += ' <small>' + DAY_SHORT[(d.getDay() + 6) % 7] + '</small>';
    return s;
  }

  function fmtDatePlain(ms) {
    if (ms == null) return '';
    var d = new Date(ms);
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  }

  function getBatch(vue) {
    var b = (vue && vue.lcParam && vue.lcParam.currentBatch) || {};
    if (!b || !Object.keys(b).length) {
      try { b = JSON.parse(sessionStorage.getItem('currentBatch') || '{}'); } catch (e) { b = {}; }
    }
    var vals = [];
    (function walk(o, depth) {
      if (!o || typeof o !== 'object' || depth > 2) return;
      Object.keys(o).forEach(function (k) {
        var v = o[k];
        if (v && typeof v === 'object') {
          if (!Array.isArray(v)) walk(v, depth + 1);
        } else if (v !== null && v !== undefined && String(v).trim() !== '') {
          vals.push({ k: k, v: String(v).trim() });
        }
      });
    })(b, 0);

    var name = '';
    var priority = ['name', 'title', 'bcmc', 'BCMC', 'xmc', 'XMC', 'lcmc', 'LCMC', 'batchName', 'BATCHNAME', 'XKMC'];
    for (var i = 0; i < priority.length; i++) {
      var hit = vals.filter(function (x) { return x.k === priority[i]; })[0];
      if (hit) { name = hit.v; break; }
    }
    if (!name) {
      var hit2 = vals.filter(function (x) { return /学年|学期|选课/.test(x.v) && !/^\d{4}[-\/]/.test(x.v) && x.v.length <= 60; })[0];
      if (hit2) name = hit2.v;
    }

    var dates = [];
    vals.forEach(function (x) {
      if (x.v.length <= 25 && /\d{4}[-\/.]\d{1,2}[-\/.]\d{1,2}/.test(x.v)) {
        var ms = parseAnyDate(x.v);
        if (ms != null && dates.indexOf(ms) < 0) dates.push(ms);
      }
    });
    dates.sort(function (a, c) { return a - c; });
    var startMs = dates.length ? dates[0] : null;
    var endMs = dates.length > 1 ? dates[dates.length - 1] : null;

    var tokens = [];
    var known = ['预选', '正选', '补选', '退补选', '可选可退', '可选不退', '志愿', '抢选', '直选'];
    vals.forEach(function (x) {
      known.forEach(function (tok) {
        if (x.v.indexOf(tok) >= 0 && x.v.length <= 20 && tokens.indexOf(tok) < 0) tokens.push(tok);
      });
    });

    var batchId = '';
    try { batchId = new URLSearchParams(location.search).get('batchId') || ''; } catch (e) { batchId = ''; }
    if (!batchId) batchId = pickVal(b, ['code', 'batchId', 'id']) || '';

    return {
      name: name || '选课批次',
      startMs: startMs,
      endMs: endMs,
      startText: fmtDate(startMs, true),
      endText: fmtDate(endMs, true),
      tokens: tokens,
      batchId: String(batchId || '')
    };
  }

  function getMeta(vue) {
    var si = (vue && vue.studentInfo) || {};
    var campus = '';
    if (vue && vue.currentCampus) campus = String(vue.currentCampus.name || vue.currentCampus.mc || vue.currentCampus.code || '');
    var college = pickVal(si, ['XYMC', 'YXMC', 'DWMC', 'YXM']);
    var major = pickVal(si, ['ZYMC', 'ZYM']);
    var grade = pickVal(si, ['NJ', 'RXNJ', 'NJDM']);
    var student = pickVal(si, ['XM', 'name']);
    return {
      campus: campus,
      college: college ? String(college) : '',
      major: major ? String(major) : '',
      grade: grade ? String(grade) : '',
      student: student ? String(student) : '',
      url: location.href
    };
  }

  /* ================= 读取接口 ================= */

  function getBatchCode() {
    try {
      var u = new URLSearchParams(location.search).get('batchId');
      if (u) return u;
    } catch (e) {}
    try {
      var b = JSON.parse(sessionStorage.getItem('currentBatch') || '{}');
      if (b && b.code) return String(b.code);
    } catch (e) {}
    var vue = window.grablessonsVue;
    if (vue && vue.lcParam && vue.lcParam.currentBatch && vue.lcParam.currentBatch.code) return String(vue.lcParam.currentBatch.code);
    return '';
  }

  async function postApi(path, body) {
    var ax = window.axios;
    if (ax && typeof ax.post === 'function') {
      var res = await ax.post(path, body);
      return res && res.data !== undefined ? res.data : res;
    }
    // 极端情况：页面没有全局 axios，则退化为原生 fetch
    var base = (ax && ax.defaults && ax.defaults.baseURL) || '/xsxkxmu';
    var url = new URL(base.replace(/\/$/, '') + path, location.origin).href;
    var headers = { 'Content-Type': 'application/json' };
    var code = getBatchCode();
    if (code) headers['batchId'] = code;
    try {
      var token = sessionStorage.getItem('token');
      if (token) headers['token'] = token;
    } catch (e) {}
    var r = await fetch(url, { method: 'POST', headers: headers, body: JSON.stringify(body), credentials: 'include' });
    var text = await r.text();
    var json;
    try { json = JSON.parse(text); } catch (e) { throw new Error('接口返回异常（HTTP ' + r.status + '）'); }
    if (!r.ok) throw new Error('接口请求失败（HTTP ' + r.status + '）');
    return json;
  }

  async function fetchRows(vue, type) {
    var pageSize = 200;
    var page = 1;
    var all = [];
    var prevFirstKey = '';
    for (var guard = 0; guard < 80; guard++) {
      var param = { teachingClassType: type, pageNumber: page, pageSize: pageSize, orderBy: '' };
      var campusCode = vue.currentCampus && (vue.currentCampus.code || vue.currentCampus.id);
      if (type !== 'ALLKC' && campusCode) param.campus = campusCode;
      var payload = await postApi('/elective/xmu/clazz/list', param);
      var ex = extractRows(payload);
      if (!ex.rows.length) break;
      var firstKey = '';
      try { firstKey = JSON.stringify(ex.rows[0]).slice(0, 300); } catch (e) { firstKey = ''; }
      if (page > 1 && firstKey && firstKey === prevFirstKey) break; // 服务端忽略 pageNumber 时防止死循环
      prevFirstKey = firstKey;
      all = all.concat(ex.rows);
      if (ex.total != null && all.length >= ex.total) break;
      if (ex.total == null && ex.rows.length < pageSize) break;
      page++;
    }
    return dedupeRows(all);
  }

  function dedupeRows(rows) {
    var seen = {};
    var out = [];
    rows.forEach(function (r) {
      if (!r || typeof r !== 'object') return;
      var key;
      var cs = r.tcList || r.jxbList || r.JXBList || r.classes;
      if (Array.isArray(cs) && cs.length) {
        key = 'C:' + (r.KCH || r.KCM) + '|' + cs.map(function (c) { return c.JXBID || c.KXH || c.KCM; }).join(',');
      } else if (r.JXBID) {
        key = 'J:' + r.JXBID;
      } else {
        key = 'R:' + (r.KCH || '') + '|' + (r.KCM || '') + '|' + (r.KXH || '');
      }
      if (seen[key]) return;
      seen[key] = 1;
      out.push(r);
    });
    return out;
  }

  function getMenus(vue) {
    var list = (vue.menuData && vue.menuData.menuList) || [];
    var out = [];
    list.forEach(function (m) {
      if (!m) return;
      var type = m.teachingClassType || m.type;
      var name = m.displayName || m.name || type;
      if (!type) return;
      if (/^(YXKC|SCKC)$/i.test(type)) return;
      if (/全校/.test(name) || /^ALLKC$/i.test(type)) return;
      out.push({ type: type, name: name });
    });
    if (!out.length && vue.teachingClassType) {
      out.push({ type: vue.teachingClassType, name: vue.teachingClassName || vue.teachingClassType });
    }
    return out;
  }

  /* 读取当前账号「已选上 / 预选」的教学班（全是只读查询，不会替你提交选课） */
  async function fetchList(path) {
    var payload = await postApi(path, {});
    var ex = extractRows(payload);
    return ex.rows || [];
  }

  async function collectMine(tabs, errors, onProgress) {
    if (onProgress) onProgress('正在读取「已选上 / 预选」课程…');
    var vue = window.grablessonsVue;
    var sources = [
      { key: 'selected', path: '/elective/select', label: '已选上', rows: [] },
      { key: 'volunteered', path: '/volunteer/select', label: '预选志愿', rows: [] },
      { key: 'xgxk', path: '/volunteer/xgxk/select', label: '预选校选', rows: [] }
    ];
    for (var i = 0; i < sources.length; i++) {
      try {
        sources[i].rows = await fetchList(sources[i].path);
      } catch (err) {
        if (errors) errors.push('读取「' + sources[i].label + '」失败：' + (err && err.message ? err.message : String(err)));
      }
    }

    // 当前批次课程库索引：JXBID / 课程号+教学班号 → 左侧清单里对应教学班的 key
    var byJxb = {}, byNo = {};
    tabs.forEach(function (t) {
      t.courses.forEach(function (c) {
        c.classes.forEach(function (cl, ci) {
          var k = c.id + '::' + ci;
          if (cl.jxbId && !byJxb[String(cl.jxbId)]) byJxb[String(cl.jxbId)] = k;
          if (c.code && cl.no && cl.no !== '—' && !byNo[c.code + '|' + cl.no]) byNo[c.code + '|' + cl.no] = k;
        });
      });
    });

    var autoAdd = [];
    var keyTags = {};
    var mineCourses = [];
    var summary = { selected: 0, volunteered: 0, xgxk: 0, unmatched: 0 };

    sources.forEach(function (src) {
      var unmatched = [];
      (src.rows || []).forEach(function (row) {
        flattenMineRow(row, src.key, vue).forEach(function (rec) {
          var ck = '';
          if (rec.jxbId && byJxb[String(rec.jxbId)]) ck = byJxb[String(rec.jxbId)];
          else if (rec.code && rec.no && rec.no !== '—' && byNo[rec.code + '|' + rec.no]) ck = byNo[rec.code + '|' + rec.no];
          if (ck) {
            if (autoAdd.indexOf(ck) < 0) autoAdd.push(ck);
            keyTags[ck] = src.label;
            summary[src.key]++;
          } else {
            unmatched.push(rec);
          }
        });
      });
      // 当前批次课程库里没有的（比如上一批已选上的课），用 teachingPlace 文本单独建条目，照样进课表
      var cs = buildMineCourses(unmatched, src.label, src.key);
      cs.forEach(function (c) {
        c.classes.forEach(function (cl, ci) {
          var k = c.id + '::' + ci;
          if (autoAdd.indexOf(k) < 0) autoAdd.push(k);
          keyTags[k] = src.label;
          summary[src.key]++;
        });
      });
      summary.unmatched += unmatched.length;
      mineCourses = mineCourses.concat(cs);
    });

    if (mineCourses.length) {
      tabs.unshift({ type: 'MINE', name: '已选上 / 预选', courses: mineCourses, count: mineCourses.length });
    }
    return { autoAdd: autoAdd, keyTags: keyTags, summary: summary };
  }

  async function collectAll(onProgress) {
    var vue = window.grablessonsVue;
    if (!vue) {
      throw new Error('没有在当前页面找到选课数据。请确认你已经登录，并打开的是选课系统的“选课”页面（地址里有 elective/grablessons）；刷新页面后再点一次。');
    }
    var menus = getMenus(vue);
    if (!menus.length) throw new Error('没有读到课程分类菜单，可能是页面还没加载完，请稍等几秒后再试。');

    var tabs = [];
    var errors = [];
    for (var i = 0; i < menus.length; i++) {
      var m = menus[i];
      if (onProgress) onProgress('正在读取「' + m.name + '」…（' + (i + 1) + '/' + menus.length + '）');
      try {
        var rows = await fetchRows(vue, m.type);
        var courses = normalizeCourses(rows, m, vue);
        if (rows.length && !courses.length) {
          errors.push(m.name + '：读到 ' + rows.length + ' 条记录，但没有识别出上课时间（接口字段可能有变化）');
        }
        tabs.push({ type: m.type, name: m.name, courses: courses, count: courses.length });
      } catch (err) {
        errors.push(m.name + '：' + (err && err.message ? err.message : String(err)));
      }
    }
    if (!tabs.length) {
      throw new Error('所有课程分类都读取失败：' + errors.join('；') + '\n如果页面登录已过期，请重新登录选课系统后再试。');
    }

    var mine = { autoAdd: [], keyTags: {}, summary: { selected: 0, volunteered: 0, xgxk: 0, unmatched: 0 } };
    try {
      mine = await collectMine(tabs, errors, onProgress);
    } catch (errM) {
      errors.push('读取已选上 / 预选课程失败：' + (errM && errM.message ? errM.message : String(errM)));
    }

    var def = tabs.filter(function (t) { return t.type === 'TJKC'; })[0] ||
      tabs.filter(function (t) { return /本专业|计划/.test(t.name); })[0] || tabs[0];
    return {
      tabs: tabs,
      defaultType: def.type,
      errors: errors,
      autoAdd: mine.autoAdd,
      keyTags: mine.keyTags,
      mineSummary: mine.summary,
      batch: getBatch(vue),
      meta: getMeta(vue),
      generatedAt: Date.now()
    };
  }

  /* ================= 生成课表 HTML ================= */

  function buildHtml(data) {
    var totalCourses = 0, totalClasses = 0;
    data.tabs.forEach(function (t) {
      totalCourses += t.courses.length;
      t.courses.forEach(function (c) { totalClasses += c.classes.length; });
    });
    var b = data.batch || {};
    var meta = data.meta || {};

    var metaParts = [];
    if (meta.campus) metaParts.push('<span>' + esc(meta.campus) + '</span>');
    if (meta.college || meta.major) metaParts.push('<span>' + esc([meta.college, meta.major].filter(Boolean).join(' / ')) + (meta.grade ? ' · ' + esc(meta.grade) : '') + '</span>');
    metaParts.push('<span>共 <b>' + totalCourses + '</b> 门课 · <b>' + totalClasses + '</b> 个教学班</span>');
    var ms = data.mineSummary || {};
    if (ms.selected || ms.volunteered || ms.xgxk) {
      var mineBits = [];
      if (ms.selected) mineBits.push('已选上 <b>' + ms.selected + '</b>');
      if (ms.volunteered) mineBits.push('预选志愿 <b>' + ms.volunteered + '</b>');
      if (ms.xgxk) mineBits.push('预选校选 <b>' + ms.xgxk + '</b>');
      metaParts.push('<span>系统里' + mineBits.join(' · ') + '（已自动载入课表）</span>');
    }
    metaParts.push('<span>抓取时间 ' + esc(fmtDate(data.generatedAt)) + '</span>');

    var modeText = b.tokens && b.tokens.length ? b.tokens.map(function (t) { return '<span class="tag blue">' + esc(t) + '</span>'; }).join(' ') : '<span class="hint">以系统为准</span>';
    var batchCards =
      '<div class="batch-card"><div class="k">选课批次</div><div class="v">' + esc(b.name || '选课批次') + '</div></div>' +
      '<div class="batch-card"><div class="k">选课模式 / 策略</div><div class="v">' + modeText + '</div></div>' +
      '<div class="batch-card"><div class="k">开始时间</div><div class="v">' + (b.startText || '<span class="hint">—</span>') + '</div></div>' +
      '<div class="batch-card"><div class="k">结束时间</div><div class="v">' + (b.endText || '<span class="hint">—</span>') + '</div></div>';

    var countdownHtml = '';
    if (b.startMs != null) {
      countdownHtml =
        '<div class="countdown no-print">' +
          '<div class="cd-label">' + esc(b.name || '选课批次') + '</div>' +
          '<div class="cd-time" id="cd">-- : -- : --</div>' +
          '<div class="cd-sub">' + esc(fmtDate(b.startMs)) + (b.endMs != null ? ' → ' + esc(fmtDate(b.endMs)) : '') + '</div>' +
        '</div>';
    }

    var errBanner = '';
    if (data.errors && data.errors.length) {
      errBanner = '<div class="warnbar no-print">有一部分分类没读到（不影响其他分类）：' + data.errors.map(esc).join('；') + '</div>';
    }

    var json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

    var pageTitle = '厦大选课课表' + (b.name && b.name !== '选课批次' ? ' · ' + b.name : '') + '（v' + TOOL_VERSION + '）';

    return '<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="UTF-8">\n' +
      '<meta name="viewport" content="width=device-width, initial-scale=1.0">\n' +
      '<title>' + esc(pageTitle) + '</title>\n' +
      '<style>\n' + PAGE_CSS + '\n</style>\n</head>\n<body>\n' +
      '<div class="wrap">\n' +
      '  <div class="hero">\n' +
      '    <div>\n' +
      '      <h1>选课课表' + (b.name && b.name !== '选课批次' ? ' · ' + esc(b.name) : '') + '<span style="font-size:12px;font-weight:500;opacity:.78;margin-left:9px;letter-spacing:.3px;vertical-align:middle">v' + TOOL_VERSION + '</span></h1>\n' +
      '      <div class="meta">' + metaParts.join('') + '</div>\n' +
      '      <div class="hero-actions no-print">\n' +
      '        <button id="btnDownload" type="button">⬇ 下载为 HTML 文件</button>\n' +
      '        <button id="btnPrint" type="button">🖨 打印 / 存为 PDF</button>\n' +
      '      </div>\n' +
      '    </div>\n' +
      '    ' + countdownHtml + '\n' +
      '  </div>\n' +
      '  <div class="batchbar">' + batchCards + '</div>\n' +
      errBanner + '\n' +
      '  <div class="workspace">\n' +
      '    <aside class="picker no-print" id="picker">\n' +
      '      <div class="picker-head">\n' +
      '        <div><b>📚 选课清单</b><span class="hint"> 点「＋ 加入」直接上课表</span></div>\n' +
      '        <input id="pickSearch" type="search" placeholder="搜索课程 / 教师">\n' +
      '      </div>\n' +
      '      <div class="picker-body" id="pickerBody"></div>\n' +
      '      <div class="picker-foot">\n' +
      '        <div class="pf-info" id="pickInfo"></div>\n' +
      '      </div>\n' +
      '    </aside>\n' +
      '    <main class="main">\n' +
      '      <div class="tt-head">\n' +
      '        <h2>🗓️ 我的课表 <span class="hint" id="ttCount" style="font-weight:400"></span></h2>\n' +
      '        <div class="tt-actions no-print">\n' +
      '          <span class="hint mine-hint" id="mineHint"></span>\n' +
      '          <button id="btnReMine" class="ghost" type="button" title="把系统里已选上 / 预选的教学班重新自动加进课表">↻ 重新载入已选 / 预选</button>\n' +
      '          <button id="btnClearTt" class="ghost" type="button">清空课表</button>\n' +
      '        </div>\n' +
      '      </div>\n' +
      '      <div class="table-card">\n' +
      '        <div class="grid" id="grid"></div>\n' +
      '        <div class="empty-tt" id="emptyTt" style="display:none">\n' +
      '          <div class="big">课表还是空的</div>\n' +
      '          <div class="sub">在左边的课程分类框里展开分类，点教学班右侧的「＋ 加入」，<br>课程就会直接出现在这里；如果时间有冲突，会先弹窗提示你确认。<br>同一时段有冲突时，格子会自动拉长并把外框标红。</div>\n' +
      '        </div>\n' +
      '      </div>\n' +
      '      <div class="tt-msg" id="ttMsg"></div>\n' +
      '      <div class="panel legend">\n' +
      '        <h3>怎么用这张课表</h3>\n' +
      '        <div class="hint" style="line-height:1.9">\n' +
      '          · 打开时会<b>自动读取你在选课系统里「已选上」和「预选（志愿）」的教学班</b>，直接放进课表并打上「已选上 / 预选志愿」标记（左侧最上面的「已选上 / 预选」分类里也能看到）。不想要可以点卡片右上角 × 移出，之后点图上的「↻ 重新载入已选 / 预选」可再加回。<br>\n' +
      '          · 左侧「选课清单」按类别分框列出所有课程；展开分类，点教学班右侧的「＋ 加入」就直接加入课表，不用再二次确认。<br>\n' +
      '          · 如果这门课和课表里已有课程时间冲突（按周次判断，单双周不算冲突），会先弹窗列出冲突的课程，你点「仍然加入」才会加进去。<br>\n' +
      '          · 两门不同的课在同一时段冲突时：该格子会<b>自动拉长</b>放下所有卡片，并把<b>格子的外框标红</b>提示冲突，冲突课程卡片也会打 ⚠。<br>\n' +
      '          · 点「✓ 已加入」或课表卡片右上角 × 可以移出课表；同一门课的不同教学班不算冲突，可以都加入对比。<br>\n' +
      '          · 课表只反映<b>上课时间</b>，选课本身仍需在系统开放后到选课系统里操作。\n' +
      '        </div>\n' +
      '      </div>\n' +
      '    </main>\n' +
      '  </div>\n' +
      '  <div class="detail">\n' +
      '    <h2>我的课表明细 <span class="hint" id="detailCount" style="font-weight:400;margin-left:8px"></span>\n' +
      '      <input id="detailSearch" class="no-print" type="search" placeholder="搜索已加入课表的课程 / 教师">\n' +
      '    </h2>\n' +
      '    <div class="table-scroll">\n' +
      '      <table id="detailTable">\n' +
      '        <thead><tr><th>课程</th><th>课程号</th><th>学分</th><th>类别 / 性质</th><th>教学班</th><th>教师</th><th>周次</th><th>上课时间</th><th>地点</th><th>课容量</th><th>已报一志愿</th></tr></thead>\n' +
      '        <tbody id="detailBody"></tbody>\n' +
      '      </table>\n' +
      '    </div>\n' +
      '  </div>\n' +
      '  <div class="foot">\n' +
      '    数据实时读取自厦门大学选课系统当前登录账号、当前批次（' + esc(b.name || '') + '），含已选上 / 预选课程；仅作选课参考，全部为只读查询，最终以选课系统为准。\n' +
      (meta.url ? '<br>来源：' + esc(meta.url) : '') +
      '\n  </div>\n' +
      '</div>\n' +
      '<script>\nvar DATA = ' + json + ';\n' + PAGE_JS + '\n<\/script>\n</body>\n</html>';
  }

  /* ================= 页面加载 / 错误页 ================= */

  function loadingHtml() {
    return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><title>正在生成选课课表 v' + TOOL_VERSION + '…</title>' +
      '<style>body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#f1f5f9;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif;color:#1f2937}' +
      '.box{background:#fff;border-radius:18px;padding:34px 46px;box-shadow:0 12px 40px rgba(15,23,42,.12);text-align:center;max-width:520px}' +
      '.spin{width:38px;height:38px;border:4px solid #dbeafe;border-top-color:#1d4ed8;border-radius:50%;margin:0 auto 16px;animation:r 0.9s linear infinite}' +
      '@keyframes r{to{transform:rotate(360deg)}}h2{margin:0 0 8px;font-size:18px}#xk-progress{color:#6b7280;font-size:13.5px;line-height:1.7}</style></head><body>' +
      '<div class="box"><div class="spin"></div><h2>正在生成选课课表…</h2><div id="xk-progress">连接选课系统，读取课程数据</div></div></body></html>';
  }

  function errorHtml(err) {
    var msg = err && err.message ? err.message : String(err);
    return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><title>生成课表失败</title>' +
      '<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f1f5f9;font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif;color:#1f2937}' +
      '.box{background:#fff;border-radius:18px;padding:30px 38px;box-shadow:0 12px 40px rgba(15,23,42,.12);max-width:600px}h2{margin:0 0 12px;font-size:18px;color:#b91c1c}' +
      'pre{white-space:pre-wrap;word-break:break-word;background:#fef2f2;border:1px solid #fecaca;color:#7f1d1d;border-radius:10px;padding:12px 14px;font-size:13px;line-height:1.7;font-family:inherit}' +
      'p{font-size:13.5px;color:#475569;line-height:1.8}button{margin-top:8px;padding:8px 18px;border-radius:999px;border:none;background:#1d4ed8;color:#fff;font-size:13px;font-weight:600;cursor:pointer}</style></head><body>' +
      '<div class="box"><h2>生成课表失败</h2><pre>' + esc(msg) + '</pre>' +
      '<p>常见原因：登录已过期、页面还没加载完、或网络不畅。<br>可以刷新选课页面 / 重新登录后，再点一次右下角的「生成选课课表」按钮。</p>' +
      '<button onclick="try{parent.document.getElementById(\'xk-tt-overlay\').remove();}catch(e){window.close();}">关闭课表</button></div></body></html>';
  }

  /* ================= 主流程 ================= */

  var OVERLAY_ID = 'xk-tt-overlay';

  // 在当前标签页上盖一层全屏 iframe 来显示课表：不新开窗口，点第几次都显示在眼前
  function ensureOverlay() {
    var old = document.getElementById(OVERLAY_ID);
    if (old) {
      var f0 = document.getElementById('xk-tt-frame');
      if (f0) {
        var tipOld = old.querySelector('span');
        if (tipOld && /厦大选课课表/.test(tipOld.textContent || '')) {
          tipOld.textContent = '📅 厦大选课课表 v' + TOOL_VERSION + ' · 当前显示在选课页面之上，关掉就能回到选课';
        }
        return f0;
      }
      old.parentNode.removeChild(old);
    }
    var wrap = document.createElement('div');
    wrap.id = OVERLAY_ID;
    wrap.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483646;background:#f1f5f9;display:flex;flex-direction:column;';
    var bar = document.createElement('div');
    bar.style.cssText = 'flex:none;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px 14px;background:#0f172a;color:#e2e8f0;font:12.5px "PingFang SC","Microsoft YaHei",system-ui,sans-serif;line-height:1.5;';
    var tip = document.createElement('span');
    tip.textContent = '📅 厦大选课课表 v' + TOOL_VERSION + ' · 当前显示在选课页面之上，关掉就能回到选课';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '✕ 关闭课表，回到选课页面';
    btn.style.cssText = 'flex:none;border:none;border-radius:999px;padding:5px 13px;background:#334155;color:#fff;font-size:12.5px;font-weight:600;cursor:pointer;';
    btn.addEventListener('click', function () {
      var o = document.getElementById(OVERLAY_ID);
      if (o && o.parentNode) o.parentNode.removeChild(o);
      var fab = document.getElementById('xk-tt-fab');
      if (fab) fab.style.display = '';
    });
    bar.appendChild(tip);
    bar.appendChild(btn);
    var frame = document.createElement('iframe');
    frame.id = 'xk-tt-frame';
    frame.style.cssText = 'flex:1;width:100%;height:100%;border:none;background:#f1f5f9;display:block;';
    wrap.appendChild(bar);
    wrap.appendChild(frame);
    (document.body || document.documentElement).appendChild(wrap);
    var fab = document.getElementById('xk-tt-fab');
    if (fab) fab.style.display = 'none';
    return frame;
  }

  function writeFrame(frame, html) {
    var doc = frame.contentDocument || (frame.contentWindow && frame.contentWindow.document);
    if (!doc) throw new Error('无法在当前页面创建课表显示区域');
    doc.open();
    doc.write(html);
    doc.close();
  }

  async function run() {
    if (!window.grablessonsVue) {
      alert('当前这个标签页不是选课页面。\n\n请先切换到选课系统的选课页面（地址里带 elective/grablessons，等课程列表加载出来），再点一次书签。');
      return;
    }
    var frame;
    try {
      frame = ensureOverlay();
    } catch (e) {
      alert('无法创建课表显示区域：' + (e && e.message ? e.message : e));
      return;
    }
    try { writeFrame(frame, loadingHtml()); } catch (e) {}
    try {
      var data = await collectAll(function (msg) {
        try {
          var doc = frame.contentDocument || frame.contentWindow.document;
          var el = doc && doc.getElementById('xk-progress');
          if (el) el.textContent = msg;
        } catch (e2) {}
      });
      writeFrame(frame, buildHtml(data));
    } catch (err) {
      try {
        writeFrame(frame, errorHtml(err));
      } catch (e4) {
        alert('生成课表失败：' + (err && err.message ? err.message : err));
      }
    }
  }

  function mountButton() {
    if (document.getElementById('xk-tt-fab')) return;
    if (!document.body) return;
    var b = document.createElement('button');
    b.id = 'xk-tt-fab';
    b.type = 'button';
    b.textContent = '📅 生成选课课表';
    b.title = '把当前选课批次的课程做成可视化课表（新窗口打开）';
    b.style.cssText = 'position:fixed;right:22px;bottom:26px;z-index:2147483647;background:linear-gradient(135deg,#1d4ed8,#2563eb);' +
      'color:#fff;border:none;padding:11px 18px;border-radius:999px;font-size:14px;font-weight:700;cursor:pointer;' +
      'box-shadow:0 8px 24px rgba(29,78,216,.4);font-family:"PingFang SC","Microsoft YaHei",system-ui,sans-serif;user-select:none;line-height:1.4;';
    b.addEventListener('click', function () {
      if (b.dataset.busy === '1') return;
      b.dataset.busy = '1';
      var old = b.textContent;
      b.textContent = '⏳ 正在生成课表…';
      b.style.opacity = '0.78';
      b.style.cursor = 'wait';
      run().catch(function (err) {
        alert('生成课表出错：' + (err && err.message ? err.message : err));
      }).then(function () {
        b.dataset.busy = '';
        b.textContent = old;
        b.style.opacity = '';
        b.style.cursor = 'pointer';
      });
    });
    document.body.appendChild(b);
  }

  function boot() {
    mountButton();
    // 如果是单页应用，菜单可能在后面才渲染；这里轮询几次确保按钮存在
    var tries = 0;
    var timer = setInterval(function () {
      tries++;
      if (!document.getElementById('xk-tt-fab')) mountButton();
      if (tries > 20) clearInterval(timer);
    }, 1500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  // 暴露给测试 / 书签版本使用
  window.__XK_TIMETABLE_TOOL__ = {
    version: TOOL_VERSION,
    collectAll: collectAll,
    buildHtml: buildHtml,
    normalizeCourses: normalizeCourses,
    parseTeachingPlace: parseTeachingPlace,
    bitFromWeeksText: bitFromWeeksText,
    weeksFromBit: weeksFromBit,
    extractRows: extractRows,
    run: run
  };

  /* ================= 生成页面用的 CSS ================= */

  var PAGE_CSS = `:root{
  --ink:#1f2937; --sub:#6b7280; --line:#e5e7eb; --soft:#f8fafc;
  --card:#ffffff; --accent:#1d4ed8; --red:#dc2626;
}
*{box-sizing:border-box;}
body{
  margin:0; background:#f1f5f9; color:var(--ink);
  font-family:"PingFang SC","Microsoft YaHei","Segoe UI",system-ui,-apple-system,sans-serif;
  font-size:14px; line-height:1.5;
}
.wrap{max-width:1760px; margin:0 auto; padding:22px 22px 40px;}
.hero{
  background:linear-gradient(120deg,#1e3a8a 0%,#1d4ed8 55%,#2563eb 100%);
  color:#fff; border-radius:18px; padding:22px 26px; display:flex; gap:24px; flex-wrap:wrap;
  align-items:center; justify-content:space-between; box-shadow:0 10px 30px rgba(29,78,216,.25);
}
.hero h1{margin:0 0 6px; font-size:22px; letter-spacing:.5px; font-weight:700;}
.hero .meta{font-size:13px; opacity:.92; display:flex; flex-wrap:wrap; gap:6px 16px;}
.hero .meta b{font-weight:600;}
.hero-actions{margin-top:12px; display:flex; gap:8px; flex-wrap:wrap;}
.hero-actions button{
  background:rgba(255,255,255,.16); color:#fff; border:1px solid rgba(255,255,255,.35);
  border-radius:999px; padding:6px 14px; font-size:12.5px; cursor:pointer; font-weight:600; transition:.15s;
}
.hero-actions button:hover{background:rgba(255,255,255,.28);}
.countdown{background:rgba(255,255,255,.14); border:1px solid rgba(255,255,255,.28); border-radius:14px; padding:12px 18px; min-width:250px; max-width:420px;}
.countdown .cd-label{font-size:12px; opacity:.85; margin-bottom:4px;}
.countdown .cd-time{font-size:24px; font-weight:700; font-variant-numeric:tabular-nums; letter-spacing:1px;}
.countdown .cd-sub{font-size:12px; opacity:.85; margin-top:4px;}
.batchbar{display:grid; grid-template-columns:repeat(4,1fr); gap:12px; margin:16px 0;}
.batch-card{background:var(--card); border:1px solid var(--line); border-radius:14px; padding:12px 16px; min-width:0;}
.batch-card .k{font-size:12px; color:var(--sub); margin-bottom:3px;}
.batch-card .v{font-size:15px; font-weight:600; overflow-wrap:anywhere;}
.batch-card .v small{font-weight:400; color:var(--sub); font-size:12px; margin-left:4px;}
.tag{display:inline-block; padding:1px 8px; border-radius:999px; font-size:12px; font-weight:600; margin-right:4px;}
.tag.green{background:#dcfce7; color:#166534;}
.tag.blue{background:#dbeafe; color:#1e40af;}
.tag.orange{background:#ffedd5; color:#9a3412;}
.warnbar{background:#fffbeb; border:1px solid #fde68a; color:#92400e; border-radius:12px; padding:10px 14px; font-size:12.5px; margin-bottom:12px; line-height:1.7;}
.hint{font-size:12px; color:var(--sub);}
button.primary{flex:1; background:linear-gradient(135deg,#1d4ed8,#2563eb); color:#fff; border:none; border-radius:10px; padding:9px 14px; font-size:13.5px; font-weight:700; cursor:pointer; font-family:inherit; box-shadow:0 4px 12px rgba(29,78,216,.28);}
button.primary:hover{filter:brightness(1.06);}
button.primary:disabled{background:#cbd5e1; box-shadow:none; cursor:not-allowed; color:#475569;}
button.ghost{background:#fff; border:1px solid var(--line); border-radius:10px; padding:7px 12px; font-size:12.5px; color:#374151; cursor:pointer; font-family:inherit; font-weight:600;}
button.ghost:hover{background:#f1f5f9;}
button.ghost:disabled{opacity:.45; cursor:not-allowed;}

/* ---------- 布局：左侧选课清单 + 右侧课表 ---------- */
.workspace{display:grid; grid-template-columns:400px minmax(0,1fr); gap:14px; align-items:start; margin-bottom:14px;}
.picker{position:sticky; top:12px; max-height:calc(100vh - 24px); background:var(--card); border:1px solid var(--line); border-radius:16px; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 4px 16px rgba(15,23,42,.05);}
.picker-head{padding:11px 12px; border-bottom:1px solid var(--line); display:flex; gap:8px; align-items:center; flex-wrap:wrap; background:#f8fafc;}
.picker-head b{font-size:14px;}
.picker-head .hint{font-size:11.5px;}
#pickSearch{margin-left:auto; flex:1; min-width:120px; border:1px solid var(--line); border-radius:999px; padding:5px 12px; font-size:12.5px; outline:none; font-family:inherit; background:#fff;}
#pickSearch:focus{border-color:#93c5fd; box-shadow:0 0 0 3px rgba(59,130,246,.15);}
.picker-body{overflow-y:auto; padding:10px 10px 8px; display:flex; flex-direction:column; gap:9px; flex:1; min-height:120px;}
.picker-foot{border-top:1px solid var(--line); padding:10px 12px; background:#f8fafc;}
.pf-info{font-size:12px; color:#475569; line-height:1.7; margin-bottom:8px;}
.pf-info b{color:#1e3a8a;}
.pf-info .cf{color:#b91c1c; font-weight:700;}
.pf-info .ok{color:#166534; font-weight:600;}
.pf-btns{display:flex; gap:8px;}

/* 分类框 */
.cat-box{border:1px solid var(--line); border-radius:12px; overflow:hidden; background:#fff; flex:none;}
.cat-box .cat-head{display:flex; align-items:center; gap:7px; padding:9px 10px; cursor:pointer; background:#f8fafc; user-select:none; font-size:13px;}
.cat-box .cat-head:hover{background:#f1f5f9;}
.cat-head .dot{width:11px; height:11px; border-radius:3px; flex:none;}
.cat-head .nm{font-weight:700;}
.cat-head .cnt{color:var(--sub); font-size:11.5px; font-weight:400;}
.cat-head .inbadge{margin-left:auto; background:#dbeafe; color:#1e40af; font-size:11px; font-weight:700; border-radius:999px; padding:1px 8px; white-space:nowrap;}
.cat-head .sortnote{margin-left:auto; font-size:10.5px; font-weight:700; color:#166534; background:#f0fdf4; border:1px solid #bbf7d0; border-radius:999px; padding:1px 7px; white-space:nowrap;}
.cat-head .sortnote + .inbadge{margin-left:4px;}
.cat-head .arrow{color:#94a3b8; font-size:10px; margin-left:2px; transition:.15s; flex:none;}
.cat-head .sortnote + .arrow{margin-left:auto;}
.cat-head .inbadge + .arrow{margin-left:4px;}
.cat-box.open .cat-head .arrow{transform:rotate(90deg);}
.cat-body{display:none; padding:8px; flex-direction:column; gap:8px; border-top:1px solid var(--line);}
.cat-box.open .cat-body{display:flex;}
.course-item{border:1px solid #eef2f7; border-radius:10px; padding:7px 8px; background:#fff;}
.course-item .ci-name{font-weight:700; font-size:12.5px; line-height:1.45; overflow-wrap:anywhere;}
.course-item .ci-name .ci-picked{display:inline-block; margin-left:5px; vertical-align:1px; background:#dcfce7; color:#166534; border:1px solid #86efac; font-size:10.5px; font-weight:700; line-height:1.55; border-radius:999px; padding:0 7px; white-space:nowrap;}
.course-item .ci-sub{font-size:11px; color:var(--sub); margin:1px 0 4px;}
.cls-row{display:flex; align-items:center; gap:8px; padding:6px 7px; border-radius:9px; cursor:pointer; border:1px solid transparent; transition:.12s;}
.cls-row:hover{background:#f8fafc;}
.cls-row.on{background:#f0fdf4; border-color:#bbf7d0;}
.cls-row.on.has-conf{background:#fef2f2; border-color:#fecaca;}
.cr-btn{flex:none; border:1px solid #bfdbfe; background:#eff6ff; color:#1d4ed8; border-radius:999px; padding:4px 11px; font-size:11.5px; font-weight:700; cursor:pointer; font-family:inherit; white-space:nowrap; line-height:1.4; transition:.12s;}
.cr-btn:hover{background:#dbeafe; border-color:#93c5fd;}
.cr-btn .b-rm{display:none;}
.cr-btn.added{background:#16a34a; border-color:#16a34a; color:#fff;}
.cr-btn.added:hover{background:#dc2626; border-color:#dc2626;}
.cr-btn.added:hover .b-add{display:none;}
.cr-btn.added:hover .b-rm{display:inline;}
.cr-main{flex:1; min-width:0;}
.cr-line1{font-size:12px; font-weight:600; display:flex; flex-wrap:wrap; gap:3px 5px; align-items:center;}
.cr-line1 .no{background:#f1f5f9; border-radius:4px; padding:0 5px; font-size:11px; color:#334155;}
.cr-flag{font-size:10.5px; font-weight:700; border-radius:4px; padding:0 5px; white-space:nowrap;}
.cr-flag.added{background:#dcfce7; color:#166534;}
.cr-flag.conf{background:#fee2e2; color:#b91c1c;}
.cr-flag.src{background:#e0e7ff; color:#3730a3;}
.cr-flag.ok{background:#dcfce7; color:#166534;}
.sort-sep{font-size:11px; font-weight:700; border-radius:7px; padding:3px 8px; line-height:1.65;}
.sort-sep.ok{background:#f0fdf4; color:#166534; border:1px solid #bbf7d0;}
.sort-sep.bad{background:#fef2f2; color:#b91c1c; border:1px solid #fecaca;}
.course-item.blocked{background:#fafafa;}
.course-item.blocked .ci-name{color:#6b7280;}
.mine-hint{line-height:1.4;}
.mine-hint b{color:#1e3a8a;}
.cr-times{font-size:11px; color:#475569; line-height:1.75; margin-top:2px; overflow-wrap:anywhere;}
.cr-times .sess{display:inline-block; margin-right:6px; white-space:nowrap;}
.cr-times .sess i{font-style:normal; color:#1d4ed8; margin-left:3px; font-weight:600;}
.cr-meta{font-size:11px; color:#94a3b8; margin-top:1px; display:block;}
.picker-empty{padding:18px 8px; text-align:center; color:#94a3b8; font-size:12.5px;}

/* 冲突确认弹窗 */
.xk-mask{position:fixed; inset:0; background:rgba(15,23,42,.45); z-index:99999; display:flex; align-items:center; justify-content:center; padding:20px;}
.xk-dialog{background:#fff; border-radius:16px; max-width:540px; width:100%; box-shadow:0 24px 60px rgba(15,23,42,.3); padding:20px 22px 18px; border-top:5px solid #dc2626; max-height:88vh; overflow:auto;}
.xk-dialog h3{margin:0 0 6px; font-size:16px; color:#b91c1c;}
.xk-dialog .xk-sub{font-size:12.5px; color:#64748b; line-height:1.7;}
.xk-new{margin:10px 0; padding:8px 10px; background:#eff6ff; border:1px solid #bfdbfe; border-radius:10px; font-size:12.5px; line-height:1.7; color:#1e3a8a;}
.xk-new .t{color:#1d4ed8; font-weight:600;}
.xk-clist{display:flex; flex-direction:column; gap:6px; margin:8px 0 14px;}
.xk-citem{background:#fef2f2; border:1px solid #fecaca; border-radius:10px; padding:7px 10px; font-size:12.5px; line-height:1.7; color:#7f1d1d;}
.xk-citem b{color:#991b1b;}
.xk-citem .t{color:#b91c1c; font-weight:600;}
.xk-dialog .xk-btns{display:flex; justify-content:flex-end; gap:8px; margin-top:4px;}
.xk-dialog .xk-btns button{border-radius:10px; padding:8px 18px; font-size:13px; font-weight:700; cursor:pointer; font-family:inherit; border:1px solid #e5e7eb; background:#fff; color:#374151;}
.xk-dialog .xk-btns button:hover{background:#f1f5f9;}
.xk-dialog .xk-btns button.danger{background:#dc2626; border-color:#dc2626; color:#fff;}
.xk-dialog .xk-btns button.danger:hover{filter:brightness(1.08); background:#dc2626;}

/* 右侧课表 */
.main{min-width:0;}
.tt-head{display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:10px;}
.tt-head h2{margin:0; font-size:16px;}
.tt-actions{display:flex; gap:8px; flex-wrap:wrap;}
.table-card{background:var(--card); border:1px solid var(--line); border-radius:16px; overflow:hidden; box-shadow:0 4px 16px rgba(15,23,42,.05);}
.grid{display:grid; grid-template-columns:70px repeat(7,minmax(0,1fr));}
.cell{padding:7px 6px; border-right:1px solid var(--line); border-bottom:1px solid var(--line); min-height:94px; position:relative; display:flex; flex-direction:column; gap:6px;}
.cell:nth-child(8n){border-right:none;}
.cell.conflict-cell{
  background:#fff5f5;
  box-shadow:inset 0 0 0 2.5px #dc2626;
  border-radius:6px;
  z-index:2;
}
.cell-flag{align-self:flex-start; font-size:10.5px; font-weight:800; color:#fff; background:#dc2626; border-radius:5px; padding:1px 6px; letter-spacing:.2px; white-space:nowrap;}
.head{background:#f8fafc; font-weight:700; text-align:center; padding:10px 4px; font-size:13.5px; border-bottom:1px solid var(--line); color:#334155;}
.head .wk{font-size:11px; font-weight:400; color:var(--sub);}
.timecol{background:#f8fafc; text-align:center; font-weight:600; color:#475569; font-size:12.5px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:2px; border-right:1px solid var(--line); border-bottom:1px solid var(--line);}
.timecol small{font-weight:400; color:var(--sub); font-size:11px;}
.cell.alt{background:#fcfdff;}
.cell.alt.conflict-cell{background:#fff5f5;}
.blk{
  border-radius:9px; padding:5px 7px 6px; position:relative; flex:none;
  border:1.5px solid transparent; transition:.12s; font-size:12px; line-height:1.35; overflow-wrap:anywhere;
}
.blk .bh{display:flex; align-items:flex-start; gap:4px;}
.blk .nm{font-weight:700; font-size:12.5px; flex:1; min-width:0; line-height:1.35;}
.blk .wk-tag{flex:none; font-size:10px; font-weight:700; padding:0 4px; border-radius:4px; background:rgba(255,255,255,.65); white-space:nowrap; margin-top:1px;}
.blk .rm{flex:none; width:17px; height:17px; border-radius:50%; border:none; background:rgba(255,255,255,.72); color:#64748b; font-size:13px; line-height:17px; text-align:center; cursor:pointer; padding:0; font-weight:800; margin-top:-1px;}
.blk .rm:hover{background:#fee2e2; color:#b91c1c;}
.blk .te{font-size:11px; opacity:.82; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; padding-right:14px; margin-top:1px;}
.blk.conflict{box-shadow:inset 0 0 0 1.5px #dc2626; background-image:repeating-linear-gradient(135deg, rgba(220,38,38,.15) 0 6px, transparent 6px 12px);}
.blk.conflict::after{content:"⚠"; position:absolute; bottom:1px; right:4px; font-size:12px; color:#b91c1c; font-weight:800; line-height:1.2;}
.empty-tt{padding:46px 20px; text-align:center; color:#64748b;}
.empty-tt .big{font-size:16px; font-weight:700; color:#334155; margin-bottom:6px;}
.empty-tt .sub{font-size:12.5px; line-height:1.95;}
.tt-msg{margin-top:10px; font-size:12.5px; color:#b91c1c; line-height:1.85;}
.tt-msg.ok{color:#166534;}
.panel{background:var(--card); border:1px solid var(--line); border-radius:14px; padding:14px 16px;}
.panel h3{margin:0 0 8px; font-size:14px;}
.legend{margin-top:12px;}

/* 明细表 */
.detail{margin-top:18px; background:var(--card); border:1px solid var(--line); border-radius:16px; overflow:hidden;}
.detail h2{margin:0; padding:12px 18px; font-size:15px; border-bottom:1px solid var(--line); background:#f8fafc; display:flex; align-items:center; flex-wrap:wrap; gap:8px;}
#detailSearch{margin-left:auto; border:1px solid var(--line); border-radius:999px; padding:5px 14px; font-size:12.5px; outline:none; min-width:240px; font-family:inherit;}
#detailSearch:focus{border-color:#93c5fd; box-shadow:0 0 0 3px rgba(59,130,246,.15);}
.table-scroll{overflow-x:auto;}
table{width:100%; border-collapse:collapse; font-size:12.5px;}
th,td{padding:8px 10px; text-align:left; border-bottom:1px solid #f1f5f9; vertical-align:top;}
th{color:var(--sub); font-weight:600; font-size:12px; white-space:nowrap; background:#fff; position:sticky; top:0;}
tr:last-child td{border-bottom:none;}
.cname{font-weight:700;}
.code{font-family:Consolas,Menlo,monospace; font-size:11.5px; color:#64748b;}
.pill{display:inline-block; padding:1px 7px; border-radius:5px; font-size:11px; font-weight:600;}
.foot{margin-top:16px; font-size:12px; color:#94a3b8; line-height:1.7; word-break:break-all;}
@media (max-width:1100px){
  .workspace{grid-template-columns:1fr;}
  .picker{position:static; max-height:440px;}
}
@media (max-width:900px){
  .batchbar{grid-template-columns:repeat(2,1fr);}
  .table-card{overflow-x:auto;}
  .grid{grid-template-columns:60px repeat(7,minmax(108px,1fr)); min-width:860px;}
}
@media print{
  body{background:#fff;}
  .no-print{display:none !important;}
  .wrap{max-width:none; padding:0;}
  .hero{box-shadow:none; -webkit-print-color-adjust:exact; print-color-adjust:exact;}
  .workspace{display:block;}
  .table-card,.detail{box-shadow:none;}
  .blk,.cell{-webkit-print-color-adjust:exact; print-color-adjust:exact;}
}`;

  /* ================= 生成页面用的 JS（字符串，不含反引号） ================= */

  var PAGE_JS = `(function(){
  'use strict';
  var DAYS = ['星期一','星期二','星期三','星期四','星期五','星期六','星期日'];
  var DAY_SHORT = ['周一','周二','周三','周四','周五','周六','周日'];
  var PALETTE = ${JSON.stringify(PALETTE)};

  function esc(s){
    return String(s == null ? '' : s).replace(/[&<>"']/g, function(m){
      return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m];
    });
  }
  function $(id){ return document.getElementById(id); }

  var ALL = [];
  var CLS = {};      // key -> { course, cls, key, order }
  var colorOf = {};
  var tabColor = {};
  var orderSeq = 0;
  DATA.tabs.forEach(function(t, ti){
    var p = PALETTE[ti % PALETTE.length];
    tabColor[t.type] = p.bg + '|' + p.bd;
    t.courses.forEach(function(c){
      var idx = ALL.length;
      ALL.push(c);
      colorOf[c.id] = PALETTE[idx % PALETTE.length];
      c.classes.forEach(function(cls, ci){
        var key = c.id + '::' + ci;
        CLS[key] = { course: c, cls: cls, key: key, order: orderSeq++ };
      });
    });
  });

  var AUTO_KEYS = (DATA.autoAdd || []).filter(function(k){ return !!CLS[k]; });
  var KEY_TAGS = DATA.keyTags || {};

  var STORE_KEY = 'xk_timetable_v2_' + (DATA.batch && DATA.batch.batchId ? DATA.batch.batchId : 'default');
  var state = { added: new Set(), removedAuto: new Set(), collapsed: {} };
  DATA.tabs.forEach(function(t){ state.collapsed[t.type] = (t.type !== DATA.defaultType && t.type !== 'MINE'); });

  function loadState(){
    var added = null, removedAuto = null;
    function readObj(o){
      if (!o || typeof o !== 'object') return;
      if (!added && Array.isArray(o.added)) added = o.added;
      if (!removedAuto && Array.isArray(o.removedAuto)) removedAuto = o.removedAuto;
    }
    var snap = $('xkSnapshotState');
    if (snap) {
      try { readObj(JSON.parse(snap.textContent || '{}')); } catch(e){}
    }
    if (!added || !removedAuto) {
      try {
        var raw = localStorage.getItem(STORE_KEY);
        if (raw) readObj(JSON.parse(raw));
      } catch(e){}
    }
    if (added) {
      added.forEach(function(k){
        if (CLS[k]) state.added.add(k);
      });
    }
    if (removedAuto) {
      removedAuto.forEach(function(k){
        if (CLS[k]) state.removedAuto.add(k);
      });
    }
  }
  // 把系统里「已选上 / 预选」的教学班自动加进课表（被用户手动移出的不会再加回来）
  function applyAuto(){
    var changed = false;
    AUTO_KEYS.forEach(function(k){
      if (CLS[k] && !state.added.has(k) && !state.removedAuto.has(k)) {
        state.added.add(k);
        changed = true;
      }
    });
    if (changed) persist();
  }
  function persist(){
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ added: Array.from(state.added), removedAuto: Array.from(state.removedAuto) })); } catch(e){}
  }

  var grid = $('grid');
  var pickBody = $('pickerBody');
  var blocks = [];

  function bitOverlap(x, y){
    var n = Math.min(x.length, y.length);
    for (var i = 0; i < n; i++) if (x[i] === '1' && y[i] === '1') return true;
    return false;
  }
  function sessionsOverlap(a, b){
    if (a.day !== b.day) return false;
    if (Math.max(a.s, b.s) > Math.min(a.e, b.e)) return false;
    if (a.bit && b.bit) return bitOverlap(a.bit, b.bit);
    return true;
  }
  function classOverlap(ca, cb){
    for (var i = 0; i < ca.sessions.length; i++) {
      for (var j = 0; j < cb.sessions.length; j++) {
        if (sessionsOverlap(ca.sessions[i], cb.sessions[j])) return [ca.sessions[i], cb.sessions[j]];
      }
    }
    return null;
  }
  function slotOf(s){ return Math.ceil(s / 2); }

  // 计算一组教学班之间的冲突（同一门课的不同教学班不算冲突）
  function computeConflicts(keys){
    var arr = [];
    keys.forEach(function(k){ if (CLS[k]) arr.push(CLS[k]); });
    arr.sort(function(a, b){ return a.order - b.order; });
    var conflictKeys = new Set();
    var cellConf = {};
    var pairs = [];
    for (var i = 0; i < arr.length; i++) {
      for (var j = i + 1; j < arr.length; j++) {
        var A = arr[i], B = arr[j];
        if (A.course.id === B.course.id) continue;
        var hit = classOverlap(A.cls, B.cls);
        if (hit) {
          conflictKeys.add(A.key);
          conflictKeys.add(B.key);
          pairs.push({ a: A, b: B, sa: hit[0], sb: hit[1] });
          cellConf[hit[0].day + '_' + slotOf(hit[0].s)] = 1;
          cellConf[hit[1].day + '_' + slotOf(hit[1].s)] = 1;
        }
      }
    }
    return { keys: conflictKeys, cells: cellConf, pairs: pairs, list: arr };
  }

  // 某个教学班如果加入课表，会和课表里哪些课程冲突
  function conflictsFor(key){
    var target = CLS[key];
    var out = [];
    if (!target) return out;
    state.added.forEach(function(k){
      if (k === key) return;
      var other = CLS[k];
      if (!other || other.course.id === target.course.id) return;
      var hit = classOverlap(other.cls, target.cls);
      if (hit) out.push({ other: other, so: hit[0], st: hit[1] });
    });
    return out;
  }

  function showConflictDialog(key, list){
    return new Promise(function(resolve){
      var target = CLS[key];
      var mask = document.createElement('div');
      mask.className = 'xk-mask';
      var tt = target.cls.sessions.map(function(s){
        return DAY_SHORT[s.day-1] + ' 第' + s.s + '-' + s.e + '节 ' + (s.weeksText || '');
      }).join('；');
      var items = list.map(function(c){
        var o = c.other;
        var os = DAY_SHORT[c.so.day-1] + ' 第' + c.so.s + '-' + c.so.e + '节 ' + (c.so.weeksText || '');
        var ts = DAY_SHORT[c.st.day-1] + ' 第' + c.st.s + '-' + c.st.e + '节 ' + (c.st.weeksText || '');
        return '<div class="xk-citem">与已在课表的 <b>' + esc(o.course.name) + ' [' + esc(o.cls.no) + ']</b>（' + esc(o.cls.teacherShort) + '）冲突<br>' +
          '它：<span class="t">' + esc(os) + '</span><br>' +
          '本课：<span class="t">' + esc(ts) + '</span></div>';
      }).join('');
      mask.innerHTML = '<div class="xk-dialog" role="dialog" aria-modal="true" aria-label="时间冲突提示">' +
        '<h3>⚠ 时间冲突</h3>' +
        '<div class="xk-sub">要加入的课程和课表里已有的课程时间重叠：</div>' +
        '<div class="xk-new"><b>' + esc(target.course.name) + '</b> [' + esc(target.cls.no) + '] ' + esc(target.cls.teacherShort) + '<br><span class="t">' + esc(tt) + '</span></div>' +
        '<div class="xk-clist">' + items + '</div>' +
        '<div class="xk-btns"><button type="button" class="xk-cancel">取消</button><button type="button" class="xk-ok danger">仍然加入</button></div>' +
      '</div>';
      document.body.appendChild(mask);

      function close(v){
        document.removeEventListener('keydown', onKey);
        if (mask.parentNode) mask.parentNode.removeChild(mask);
        resolve(v);
      }
      function onKey(e){ if (e.key === 'Escape' || e.keyCode === 27) close(false); }
      document.addEventListener('keydown', onKey);
      mask.addEventListener('click', function(e){ if (e.target === mask) close(false); });
      mask.querySelector('.xk-cancel').addEventListener('click', function(){ close(false); });
      mask.querySelector('.xk-ok').addEventListener('click', function(){ close(true); });
      setTimeout(function(){ var b = mask.querySelector('.xk-ok'); if (b) b.focus(); }, 30);
    });
  }

  function addKey(key){
    if (!CLS[key] || state.added.has(key)) return Promise.resolve(false);
    var cf = conflictsFor(key);
    if (cf.length) {
      return showConflictDialog(key, cf).then(function(ok){
        if (!ok) return false;
        state.added.add(key);
        state.removedAuto.delete(key);
        persist();
        renderAll();
        return true;
      });
    }
    state.added.add(key);
    state.removedAuto.delete(key);
    persist();
    renderAll();
    return Promise.resolve(true);
  }

  /* ---------- 课表 ---------- */

  function renderTtMsg(conf, count){
    var el = $('ttMsg');
    if (!count || !conf) { el.className = 'tt-msg'; el.textContent = ''; return; }
    if (conf.pairs.length) {
      el.className = 'tt-msg';
      el.innerHTML = '⚠ 检测到 ' + conf.pairs.length + ' 处时间冲突（冲突的格子已经拉长并把外框标红）：' + conf.pairs.map(function(p){
        function desc(x, s){
          return '<b>' + esc(x.course.short) + ' [' + esc(x.cls.no) + ']</b>（' + DAY_SHORT[s.day-1] + ' 第' + s.s + '-' + s.e + '节 ' + esc(s.weeksText) + '）';
        }
        return '<br>· ' + desc(p.a, p.sa) + ' ⟷ ' + desc(p.b, p.sb);
      }).join('');
    } else {
      el.className = 'tt-msg ok';
      el.textContent = '✓ 当前课表没有时间冲突';
    }
  }

  function renderGrid(){
    grid.innerHTML = '';
    blocks = [];
    var addedList = [];
    state.added.forEach(function(k){ if (CLS[k]) addedList.push(CLS[k]); });
    addedList.sort(function(a, b){ return a.order - b.order; });

    if (!addedList.length) {
      grid.style.display = 'none';
      $('emptyTt').style.display = '';
      $('ttCount').textContent = '（空）';
      renderTtMsg(null, 0);
      return;
    }
    grid.style.display = '';
    $('emptyTt').style.display = 'none';

    var courseIds = {};
    var nCourses = 0;
    addedList.forEach(function(x){ if (!courseIds[x.course.id]) { courseIds[x.course.id] = 1; nCourses++; } });
    $('ttCount').textContent = '（' + nCourses + ' 门课 · ' + addedList.length + ' 个教学班）';

    var conf = computeConflicts(state.added);

    var maxSlot = 5;
    var rowEnd = {};
    addedList.forEach(function(x){
      x.cls.sessions.forEach(function(s){
        var k = slotOf(s.s);
        if (k > maxSlot) maxSlot = k;
        if (!rowEnd[k] || s.e > rowEnd[k]) rowEnd[k] = s.e;
      });
    });

    grid.style.gridTemplateColumns = '70px repeat(7,minmax(0,1fr))';
    var head0 = document.createElement('div');
    head0.className = 'head';
    head0.textContent = '节次';
    grid.appendChild(head0);
    for (var d = 1; d <= 7; d++) {
      var h = document.createElement('div');
      h.className = 'head';
      h.innerHTML = DAYS[d-1] + '<div class="wk">' + (d <= 5 ? '工作日' : '周末') + '</div>';
      grid.appendChild(h);
    }
    var cellMap = {};
    for (var k = 1; k <= maxSlot; k++) {
      var tl = document.createElement('div');
      tl.className = 'timecol';
      tl.innerHTML = '第' + (2*k-1) + '-' + Math.max(2*k, rowEnd[k] || 0) + '节';
      grid.appendChild(tl);
      for (var d2 = 1; d2 <= 7; d2++) {
        var c = document.createElement('div');
        c.className = 'cell' + (k % 2 === 0 ? ' alt' : '');
        grid.appendChild(c);
        cellMap[d2 + '_' + k] = c;
      }
    }

    addedList.forEach(function(item){
      var course = item.course, cls = item.cls, key = item.key;
      var col = colorOf[course.id];
      cls.sessions.forEach(function(sess){
        var kk = slotOf(sess.s);
        var cell = cellMap[sess.day + '_' + kk];
        if (!cell) return;
        var el = document.createElement('div');
        el.className = 'blk' + (conf.keys.has(key) ? ' conflict' : '');
        el.style.background = col.bg;
        el.style.color = col.c;
        el.style.borderColor = col.bd;
        el.dataset.key = key;
        var srcTag = KEY_TAGS[key] || '';
        el.innerHTML =
          '<div class="bh"><span class="nm">' + esc(course.short) + '</span>' +
          '<span class="wk-tag">' + esc(sess.wk) + '</span>' +
          '<button type="button" class="rm" title="移出我的课表">×</button></div>' +
          '<div class="te">[' + esc(cls.no) + '] ' + esc(cls.teacherShort) + (srcTag ? ' · ' + esc(srcTag) : '') + '</div>';
        el.title = course.name + ' [' + cls.no + '] ' + cls.teacher + '\\n' +
          sess.weeksText + ' ' + DAYS[sess.day-1] + ' 第' + sess.s + '-' + sess.e + '节' +
          (sess.place ? ' ' + sess.place : '') +
          (cls.cap != null ? '\\n课容量 ' + cls.cap : '') +
          (srcTag ? '\\n' + srcTag + '（系统里的状态，打开时自动载入课表）' : '') +
          '\\n点右上角 × 可移出课表';
        var rm = el.querySelector('.rm');
        rm.addEventListener('click', function(ev){
          ev.stopPropagation();
          removeKey(key);
        });
        cell.appendChild(el);
        blocks.push({ el: el, key: key, course: course, cls: cls, sess: sess });
      });
    });

    // 把发生冲突的格子外框标红 + 顶部加“时间冲突”小标签
    Object.keys(conf.cells).forEach(function(ck){
      var c = cellMap[ck];
      if (!c) return;
      c.classList.add('conflict-cell');
      if (!c.querySelector('.cell-flag')) {
        var flag = document.createElement('div');
        flag.className = 'cell-flag';
        flag.textContent = '⚠ 时间冲突';
        c.insertBefore(flag, c.firstChild);
      }
    });

    renderTtMsg(conf, addedList.length);
  }

  /* ---------- 左侧选课清单 ---------- */

  function renderFoot(conf){
    var parts = [];
    parts.push('课表中 <b>' + state.added.size + '</b> 个教学班');
    if (conf && conf.pairs.length) parts.push('<span class="cf">⚠ ' + conf.pairs.length + ' 处冲突</span>');
    else if (state.added.size) parts.push('<span class="ok">✓ 无时间冲突</span>');
    if (state.added.size) parts.push('点「✓ 已加入」可移出');
    $('pickInfo').innerHTML = parts.join(' · ');
  }

  function refreshPicker(){
    var scrollTop = pickBody.scrollTop;
    var kw = ($('pickSearch').value || '').trim().toLowerCase();
    var conf = computeConflicts(state.added);
    var html = '';

    DATA.tabs.forEach(function(t){
      var pair = tabColor[t.type].split('|');
      var open = kw ? true : !state.collapsed[t.type];
      var addedCount = 0, visibleCourses = 0, coursesHtml = '';
      // 体育课 / 校选课：按「与当前课表时间不冲突优先」排序
      var isSortTab = /^(TYKC|XGKC)$/i.test(t.type) || /体育|校选/.test(t.name || '');
      var doSort = isSortTab && state.added.size > 0;

      var items = [];
      t.courses.forEach(function(course){
        var baseText = (course.name + ' ' + course.code + ' ' + (course.cat || '') + ' ' + (course.nature || '')).toLowerCase();
        var clsText = course.classes.map(function(cl){ return (cl.no + ' ' + cl.teacher).toLowerCase(); }).join(' ');
        var courseMatch = !kw || baseText.indexOf(kw) >= 0;
        var anyClsMatch = !kw || clsText.indexOf(kw) >= 0;
        if (kw && !courseMatch && !anyClsMatch) return;
        var freeList = course.classes.map(function(cl, ci){
          var kk = course.id + '::' + ci;
          return state.added.has(kk) || conflictsFor(kk).length === 0;
        });
        items.push({ course: course, freeList: freeList, free: freeList.indexOf(true) >= 0 });
      });

      var okItems = [], badItems = [];
      if (doSort) {
        items.forEach(function(it){ (it.free ? okItems : badItems).push(it); });
        items = okItems.concat(badItems);
      }

      function itemHtml(it, blockedBlock){
        var course = it.course;
        visibleCourses++;
        var rows = '';
        var addedNos = [];
        var addedDescs = [];
        var idxOrder = course.classes.map(function(cl, ci){ return ci; });
        if (doSort) {
          idxOrder.sort(function(a, b){
            var fa = it.freeList[a] ? 0 : 1, fb = it.freeList[b] ? 0 : 1;
            return fa - fb || a - b;
          });
        }
        idxOrder.forEach(function(ci){
          var cl = course.classes[ci];
          var key = course.id + '::' + ci;
          var isAdded = state.added.has(key);
          var inConf = isAdded && conf.keys.has(key);
          var willConf = !isAdded && conflictsFor(key).length > 0;
          if (isAdded) {
            addedCount++;
            addedNos.push(cl.no);
            addedDescs.push('[' + cl.no + '] ' + cl.teacher);
          }

          var srcTag = KEY_TAGS[key];
          var flags = '';
          if (srcTag) flags += '<span class="cr-flag src" title="选课系统里当前的状态：' + esc(srcTag) + '（打开课表时自动载入）">✓ ' + esc(srcTag) + '</span>';
          if (isAdded) flags += '<span class="cr-flag added">已在课表</span>';
          if (inConf) flags += '<span class="cr-flag conf" title="与课表中其他课程时间冲突">⚠ 冲突</span>';
          if (willConf) flags += '<span class="cr-flag conf" title="加入后会与课表中已有课程时间冲突">加入会冲突</span>';
          else if (doSort && !isAdded) flags += '<span class="cr-flag ok" title="这个教学班与当前课表没有时间冲突">✓ 不冲突</span>';

          var times = cl.sessions.map(function(s){
            return '<span class="sess">' + DAY_SHORT[s.day-1] + ' 第' + s.s + '-' + s.e + '节<i>' + esc(s.wk) + '</i></span>';
          }).join('');
          var place = '';
          cl.sessions.forEach(function(s){ if (!place && s.place) place = s.place; });
          var meta = '容量 ' + (cl.cap != null ? esc(cl.cap) : '—') + ' · 已报 ' + esc(cl.v1 != null ? cl.v1 : 0) + (place ? ' · ' + esc(place) : '');
          var tip = cl.teacher + ' | ' + cl.sessions.map(function(s){
            return DAYS[s.day-1] + ' 第' + s.s + '-' + s.e + '节 ' + s.weeksText;
          }).join('；');

          rows += '<div class="cls-row' + (isAdded ? ' on' : '') + (inConf ? ' has-conf' : '') + '" data-key="' + esc(key) + '" title="' + esc(tip) + '">' +
            '<span class="cr-main">' +
              '<span class="cr-line1"><span class="no">[' + esc(cl.no) + ']</span><span>' + esc(cl.teacherShort) + '</span>' + flags + '</span>' +
              '<span class="cr-times">' + times + '</span>' +
              '<span class="cr-meta">' + meta + '</span>' +
            '</span>' +
            '<button type="button" class="cr-btn' + (isAdded ? ' added' : '') + '" title="' + (isAdded ? '点击移出课表' : '点击加入课表') + '">' +
              (isAdded ? '<span class="b-add">✓ 已加入</span><span class="b-rm">移出</span>' : '＋ 加入') +
            '</button>' +
          '</div>';
        });

        var sub = [course.code, course.credit ? course.credit + ' 学分' : '', course.cat, course.nature].filter(Boolean).join(' · ') || '—';
        var pickedBadge = '';
        if (addedNos.length === 1) {
          pickedBadge = '<span class="ci-picked" title="这门课已加入课表：' + esc(addedDescs[0]) + '">✓ 已选 [' + esc(addedNos[0]) + ']</span>';
        } else if (addedNos.length > 1) {
          pickedBadge = '<span class="ci-picked" title="这门课已加入课表的 ' + addedNos.length + ' 个教学班：' + esc(addedDescs.join('；')) + '">✓ 已选 ' + addedNos.length + ' 个班</span>';
        }
        return '<div class="course-item' + (blockedBlock ? ' blocked' : '') + '">' +
          '<div class="ci-name">' + esc(course.name) + pickedBadge + '</div>' +
          '<div class="ci-sub">' + esc(sub) + '</div>' + rows + '</div>';
      }

      if (doSort && items.length) {
        if (okItems.length) {
          var okTip = badItems.length ? '✓ 与当前课表时间不冲突 · ' + okItems.length + ' 门（已排在最上面）' : '✓ 全部与当前课表时间不冲突 · ' + okItems.length + ' 门';
          coursesHtml += '<div class="sort-sep ok">' + okTip + '</div>';
          okItems.forEach(function(it){ coursesHtml += itemHtml(it, false); });
        }
        if (badItems.length) {
          coursesHtml += '<div class="sort-sep bad">⚠ 与当前课表时间冲突 · ' + badItems.length + ' 门</div>';
          badItems.forEach(function(it){ coursesHtml += itemHtml(it, true); });
        }
      } else {
        items.forEach(function(it){ coursesHtml += itemHtml(it, false); });
      }

      if (kw && !visibleCourses) return;

      var badge = addedCount ? '<span class="inbadge">已加 ' + addedCount + '</span>' : '';
      var sortNote = isSortTab ? '<span class="sortnote" title="这个分类按「与当前课表时间不冲突优先」排序：不冲突的课程排在最上面，同一门课里不冲突的教学班也排在前面；加入或移出课程后会自动重新排序">不冲突优先</span>' : '';
      html += '<div class="cat-box' + (open ? ' open' : '') + '" data-tab="' + esc(t.type) + '">' +
        '<div class="cat-head">' +
          '<span class="dot" style="background:' + pair[0] + ';border:1px solid ' + pair[1] + '"></span>' +
          '<span class="nm">' + esc(t.name) + '</span>' +
          '<span class="cnt">' + t.courses.length + ' 门</span>' + sortNote + badge +
          '<span class="arrow">▶</span>' +
        '</div>' +
        '<div class="cat-body">' + (coursesHtml || '<div class="picker-empty">没有匹配的课程</div>') + '</div>' +
      '</div>';
    });

    if (!html) html = '<div class="picker-empty">没有匹配的课程，换个关键词试试</div>';
    pickBody.innerHTML = html;
    pickBody.scrollTop = scrollTop;
    renderFoot(conf);
  }

  /* ---------- 明细表（只列已加入课表的） ---------- */

  function renderDetail(){
    var body = $('detailBody');
    var kw = ($('detailSearch').value || '').trim().toLowerCase();
    var list = [];
    state.added.forEach(function(k){ if (CLS[k]) list.push(CLS[k]); });
    list.sort(function(a, b){ return a.order - b.order; });

    var html = '';
    var nRows = 0, nCourses = 0;
    var cSeen = {};
    list.forEach(function(item){
      var course = item.course, cls = item.cls;
      if (!cSeen[course.id]) { cSeen[course.id] = 1; nCourses++; }
      var searchText = (course.name + ' ' + course.code + ' ' + cls.no + ' ' + cls.teacher + ' ' + course.tabName).toLowerCase();
      if (kw && searchText.indexOf(kw) < 0) return;
      nRows++;
      var weeks = [], times = [], places = [];
      cls.sessions.forEach(function(s){
        var w = s.weeksText || '';
        if (weeks.indexOf(w) < 0) weeks.push(w);
        times.push(DAYS[s.day-1] + ' 第' + s.s + '-' + s.e + '节');
        places.push(s.place || '—');
      });
      var col = colorOf[course.id];
      var catText = [course.cat, course.nature].filter(Boolean).join(' / ') || '—';
      var srcLabel = KEY_TAGS[item.key] || '';
      var tabTag = (DATA.tabs.length > 1 || srcLabel) ? '<div class="hint" style="margin-top:2px">' + esc(srcLabel || course.tabName) + '</div>' : '';
      html += '<tr>' +
        '<td><span class="cname" style="color:' + col.c + '">' + esc(course.name) + '</span>' + tabTag + '</td>' +
        '<td><span class="code">' + esc(course.code || '—') + '</span></td>' +
        '<td>' + esc(course.credit || '—') + '</td>' +
        '<td>' + esc(catText) + '</td>' +
        '<td><span class="pill" style="background:' + col.bg + ';color:' + col.c + '">[' + esc(cls.no) + ']</span></td>' +
        '<td>' + esc(cls.teacher) + '</td>' +
        '<td>' + weeks.map(esc).join('<br>') + '</td>' +
        '<td>' + times.map(esc).join('<br>') + '</td>' +
        '<td>' + places.map(esc).join('<br>') + '</td>' +
        '<td>' + (cls.cap != null ? esc(cls.cap) : '—') + '</td>' +
        '<td>' + esc(cls.v1 != null ? cls.v1 : 0) + '</td>' +
      '</tr>';
    });
    if (!list.length) {
      html = '<tr><td colspan="11" style="text-align:center;color:#94a3b8;padding:22px">还没有课程加入课表，先在左侧点教学班右侧的「＋ 加入」</td></tr>';
    } else if (!nRows) {
      html = '<tr><td colspan="11" style="text-align:center;color:#94a3b8;padding:22px">没有匹配的课程</td></tr>';
    }
    body.innerHTML = html;
    $('detailCount').textContent = '（' + nCourses + ' 门课 · ' + list.length + ' 个教学班' + (kw && nRows ? '，筛选后 ' + nRows + ' 条' : '') + '）';
  }

  function renderMineHint(){
    var el = $('mineHint');
    if (!el) return;
    if (!AUTO_KEYS.length) { el.textContent = ''; return; }
    var on = 0;
    AUTO_KEYS.forEach(function(k){ if (state.added.has(k)) on++; });
    el.innerHTML = '已自动载入 <b>' + on + '</b> / ' + AUTO_KEYS.length + ' 个「已选上 / 预选」教学班';
  }

  function renderAll(){
    renderGrid();
    refreshPicker();
    renderDetail();
    renderMineHint();
  }

  /* ---------- 操作 ---------- */

  var btnReMine = $('btnReMine');
  if (btnReMine) btnReMine.addEventListener('click', function(){
    AUTO_KEYS.forEach(function(k){
      if (CLS[k]) { state.removedAuto.delete(k); state.added.add(k); }
    });
    persist();
    renderAll();
  });

  function removeKey(key){
    state.added.delete(key);
    if (AUTO_KEYS.indexOf(key) >= 0) state.removedAuto.add(key);
    persist();
    renderAll();
  }

  pickBody.addEventListener('click', function(e){
    var t = e.target;
    if (!t || !t.closest) return;
    var head = t.closest('.cat-head');
    if (head) {
      if (($('pickSearch').value || '').trim()) return;
      var box = head.parentNode;
      var tab = box.getAttribute('data-tab');
      state.collapsed[tab] = !state.collapsed[tab];
      refreshPicker();
      return;
    }
    var btn = t.closest('.cr-btn');
    var row = btn ? btn.closest('.cls-row') : t.closest('.cls-row');
    if (!row) return;
    var key = row.getAttribute('data-key');
    if (!CLS[key]) return;
    if (state.added.has(key)) {
      if (btn) removeKey(key); // 已加入：只有点按钮才移出，点行本身不误删
      return;
    }
    addKey(key);
  });
  $('pickSearch').addEventListener('input', function(){ refreshPicker(); });
  $('btnClearTt').addEventListener('click', function(){
    if (!state.added.size) return;
    if (!window.confirm('确定清空课表吗？会移除已加入的全部 ' + state.added.size + ' 个教学班（包括自动载入的已选上 / 预选课程；之后可以点「↻ 重新载入已选 / 预选」加回）。')) return;
    state.added = new Set();
    AUTO_KEYS.forEach(function(k){ state.removedAuto.add(k); });
    persist();
    renderAll();
  });
  $('detailSearch').addEventListener('input', renderDetail);

  /* ---------- 下载 / 打印 ---------- */

  var btnDownload = $('btnDownload');
  if (btnDownload) btnDownload.addEventListener('click', function(){
    var snap = $('xkSnapshotState');
    if (!snap) {
      snap = document.createElement('script');
      snap.type = 'application/json';
      snap.id = 'xkSnapshotState';
      document.body.appendChild(snap);
    }
    snap.textContent = JSON.stringify({ added: Array.from(state.added), removedAuto: Array.from(state.removedAuto) });
    var html = '<!DOCTYPE html>\\n' + document.documentElement.outerHTML;
    var blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    var bn = (DATA.batch && DATA.batch.name ? DATA.batch.name : '选课课表').replace(/[\\\\\\/:*?"<>|\\s]+/g, '_');
    a.download = '厦大' + bn + '课表.html';
    document.body.appendChild(a);
    a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  });
  var btnPrint = $('btnPrint');
  if (btnPrint) btnPrint.addEventListener('click', function(){ window.print(); });

  /* ---------- 倒计时 ---------- */
  var startMs = DATA.batch ? DATA.batch.startMs : null;
  var endMs = DATA.batch ? DATA.batch.endMs : null;
  function tick(){
    var el = $('cd');
    if (!el || startMs == null) return;
    var label = el.parentNode.querySelector('.cd-label');
    var now = Date.now();
    function fmt(diff, withDay){
      var d = Math.floor(diff / 86400000);
      var h = Math.floor((diff % 86400000) / 3600000);
      var m = Math.floor((diff % 3600000) / 60000);
      var s = Math.floor((diff % 60000) / 1000);
      return ((withDay && d) ? d + '天 ' : '') + (h < 10 ? '0' : '') + h + ' : ' + (m < 10 ? '0' : '') + m + ' : ' + (s < 10 ? '0' : '') + s;
    }
    if (now < startMs) {
      el.textContent = fmt(startMs - now, true);
      el.style.color = '#fff';
      if (label) label.textContent = '距开始还有';
    } else if (endMs != null && now < endMs) {
      el.textContent = fmt(endMs - now, true);
      el.style.color = '#bbf7d0';
      if (label) label.textContent = '选课进行中 · 距结束还有';
    } else {
      el.textContent = '已结束';
      el.style.color = '#e5e7eb';
      if (label) label.textContent = '选课时间';
    }
  }
  tick();
  setInterval(tick, 1000);

  loadState();
  applyAuto();
  renderAll();
})();`;

  // 上一行 PAGE_JS 里用到了 ${JSON.stringify(PALETTE)} —— 该字符串是在此处拼接的模板字面量，
  // 因此会被正确替换成调色板数组。其余部分不含模板插值。
})();
