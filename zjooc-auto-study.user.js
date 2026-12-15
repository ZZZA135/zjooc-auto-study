// ==UserScript==
// @name         在浙学 · 章节自动学习（跳过测试）
// @namespace    https://www.zjooc.cn/
// @version      2.1.1
// @description  自动遍历左侧全部章节：视频自动播放（直接设置倍速）、文档自动点“完成学习”；卡住时只在页面内重开播放器并回到原进度，绝不刷新整页/跳转；断点每 10 秒写入；支持调试模式。
// @author       You
// @match        https://www.zjooc.cn/ucenter/student/course/*
// @match        https://*.zjooc.cn/ucenter/student/course/*
// @icon         https://www.zjooc.cn/favicon.ico
// @updateURL    https://raw.githubusercontent.com/ZZZA135/zjooc-auto-study/main/zjooc-auto-study.user.js
// @downloadURL  https://raw.githubusercontent.com/ZZZA135/zjooc-auto-study/main/zjooc-auto-study.user.js
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @run-at       document-idle
// @noframes
// ==/UserScript==

/*
 * 使用说明
 * 1. 进入「我的课程 → 章节内容」，随便点开一节，等页面加载完成。
 * 2. 右上角出现面板「在浙学 · 自动学习」，点「开始」。
 * 3. 视频 → 播完自动下一个；文档/课件 → 自动点“完成学习”。
 * 4. 视频卡住时：脚本只在当前页面里重开播放器并回到原进度，不会刷新整页、不会跳走。
 * 5. 播放进度每 10 秒记一次断点；下次进课点「开始」会自动从断点继续，
 *    想手动回到断点也可以点面板上的「跳回断点」（纯页面内点击，不刷新）。
 * 6. 调试模式：面板勾选「调试模式（忽略完成状态，按未完成重跑）」后，
 *    脚本会把接口返回的“已完成/已学”状态全部当成未完成，从第一个任务开始重新走一遍
 *    （用来在一门已经刷完的课上模拟新用户/未完成环境；只影响脚本自己的筛选，不会改平台数据）；
 *    同时会在控制台 + 面板输出详细的定位过程，点「导出结构」会带上接口任务表、侧边栏路径映射、
 *    标签栏、视频状态等完整信息。
 *
 * v2.1.1：
 *   - 调试模式升级为“忽略完成状态”：在已经刷完的课程上，勾选调试模式后点「开始」，
 *     脚本会把接口返回的所有“已完成”任务都当作未完成，从第一个任务开始完整重跑一遍，
 *     用来模拟新用户/未完成环境排查问题（不改平台数据，只影响脚本筛选）；
 *   - 调试模式同时忽略旧断点、清空“点了会刷新”黑名单、清空跳过名单，尽量接近全新环境；
 *   - 进度条在调试模式下显示本轮模拟进度（从 0 开始）。
 *
 * v2.1.0：
 *   - 小节定位改为“章节路径 + 小节名 + 序号”联合识别：
 *     药理学这类课程中，小节名全都是通用的「课件」「视频」「学习要点」，
 *     只按名字匹配会永远停在第一个「视频」上；缓存键也改成包含章节路径，不再误判“已经在同一节”；
 *   - 侧边栏条目只取真正的叶子小节（li.el-menu-item），章节标题不再混入候选；
 *   - 移除所有测试/作业相关识别与跳过逻辑（在浙学章节里没有测试）；
 *   - 新增「调试模式」开关：详细定位日志 + 控制台输出；
 *   - 「导出结构」升级：调试模式下包含接口任务表、章节路径映射、全部标签页、视频/按钮状态等。
 *
 * v2.0.1：
 *   - 课件标签没有「讲课视频：」前缀时会漏掉（比如直接叫「血糖及其代谢物检测.mp4」）：
 *     现在会对整条课件标签栏做深度扫描，必要时点两下标签栏右箭头把卷起来的标签露出来；
 *   - 名字归一化会去掉 .mp4/.flv/.avi 等视频后缀；
 *   - 卡住时“轻推进度”最多 3 次，之后直接重建播放器（之前会无限轻推，
 *     那次 771 秒无进度就是这么耗出来的）。
 *
 * v2.0.0：
 *   - 教学录播视频也纳入：它们是 el-tabs 的标签（「教学录播视频-1」，没有冒号），
 *     以前只认 span.label 于是“看不见”，现在一起识别；
 *   - 课件标签只认名字对得上的，彻底删掉“按序号兜底”——之前它把 PDF 当成了教学录播，
 *     点错了「完成学习」；
 *   - 新增“点了会整页刷新”的黑名单：如果某次页面卸载前的最后一步是点某个课件，
 *     下次自动跳过它并提示，避免同样的刷新再来一次（点「清断点」可清空名单重试）；
 *   - 卡住重建播放器时先切到同节另一个课件再切回来，不再反复点同一个标签
 *     （就是这个动作把教学录播点出了整页刷新）；
 *   - 网速跟不上时自动临时降速（每次 ×0.75，最低 1.5x），少卡多播。
 *
 * v1.9.0（对着真实 DOM 修的）：
 *   - 小节被折叠时先展开它所在的章节，再点；不再拿“序号兜底”去点随便一个可见小节
 *     （之前正是因为侧边栏 16 个小节里有折叠项，兜底点到了错误的小节，右侧永远是别的课，
 *      表现就是“点开始后看起来没点小节 / 第一个视频被跳过”）；
 *   - 小节名找不到时不再静默乱点，直接报错并说明；
 *   - 课件标签改为按真实结构 span.label 识别（此前靠 i.iconfont 猜，还把“身份切换/帮助文档”混进来）；
 *   - 课件名按 li 兜底重点一次（Element UI 的点击监听在 li 上）；
 *   - 接口名带「大纲-3-1-NN101582-」前缀的 PDF 也能和「课件：xxx.pdf」对上；
 *   - 点小节后必须“目录里出现目标课件”才算切换成功，最后一次才放宽。
 *
 * v1.7.0：
 *   - 面板标题显示版本号，用来确认跑的是不是这一版（旧版没删干净会抢面板）；
 *   - 所有脚本点击改走 safeClick：拦掉 <a href> 默认跳转，杜绝“点一下整页重载回第一页”；
 *   - 日志写入 sessionStorage，页面若被刷新/跳转，回来后直接显示“上次刷新前最后一步”；
 *   - 「复制日志」按钮，方便把现场发出来；
 *   - 课件标签名对不上时不再瞎点 tab[0]，也不再计入“已完成”，避免跳过第一个视频。
 *
 * v1.6.0：
 *   - 删除全部 location.reload() / location.replace() 调用，脚本在任何情况下都不会刷新页面；
 *   - 删除刷新后“自动导航回断点”的逻辑（它会把页面反复弹回第一页）；
 *   - 卡住改为“页面内重开播放器 + 定位回原进度”的阶梯式恢复；
 *   - 断点改为持久化的进度记录，只影响「开始」时的处理顺序；
 *   - 用户手动点击页面时脚本自动让开 10 秒，不再和手动操作抢。
 *
 * 说明：本脚本只做“播放”和“点完成学习”这两个动作，不会伪造学习时长、不会提交假的进度数据。
 */

(function () {
  'use strict';

  /* ==================================================================
   *  0. 常量与配置
   * ================================================================== */
  const CONF_KEY = 'zja_conf_v2';
  const BREAK_KEY = 'zja_break_v2';
  const SKIP_KEY = 'zja_skipped_v2';
  // v1 的键：里面可能残留 active:true，会让旧逻辑反复跳页，启动时清掉
  const OLD_KEYS = ['zja_run_v1', 'zja_reloads_v1', 'zja_skipped_v1', 'zja_conf_v1'];

  const DEFAULT_CONF = {
    speed: 4,          // 播放倍速，脚本直接设置 video.playbackRate
    mute: true,        // 静音播放
    stuckSec: 20,      // 多少秒没进度判定为卡住
    contentWaitSec: 15,// 等待视频/完成学习按钮出现的秒数
    preBufferSec: 20,  // 缓冲余量恢复到多少秒才继续播（4倍速时 20 秒媒体时间≈5秒实际）
    lowBufferSec: 6,   // 缓冲余量低于多少秒就先暂停等缓冲
    verbose: false,    // 控制台详细日志
    debug: false       // 调试模式：忽略已完成状态（把所有任务当未完成重跑）+ 详细定位日志
  };

  const CHAPTER_SERVICES = [
    '/jxxt/api/course/courseStudent/getStudentCourseChapters',
    '/jxxt/api/course/courseStudent/v2/getStudentCourseChapters'
  ];

  // 卡住后在页面内重开播放器的最大尝试次数（超过就跳过这一节，交给下一轮）
  const STUCK_MAX = 3;
  // 检测到手动操作后，脚本让开多久
  const USER_HOLD_MS = 10000;
  // 版本号：显示在面板标题上，用来确认当前跑的是哪一版
  const VER = '2.1.1';
  // 日志落盘用（sessionStorage，刷新后还在，关标签页即清）
  const LOG_SKEY = 'zja_log_s';

  /* ==================================================================
   *  1. 小工具
   * ================================================================== */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const now = () => Date.now();

  function cleanText(t) {
    return String(t == null ? '' : t).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function norm(t) {
    return cleanText(t).replace(/[\s:：·、,，.。()（）【】\[\]-]/g, '');
  }
  function fmtTime(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const s = Math.floor(sec % 60), m = Math.floor(sec / 60) % 60, h = Math.floor(sec / 3600);
    const p = (n) => String(n).padStart(2, '0');
    return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
  }
  function clamp(n, a, b) { n = Number(n); if (isNaN(n)) n = a; return Math.min(b, Math.max(a, n)); }

  function gmGet(key, def) {
    try {
      let v;
      if (typeof GM_getValue === 'function') v = GM_getValue(key, null);
      else v = localStorage.getItem(key);
      if (v === null || v === undefined) return def;
      if (typeof v === 'string') {
        try { return JSON.parse(v); } catch (e) { return v; }
      }
      return v;
    } catch (e) { return def; }
  }
  function gmSet(key, value) {
    try {
      const s = JSON.stringify(value);
      if (typeof GM_setValue === 'function') GM_setValue(key, s);
      else localStorage.setItem(key, s);
    } catch (e) { /* ignore */ }
  }
  function gmDel(key) {
    try {
      if (typeof GM_deleteValue === 'function') GM_deleteValue(key);
      else if (typeof GM_setValue === 'function') GM_setValue(key, JSON.stringify(null));
      else localStorage.removeItem(key);
    } catch (e) { /* ignore */ }
  }

  /* ---------- 日志落盘：刷新后还能看到“刷新前最后一步” ---------- */
  function logStoreRead() {
    try { return JSON.parse(sessionStorage.getItem(LOG_SKEY) || 'null') || []; } catch (e) { return []; }
  }
  function logStoreWrite(arr) {
    try { sessionStorage.setItem(LOG_SKEY, JSON.stringify((arr || []).slice(-140))); } catch (e) { /* ignore */ }
  }
  function logStorePush(line) {
    const arr = logStoreRead();
    arr.push(line);
    logStoreWrite(arr);
  }
  function clockStr() {
    const d = new Date();
    return String(d.getHours()).padStart(2, '0') + ':' +
           String(d.getMinutes()).padStart(2, '0') + ':' +
           String(d.getSeconds()).padStart(2, '0');
  }
  // 页面被刷新 / 跳走时留个记号，回来后就能看到是谁干的
  function markUnload() {
    try {
      logStorePush(clockStr() + ' 【页面卸载】最后一步：' + (S.lastAction || '无') + ' ；URL=' + location.href);
    } catch (e) { /* ignore */ }
  }

  /* ---------- 安全点击：拦掉 <a href> 的默认整页跳转 ---------- */
  function safeClick(el, label) {
    if (!el) return false;
    S.lastAction = label || '点击元素';
    const opts = { bubbles: true, cancelable: true, view: window, button: 0 };
    try {
      // 有些组件把事件绑在 mousedown/mouseup 上，先补一下再发 click
      el.dispatchEvent(new MouseEvent('mousedown', opts));
      el.dispatchEvent(new MouseEvent('mouseup', opts));
    } catch (e) { /* ignore */ }
    try {
      el.dispatchEvent(new MouseEvent('click', opts));
      return true;
    } catch (e) {
      try { el.click(); return true; } catch (e2) { return false; }
    }
  }

  /* ==================================================================
   *  2. MD5（用于接口签名 signcheck）
   *  //<MD5_START>
   * ================================================================== */
  function md5(input) {
    const str = unescape(encodeURIComponent(String(input)));
    const K = [];
    for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
    const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
               5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
               4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
               6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];

    let h0 = 0x67452301, h1 = 0xefcdab89 | 0, h2 = 0x98badcfe | 0, h3 = 0x10325476;

    const len = str.length;
    const nWords = (((len + 8) >>> 6) + 1) * 16;
    const M = [];
    for (let i = 0; i < nWords; i++) M[i] = 0;
    for (let i = 0; i < len; i++) M[i >> 2] |= (str.charCodeAt(i) & 0xff) << ((i % 4) * 8);
    M[len >> 2] |= 0x80 << ((len % 4) * 8);
    const bits = len * 8;
    M[nWords - 2] = bits | 0;
    M[nWords - 1] = Math.floor(bits / 4294967296) | 0;

    for (let b = 0; b < nWords; b += 16) {
      let A = h0, B = h1, C = h2, D = h3;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; }
        else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
        else { F = C ^ (B | ~D); g = (7 * i) % 16; }

        const sum = (A + F + K[i] + M[b + g]) | 0;
        const rot = ((sum << S[i]) | (sum >>> (32 - S[i]))) | 0;
        const oldD = D;
        D = C;
        C = B;
        B = (B + rot) | 0;
        A = oldD;
      }
      h0 = (h0 + A) | 0;
      h1 = (h1 + B) | 0;
      h2 = (h2 + C) | 0;
      h3 = (h3 + D) | 0;
    }

    let hex = '';
    [h0, h1, h2, h3].forEach((v) => {
      for (let i = 0; i < 4; i++) hex += ((v >>> (i * 8)) & 0xff).toString(16).padStart(2, '0');
    });
    return hex;
  }
  //  //<MD5_END>

  /* ==================================================================
   *  3. 全局状态
   * ================================================================== */
  const conf = Object.assign({}, DEFAULT_CONF, gmGet(CONF_KEY, {}) || {});
  const saveConf = () => gmSet(CONF_KEY, conf);

  const S = {
    running: false,
    paused: false,
    manual: false,         // 手动“跳回断点”时也允许 DOM 操作
    courseId: null,
    tasks: [],
    marked: new Set(),     // 本次运行中确认完成的 key
    skipped: new Set(),    // 跳过（无内容/多次失败）
    attempts: new Map(),   // key -> 失败次数
    current: null,
    curSectionKey: null,
    userHoldUntil: 0,      // 用户手动操作中，脚本让开到这个时间点
    lastHoldLog: 0,        // 上一次“手动操作让开”日志时间，防止刷屏
    lastAction: '',        // 最近一次脚本动作（页面被刷新时用来定位元凶）
    lastPos: 0,            // 当前视频最后已知进度（秒）
    lastBreakSave: 0,
    prevVideoKey: '',
    holdBuffer: false,
    effRate: 0,
    videoEl: null,
    startAt: 0
  };

  /* ==================================================================
   *  4. 断点记录（只记录，不导航）
   * ================================================================== */
  function saveBreak(task, pos) {
    if (!task) return;
    const rec = {
      ts: now(),
      courseId: S.courseId || null,
      key: task.key || null,
      chapter: task.chapter || '',
      section: task.section || '',
      lesson: task.lesson || '',
      sectionIndex: task.sectionIndex != null ? Number(task.sectionIndex) : null,
      indexInSection: task.indexInSection != null ? Number(task.indexInSection) : null,
      pos: Math.max(0, Number(pos) || 0)
    };
    gmSet(BREAK_KEY, rec);
  }

  function loadBreak() {
    const b = gmGet(BREAK_KEY, null);
    if (!b || !b.ts || !b.section) return null;
    if (now() - Number(b.ts) > 24 * 3600 * 1000) return null;
    if (S.courseId && b.courseId && String(b.courseId) !== String(S.courseId)) return null;
    return b;
  }

  function clearBreak() { gmDel(BREAK_KEY); }

  function findTaskByBreak(list, bp) {
    if (!bp || !list || !list.length) return null;
    let t = null;
    if (bp.key) t = list.find((x) => x.key === bp.key);
    if (!t && bp.sectionIndex != null && bp.indexInSection != null) {
      t = list.find((x) => Number(x.sectionIndex) === Number(bp.sectionIndex) &&
                            Number(x.indexInSection) === Number(bp.indexInSection));
    }
    if (!t && bp.section && bp.lesson) {
      t = list.find((x) => norm(x.section) === norm(bp.section) && norm(x.lesson) === norm(bp.lesson));
    }
    if (!t && bp.lesson) t = list.find((x) => norm(x.lesson) === norm(bp.lesson));
    return t || null;
  }

  /* ==================================================================
   *  5. 接口：获取整门课的章节树
   * ================================================================== */
  function getCourseId() {
    const patterns = [
      /course\/study\/([A-Za-z0-9]+)/,
      /courseStudy\/([A-Za-z0-9]+)/,
      /[?&#]courseId=([A-Za-z0-9]+)/
    ];
    for (const re of patterns) {
      const m = location.href.match(re);
      if (m) return m[1];
    }
    return null;
  }

  function createTimeStamp() {
    const chars = 'ABCDEFGHJKMNPQRSTWXYZabcdefhijkmnprstwxyz2345678';
    let s = '';
    for (let i = 0; i < 32; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
    return s + now();
  }

  function signedHeaders() {
    const t = now();
    return { signcheck: md5(String(t) + 'gxpt_lanao'), timedate: String(t) };
  }

  async function fetchChapters() {
    const cid = S.courseId;
    if (!cid) return null;
    for (const svc of CHAPTER_SERVICES) {
      const time = createTimeStamp();
      const url = '/ajax?service=' + svc +
        '&params[pageNo]=1&params[courseId]=' + cid +
        '&params[urlNeed]=0&time=' + time + '&checkTimeout=true';
      try {
        const res = await fetch(url, { headers: signedHeaders(), credentials: 'include' });
        const txt = await res.text();
        if (!txt || !/^\s*[\[{]/.test(txt)) continue;
        const json = JSON.parse(txt);
        const data = json && json.data;
        if (Array.isArray(data) && data.length) return data;
        if (data && Array.isArray(data.list) && data.list.length) return data.list;
        if (json && json.message) log('章节接口返回：' + json.message, 'warn');
      } catch (e) {
        log('章节接口请求失败：' + e.message, 'warn');
      }
    }
    return null;
  }

  function flattenChapters(chapters) {
    const list = [];
    let sectionIndex = 0;
    (chapters || []).forEach((chapter, chapterIndex) => {
      const chapterName = cleanText(chapter.name != null ? chapter.name : chapter.title);
      (chapter.children || []).forEach((section) => {
        const sIdx = sectionIndex++;
        const sectionName = cleanText(section.name != null ? section.name : section.title);
        (section.children || []).forEach((lesson, lessonIndex) => {
          const lessonName = cleanText(lesson.name != null ? lesson.name : lesson.title);
          list.push({
            chapter: chapterName,
            chapterIndex,
            section: sectionName,
            lesson: lessonName,
            sectionIndex: sIdx,
            indexInSection: lessonIndex,
            resourceType: lesson.resourceType,
            learnStatus: Number(lesson.learnStatus || 0),
            id: lesson.id,
            key: sIdx + '#' + (lesson.id || lessonIndex)
          });
        });
      });
    });
    return list;
  }

  // 调试模式下忽略接口返回的“已完成/已学”状态，把所有任务都当作未完成重新走一遍
  // （只影响脚本自己的筛选；本轮的 S.marked 仍生效，避免同一轮里重复处理）
  const isDone = (t) => (conf.debug ? false : t.learnStatus >= 2) || S.marked.has(t.key);

  /* ==================================================================
   *  6. DOM 定位
   * ================================================================== */
  function ensureChapterPane() {
    const pane = document.querySelector('#pane-Chapter');
    if (!pane) return false;
    if (pane.offsetParent === null) {
      const tab = Array.from(document.querySelectorAll('.el-tabs__item, .el-menu-item'))
        .find((el) => norm(el.textContent) === '章节');
      if (tab) safeClick(tab, '点击「章节」标签页');
    }
    return true;
  }

  async function expandChapters() {
    for (let i = 0; i < 3; i++) {
      const subs = Array.from(document.querySelectorAll('#pane-Chapter li.el-submenu'));
      let clicked = 0;
      for (const li of subs) {
        if (li.classList.contains('is-opened')) continue;
        const title = li.querySelector('.el-submenu__title') || li.firstElementChild;
        if (title) { safeClick(title, '展开章节：' + cleanText(title.textContent)); clicked++; await sleep(250); }
      }
      await sleep(500);
      if (findSections().length) return true;
      if (!clicked) break;
    }
    return findSections().length > 0;
  }

  function findSections() {
    ensureChapterPane();
    const pane = document.querySelector('#pane-Chapter') || document;
    const items = [];
    const seenLi = new Set();

    // 真正的叶子小节是 li.el-menu-item；章节标题在 li.el-submenu > .el-submenu__title 里，不能再混进来
    let leaves = Array.from(pane.querySelectorAll('li.el-menu-item'));
    if (!leaves.length) {
      // 兼容没有 el-menu-item 类的平台改版
      leaves = Array.from(pane.querySelectorAll('span.of_eno'))
        .filter((s) => !(s.closest && s.closest('.el-submenu__title')))
        .map((s) => (s.closest ? s.closest('li') : null))
        .filter(Boolean);
    }
    leaves.forEach((li) => {
      if (seenLi.has(li)) return;
      seenLi.add(li);
      items.push(li);
    });

    return items.map((li, i) => {
      const el = li.querySelector('span.of_eno') || li;
      // 记录祖先章节路径（可能有多级），用于区分不同章里同名的「视频」「课件」
      const chapterPath = [];
      let p = li.parentElement;
      while (p) {
        if (p.classList && p.classList.contains('el-submenu')) {
          let title = null;
          try { title = p.querySelector(':scope > .el-submenu__title'); } catch (e) { title = null; }
          if (!title) title = p.querySelector('.el-submenu__title');
          if (title) chapterPath.unshift(cleanText(title.textContent));
        }
        p = p.parentElement;
      }
      const chapter = chapterPath.length ? chapterPath[chapterPath.length - 1] : '';
      return {
        el,
        li,
        name: cleanText(el.textContent),
        chapter,
        chapterPath,
        index: i,
        visible: el.getClientRects().length > 0
      };
    });
  }

  // 小节的唯一标识：章节路径 + 小节名 + 全局序号（解决「视频」「课件」重名）
  function sectionKey(sec) {
    return norm((sec.chapterPath || []).join('/')) + '|' + norm(sec.name) + '|' + sec.index;
  }

  // 把目标小节所属的所有折叠章节逐级展开
  async function openAncestors(li) {
    const parents = [];
    let p = li && li.parentElement;
    while (p) {
      if (p.classList && p.classList.contains('el-submenu')) parents.unshift(p);
      p = p.parentElement;
    }
    for (const sub of parents) {
      if (sub.classList.contains('is-opened')) continue;
      let title = null;
      try { title = sub.querySelector(':scope > .el-submenu__title'); } catch (e) { title = null; }
      if (!title) title = sub.querySelector('.el-submenu__title');
      if (title) {
        safeClick(title, '展开章节：' + cleanText(title.textContent));
        await sleep(600);
      }
    }
  }

  function isSectionActive(li) {
    if (!li || !li.classList) return false;
    return li.classList.contains('is-active');
  }

  // 按 章节名 + 小节名 + 序号 选出目标小节
  function resolveSection(sections, task) {
    const tSec = norm(task.section);
    const tCh = norm(task.chapter);
    if (!sections.length) return null;

    const nameMatch = (sec) => {
      const n = norm(sec.name);
      if (!tSec) return false;
      return n === tSec || (!!n && (n.includes(tSec) || tSec.includes(n)));
    };
    const chapterMatch = (sec) => {
      if (!tCh) return false;
      if (norm(sec.chapter) === tCh) return true;
      const path = sec.chapterPath || [];
      return path.some((c) => { const n = norm(c); return n === tCh || (!!n && (n.includes(tCh) || tCh.includes(n))); });
    };

    let nameCands = sections.filter(nameMatch);
    if (!nameCands.length) {
      // 小节名对不上（可能侧边栏显示被截断）：按序号兜底，但要求章节能对上
      const idx = Number(task.sectionIndex);
      if (idx >= 0 && idx < sections.length) {
        const byIdx = sections[idx];
        if (!tCh || chapterMatch(byIdx)) return byIdx;
      }
      return null;
    }
    if (nameCands.length === 1) return nameCands[0];

    // 重名（视频/课件）：先用章节路径过滤
    const chapterCands = nameCands.filter(chapterMatch);
    if (chapterCands.length) nameCands = chapterCands;
    if (nameCands.length === 1) return nameCands[0];

    // 同名同章还多个：用全局小节序号定位
    const idx = Number(task.sectionIndex);
    if (idx >= 0 && idx < sections.length) {
      const byIdx = sections[idx];
      if (nameCands.indexOf(byIdx) >= 0) return byIdx;
    }
    // 最后退回该章节内第一个匹配项
    return nameCands[0];
  }

  // 当前页面内容签名：用于判断点击小节后右侧是否真的变了
  function contentSignature() {
    const v = findVideo();
    const tabs = findLessonTabs().map((t) => t.raw).join('|');
    const btn = findCompleteButton();
    return (v ? videoKey(v) : '') + '#' + tabs + '#' +
      (btn ? cleanText(btn.textContent) + (btn.disabled ? '-d' : '-e') : '');
  }

  function tabLessonName(raw) {
    let s = cleanText(raw);
    s = s.split(/[：:]/).pop() || s;
    s = s.replace(/\s*(视频|文档|课件|PDF|pdf|PPT|ppt)\s*$/g, '').trim();
    s = s.replace(/\.(mp4|flv|avi|mov|wmv|mkv|m3u8)$/i, '').trim();
    return s;
  }

  // 去掉接口名字里的「大纲-3-1-NN101582-」前缀和文件后缀，方便和课件标签对上
  function looseName(s) {
    let t = cleanText(s);
    t = t.replace(/^大纲[-－]\d+[-－]\d+[-－][A-Za-z0-9]+[-－]/, '');
    t = t.replace(/\.(pdf|docx?|pptx?|xlsx?|zip|rar)$/i, '');
    t = t.replace(/\.(mp4|flv|avi|mov|wmv|mkv|m3u8)$/i, '');
    return norm(t);
  }

  // 任务名和课件标签是不是同一个东西
  function lessonMatches(task, tab) {
    const full = norm(task.lesson);
    const short = norm(tabLessonName(task.lesson));
    const loose = looseName(task.lesson);
    const raw = norm(tab.raw), nm = norm(tab.name);
    const lraw = looseName(tab.raw), lnm = looseName(tab.name);
    if (!!full && (raw.includes(full) || full.includes(nm))) return true;
    if (!!short && (nm.includes(short) || short.includes(nm))) return true;
    if (!!loose && (lraw.includes(loose) || loose.includes(lnm) || lnm.includes(loose))) return true;
    return false;
  }

  const NAV_TAB_TEXT = /^(章节内容|章节列表|章节|目录|课程目录|课程大纲|课程信息|课程详情|课程简介|课程公告|课程评价|课程讨论|课程资料|学习内容|学习记录|学习进度|成绩|讨论|笔记|评价|公告|返回|首页|个人中心|消息|设置|教学团队|教师介绍|课程介绍|学习指南)$/;

  function isNavTabText(text) {
    const t = cleanText(text);
    return !t || t.length > 120 || NAV_TAB_TEXT.test(t) || /返回章节|章节列表|学习记录|学习进度|成绩单|讨论区/.test(t);
  }

  function findLessonTabs() {
    const out = [];
    const add = (el) => {
      if (!el || out.indexOf(el) >= 0) return;
      // 侧边栏里的东西不是课件标签
      if (el.closest && el.closest('#pane-Chapter')) return;
      out.push(el);
    };

    for (const d of allDocs()) {
      // 真实结构：<span class="label"><i class="no-start iconfont icon-shipin"></i>讲课视频：xxx</span>
      for (const el of d.querySelectorAll('span.label')) {
        const t = cleanText(el.textContent);
        if (!isNavTabText(t)) add(el);
      }
      // 教学录播/普通标签是 el-tabs 的标签：<div class="el-tabs__item">教学录播视频-1</div>
      for (const el of d.querySelectorAll('.el-tabs__item')) {
        const t = cleanText(el.textContent);
        if (!isNavTabText(t)) add(el);
      }
    }

    // 只留最内层，再优先取可见的
    let list = out.filter((x) => !out.some((y) => y !== x && x.contains(y)));
    const visible = list.filter((el) => el.getClientRects().length > 0);
    if (visible.length) list = visible;

    return list.map((el, idx) => ({
      el,
      raw: cleanText(el.textContent),
      name: tabLessonName(el.textContent),
      index: idx
    }));
  }

  // 深度扫描课件标签栏：兼容「讲课视频：」「课件：」「教学录播视频-1」「血糖及其代谢物检测.mp4」等各种写法
  function findLessonTabsDeep() {
    const out = [];
    const seen = new Set();
    const push = (el) => {
      if (!el || seen.has(el)) return;
      if (el.closest && el.closest('#pane-Chapter')) return;
      const t = cleanText(el.textContent);
      if (isNavTabText(t)) return;
      seen.add(el);
      out.push({ el, raw: t, name: tabLessonName(t), index: out.length });
    };
    for (const d of allDocs()) {
      // 1) 含 span.label 的课件标签栏里的所有 li
      for (const bar of d.querySelectorAll('ul')) {
        if (!bar.querySelector('span.label')) continue;
        let items = [];
        try { items = Array.from(bar.querySelectorAll(':scope > li')); } catch (e) { items = []; }
        if (!items.length) items = Array.from(bar.children);
        items.forEach(push);
      }
      // 2) 所有 el-tabs__item（不管有没有前缀、有没有卷起来）
      for (const el of d.querySelectorAll('.el-tabs__item')) push(el);
    }
    return out;
  }

  function allDocs() {
    const docs = [document];
    for (const f of Array.from(document.querySelectorAll('iframe'))) {
      try { if (f.contentDocument) docs.push(f.contentDocument); } catch (e) { /* cross-origin */ }
    }
    return docs;
  }

  function findCompleteButton() {
    for (const d of allDocs()) {
      const btns = Array.from(d.querySelectorAll('button, .el-button, [role="button"]'));
      const hit = btns.find((b) => {
        const t = cleanText(b.textContent);
        return t && (t.includes('完成学习') || t === '已完成');
      });
      if (hit) return hit;
    }
    return null;
  }

  function findVideo() {
    for (const d of allDocs()) {
      const vids = Array.from(d.querySelectorAll('video'));
      if (vids.length) {
        const visible = vids.find((v) => v.getClientRects().length > 0);
        return visible || vids[0];
      }
    }
    return null;
  }

  function videoKey(v) {
    try {
      return v.currentSrc || v.src || (v.querySelector('source') && v.querySelector('source').src) || '';
    } catch (e) { return ''; }
  }

  // 当前播放位置往后还有多少秒的缓冲数据；-1 表示拿不到（直播/早期MSE）
  function bufferAhead(v) {
    try {
      const b = v.buffered;
      if (!b || b.length === 0) return -1;
      const t = v.currentTime;
      for (let i = 0; i < b.length; i++) {
        if (t >= b.start(i) - 0.2 && t <= b.end(i) + 0.2) {
          return Math.max(0, b.end(i) - t);
        }
      }
      return 0;
    } catch (e) { return -1; }
  }

  // 切换课件后，等播放器切到新的地址；避免误判成上一节的视频
  async function waitVideoReady(timeout) {
    const t0 = now();
    const prev = S.prevVideoKey;
    while (now() - t0 < timeout) {
      if (!S.running && !S.manual) return null;
      const v = findVideo();
      if (v) {
        const k = videoKey(v);
        if (!prev || now() - t0 > 6000 || (k && k !== prev)) return v;
      }
      await sleep(250);
    }
    return findVideo();
  }

  async function waitFor(fn, timeout, interval) {
    const t0 = now();
    interval = interval || 300;
    while (now() - t0 < timeout) {
      if (!S.running && !S.manual) return null;
      const v = fn();
      if (v) return v;
      await sleep(interval);
    }
    return fn() || null;
  }

  // 同时等待「视频出现」或「完成学习按钮出现」，谁先出现按谁的类型处理
  async function waitContent(timeout) {
    return (await waitFor(() => {
      const video = findVideo();
      if (video) return { video };
      const btn = findCompleteButton();
      if (btn) return { btn };
      return null;
    }, timeout, 250)) || {};
  }

  // 用户手动操作期间，脚本让开，不跟用户抢点击
  async function waitUserRelease() {
    while (S.running && now() < S.userHoldUntil) await sleep(300);
  }

  // 等视频可以跳转后，把进度定位到指定秒
  async function seekWhenReady(video, pos) {
    if (!video || !(pos > 1)) return false;
    const t0 = now();
    while (now() - t0 < 8000) {
      if (!video.isConnected) return false;
      const dur = isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      if (video.readyState >= 1 || dur > 0) {
        try {
          const target = dur > 2 ? Math.min(pos, dur - 1.5) : pos;
          video.currentTime = Math.max(0, target);
          return true;
        } catch (e) { /* 还没准备好，再等 */ }
      }
      await sleep(300);
    }
    return false;
  }

  /* ==================================================================
   *  7. 页面操作
   * ================================================================== */

  // 按 章节+小节 点击左侧小节，并确认右侧内容真的切换了
  async function openSection(task) {
    await waitUserRelease();
    let sections = findSections();
    if (!sections.length) {
      await expandChapters();
      sections = findSections();
    }
    if (!sections.length) return { ok: false, reason: '侧边栏没有读到小节节点' };

    let pick = resolveSection(sections, task);
    if (!pick) {
      dbg('定位失败：任务=' + task.chapter + ' / ' + task.section +
          '，侧边栏叶子=' + sections.slice(0, 12).map((s) => (s.chapterPath || []).join('/') + '>' + s.name).join(' | '));
      return { ok: false, reason: '找不到小节：' + task.chapter + ' / ' + task.section };
    }
    dbg('定位到小节：' + (pick.chapterPath || []).join(' > ') + ' > ' + pick.name + '（序号 ' + pick.index + '）');

    // 展开祖先章节
    await openAncestors(pick.li);
    if (pick.el.getClientRects().length === 0) {
      await openAncestors(pick.li);
      await sleep(300);
    }
    if (pick.el.getClientRects().length === 0) {
      return { ok: false, reason: '小节「' + pick.name + '」展开后仍然不可见' };
    }

    const key = sectionKey(pick);
    if (isSectionActive(pick.li)) {
      S.curSectionKey = key;
      dbg('目标小节已经是当前激活项，无需再点：' + key);
      return { ok: true, element: pick.el };
    }

    const beforeSig = contentSignature();
    const targets = [
      { el: pick.li, label: '（li）' },
      { el: pick.el, label: '（span）' },
      { el: (pick.li && pick.li.querySelector('a')) || pick.el, label: '（a）' }
    ];

    for (let attempt = 0; attempt < 3; attempt++) {
      await waitUserRelease();
      const t = targets[attempt] || targets[0];
      try { safeClick(t.el, '点击小节：' + (pick.chapter || '') + ' / ' + pick.name + t.label); } catch (e) { /* ignore */ }
      await sleep(700);
      if (await waitFor(() => isSectionActive(pick.li) || contentSignature() !== beforeSig, 6000)) {
        S.curSectionKey = key;
        dbg('小节已切换：' + key + ' active=' + isSectionActive(pick.li));
        return { ok: true, element: pick.el };
      }
      await sleep(400);
    }
    S.curSectionKey = null;
    return { ok: false, reason: '点击小节「' + pick.name + '」后右侧没有变化' };
  }

  async function openLesson(task) {
    await waitUserRelease();
    await waitFor(() => findLessonTabs().length > 0, 8000);
    const tabs = findLessonTabs();
    dbg('openLesson 任务「' + task.lesson + '」，当前标签 ' + tabs.length + ' 个：' +
        tabs.slice(0, 10).map((t) => t.raw).join(' | '));

    // 只认名字对得上的标签：绝不按序号瞎点（以前点错标签会把别的课件当成本任务）
    let pick = tabs.find((t) => lessonMatches(task, t)) || null;

    // 有些课件标签没有「讲课视频：」前缀（例如直接叫「血糖及其代谢物检测.mp4」），
    // 常规扫描会漏掉，这里再对整条课件标签栏做一次深度扫描
    if (!pick) {
      const deep = findLessonTabsDeep();
      pick = deep.find((t) => lessonMatches(task, t)) || null;
      if (pick) log('在标签栏里找到同名课件：' + pick.raw, 'info');
    }

    // 还可能被横向滚动藏起来了：点两下右箭头再扫一次
    if (!pick) {
      const next = document.querySelector('.el-tabs__nav-next');
      if (next && !(next.classList && next.classList.contains('is-disabled'))) {
        for (let i = 0; i < 2 && !pick; i++) {
          safeClick(next, '课件标签栏向右滚动');
          await sleep(500);
          pick = findLessonTabsDeep().find((t) => lessonMatches(task, t)) || null;
        }
      }
    }

    // 没有任何标签页时，可能是单视频/单文档的小节：直接使用当前内容
    if (!pick && !tabs.length && !findLessonTabsDeep().length) {
      const v = findVideo();
      const b = findCompleteButton();
      if (v || (b && !b.disabled)) {
        dbg('这一节没有独立标签页，直接使用当前内容：' + (v ? '视频' : '文档'));
        return { el: null, raw: task.lesson, name: task.lesson, single: true };
      }
    }

    if (!pick) {
      log('这一节里没有与任务同名的课件标签（现有：' +
          (tabs.length ? tabs.slice(0, 4).map((t) => t.raw).join(' | ') : '一个都没有') +
          (tabs.length > 4 ? ' …' : '') + '）', 'warn');
      const deep = findLessonTabsDeep();
      dbg('深度扫描标签 ' + deep.length + ' 个：' + deep.slice(0, 15).map((t) => t.raw).join(' | '));
      return null;
    }

    const cur = findVideo();
    const beforeKey = cur ? videoKey(cur) : '';
    S.prevVideoKey = beforeKey;
    safeClick(pick.el, '点击课件：' + pick.raw);
    await sleep(1000);

    // 播放器没换源 → 说明点击监听在 li 上，再点一次外层 li
    const nowV = findVideo();
    if (!nowV || videoKey(nowV) === beforeKey) {
      const li = (pick.el.closest && pick.el.closest('li')) || null;
      if (li && li !== pick.el) {
        safeClick(li, '点击课件(li)：' + pick.raw);
        await sleep(800);
      }
    }
    await waitFor(() => findVideo() || findCompleteButton(), conf.contentWaitSec * 1000);
    dbg('课件点击后：' + (findVideo() ? '已出现 video' : '未出现 video') +
        '，完成学习按钮=' + (findCompleteButton() ? '有' : '无'));
    return pick;
  }

  /* ==================================================================
   *  8. 视频播放（缓冲控制 + 卡顿判定，绝不刷新页面）
   * ================================================================== */
  let videoTicker = null;

  async function playVideo(task, video, startPos) {
    S.videoEl = video;
    S.holdBuffer = false;
    S.lastPos = Number(startPos) || 0;
    try { video.preload = 'auto'; } catch (e) { /* ignore */ }

    const rate = clamp(conf.speed, 1, 16);
    let rateNow = rate;              // 网络跟不上时会临时降速
    let holdCount = 0;               // 近期等缓冲次数，用来判断“是不是网速不够”
    S.effRate = rateNow;
    if (rate > 1.05) log('按 ' + rate + 'x 播放（脚本直接设置播放速率）', 'info');

    const apply = () => {
      try {
        if (conf.mute && !video.muted) video.muted = true;
        if (Math.abs(video.playbackRate - rateNow) > 0.05) video.playbackRate = rateNow;
      } catch (e) { /* ignore */ }
    };
    const kick = async () => {
      apply();
      if (video.paused) {
        try { await video.play(); } catch (e) {
          try { video.muted = true; await video.play(); } catch (e2) { /* 等下一次重试 */ }
        }
      }
    };

    if (S.lastPos > 2) {
      const okSeek = await seekWhenReady(video, S.lastPos);
      if (okSeek) log('从 ' + fmtTime(S.lastPos) + ' 处继续播放', 'info');
    }

    apply();
    await kick();

    const t0 = now();
    let lastPos = video.currentTime || 0;
    let lastMove = now();
    let stall = 0;
    let nudges = 0;
    let holdBuffer = false;
    let holdAt = 0;
    let holdTarget = 0;
    let holdAheadAt = 0;
    const duration = isFinite(video.duration) && video.duration > 0 ? video.duration : 0;

    clearInterval(videoTicker);
    videoTicker = setInterval(() => {
      if (!S.running || S.paused || S.holdBuffer) return;
      if (now() < S.userHoldUntil) return;   // 用户在手动操作，别抢
      const v = S.videoEl;
      if (!v) return;
      try {
        if (conf.mute && !v.muted) v.muted = true;
        if (Math.abs(v.playbackRate - rateNow) > 0.05) v.playbackRate = rateNow;
        if (v.paused && !v.ended) v.play().catch(() => {});
      } catch (e) { /* ignore */ }
    }, 2000);

    while (S.running) {
      if (S.paused) { await waitWhilePaused(); continue; }
      if (!video.isConnected) { S.lastPos = video.currentTime || lastPos; cleanup(); return 'redo'; }

      // 时长可能开始时还拿不到（MSE 源），这里每轮重新取一次
      const durLive = isFinite(video.duration) && video.duration > 0 ? video.duration : duration;
      const end = video.ended || (durLive > 0 && video.currentTime >= durLive - 0.8);
      if (end) {
        log('视频播放完成：' + fmtTime(durLive || video.currentTime), 'ok');
        S.lastPos = 0;
        cleanup();
        return 'ok';
      }
      const cap = (durLive ? (durLive / rateNow) * 1000 * 1.8 : 30 * 60 * 1000) + 180000;
      if (now() - t0 > cap) {
        log('这一节播放时间异常（可能是时长信息不准），先当作卡住处理', 'warn');
        S.lastPos = video.currentTime || lastPos;
        cleanup();
        return 'stuck';
      }

      apply();

      // —— 缓冲水位控制：余量不足就暂停等一会儿，别等它播到卡 ——
      const ahead = bufferAhead(video);
      const durNow = isFinite(video.duration) && video.duration > 0 ? video.duration : duration;
      const remain = durNow ? Math.max(0, durNow - (video.currentTime || 0)) : Infinity;
      if (!holdBuffer && ahead >= 0 && ahead < conf.lowBufferSec && remain > conf.lowBufferSec + 2 && !video.ended) {
        holdBuffer = true;
        holdAt = now();
        S.holdBuffer = true;
        holdTarget = Math.min(conf.preBufferSec, Math.max(conf.lowBufferSec + 3, remain - 1));
        holdAheadAt = ahead;
        try { video.pause(); } catch (e) { /* ignore */ }
        log('缓冲不足（余 ' + ahead.toFixed(1) + ' 秒），先暂停等缓冲', 'warn');

        // 连续几次都补不上 → 是网速跟不上，临时降速比一直卡着划算
        holdCount++;
        if (holdCount >= 3 && rateNow > 1.6) {
          rateNow = Math.max(1.5, Math.floor(rateNow * 0.75 * 4) / 4);
          S.effRate = rateNow;
          holdCount = 0;
          log('网速跟不上，临时把播放速度降到 ' + rateNow + 'x', 'warn');
          apply();
        }
      }
      if (holdBuffer) {
        updateVideoStatus(video.currentTime || 0, durNow);
        if (ahead >= 0 && ahead >= holdTarget) {
          holdBuffer = false;
          S.holdBuffer = false;
          lastPos = video.currentTime;
          lastMove = now();
          log('缓冲已补足（余 ' + ahead.toFixed(1) + ' 秒），继续播放', 'ok');
          try { await video.play(); } catch (e) { /* ignore */ }
        } else if (now() - holdAt > 6000 && ahead <= holdAheadAt + 0.5) {
          // 有些播放器暂停后就不再拉取数据，长时间干等没意义
          holdBuffer = false;
          S.holdBuffer = false;
          lastPos = video.currentTime;
          lastMove = now();
          log('暂停期间播放器没有继续缓冲，恢复播放', 'warn');
          try { await video.play(); } catch (e) { /* ignore */ }
        } else if (now() - holdAt > 15000) {
          holdBuffer = false;
          S.holdBuffer = false;
          lastPos = video.currentTime;
          lastMove = now();
          log('等缓冲超时，继续播放', 'warn');
          try { await video.play(); } catch (e) { /* ignore */ }
        } else {
          await sleep(1000);
          continue;
        }
      }

      const pos = video.currentTime || 0;
      S.lastPos = pos;
      if (now() - S.lastBreakSave > 10000) {
        S.lastBreakSave = now();
        saveBreak(task, pos);
      }

      if (Math.abs(pos - lastPos) > 0.15) {
        lastPos = pos;
        lastMove = now();
        stall = 0;
        updateVideoStatus(pos, durNow || duration);
      } else if (now() - lastMove > ((video.readyState < 3 || video.seeking) ? conf.stuckSec * 3 : conf.stuckSec) * 1000) {
        stall++;
        const idle = Math.round((now() - lastMove) / 1000);
        const buffering = video.readyState < 3 || video.seeking;
        log('视频卡住（' + idle + ' 秒无进度' + (buffering ? '，正在缓冲' : '') + '，第 ' + stall + ' 次）', 'warn');
        if (stall === 1 && nudges < 3) {
          nudges++;
          log('轻推一下进度，尝试重新缓冲（第 ' + nudges + '/3 次）', 'warn');
          try {
            video.play().catch(() => {});
            // 轻推一下进度，尝试触发重新缓冲
            if (duration > 1 && video.currentTime < duration - 2) {
              video.currentTime = video.currentTime + 0.6;
            }
          } catch (e) { /* ignore */ }
          // 这次跳是我们自己造成的，不能当成“有进度”，否则会一直软恢复
          lastPos = video.currentTime;
          lastMove = now();
          await sleep(3500);
          continue;
        }
        if (stall === 1) log('轻推 3 次都推不动了，直接重建播放器', 'warn');
        S.lastPos = video.currentTime || lastPos || 0;
        cleanup();
        return 'stuck';
      }

      if (video.paused && !video.ended && now() >= S.userHoldUntil) { await kick(); }
      await sleep(1000);
    }

    S.lastPos = video.currentTime || lastPos || S.lastPos || 0;
    cleanup();
    return 'abort';
  }

  function cleanup() {
    clearInterval(videoTicker);
    videoTicker = null;
    S.videoEl = null;
    S.holdBuffer = false;
  }

  async function waitWhilePaused() {
    if (S.videoEl) { try { S.videoEl.pause(); } catch (e) { /* ignore */ } }
    setStatus('已暂停', 'warn');
    while (S.paused && S.running) await sleep(500);
    if (S.running) setStatus('运行中', 'run');
  }

  /* ==================================================================
   *  9. 文档 / 课件
   * ================================================================== */
  async function completeDoc(btn) {
    if (!btn) return null;
    if (!/已完成/.test(cleanText(btn.textContent))) {
      try { if (btn.disabled) btn.disabled = false; } catch (e) { /* ignore */ }
      safeClick(btn, '点击「完成学习」');
      log('已点击“完成学习”', 'ok');
    } else {
      log('该课件已标记为完成', 'info');
    }
    await sleep(1200);
    return btn;
  }

  /* ==================================================================
   * 10. 跳过记录（持久化）
   * ================================================================== */
  function loadSkipped() {
    const store = gmGet(SKIP_KEY, null) || {};
    const rec = store[S.courseId || 'na'];
    const out = new Set();
    if (rec && rec.ts && now() - rec.ts < 3 * 3600 * 1000) (rec.keys || []).forEach((k) => out.add(k));
    return out;
  }
  function persistSkipped() {
    const store = gmGet(SKIP_KEY, null) || {};
    Object.keys(store).forEach((k) => {
      if (!store[k] || !store[k].ts || now() - store[k].ts > 3 * 3600 * 1000) delete store[k];
    });
    store[S.courseId || 'na'] = { ts: now(), keys: Array.from(S.skipped) };
    gmSet(SKIP_KEY, store);
  }
  function clearSkippedStore() {
    const store = gmGet(SKIP_KEY, null) || {};
    delete store[S.courseId || 'na'];
    gmSet(SKIP_KEY, store);
  }

  /* ---------- 「点了会导致整页刷新」的课件黑名单（自愈，防止反复刷新） ---------- */
  const DANGER_KEY = 'zja_danger_v1';
  function dangerStore() { return gmGet(DANGER_KEY, null) || {}; }
  function isDangerous(lesson) {
    const rec = dangerStore()[S.courseId || 'na'] || {};
    const t = rec[lesson];
    return !!t && now() - Number(t) < 6 * 3600 * 1000;
  }
  function markDangerous(lesson) {
    if (!lesson) return;
    const store = dangerStore();
    const ck = S.courseId || 'na';
    store[ck] = store[ck] || {};
    store[ck][lesson] = now();
    gmSet(DANGER_KEY, store);
  }
  function clearDangerous() {
    const store = dangerStore();
    delete store[S.courseId || 'na'];
    gmSet(DANGER_KEY, store);
  }
  // 从“上次刷新前的最后一步”里认出是哪个课件干的
  function harvestDanger(prevLog) {
    if (!prevLog || !prevLog.length) return;
    const line = prevLog.filter((l) => l.indexOf('【页面卸载】') >= 0 && l.indexOf('点击课件') >= 0).pop();
    if (!line) return;
    const m = line.match(/点击课件(?:[（(]li[）)])?：([^；;]+)/);
    const name = m ? m[1].trim() : '';
    if (!name) return;
    markDangerous(name);
    log('上次点「' + name + '」之后整页刷新了，已把它加入跳过名单（避免再刷新一次）', 'warn');
  }

  /* ==================================================================
   * 11. 卡住后的原地恢复（不刷新页面）
   * ================================================================== */
  async function rebuildPlayer(task, pos) {
    await waitUserRelease();
    let v = null;

    // 第一步：先切到同节的另一个课件，再切回来 —— 比反复点同一个标签更接近真实重建，
    // 也避免某些播放器（比如教学录播）被“重复点当前标签”触发整页刷新
    const tabs = findLessonTabs();
    const idx = tabs.findIndex((t) => lessonMatches(task, t));
    const pick = idx >= 0 ? tabs[idx]
      : (findLessonTabsDeep().find((t) => lessonMatches(task, t)) || null);
    const sibling = tabs.find((t, i) => i !== idx) || null;

    const before = findVideo();
    S.prevVideoKey = before ? videoKey(before) : '';

    if (pick && sibling) {
      safeClick(sibling.el, '重建前先切到：' + sibling.raw);
      await sleep(1200);
      safeClick(pick.el, '点回课件：' + pick.raw);
      await sleep(1200);
      v = await waitVideoReady(9000);
    } else if (pick) {
      safeClick(pick.el, '重开课件：' + pick.raw);
      await sleep(1500);
      v = await waitVideoReady(9000);
    }

    // 第二步：还不行，就切到相邻小节再切回来（逼平台重新路由，但不刷新页面）
    if (!v) {
      S.curSectionKey = null;
      const sections = findSections();
      const curSec = resolveSection(sections, task);
      const curIdx = curSec ? curSec.index : -1;
      // 找一个不是当前小节、也不是同名同章的相邻项
      const other = sections.length > 1
        ? sections[(curIdx + 1 + sections.length) % sections.length]
        : null;
      if (other && (!curSec || sectionKey(other) !== sectionKey(curSec))) {
        safeClick(other.li || other.el, '切到相邻小节：' + (other.chapter || '') + ' / ' + other.name);
        await sleep(1200);
      }
      S.curSectionKey = null;
      const sec = await openSection(task);
      if (sec.ok) {
        const tab = await openLesson(task);
        v = tab ? await waitVideoReady(9000) : findVideo();
      }
    }

    if (v && pos > 1) {
      await seekWhenReady(v, pos);
      log('播放器已重开，定位回 ' + fmtTime(pos), 'info');
    }
    return v || null;
  }

  /* ==================================================================
   * 12. 单个任务
   * ================================================================== */
  async function doTask(task) {
    S.current = task;
    setCurrent(task.chapter + ' / ' + task.section + ' / ' + task.lesson);
    log('开始：' + task.chapter + ' / ' + task.section + ' / ' + task.lesson, 'info');
    dbg('任务参数：type=' + task.resourceType + ' status=' + task.learnStatus +
        ' sectionIndex=' + task.sectionIndex + ' indexInSection=' + task.indexInSection +
        ' id=' + task.id + ' key=' + task.key);

    // 以前点它导致整页刷新的课件，先别碰
    if (isDangerous(task.lesson)) {
      log('跳过「' + task.lesson + '」：上次点它导致整页刷新（已记录）。这一节请在页面里手动点开看', 'warn');
      return 'skip';
    }

    const resumePos = Math.max(0, Number(task.resumePos) || 0);
    task.resumePos = 0;
    S.lastBreakSave = 0;
    saveBreak(task, resumePos);

    await waitUserRelease();
    const sec = await openSection(task);
    if (!sec.ok) { log(sec.reason, 'warn'); return 'fail'; }

    const tab = await openLesson(task);
    if (!tab) {
      log('该小节里找不到对应课件标签（页面里课件候选 ' + findLessonTabs().length +
          ' 个），跳过；可点「导出结构」发我排查', 'warn');
      return 'fail';
    }

    // 教学录播/录播 是另一个播放器，优先等视频出来
    const isRec = /^(教学录播|录播)/.test(task.lesson);

    // 按接口给的资源类型决定优先等什么：1=视频，其它=文档/课件
    let content = {};
    if (isRec || Number(task.resourceType) === 1) {
      const v = await waitVideoReady(Math.max(10, conf.contentWaitSec) * 1000);
      content = v ? { video: v } : await waitContent(8000);
    } else if (task.resourceType != null) {
      const b = await waitFor(() => findCompleteButton(), Math.max(8, conf.contentWaitSec) * 1000);
      content = b ? { btn: b } : await waitContent(8000);
    } else {
      content = await waitContent(Math.max(8, conf.contentWaitSec) * 1000);
    }

    if (content.video) {
      let pos = resumePos;
      let res = await playVideo(task, content.video, pos);
      let tries = 0;

      // 卡住 → 页面内重开播放器 → 回到原进度，循环最多 STUCK_MAX 次
      while ((res === 'stuck' || res === 'redo') && S.running && tries < STUCK_MAX) {
        tries++;
        pos = Math.max(S.lastPos || 0, pos);
        log('视频卡住，页面内恢复第 ' + tries + ' 次（重开播放器并回到 ' + fmtTime(pos) + '，不会刷新页面）', 'warn');
        const v2 = await rebuildPlayer(task, pos);
        if (!v2) { log('播放器还没回来，稍等再试', 'warn'); await sleep(2000); continue; }
        res = await playVideo(task, v2, pos);
      }

      if (!S.running) return 'abort';

      if (res !== 'ok') {
        log('这一节反复卡住，先跳过，等下一轮再试', 'warn');
        return 'fail';
      }

      S.lastPos = 0;
      S.marked.add(task.key);
      clearBreak();
      return 'ok';
    }

    if (content.btn) {
      const ok = await completeDoc(content.btn);
      if (!ok) return 'fail';
      S.marked.add(task.key);
      clearBreak();
      return 'ok';
    }

    if (isRec) {
      log('教学录播「' + task.lesson + '」已经点开，但页面上既没有 <video> 也没有“完成学习”按钮 ' +
          '→ 它的播放器可能不是标准 video，暂时跳过', 'warn');
      return 'skip';
    }
    log('既没有视频也没有“完成学习”按钮 → 视为其它内容，跳过', 'warn');
    return 'skip';
  }

  /* ==================================================================
   * 13. 手动跳回断点（纯页面内点击，不刷新、不跳转）
   * ================================================================== */
  async function jumpToBreakpoint() {
    if (S.running) { log('正在运行中，脚本会自动处理断点', 'info'); return; }
    const bp = loadBreak();
    if (!bp) { log('现在没有可用的断点记录', 'warn'); return; }

    const task = {
      chapter: bp.chapter || '',
      section: bp.section || '',
      lesson: bp.lesson || '',
      sectionIndex: bp.sectionIndex,
      indexInSection: bp.indexInSection,
      key: bp.key,
      resumePos: Number(bp.pos) || 0
    };

    S.manual = true;
    S.curSectionKey = null;
    setStatus('正在页面内定位断点…', 'warn');
    try {
      // 刚进课程页时侧边栏可能还没渲染，先等它出来（只等，不跳页）
      await waitFor(() => findSections().length > 0, 12000, 400);

      let sec = await openSection(task);
      if (!sec.ok) { await expandChapters(); sec = await openSection(task); }
      if (!sec.ok) { log(sec.reason, 'err'); setStatus('定位失败', 'err'); return; }

      const tab = await openLesson(task);
      if (!tab) { log('断点所在小节里找不到对应课件', 'err'); setStatus('定位失败', 'err'); return; }

      const v = await waitVideoReady(8000);
      if (v && task.resumePos > 1) await seekWhenReady(v, task.resumePos);

      setStatus('已定位到断点', 'done');
      log('已定位断点：' + task.section + ' / ' + task.lesson +
          (task.resumePos > 1 ? '（' + fmtTime(task.resumePos) + '）' : ''), 'ok');
    } finally {
      S.manual = false;
    }
  }

  /* ==================================================================
   * 14. 主流程
   * ================================================================== */
  async function loadChapters() {
    const chapters = await fetchChapters();
    if (!chapters) {
      log('章节接口没有返回数据（可能是登录失效或平台改版）', 'err');
      return null;
    }
    return chapters;
  }

  function updateProgress(tasks) {
    const done = tasks.filter(isDone).length;
    setProgress(done, tasks.length);
    return { done, total: tasks.length };
  }

  async function engine() {
    S.startAt = now();
    S.attempts = new Map();
    S.marked = new Set();
    S.skipped = loadSkipped();
    S.curSectionKey = null;
    S.lastPos = 0;

    setStatus('运行中', 'run');
    log('课程ID：' + S.courseId, 'info');
    if (conf.debug) {
      log('调试模式已开启：忽略平台返回的“已完成”状态，全部任务按未完成重新执行；忽略旧断点，从第一个任务开始（只影响脚本筛选，不改平台数据）', 'warn');
    }
    if (S.skipped.size) log('上次运行有 ' + S.skipped.size + ' 个课件被跳过，本次同样会跳过（点「开始」可重置）', 'warn');

    let pass = 0;
    while (S.running && pass < 3) {
      pass++;
      const chapters = await loadChapters();
      if (!chapters) {
        if (!S.running) break;
        await sleep(3000);
        continue;
      }

      const tasks = flattenChapters(chapters);
      S.tasks = tasks;

      const { done, total } = updateProgress(tasks);
      log('第 ' + pass + ' 轮：共 ' + total + ' 个学习任务，已完成 ' + done, 'info');

      let todo = tasks.filter((t) => !isDone(t) && !S.skipped.has(t.key));

      // 把“接口认为已完成 / 本轮待办”打出来，一眼就能看出为什么某个视频被跳过
      const apiDone = tasks.filter((t) => t.learnStatus >= 2);
      if (apiDone.length) {
        log('接口标记已完成 ' + apiDone.length + ' 个' + (conf.debug ? '（调试模式：将全部按未完成处理）' : '') + '：' +
            apiDone.slice(0, 3).map((t) => t.lesson).join('、') + (apiDone.length > 3 ? ' 等' : ''), 'info');
      }
      if (todo.length) {
        log('本轮顺序（前 5 个）：' + todo.slice(0, 5).map((t, i) => (i + 1) + '.' + t.lesson).join(' | '), 'info');
      }

      // 断点优先：上次停在哪一节，这一轮就先处理那一节（纯页面内点击，不跳页）
      // 调试模式模拟“全新未学”，忽略旧断点，从第一个任务开始
      const bp = conf.debug ? null : loadBreak();
      if (bp) {
        const target = findTaskByBreak(todo, bp);
        if (target) {
          target.resumePos = Number(bp.pos) || 0;
          todo = [target].concat(todo.filter((t) => t !== target));
          log('从断点继续：' + target.section + ' / ' + target.lesson +
              (target.resumePos > 1 ? '（' + fmtTime(target.resumePos) + '）' : ''), 'ok');
        } else {
          log('断点所在课件已不在待办里（可能已完成），从第一个未完成处继续', 'info');
          clearBreak();
        }
      }

      if (!todo.length) {
        const unhandled = tasks.filter((t) => !isDone(t) && S.skipped.has(t.key));
        if (unhandled.length) {
          log('有 ' + unhandled.length + ' 个内容无法自动处理（可能不是视频/文档）：' +
            unhandled.slice(0, 5).map((t) => t.lesson).join('、') + (unhandled.length > 5 ? ' 等' : ''), 'warn');
          finishRun('完成（' + unhandled.length + ' 个跳过）');
        } else {
          clearBreak();
          log('全部章节、全部课件均已完成 ✅', 'ok');
          finishRun('全部完成');
        }
        return;
      }

      for (const t of todo) {
        if (!S.running) return;
        if (S.paused) await waitWhilePaused();
        if (!S.running) return;
        await waitUserRelease();
        if (!S.running) return;

        const res = await doTask(t);
        if (res === 'abort' || !S.running) return;
        if (res === 'skip') { S.skipped.add(t.key); persistSkipped(); }
        if (res === 'fail') {
          const n = (S.attempts.get(t.key) || 0) + 1;
          S.attempts.set(t.key, n);
          if (n >= 3) {
            S.skipped.add(t.key);
            persistSkipped();
            log('连续 ' + n + ' 次没通过，先跳过「' + t.lesson + '」，继续后面的内容', 'warn');
          }
          S.curSectionKey = null;
        }
        if (res === 'ok') {
          updateProgress(S.tasks);
          const left = S.tasks.filter((x) => !isDone(x) && !S.skipped.has(x.key)).length;
          log('剩余未完成：' + left + ' 个', 'info');
        }
        await sleep(600);
      }

      // 每轮结束后重新拉一次状态
      await sleep(1500);
    }

    if (!S.running) return;

    const chapters = await loadChapters();
    if (chapters) {
      const tasks = flattenChapters(chapters);
      S.tasks = tasks;
      const left = tasks.filter((t) => !isDone(t));
      updateProgress(tasks);
      if (!left.length) { clearBreak(); log('全部章节、全部课件均已完成 ✅', 'ok'); finishRun('全部完成'); return; }
      log('仍有 ' + left.length + ' 个任务没通过：' + left.slice(0, 4).map((t) => t.lesson).join('、') + (left.length > 4 ? ' 等' : ''), 'warn');
    }
    finishRun('结束（有未完成任务）');
  }

  function finishRun(why) {
    S.running = false;
    S.paused = false;
    S.manual = false;
    S.videoEl = null;
    clearInterval(videoTicker);
    setStatus(why, 'done');
    setCurrent('-');
    if (why === '全部完成') clearBreak();
    log('已停止：' + why, why === '全部完成' ? 'ok' : 'warn');
  }

  function startRun() {
    if (S.running) return;
    S.courseId = S.courseId || getCourseId() || null;
    if (S.courseId) S.courseId = String(S.courseId);
    if (!S.courseId) {
      log('没有识别到课程ID，请先进入「我的课程 → 章节内容」并点开任意一节', 'err');
      setStatus('不在课程页', 'err');
      return;
    }
    // 断点属于别的课程就丢掉，避免把 A 课的位置拿到 B 课去用
    const bp0 = gmGet(BREAK_KEY, null);
    if (bp0 && bp0.courseId && String(bp0.courseId) !== S.courseId) clearBreak();
    S.running = true;
    S.paused = false;
    S.manual = false;
    S.userHoldUntil = 0;
    S.curSectionKey = null;
    engine();
  }

  function stopRun() {
    S.running = false;
    S.paused = false;
    S.manual = false;
    clearInterval(videoTicker);
    if (S.videoEl) { try { S.videoEl.pause(); } catch (e) { /* ignore */ } }
    S.videoEl = null;
    // 断点保留：下次点「开始」会从这里继续
    setStatus('已停止', 'idle');
    log('已停止。断点已保留，点「开始」会从上次位置继续', 'info');
  }

  /* ==================================================================
   * 15. 面板 UI
   * ================================================================== */
  const ui = {};

  function buildPanel() {
    const wrap = document.createElement('div');
    wrap.id = 'zja-panel';
    wrap.innerHTML = [
      '<div class="zja-head">',
      '  <span class="zja-logo">在浙学</span>',
      '  <span class="zja-title">章节自动学习</span>',
      '  <span class="zja-ver" title="面板版本号；如果这里不是 v2.1.1，说明还有旧脚本在抢面板">v2.1.1</span>',
      '  <span class="zja-dot" id="zja-dot"></span>',
      '  <button class="zja-fold" id="zja-fold" title="收起">—</button>',
      '</div>',
      '<div class="zja-body" id="zja-body">',
      '  <div class="zja-status" id="zja-status">状态：待启动</div>',
      '  <div class="zja-current" id="zja-current">当前：-</div>',
      '  <div class="zja-barwrap"><div class="zja-bar" id="zja-bar"></div></div>',
      '  <div class="zja-progress" id="zja-progress">已完成 0 / 0</div>',
      '  <div class="zja-video" id="zja-video"></div>',
      '  <div class="zja-btns">',
      '    <button class="zja-btn zja-btn-primary" id="zja-start">开始</button>',
      '    <button class="zja-btn" id="zja-pause">暂停</button>',
      '    <button class="zja-btn zja-btn-danger" id="zja-stop">停止</button>',
      '  </div>',
      '  <div class="zja-btns">',
      '    <button class="zja-btn" id="zja-jump" title="在页面内定位到上次断点，不刷新、不跳转">跳回断点</button>',
      '    <button class="zja-btn" id="zja-logcopy" title="把面板日志复制到剪贴板">复制日志</button>',
      '  </div>',
      '  <div class="zja-btns">',
      '    <button class="zja-btn" id="zja-dump" title="导出页面结构（诊断用，复制到剪贴板）">导出结构</button>',
      '    <button class="zja-btn" id="zja-clearbp" title="清除断点记录">清断点</button>',
      '  </div>',
      '  <div class="zja-settings">',
      '    <label>倍速 <input id="zja-speed" type="number" min="1" max="16" step="0.25"></label>',
      '    <label class="zja-check"><input id="zja-mute" type="checkbox"> 静音</label>',
      '    <label>卡顿判定 <input id="zja-stuck" type="number" min="8" max="120" step="1"> 秒</label>',
      '    <label>缓冲余量 <input id="zja-low" type="number" min="1" max="30" step="1"> 秒</label>',
      '    <label>补到 <input id="zja-pre" type="number" min="3" max="60" step="1"> 秒再播</label>',
      '    <label class="zja-check"><input id="zja-debug" type="checkbox"> 调试模式（忽略完成状态，按未完成重跑）</label>',
      '  </div>',
      '  <div class="zja-log" id="zja-log"></div>',
      '  <div class="zja-tip">支持章节视频、文档、教学录播；卡住时只在页面内重开播放器，不刷新、不跳走。只播放视频 / 点“完成学习”，不提交任何伪造进度。勾选「调试模式」会把平台标记已完成的任务也当作未完成重跑（用于在已学完的课上模拟未学环境，不改平台数据）并输出详细日志；点「导出结构」可复制完整诊断信息。</div>',
      '</div>'
    ].join('\n');
    document.body.appendChild(wrap);

    const style = document.createElement('style');
    style.textContent = `
#zja-panel{position:fixed;top:78px;right:14px;width:300px;z-index:99999;
  background:linear-gradient(160deg,rgba(24,28,38,.96),rgba(14,17,24,.96));
  color:#e9edf5;border:1px solid rgba(120,160,255,.25);border-radius:12px;
  box-shadow:0 12px 32px rgba(0,0,0,.45);font:13px/1.5 -apple-system,"Segoe UI","Microsoft YaHei",sans-serif;
  backdrop-filter:blur(8px);overflow:hidden}
#zja-panel.zja-mini{width:180px}
#zja-panel.zja-mini .zja-body{display:none}
.zja-head{display:flex;align-items:center;gap:8px;padding:9px 12px;background:rgba(255,255,255,.04)}
.zja-logo{font-size:11px;padding:1px 6px;border-radius:5px;background:#2d6cdf;color:#fff;letter-spacing:.5px}
.zja-title{flex:1;font-weight:600;font-size:13px}
.zja-ver{font-size:10px;color:#7ea0d8;border:1px solid rgba(126,160,216,.45);border-radius:5px;padding:0 4px}
.zja-dot{width:8px;height:8px;border-radius:50%;background:#8994a8}
.zja-dot.run{background:#37d67a;box-shadow:0 0 8px #37d67a}
.zja-dot.warn{background:#ffb020}
.zja-dot.err{background:#ff5c5c}
.zja-fold{background:transparent;border:0;color:#9aa6bd;cursor:pointer;font-size:14px;padding:0 2px}
.zja-body{padding:10px 12px 12px}
.zja-status{font-size:12px;color:#b9c4d8;margin-bottom:4px}
.zja-status.is-run{color:#7ee2a8}
.zja-status.is-done{color:#7ee2a8;font-weight:600}
.zja-status.is-err{color:#ff8a8a}
.zja-status.is-warn{color:#ffc861}
.zja-current{font-size:12px;color:#8c99b0;min-height:34px;word-break:break-all;margin-bottom:6px}
.zja-barwrap{height:5px;border-radius:5px;background:rgba(255,255,255,.08);overflow:hidden}
.zja-bar{height:100%;width:0;background:linear-gradient(90deg,#2d6cdf,#37d67a);transition:width .4s}
.zja-progress{font-size:12px;color:#b9c4d8;margin:6px 0 8px}
.zja-video{font-size:12px;color:#8c99b0;min-height:16px;margin-bottom:6px}
.zja-btns{display:flex;gap:8px;margin:6px 0}
.zja-btn{flex:1;padding:7px 0;border-radius:8px;border:1px solid rgba(255,255,255,.14);
  background:rgba(255,255,255,.06);color:#e9edf5;cursor:pointer;font-size:13px}
.zja-btn:hover{background:rgba(255,255,255,.13)}
.zja-btn-primary{background:#2d6cdf;border-color:#2d6cdf}
.zja-btn-primary:hover{background:#3b7bf0}
.zja-btn-danger{color:#ffb3b3}
.zja-btn:disabled{opacity:.45;cursor:not-allowed}
.zja-settings{display:flex;flex-wrap:wrap;gap:8px 10px;font-size:12px;color:#a9b4c8;
  border-top:1px solid rgba(255,255,255,.08);padding-top:8px;margin-top:4px}
.zja-settings input[type=number]{width:46px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);
  border-radius:5px;color:#e9edf5;padding:2px 4px}
.zja-settings label{display:flex;align-items:center;gap:4px}
.zja-log{margin-top:8px;height:112px;overflow:auto;background:rgba(0,0,0,.35);border-radius:8px;
  padding:6px 8px;font:11px/1.5 Consolas,Menlo,monospace;color:#9fb0c9}
.zja-log div{margin-bottom:2px;word-break:break-all}
.zja-log .ok{color:#7ee2a8}
.zja-log .warn{color:#ffc861}
.zja-log .err{color:#ff8a8a}
.zja-tip{font-size:11px;color:#6f7b90;margin-top:6px;line-height:1.5}`;
    document.head.appendChild(style);

    ui.panel = wrap;
    ui.body = wrap.querySelector('#zja-body');
    ui.dot = wrap.querySelector('#zja-dot');
    ui.status = wrap.querySelector('#zja-status');
    ui.current = wrap.querySelector('#zja-current');
    ui.bar = wrap.querySelector('#zja-bar');
    ui.progress = wrap.querySelector('#zja-progress');
    ui.video = wrap.querySelector('#zja-video');
    ui.logBox = wrap.querySelector('#zja-log');
    ui.start = wrap.querySelector('#zja-start');
    ui.pause = wrap.querySelector('#zja-pause');
    ui.stop = wrap.querySelector('#zja-stop');
    ui.jump = wrap.querySelector('#zja-jump');
    ui.clearbp = wrap.querySelector('#zja-clearbp');
    ui.speed = wrap.querySelector('#zja-speed');
    ui.mute = wrap.querySelector('#zja-mute');
    ui.stuck = wrap.querySelector('#zja-stuck');
    ui.low = wrap.querySelector('#zja-low');
    ui.pre = wrap.querySelector('#zja-pre');
    ui.debug = wrap.querySelector('#zja-debug');

    ui.speed.value = conf.speed;
    ui.mute.checked = !!conf.mute;
    ui.stuck.value = conf.stuckSec;
    ui.low.value = conf.lowBufferSec;
    ui.pre.value = conf.preBufferSec;
    ui.debug.checked = !!conf.debug;

    ui.speed.addEventListener('change', () => { conf.speed = clamp(ui.speed.value, 1, 16); saveConf(); });
    ui.mute.addEventListener('change', () => { conf.mute = ui.mute.checked; saveConf(); });
    ui.stuck.addEventListener('change', () => { conf.stuckSec = clamp(ui.stuck.value, 8, 120); saveConf(); });
    ui.low.addEventListener('change', () => { conf.lowBufferSec = clamp(ui.low.value, 1, 30); saveConf(); });
    ui.pre.addEventListener('change', () => { conf.preBufferSec = clamp(ui.pre.value, 3, 60); saveConf(); });
    ui.debug.addEventListener('change', () => {
      conf.debug = ui.debug.checked;
      saveConf();
      log('调试模式：' + (conf.debug
        ? '已开启（忽略接口的“已完成”状态，所有任务按未完成重跑；同时输出详细定位日志）'
        : '已关闭（恢复按接口学习状态跳过已完成内容）'), 'info');
      if (conf.debug) {
        log('提示：调试模式不会修改平台进度，只是脚本在本地把所有任务都当作未完成来重新走一遍；' +
            '点「开始」时会忽略旧断点、从第一个任务开始。', 'warn');
      }
    });

    ui.start.addEventListener('click', () => {
      ui.pause.textContent = '暂停';
      setStatus('启动中…', 'warn');
      // 手动点“开始”视为重新来过：清掉上次跳过的课件（断点保留，会从断点继续）
      clearSkippedStore();
      S.skipped = new Set();
      // 调试模式要模拟全新环境：连「点了会刷新」黑名单也清掉，否则有的课件会被直接跳过
      if (conf.debug) clearDangerous();
      startRun();
    });
    ui.pause.addEventListener('click', () => {
      if (!S.running) return;
      S.paused = !S.paused;
      ui.pause.textContent = S.paused ? '继续' : '暂停';
      if (!S.paused) setStatus('运行中', 'run');
    });
    ui.stop.addEventListener('click', () => {
      stopRun();
      ui.pause.textContent = '暂停';
    });
    ui.jump.addEventListener('click', () => { jumpToBreakpoint(); });
    ui.logcopy = wrap.querySelector('#zja-logcopy');
    ui.logcopy.addEventListener('click', () => { copyLog(); });
    ui.dumper = wrap.querySelector('#zja-dump');
    ui.dumper.addEventListener('click', () => { dumpStructure(); });
    ui.clearbp.addEventListener('click', () => {
      clearBreak();
      clearDangerous();
      clearSkippedStore();
      S.skipped = new Set();
      setStatus('断点/跳过名单已清除', 'idle');
      log('断点、跳过名单、以及「点了会刷新」的记录都清空了', 'info');
    });
    wrap.querySelector('#zja-fold').addEventListener('click', () => {
      wrap.classList.toggle('zja-mini');
    });
  }

  function setStatus(text, tone) {
    if (!ui.status) return;
    ui.status.textContent = '状态：' + text;
    ui.status.className = 'zja-status' + (tone ? ' is-' + tone : '');
    if (ui.dot) ui.dot.className = 'zja-dot' + (tone === 'run' ? ' run' : tone === 'err' ? ' err' : tone === 'warn' ? ' warn' : '');
  }
  function setCurrent(text) { if (ui.current) ui.current.textContent = '当前：' + text; }
  function setProgress(done, total) {
    if (!ui.progress) return;
    const p = total ? Math.round((done / total) * 100) : 0;
    ui.bar.style.width = p + '%';
    ui.progress.textContent = '已完成 ' + done + ' / ' + total + '（' + p + '%）';
  }
  function updateVideoStatus(pos, dur) {
    if (!ui.video) return;
    const v = S.videoEl;
    const ahead = v ? bufferAhead(v) : -1;
    ui.video.textContent = '▶ ' + fmtTime(pos) + ' / ' + (dur ? fmtTime(dur) : '未知') +
      ' · ' + (S.effRate || conf.speed) + 'x' + (ahead >= 0 ? ' · 已缓存 ' + ahead.toFixed(1) + 's' : '');
  }
  function log(msg, type) {
    if (conf.verbose) console.log('[ZJA]', msg);
    const stamp = clockStr() + ' ' + msg;
    try { logStorePush(stamp); } catch (e) { /* ignore */ }
    if (!ui.logBox) return;
    const line = document.createElement('div');
    line.className = type || '';
    line.textContent = stamp;
    ui.logBox.appendChild(line);
    while (ui.logBox.childNodes.length > 200) ui.logBox.removeChild(ui.logBox.firstChild);
    ui.logBox.scrollTop = ui.logBox.scrollHeight;
  }

  // 调试日志：只在「调试模式」下输出（面板 + 控制台）
  function dbg(msg, type) {
    if (!conf.debug) return;
    try { console.log('[ZJA-DEBUG]', msg); } catch (e) { /* ignore */ }
    log('[调试] ' + msg, type || 'info');
  }

  // 直接往日志框里写一行，不落盘（用于回显上次会话日志）
  function rawLog(text, cls) {
    if (!ui.logBox) return;
    const line = document.createElement('div');
    line.className = cls || '';
    line.textContent = text;
    ui.logBox.appendChild(line);
    ui.logBox.scrollTop = ui.logBox.scrollHeight;
  }

  // 上次页面被刷新/跳转时，把现场日志回显出来
  function restorePrevSessionLog() {
    const prev = logStoreRead();
    logStoreWrite([]);
    if (!prev.length) return prev;
    const unloadLine = prev.filter((l) => l.indexOf('【页面卸载】') >= 0).pop();
    if (!unloadLine) return prev;   // 只是上次浏览留下的日志，没有刷新，不回显
    setStatus('检测到上次页面被刷新', 'warn');
    log('—— 上次页面刷新过，以下是刷新前的现场记录 ——', 'warn');
    log('刷新起因：' + unloadLine.replace(/^\d\d:\d\d:\d\d\s*/, ''), 'err');
    prev.slice(-14).forEach((l) => rawLog('上次｜' + l, ''));
    log('如果“最后一步”是某个点击，说明那次点击引发了整页跳转，点「复制日志」发我即可定位', 'warn');
    return prev;
  }

  function copyText(text, okMsg) {
    const done = () => {
      setStatus(okMsg || '已复制到剪贴板', 'done');
      log(okMsg || '已复制到剪贴板', 'ok');
    };
    const fallback = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.top = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
        done();
      } catch (e) {
        log('复制失败，请手动选中复制（也可按 F12 看控制台）', 'err');
      }
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(fallback);
      } else fallback();
    } catch (e) { fallback(); }
  }

  function copyLog() {
    copyText(ui.logBox ? (ui.logBox.innerText || '') : '', '日志已复制，直接粘贴发出来即可');
  }

  /* ---------- 页面结构导出（诊断用） ---------- */
  function elDesc(el) {
    if (!el || !el.tagName) return 'null';
    let cls = '';
    try {
      if (typeof el.className === 'string' && el.className.trim()) {
        cls = '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.');
      }
    } catch (e) { /* ignore */ }
    return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + cls;
  }

  function ownText(el) {
    return cleanText(Array.from(el.childNodes)
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent).join(' '));
  }

  function skeleton(root, maxLines) {
    const out = [];
    (function walk(node, depth) {
      for (const c of Array.from(node.children)) {
        if (out.length >= maxLines) return;
        const own = ownText(c).slice(0, 36);
        out.push('  '.repeat(Math.min(depth, 7)) + elDesc(c) + (own ? ' «' + own + '»' : ''));
        if (depth < 6) walk(c, depth + 1);
      }
    })(root, 0);
    return out;
  }

  async function dumpStructure() {
    const L = [];
    const add = (s) => L.push(s);
    const D = !!conf.debug;

    add('[版本] v' + VER + ' 调试模式=' + D);
    add('[URL] ' + location.href);
    add('[课程ID] ' + (S.courseId || '未识别'));
    add('[页面标题] ' + document.title);
    add('[运行状态] running=' + S.running + ' curSection=' + (S.curSectionKey || '-'));

    const pane = document.querySelector('#pane-Chapter');
    add('[#pane-Chapter] ' + (pane ? elDesc(pane) + ' 显示=' + (pane.offsetParent !== null) : '没有'));

    // 叶子小节（带章节路径），这是脚本真正用来定位的列表
    const sections = findSections();
    add('[叶子小节] ' + sections.length + ' 个');
    sections.slice(0, D ? 80 : 12).forEach((s, i) => {
      add('  ' + (i + 1) + '. ' + (s.chapterPath || []).join(' > ') + ' > ' + s.name +
          (s.visible ? '' : '（折叠）') + (isSectionActive(s.li) ? '（当前）' : ''));
    });
    const rawSpans = Array.from(document.querySelectorAll('#pane-Chapter span.of_eno'));
    add('[#pane-Chapter span.of_eno 原始数量] ' + rawSpans.length + '（含章节标题）');

    const ifr = Array.from(document.querySelectorAll('iframe'));
    add('[iframe] ' + ifr.length + ' 个');
    ifr.forEach((f, i) => {
      let same = false, inner = '';
      try {
        same = !!f.contentDocument;
        if (same && f.contentDocument.body) inner = cleanText(f.contentDocument.body.innerText).slice(0, 80);
      } catch (e) { /* ignore */ }
      add('  iframe[' + i + '] src=' + String(f.getAttribute('src') || '').slice(0, 90) +
          ' 同源=' + same + (inner ? ' 文字«' + inner + '»' : ''));
    });

    // 课件标签
    const tabs = findLessonTabs();
    add('[课件标签候选] ' + tabs.length + ' 个');
    tabs.slice(0, D ? 40 : 12).forEach((t, i) => add('  ' + (i + 1) + '. ' + elDesc(t.el) + ' «' + t.raw + '»'));
    const deep = findLessonTabsDeep();
    add('[标签栏深度扫描] ' + deep.length + ' 个');
    deep.slice(0, D ? 40 : 12).forEach((t, i) => add('  深度' + (i + 1) + '. ' + elDesc(t.el) + ' «' + t.raw + '»'));
    const allTabItems = Array.from(document.querySelectorAll('.el-tabs__item'));
    add('[页面全部 .el-tabs__item] ' + allTabItems.length + ' 个：' +
        allTabItems.slice(0, D ? 30 : 10).map((e) => cleanText(e.textContent).slice(0, 30)).join(' | '));

    if (D) {
      add('[全部 span.label] ' + document.querySelectorAll('span.label').length + ' 个：' +
          Array.from(document.querySelectorAll('span.label')).slice(0, 30).map((e) => cleanText(e.textContent).slice(0, 40)).join(' | '));
      const subs = Array.from(document.querySelectorAll('#pane-Chapter li.el-submenu'));
      add('[章节 li.el-submenu] ' + subs.length + ' 个：');
      subs.slice(0, 30).forEach((li) => {
        const title = li.querySelector(':scope > .el-submenu__title');
        add('  ' + cleanText(title ? title.textContent : '') + ' opened=' + li.classList.contains('is-opened') +
            ' active=' + li.classList.contains('is-active'));
      });
    }

    const icons = Array.from(document.querySelectorAll('i[class*="icon"]')).slice(0, 15);
    add('[带icon的元素] 最多列前 15 个');
    icons.forEach((i, k) => {
      const p = i.parentElement;
      add('  ' + (k + 1) + '. class=' + (i.className || '') + ' → 父级 ' + elDesc(p) +
          ' «' + cleanText(p ? p.textContent : '').slice(0, 40) + '»');
    });

    const vids = Array.from(document.querySelectorAll('video'));
    add('[video] 数量=' + vids.length);
    const v = findVideo();
    if (v) {
      add('  当前 video: ' + elDesc(v) + ' 时长=' + (isFinite(v.duration) ? Math.round(v.duration) : '?') +
          's readyState=' + v.readyState + ' paused=' + v.paused + ' 进度=' + Math.round(v.currentTime || 0) + 's');
      try { add('  src=' + String(v.currentSrc || v.src || '').slice(0, 120)); } catch (e) { /* ignore */ }
    }
    const btns = Array.from(document.querySelectorAll('button, .el-button, [role="button"]')).filter((b) => {
      const t = cleanText(b.textContent);
      return t && (t.includes('完成学习') || t.includes('已完成'));
    });
    add('[完成学习按钮] ' + btns.length + ' 个：' +
        btns.slice(0, 5).map((b) => cleanText(b.textContent) + (b.disabled ? '(禁用)' : '') + (b.getClientRects().length ? '' : '(隐藏)')).join(' | '));
    const btn = findCompleteButton();
    add('[当前完成学习按钮] ' + (btn ? elDesc(btn) + ' «' + cleanText(btn.textContent) + '» disabled=' + btn.disabled : '没有'));

    // 找“讲课视频”这几个字到底落在哪个元素里
    let hit = null;
    try {
      for (const el of document.querySelectorAll('span, a, li, div, p, label, td')) {
        const own = ownText(el);
        if (own && own.indexOf('讲课视频') >= 0) {
          if (!hit || el.contains(hit)) hit = el;
        }
      }
    } catch (e) { /* ignore */ }
    if (hit) {
      add('[「讲课视频」所在元素] ' + elDesc(hit) + ' «' + cleanText(hit.textContent).slice(0, 50) + '»');
      const chain = [];
      let p = hit.parentElement, n = 0;
      while (p && n < 6) { chain.push(elDesc(p)); p = p.parentElement; n++; }
      add('  父级链: ' + chain.join(' < '));
      add('  父级结构（前 25 行）:');
      skeleton(hit.parentElement || document.body, 25).forEach((s) => add('  ' + s));
    }

    // 接口任务表 + 章节映射（调试模式下必列，方便看任务和侧边栏怎么对应）
    let tasks = S.tasks && S.tasks.length ? S.tasks : [];
    if (D) {
      try {
        const chapters = await fetchChapters();
        if (chapters) {
          const fresh = flattenChapters(chapters);
          if (!tasks.length) tasks = fresh;
          add('[接口章节树] ' + chapters.length + ' 章，' + fresh.length + ' 个任务');
          add('  章节名：' + chapters.slice(0, 30).map((c) => cleanText(c.name != null ? c.name : c.title)).join(' | '));
        }
      } catch (e) { add('[接口章节树] 获取失败：' + e.message); }
    }
    if (tasks.length) {
      add('[任务列表] ' + tasks.length + ' 个' + (D ? '' : '（前 10 个）'));
      tasks.slice(0, D ? 200 : 10).forEach((t, i) => {
        add('  ' + (i + 1) + '. [' + t.chapter + '] > [' + t.section + '] > [' + t.lesson + ']' +
            ' type=' + t.resourceType + ' status=' + t.learnStatus +
            ' sectionIndex=' + t.sectionIndex + ' indexInSection=' + t.indexInSection);
      });
    }

    add('[侧边栏结构（前 ' + (D ? 60 : 30) + ' 行）]');
    skeleton(pane || document.body, D ? 60 : 30).forEach((s) => add('  ' + s));

    if (D) {
      const err = Array.from(document.querySelectorAll('.el-message, .el-notification, .el-dialog')).slice(0, 5)
        .map((e) => cleanText(e.textContent).slice(0, 100));
      if (err.length) add('[弹窗/提示] ' + err.join(' | '));
    }

    const text = L.join('\n');
    try { console.log('[ZJA] 结构导出\n' + text); } catch (e) { /* ignore */ }
    log('结构已导出（' + L.length + ' 行），正在复制到剪贴板…', 'info');
    copyText(text, '结构已复制，直接粘贴发我');
  }

  /* ==================================================================
   * 16. 启动
   * ================================================================== */
  // 用户手动点页面（含侧边栏/课件标签/播放器）时，脚本先让开 10 秒，不跟人抢
  function installUserWatch() {
    document.addEventListener('click', (e) => {
      if (e.isTrusted !== true) return;
      const t = e.target;
      if (t && t.closest && t.closest('#zja-panel')) return;
      S.userHoldUntil = now() + USER_HOLD_MS;
      if (S.running && now() - S.lastHoldLog > 8000) {
        S.lastHoldLog = now();
        log('检测到手动操作，脚本先让开 10 秒（不会刷新页面）', 'warn');
      }
    }, true);

    // 脚本自己发的点击（isTrusted=false）如果落在 <a href> 上，拦掉默认的整页跳转
    document.addEventListener('click', (e) => {
      if (e.isTrusted) return;
      const t = e.target;
      if (!t || !t.closest) return;
      const a = t.closest('a[href]');
      if (!a) return;
      const href = a.getAttribute('href') || '';
      if (!href || /^javascript:/i.test(href)) return;
      e.preventDefault();
      log('已阻止一次脚本点击引发的整页跳转（href=' + href.slice(0, 60) + '）', 'warn');
    }, true);

    // 页面被刷新 / 跳走时留记号，回来后能直接看到“最后一步”
    window.addEventListener('beforeunload', markUnload, true);
    window.addEventListener('pagehide', markUnload, true);
  }

  function wipeOldState() {
    try { OLD_KEYS.forEach((k) => gmDel(k)); } catch (e) { /* ignore */ }
  }

  let bootTries = 0;

  function boot() {
    if (!document.body) return setTimeout(boot, 500);

    // 如果页面上已有面板：是本版（带版本号）就让位；是旧版就拆掉接管，避免旧的刷新逻辑继续生效
    const exist = document.getElementById('zja-panel');
    if (exist) {
      if (exist.querySelector('.zja-ver')) return;
      try { exist.remove(); } catch (e) { /* ignore */ }
    }
    if (window.__ZJA_ACTIVE__) {
      console.warn('[ZJA] 检测到本脚本有另一个实例已在运行，本实例退出（版本 ' + VER + '）');
      return;
    }
    bootTries++;

    // 章节侧边栏 / 课程ID / 学习页 URL —— 任一成立就挂面板；课程列表页不挂
    const hasPane = !!document.querySelector('#pane-Chapter');
    const cid = getCourseId();
    const courseUrl = /\/ucenter\/student\/course\//.test(location.href);
    const listPage = /\/course\/(list|my|index|all)(?:[/?#]|$)/.test(location.href);
    const ready = hasPane || !!cid || (courseUrl && !listPage && bootTries > 20);
    if (!ready) { setTimeout(boot, 1500); return; }

    window.__ZJA_ACTIVE__ = true;
    wipeOldState();
    S.courseId = cid;
    if (!S.courseId) {
      const bp = gmGet(BREAK_KEY, null);
      if (bp && bp.courseId) S.courseId = bp.courseId;
    }

    buildPanel();
    installUserWatch();
    setStatus('待启动', 'idle');
    log('脚本版本 v' + VER + '（面板标题右侧就是版本号）', 'info');
    const prevLog = restorePrevSessionLog();
    harvestDanger(prevLog);
    log('点「开始」后，将自动遍历左侧全部章节（本版本不会刷新页面）', 'info');

    const bp = loadBreak();
    if (bp) {
      setStatus('发现断点记录', 'warn');
      log('上次停在第 ' + (bp.section || '?') + ' 段「' + (bp.lesson || '?') + '」' +
          (Number(bp.pos) > 1 ? '（' + fmtTime(Number(bp.pos)) + '）' : '') +
          '，点「开始」从断点继续，或点「跳回断点」手动定位', 'info');
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(boot, 300));
  } else {
    setTimeout(boot, 300);
  }
})();