(function () {
  "use strict";
  var C = window.BOARD_CONFIG;
  // remember whether a saved session existed before supabase-js may drop an unrefreshable one
  var HAD_STORED = (function () { try { return Object.keys(localStorage).some(function (k) { return /^sb-.*-auth-token/.test(k); }); } catch (e) { return false; } })();
  var sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY, {
    db: { schema: "ops" },
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });
  var root = document.getElementById("root");

  var S = { user: null, member: null, projects: [], tasks: [], jobs: [], pending: [], feedback: [], decisions: [], project: "", nav: (location.hash === "#outreach" ? "outreach" : ""), timer: null, openTask: null, doneOpen: false, updated: null, view: (location.hash === "#outreach" ? "outreach" : "tasks"), outreach: null, outreachErr: "", pipeline: null, pipelineErr: "", ideaTitle: "", ideaBody: "", ideaProject: "", ideaErr: "", wOpen: new Set(), keyById: {}, outView: (function () { try { return localStorage.getItem("ops.outView") === "table" ? "table" : "pipeline"; } catch (e) { return "pipeline"; } })() };
  var COLS = [["todo", "К выполнению"], ["in_progress", "В работе"], ["review", "На проверке"], ["waiting_sultan", "Ждёт Султана"], ["waiting_client", "Ждёт клиента"], ["backlog", "Бэклог"], ["done", "Готово"]];
  var STATUSES = ["backlog", "todo", "in_progress", "review", "waiting_sultan", "waiting_client", "done", "canceled"];
  // Ideas are not a status (that enum cannot be extended here). source is already
  // loaded with the task and shown as plain text, so this value is the marker.
  var IDEA_SOURCE = "idea";
  function isIdea(t) { return !!(t && t.source === IDEA_SOURCE); }

  var PRIO_RU = { low: "низкий", normal: "обычный", high: "высокий", urgent: "срочно" };
  var OWNER_RU = { sultan: "Султан", ilyas: "Ильяс", kai: "Kai", pisar: "Писарь", scout: "Скаут", closer: "Клоузер", strateg: "Стратег", kreativ: "Креатив", abdulla: "Абдулла", claude_code: "Claude Code" };
  var STATUS_RU = { backlog: "бэклог", todo: "к выполнению", in_progress: "в работе", review: "на проверке", waiting_sultan: "ждёт Султана", waiting_client: "ждёт клиента", done: "готово", canceled: "отменено", queued: "в очереди", running: "выполняется", failed: "ошибка" };
  var VERDICT_RU = { approved: "принято", needs_changes: "нужны правки", error: "ошибка", comment: "комментарий" };
  function prio(p) { return p ? (PRIO_RU[p] || p) : "—"; }
  function who(k) {
    if (!k) return "—";
    if (OWNER_RU[k]) return OWNER_RU[k];
    if (S.member && S.member.member_key === k && S.member.display_name) return S.member.display_name;
    return k;
  }
  function st(x) { return x ? (STATUS_RU[x] || x) : "—"; }

  // ---- helpers (text only, never innerHTML)
  function el(tag, opts, kids) {
    var e = document.createElement(tag);
    opts = opts || {};
    if (opts.cls) e.className = opts.cls;
    if (opts.text != null) e.textContent = String(opts.text);
    if (opts.type) e.type = opts.type;
    if (opts.title) e.title = opts.title;
    if (opts.attr) for (var a in opts.attr) if (opts.attr[a] != null) e.setAttribute(a, String(opts.attr[a]));
    if (opts.on) for (var k in opts.on) e.addEventListener(k, opts.on[k]);
    (kids || []).forEach(function (c) { if (c) e.appendChild(c); });
    return e;
  }
  function badge(text, cls) { return el("span", { cls: "badge " + (cls || ""), text: text }); }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function trunc(s, n) { s = s == null ? "" : String(s); return s.length > n ? s.slice(0, n) + "…" : s; }
  function fmt(d) { if (!d) return "—"; var x = new Date(d); return isNaN(x) ? "—" : x.toLocaleString("ru-RU", { dateStyle: "short", timeStyle: "short" }); }
  function age(d) {
    if (!d) return "";
    var m = Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 60000));
    if (m < 60) return m + " мин";
    if (m < 1440) return Math.floor(m / 60) + " ч";
    return Math.floor(m / 1440) + " дн";
  }
  function pname(id) { var p = S.projects.find(function (x) { return x.id === id; }); return p ? (p.name || p.slug) : "—"; }
  function author() { return S.member ? (S.member.display_name || S.member.member_key) : "unknown"; }
  function safeUrl(u) { try { var x = new URL(String(u)); return (x.protocol === "http:" || x.protocol === "https:") ? x.href : null; } catch (e) { return null; } }
  function errMsg(e) { return (e && e.message) ? e.message : String(e); }

  // ---- plane-like presentation (display only; queries stay the same)
  function hueClass(text, prefix) {
    var h = 0, s = String(text || "");
    for (var i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) >>> 0;
    return prefix + (h % 8);
  }
  function mark() {
    return el("span", { cls: "mark", attr: { "aria-hidden": "true" } }, [el("span", { cls: "mark-a" }), el("span", { cls: "mark-b" })]);
  }
  function icon(name) {
    var ns = "http://www.w3.org/2000/svg";
    var s = document.createElementNS(ns, "svg");
    s.setAttribute("viewBox", "0 0 16 16");
    s.setAttribute("class", "ico");
    s.setAttribute("aria-hidden", "true");
    function add(tag, attrs) {
      var n = document.createElementNS(ns, tag);
      for (var k in attrs) n.setAttribute(k, attrs[k]);
      s.appendChild(n);
    }
    if (name === "user") {
      add("path", { fill: "currentColor", d: "M8 8.1a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z" });
      add("path", { fill: "currentColor", d: "M3.3 13.4c.45-2.2 2.3-3.4 4.7-3.4s4.25 1.2 4.7 3.4c.08.35-.2.7-.56.7H3.86c-.36 0-.64-.35-.56-.7z" });
    } else if (name === "inbox") {
      add("path", { fill: "currentColor", d: "M2.2 3.2h11.6v6.4l-2 2.2H4.2l-2-2.2V3.2zm3 6.3h5.6a1.8 1.8 0 0 1-3.6 0H5.2z" });
    } else if (name === "all") {
      add("rect", { fill: "currentColor", x: "2", y: "2", width: "5", height: "5", rx: "1" });
      add("rect", { fill: "currentColor", x: "9", y: "2", width: "5", height: "5", rx: "1" });
      add("rect", { fill: "currentColor", x: "2", y: "9", width: "5", height: "5", rx: "1" });
      add("rect", { fill: "currentColor", x: "9", y: "9", width: "5", height: "5", rx: "1" });
    } else if (name === "out") {
      add("path", { fill: "currentColor", d: "M3 4h6v2H5v6H3V4zm5 3h5.2L11 5.2 12.4 3.8 16 7.4 12.4 11 11 9.6l2.2-1.6H8V7z" });
    }
    return s;
  }
  function projectSlug(id) {
    var p = S.projects.find(function (x) { return x.id === id; });
    return (p && p.slug) ? p.slug : "task";
  }
  function projectMark(p) {
    var slug = p.slug || p.name || "?";
    var letter = String(p.name || slug).trim().charAt(0).toUpperCase() || "?";
    return el("span", { cls: "pmark " + hueClass(slug, "sw"), text: letter });
  }
  function buildKeys() {
    var groups = {};
    (S.tasks || []).forEach(function (t) {
      var k = t.project_id || "";
      (groups[k] || (groups[k] = [])).push(t);
    });
    S.keyById = {};
    Object.keys(groups).forEach(function (k) {
      groups[k].sort(function (a, b) {
        var c = String(a.created_at || "").localeCompare(String(b.created_at || ""));
        return c || String(a.id).localeCompare(String(b.id));
      });
      var prefix = projectSlug(k).toUpperCase();
      groups[k].forEach(function (t, i) { S.keyById[t.id] = prefix + "-" + (i + 1); });
    });
  }
  function taskCode(t) { return (t && S.keyById && S.keyById[t.id]) || "—"; }
  function inView(row) {
    if (!row) return false;
    if (S.nav === "project" && S.project) return row.project_id === S.project;
    return true;
  }
  function isMine(t) {
    if (!S.member || !t || !t.owner) return false;
    var o = String(t.owner).trim().toLowerCase();
    var k = String(S.member.member_key || "").trim().toLowerCase();
    var n = String(S.member.display_name || "").trim().toLowerCase();
    return (!!k && o === k) || (!!n && o === n);
  }
  function boardTasks() {
    return (S.tasks || []).filter(function (t) {
      if (t.parent_task_id) return false;
      if (!inView(t)) return false;
      if (S.nav === "mine" && !isMine(t)) return false;
      return true;
    });
  }
  function taskLabels(t) {
    var out = [];
    if (S.nav !== "project" && S.projects.length > 1) out.push(pname(t.project_id));
    if (t.week_label) out.push(String(t.week_label));
    if (isIdea(t)) out.push("идея");
    return out;
  }
  function shortDate(d) {
    if (!d) return "";
    var raw = String(d);
    var x = new Date(raw.length === 10 ? raw + "T00:00:00" : raw);
    return isNaN(x.getTime()) ? "" : x.toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
  }
  function statusPill(status) {
    return el("span", { cls: "pill st-" + (status || "backlog") }, [
      el("i", { cls: "sdot" }),
      el("span", { text: st(status) })
    ]);
  }
  function prioMark(p) {
    var k = p || "normal";
    return el("span", { cls: "prio pr-" + k, title: prio(k), attr: { "aria-label": prio(k) } }, [el("i"), el("i"), el("i")]);
  }
  function assigneeChip(t) {
    if (!t || !t.owner) return el("span", { cls: "who muted", text: "—" });
    var kind = t.owner_type === "agent" ? "Агент" : "Человек";
    return el("span", { cls: "who", title: kind + ": " + who(t.owner) }, [
      avatar(authorInfo(t.owner)),
      el("span", { cls: "who-name", text: who(t.owner) })
    ]);
  }
  function dateChip(t) {
    if (t && t.due_date) return el("span", { cls: "date due", text: shortDate(t.due_date), title: "Срок " + t.due_date });
    var src = t && (t.updated_at || t.created_at);
    var text = shortDate(src);
    if (!text) return el("span", { cls: "date muted", text: "—" });
    return el("span", { cls: "date", text: text, title: "Обновлено " + fmt(src) });
  }
  function labelsRow(t) {
    var labels = taskLabels(t);
    if (!labels.length) return null;
    return el("div", { cls: "labels" }, labels.map(function (lb) {
      return el("span", { cls: "label " + hueClass(lb, "lc") }, [el("i", { cls: "ldot" }), el("span", { text: lb })]);
    }));
  }
  function taskActivators(id) {
    return {
      click: function () { openDrawer(id); },
      keydown: function (e) {
        if (e.key === "Enter" || (e.key === " " && e.target === e.currentTarget)) {
          e.preventDefault();
          openDrawer(id);
        }
      }
    };
  }
  function layoutScope() {
    if (S.nav === "mine") return "mine";
    if (S.nav === "project" && S.project) return S.project;
    return "all";
  }
  function currentLayout() {
    var v = "";
    try { v = localStorage.getItem("ops.layout." + layoutScope()) || ""; } catch (e) {}
    if (v === "list" || v === "board") return v;
    return S.nav === "mine" ? "list" : "board";
  }
  function saveLayout(mode) {
    try { localStorage.setItem("ops.layout." + layoutScope(), mode); } catch (e) {}
    render();
  }
  function inboxCount() {
    var n = 0;
    (S.tasks || []).forEach(function (t) { if (inView(t) && t.status === "waiting_sultan" && !isIdea(t)) n++; });
    (S.pending || []).forEach(function (j) { if (inView(j)) n++; });
    return n;
  }
  function ensureNav() {
    if (S.view === "outreach") {
      if (canOutreach()) { S.nav = "outreach"; return; }
      S.view = "tasks";
    }
    if (S.nav === "mine" || S.nav === "inbox" || S.nav === "all") { S.project = ""; return; }
    if (S.nav === "project" && S.projects.some(function (p) { return p.id === S.project; })) return;
    if (S.projects.length === 1) { S.nav = "project"; S.project = S.projects[0].id; return; }
    S.nav = "all";
    S.project = "";
  }
  function leaveOutreachHash() {
    try { if (location.hash === "#outreach") history.replaceState(null, "", location.pathname + location.search); } catch (e) {}
  }
  function selectProject(id) {
    if (S.view === "tasks" && S.nav === "project" && S.project === id) return;
    S.view = "tasks";
    S.nav = "project";
    S.project = id;
    leaveOutreachHash();
    applyView();
    render();
    refresh();
  }
  function selectNav(name) {
    if (S.view === "tasks" && S.nav === name && !S.project) return;
    S.view = "tasks";
    S.nav = name;
    S.project = "";
    leaveOutreachHash();
    applyView();
    render();
    refresh();
  }

  // ---- session guard
  var EXPIRED = "Сессия истекла, войдите снова";
  var manualOut = false, expiring = false;
  function isAuthErr(e) {
    if (!e) return false;
    var c = String(e.code || ""), m = String(e.message || e);
    return c === "42501" || c === "PGRST301" || c === "PGRST302" || c === "PGRST303" || e.status === 401 ||
      /permission denied for schema ops/i.test(m) || /jwt expired/i.test(m) || /invalid jwt/i.test(m) || /refresh token/i.test(m);
  }
  // valid = there is a session whose access token the server still accepts (refreshing it if needed)
  async function hasValidSession() {
    try {
      var r = await sb.auth.getSession();
      var s = r.data && r.data.session;
      if (!s) return false;
      if (s.expires_at && s.expires_at * 1000 < Date.now() + 30000) {
        var rr = await sb.auth.refreshSession();
        if (rr.error || !(rr.data && rr.data.session)) return false;
      }
      var u = await sb.auth.getUser();
      return !u.error && !!(u.data && u.data.user);
    } catch (e) { return false; }
  }
  async function expire() {
    if (expiring) return; expiring = true;
    stopTimer(); S.member = null; S.user = null; closeDrawerSafe();
    try { await sb.auth.signOut({ scope: "local" }); } catch (e) {}
    try { Object.keys(localStorage).forEach(function (k) { if (/^sb-.*-auth-token/.test(k)) localStorage.removeItem(k); }); } catch (e) {}
    expiring = false;
    showLogin(EXPIRED);
  }
  // returns true if the error was an auth/session problem and the login form is now shown
  async function handleAuthErr(e) {
    if (!isAuthErr(e)) return false;
    if (await hasValidSession()) return false; // logged in, so it is a real "no access"
    await expire(); return true;
  }
  function closeDrawerSafe() { try { if (ui.drawer) closeDrawer(); } catch (e) {} }
  async function recheck() {
    if (!S.member || expiring) return;
    if (!(await hasValidSession())) return expire();
    if (!S.openTask && !cardsBusy() && !ideaTyping() && S.updated && Date.now() - S.updated > 60000) refresh();
  }
  sb.auth.onAuthStateChange(function (event, session) {
    // never await supabase calls inside this callback; defer instead
    if (event === "SIGNED_OUT") {
      if (manualOut || expiring) return;
      if (S.member) setTimeout(function () { expire(); }, 0);
    } else if (event === "TOKEN_REFRESHED" && session) {
      S.user = session.user;
    }
  });
  window.addEventListener("focus", function () { recheck(); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) recheck(); });

  // ---- login
  function showLogin(msg) {
    stopTimer(); clear(root);
    var email = el("input", { type: "email" }); email.placeholder = "Email"; email.autocomplete = "username";
    var pass = el("input", { type: "password" }); pass.placeholder = "Пароль"; pass.autocomplete = "current-password";
    var err = el("div", { cls: "err small", text: msg || "" });
    var btn = el("button", { cls: "primary", text: "Войти", type: "submit" });
    var form = el("form", { cls: "login", on: { submit: async function (ev) {
      ev.preventDefault(); btn.disabled = true; err.textContent = "";
      try {
        var r = await sb.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
        if (r.error) throw r.error;
        await boot();
      } catch (e) { err.textContent = "Ошибка входа: " + errMsg(e); }
      btn.disabled = false;
    } } }, [el("div", { cls: "login-brand" }, [mark(), el("h2", { text: "Ops Board" })]), email, pass, btn, err]);
    root.appendChild(form);
  }

  async function boot() {
    var r = await sb.auth.getSession();
    var session = r.data && r.data.session;
    var stored = HAD_STORED; HAD_STORED = false;
    if (!session) return stored ? expire() : showLogin();
    if (!(await hasValidSession())) return expire();
    session = (await sb.auth.getSession()).data.session;
    if (!session) return expire();
    S.user = session.user;
    var m = await sb.from("members").select("*").limit(1);
    if (m.error) { if (await handleAuthErr(m.error)) return; return showNoAccess("Ошибка: " + errMsg(m.error)); }
    var row = m.data && m.data[0];
    if (!row || row.active === false) return showNoAccess("Нет доступа");
    S.member = row;
    renderShell();
    await refresh();
    startTimer();
  }

  function showNoAccess(msg) {
    stopTimer(); clear(root);
    root.appendChild(el("div", { cls: "login" }, [
      el("div", { cls: "login-brand" }, [mark(), el("h2", { text: msg })]),
      el("button", { text: "Выйти", on: { click: signOut } })
    ]));
  }
  // scope "local": log out only this browser, never the user's other devices
  async function signOut() {
    manualOut = true; stopTimer(); S.member = null;
    try { await sb.auth.signOut({ scope: "local" }); } catch (e) {}
    manualOut = false; showLogin();
  }

  // ---- shell
  var ui = {};
  function renderShell() {
    clear(root);
    ui.navBox = el("nav", { cls: "nav", attr: { "aria-label": "Проекты" } });
    ui.kicker = el("span", { cls: "kicker", text: "Ops" });
    ui.title = el("h1", { cls: "crumb", text: "Задачи" });
    ui.switcher = el("div", { cls: "seg", attr: { role: "group", "aria-label": "Вид" } });
    ui.stamp = el("span", { cls: "muted small", text: "" });
    ui.err = el("div", { cls: "err", text: "" });
    var pw = el("input", { type: "password" }); pw.placeholder = "Новый пароль (≥12)"; pw.autocomplete = "new-password";
    var pwMsg = el("span", { cls: "small" });
    var pwForm = el("form", { cls: "pw hidden", on: { submit: async function (ev) {
      ev.preventDefault(); pwMsg.className = "small";
      if (pw.value.length < 12) { pwMsg.className = "small err"; pwMsg.textContent = "Минимум 12 символов"; return; }
      var r = await sb.auth.updateUser({ password: pw.value });
      if (r.error) { pwMsg.className = "small err"; pwMsg.textContent = errMsg(r.error); }
      else { pwMsg.textContent = "Пароль изменён"; pw.value = ""; }
    } } }, [pw, el("button", { text: "Сохранить", type: "submit" }), pwMsg]);
    var me = authorInfo(S.member && S.member.member_key);
    var side = el("aside", { cls: "side" }, [
      el("div", { cls: "brand" }, [mark(), el("div", {}, [el("div", { cls: "brand-name", text: "Ops" }), el("div", { cls: "brand-sub", text: "Задачи" })])]),
      ui.navBox,
      el("div", { cls: "side-foot" }, [
        el("div", { cls: "me" }, [
          avatar(me),
          el("div", { cls: "me-txt" }, [el("div", { cls: "me-name", text: author() }), el("div", { cls: "muted small", text: S.user.email || "" })])
        ]),
        el("div", { cls: "side-actions" }, [
          el("button", { type: "button", text: "Пароль", on: { click: function () { pwForm.classList.toggle("hidden"); } } }),
          el("button", { type: "button", text: "Выйти", on: { click: signOut } })
        ]),
        pwForm
      ])
    ]);
    ui.sultan = el("section"); ui.tasks = el("section"); ui.jobs = el("section"); ui.fb = el("section"); ui.dec = el("section");
    ui.drawer = el("div", { cls: "hidden" }); ui.drawer.id = "drawer";
    ui.taskView = el("div", {}, [ui.sultan, ui.tasks, ui.jobs, ui.fb, ui.dec]);
    ui.out = el("div");
    var workspace = el("div", { cls: "workspace" }, [
      el("header", { cls: "topbar" }, [
        el("div", { cls: "crumbs" }, [ui.kicker, el("span", { cls: "sep", text: "/" }), ui.title]),
        el("span", { cls: "sp" }),
        ui.switcher,
        ui.stamp,
        el("button", { type: "button", cls: "ghost", text: "Обновить", on: { click: function () { refresh(); } } })
      ]),
      el("main", { cls: "content" }, [ui.err, ui.taskView, ui.out])
    ]);
    var app = el("div", { cls: "app" }, [side, workspace]);
    root.appendChild(app);
    applyView();
    root.appendChild(ui.drawer);
  }

  // ---- data
  function canOutreach() {
    var m = S.member; if (!m) return false;
    return !!(m.all_projects || (m.allowed_project_slugs || []).indexOf("dream100") >= 0);
  }
  function setView(v) {
    if (v === "outreach" && !canOutreach()) v = "tasks";
    S.view = v;
    if (v === "outreach") S.nav = "outreach";
    else if (S.nav === "outreach") S.nav = "";
    try { history.replaceState(null, "", v === "outreach" ? "#outreach" : location.pathname + location.search); } catch (e) {}
    applyView(); refresh();
  }
  function applyView() {
    if (S.view === "outreach" && !canOutreach()) {
      S.view = "tasks";
      if (S.nav === "outreach") S.nav = "";
    }
    var o = S.view === "outreach";
    if (ui.taskView) ui.taskView.classList.toggle("hidden", o);
    if (ui.out) ui.out.classList.toggle("hidden", !o);
  }
  async function refreshOutreach() {
    ui.err.textContent = "";
    if (!(await hasValidSession())) return expire();
    var rr = await Promise.all([
      sb.rpc("outreach_overview"),
      sb.rpc("outreach_pipeline"),
      sb.from("projects").select("id,slug,name,client,status,notes").order("name")
    ]);
    var r = rr[0], q = rr[1], proj = rr[2];
    if (r.error && await handleAuthErr(r.error)) return;
    if (q.error && await handleAuthErr(q.error)) return;
    if (proj.error && await handleAuthErr(proj.error)) return;
    if (!proj.error) S.projects = proj.data || [];
    if (r.error) { S.outreach = null; S.outreachErr = (r.error.code === "42501") ? "Нет доступа к аутричу." : "Не удалось загрузить аутрич: " + errMsg(r.error); }
    else { S.outreach = r.data; S.outreachErr = ""; }
    if (q.error) { S.pipeline = null; S.pipelineErr = (q.error.code === "42501") ? "Нет доступа к воронке." : "Не удалось загрузить воронку: " + errMsg(q.error); }
    else { S.pipeline = q.data; S.pipelineErr = ""; }
    S.updated = new Date();
    ensureNav();
    renderNav();
    renderTop();
    renderOutreach();
  }
  async function refresh() {
    if (S.view === "outreach") return refreshOutreach();
    ui.err.textContent = "";
    if (!(await hasValidSession())) return expire();
    try {
      var pj = S.project;
      var qp = sb.from("projects").select("id,slug,name,client,status,notes").order("name");
      var qt = sb.from("tasks").select("*").order("sort_order", { ascending: true, nullsFirst: false }).order("created_at", { ascending: false }).limit(1000);
      var qj = sb.from("jobs").select("*").order("created_at", { ascending: false }).limit(20);
      var qpend = sb.from("jobs").select("*").eq("status", "queued").is("approved_at", null).order("created_at", { ascending: false }).limit(50);
      var qf = sb.from("feedback").select("*").order("created_at", { ascending: false }).limit(20);
      var qd = sb.from("decisions").select("*").order("decided_at", { ascending: false }).limit(20);
      if (pj) { qt = qt.eq("project_id", pj); qj = qj.eq("project_id", pj); qpend = qpend.eq("project_id", pj); qf = qf.eq("project_id", pj); qd = qd.eq("project_id", pj); }
      var res = await Promise.all([qp, qt, qj, qpend, qf, qd]);
      var failed = res.find(function (r) { return r.error; });
      if (failed) throw failed.error;
      S.projects = res[0].data || []; S.tasks = res[1].data || []; S.jobs = res[2].data || [];
      S.pending = res[3].data || []; S.feedback = res[4].data || []; S.decisions = res[5].data || [];
      S.updated = new Date();
      render();
    } catch (e) {
      if (await handleAuthErr(e)) return;
      ui.err.textContent = (e && e.code === "42501") ? "Нет доступа к этим данным." : "Не удалось загрузить данные: " + errMsg(e);
    }
  }
  function startTimer() {
    stopTimer();
    S.timer = setInterval(function () { if (!document.hidden && S.member && !S.openTask && !cardsBusy() && !ideaTyping()) refresh(); }, 60000);
  }
  function stopTimer() { if (S.timer) clearInterval(S.timer); S.timer = null; }
  function ideaTyping() {
    var a = document.activeElement;
    return !!(a && ui.tasks && ui.tasks.contains(a) && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT"));
  }

  // ---- render
  function renderNav() {
    // Projects listed here are only rows returned by ops.projects under RLS.
    clear(ui.navBox);
    function item(active, label, click, lead, tail) {
      return el("button", {
        type: "button",
        cls: "nav-item" + (active ? " on" : ""),
        attr: active ? { "aria-current": "page" } : null,
        on: { click: click }
      }, [lead || null, el("span", { cls: "nav-label", text: label }), tail || null]);
    }
    ui.navBox.appendChild(item(S.nav === "mine", "Мои задачи", function () { selectNav("mine"); }, icon("user")));
    var cnt = inboxCount();
    ui.navBox.appendChild(item(S.nav === "inbox", "Ждёт Султана", function () { selectNav("inbox"); }, icon("inbox"), cnt ? el("span", { cls: "count", text: String(cnt) }) : null));
    if (S.projects.length > 1) ui.navBox.appendChild(item(S.nav === "all", "Все проекты", function () { selectNav("all"); }, icon("all")));
    ui.navBox.appendChild(el("div", { cls: "nav-sec", text: "Проекты" }));
    if (!S.projects.length) ui.navBox.appendChild(el("div", { cls: "muted small nav-empty", text: "Нет видимых проектов" }));
    S.projects.forEach(function (p) {
      var on = S.nav === "project" && S.project === p.id;
      ui.navBox.appendChild(item(on, p.name || p.slug, function () { selectProject(p.id); }, projectMark(p)));
    });
    if (canOutreach()) {
      ui.navBox.appendChild(el("div", { cls: "nav-sec", text: "Ещё" }));
      ui.navBox.appendChild(item(S.nav === "outreach", "Аутрич", function () { setView("outreach"); }, icon("out")));
    }
  }
  function renderTop() {
    var name = "Задачи";
    if (S.nav === "mine") name = "Мои задачи";
    else if (S.nav === "inbox") name = "Ждёт Султана";
    else if (S.nav === "all") name = "Все проекты";
    else if (S.nav === "outreach") name = "Аутрич";
    else if (S.nav === "project") name = pname(S.project);
    ui.title.textContent = name;
    clear(ui.switcher);
    var show = S.view !== "outreach" && S.nav !== "inbox";
    ui.switcher.classList.toggle("hidden", !show);
    if (show) {
      var mode = currentLayout();
      [["list", "Список"], ["board", "Доска"]].forEach(function (x) {
        ui.switcher.appendChild(el("button", {
          type: "button",
          cls: "seg-btn" + (mode === x[0] ? " on" : ""),
          text: x[1],
          attr: { "aria-pressed": mode === x[0] ? "true" : "false" },
          on: { click: function () { saveLayout(x[0]); } }
        }));
      });
    }
    ui.stamp.textContent = S.updated ? "Обновлено " + S.updated.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) : "";
  }
  function render() {
    ensureNav();
    buildKeys();
    renderNav();
    renderTop();
    if (!S.projects.length) ui.err.textContent = "Нет видимых проектов (возможно, ограничено правами доступа).";
    else if ((ui.err.textContent || "").indexOf("Нет видимых проектов") === 0) ui.err.textContent = "";
    var inbox = S.nav === "inbox";
    var mine = S.nav === "mine";
    ui.sultan.classList.toggle("hidden", mine);
    ui.tasks.classList.toggle("hidden", inbox);
    ui.jobs.classList.toggle("hidden", mine || inbox);
    ui.fb.classList.toggle("hidden", mine || inbox);
    ui.dec.classList.toggle("hidden", mine || inbox);
    if (!mine) renderSultan(); else clear(ui.sultan);
    if (!inbox) renderTasks(); else clear(ui.tasks);
    if (!mine && !inbox) { renderJobs(); renderFeedback(); renderDecisions(); }
    else { clear(ui.jobs); clear(ui.fb); clear(ui.dec); }
  }

  // ---- «Ждёт Султана»: compact cards with quick answers
  function firstLine(s) {
    var ls = String(s || "").split(/\r?\n/).map(function (x) { return x.replace(/^[\s#>*\-•]+/, "").trim(); }).filter(Boolean);
    return ls[0] || "";
  }
  function cardsBusy() {
    var a = document.activeElement;
    if (a && a.closest && a.closest(".wcard")) return true;
    return [].some.call(document.querySelectorAll(".wcard input"), function (i) { return i.value.trim() !== ""; });
  }
  async function quickAnswer(t, kind, text, msgEl, btns) {
    var label = kind === "yes" ? "Да" : kind === "no" ? "Нет" : "";
    if (!label && !text) { msgEl.className = "small err"; msgEl.textContent = "Напишите ответ."; return; }
    var body = label ? (label + (text ? ". " + text : "")) : text;
    btns.forEach(function (b) { b.disabled = true; });
    msgEl.className = "small muted"; msgEl.textContent = "Сохраняю…";
    try {
      if (!(await hasValidSession())) return expire();
      var f = await sb.from("feedback").insert({ task_id: t.id, author: author(), verdict: kind === "yes" ? "approved" : "comment", text: "Ответ: " + body });
      if (f.error) throw f.error;
      var u = await sb.from("tasks").update({ status: "todo" }).eq("id", t.id).eq("status", "waiting_sultan").select("id");
      if (u.error) throw u.error;
      if (!u.data || !u.data.length) throw new Error("Ответ сохранён, но статус не сменился (задачу уже кто-то двинул?)");
      S.wOpen.delete(t.id);
      await refresh();
    } catch (e) {
      if (await handleAuthErr(e)) return;
      btns.forEach(function (b) { b.disabled = false; });
      msgEl.className = "small err"; msgEl.textContent = "Ошибка: " + errMsg(e);
    }
  }
  function waitCard(t) {
    var open = S.wOpen.has(t.id);
    var q = firstLine(t.body) || firstLine(t.result) || "Подробности внутри";
    var inp = el("input", { type: "text" }); inp.placeholder = "Короткий ответ (необязательно для Да/Нет)"; inp.maxLength = 2000;
    var msg = el("div", { cls: "small" });
    var bAns = el("button", { cls: "primary", text: "Ответить" });
    var bYes = el("button", { cls: "yes", text: "Да" });
    var bNo = el("button", { cls: "no", text: "Нет" });
    var btns = [bAns, bYes, bNo, inp];
    bAns.addEventListener("click", function () { quickAnswer(t, "text", inp.value.trim(), msg, btns); });
    bYes.addEventListener("click", function () { quickAnswer(t, "yes", inp.value.trim(), msg, btns); });
    bNo.addEventListener("click", function () { quickAnswer(t, "no", inp.value.trim(), msg, btns); });
    inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); bAns.click(); } });
    var det = el("div", { cls: "wdet" + (open ? "" : " hidden") }, [
      t.body ? el("div", { cls: "pre small", text: t.body }) : null,
      t.result ? el("div", { cls: "pre small" }, [el("strong", { text: "Результат: " }), document.createTextNode(t.result)]) : null,
      el("div", { cls: "row" }, [el("button", { text: "Открыть задачу", on: { click: function () { openDrawer(t.id); } } })])
    ]);
    var tog = el("button", { cls: "link", text: open ? "Свернуть ▴" : "Подробнее ▾", on: { click: function () {
      var o = !S.wOpen.has(t.id); if (o) S.wOpen.add(t.id); else S.wOpen.delete(t.id);
      det.classList.toggle("hidden", !o); tog.textContent = o ? "Свернуть ▴" : "Подробнее ▾";
    } } });
    var c = el("div", { cls: "wcard" }, [
      el("div", { cls: "wtop" }, [badge(pname(t.project_id), "chipP"), el("span", { cls: "muted small", text: (t.owner ? who(t.owner) + " · " : "") + age(t.updated_at || t.created_at) })]),
      el("div", { cls: "t", text: t.title }),
      el("div", { cls: "wq", text: q }),
      tog, det,
      el("div", { cls: "wans" }, [inp, el("div", { cls: "row" }, [bAns, bYes, bNo])]),
      msg
    ]);
    c.dataset.task = t.id;
    return c;
  }
  function renderSultan() {
    var n = ui.sultan; clear(n);
    var ts = S.tasks.filter(function (t) { return inView(t) && t.status === "waiting_sultan" && !isIdea(t); });
    var pending = S.pending.filter(inView);
    var cnt = ts.length + pending.length;
    n.appendChild(el("h2", { cls: "wh" }, [el("span", { text: "Ждёт Султана" }), cnt ? el("span", { cls: "count", text: String(cnt) }) : null]));
    if (!ts.length && !pending.length) n.appendChild(el("div", { cls: "muted", text: "Ничего не ждёт." }));
    var live = {}; ts.forEach(function (t) { live[t.id] = 1; });
    S.wOpen.forEach(function (id) { if (!live[id]) S.wOpen.delete(id); });
    if (ts.length) { var g = el("div", { cls: "wgrid" }); ts.forEach(function (t) { g.appendChild(waitCard(t)); }); n.appendChild(g); }
    pending.forEach(function (j) {
      var full = false;
      var p = el("div", { cls: "pre", text: trunc(j.prompt, 300) });
      var tog = el("button", { text: "Показать полностью", on: { click: function () { full = !full; p.textContent = full ? (j.prompt || "") : trunc(j.prompt, 300); tog.textContent = full ? "Свернуть" : "Показать полностью"; } } });
      var id = String(j.id).replace(/[^A-Za-z0-9_-]/g, "");
      var sql = "update ops.jobs set approved_at = now(), approved_by = 'sultan' where id = '" + id + "';";
      var copy = el("button", { text: "Копировать SQL", on: { click: function () { if (navigator.clipboard) navigator.clipboard.writeText(sql).then(function () { copy.textContent = "Скопировано"; }); } } });
      n.appendChild(el("div", { cls: "item" }, [
        el("div", {}, [badge("job · ждёт аппрува", "s-queued")]),
        el("div", { cls: "muted small", text: pname(j.project_id) + " · от " + who(j.requested_by) + " · " + age(j.created_at) }),
        p, el("div", { cls: "row" }, [tog, copy]),
        el("code", { cls: "sql", text: sql })
      ]));
    });
  }

  function taskCard(t, withTake) {
    return el("div", {
      cls: "card",
      attr: { tabindex: "0", role: "button", "aria-label": t.title || "Задача" },
      on: taskActivators(t.id)
    }, [
      el("div", { cls: "kid", text: taskCode(t) }),
      el("div", { cls: "t", text: t.title }),
      t.body && withTake ? el("div", { cls: "muted small pre", text: trunc(t.body, 140) }) : null,
      el("div", { cls: "kmeta" }, [statusPill(t.status), prioMark(t.priority)]),
      labelsRow(t),
      el("div", { cls: "kfoot" }, [assigneeChip(t), dateChip(t)]),
      withTake ? takeButton(t) : null
    ]);
  }
  function listRow(t, withTake) {
    var title = el("div", { cls: "ltitle" }, [el("span", { text: t.title })]);
    if (withTake) title.appendChild(takeButton(t));
    return el("div", {
      cls: "lrow",
      attr: { tabindex: "0", role: "button", "aria-label": t.title || "Задача" },
      on: taskActivators(t.id)
    }, [
      el("span", { cls: "kid", text: taskCode(t) }),
      title,
      statusPill(t.status),
      prioMark(t.priority),
      assigneeChip(t),
      dateChip(t),
      labelsRow(t) || el("span", { cls: "muted", text: "—" })
    ]);
  }
  function listTable(rows, ideas) {
    var head = el("div", { cls: "lrow lhead" }, ["ID", "Задача", "Статус", "Приор.", "Исполнитель", "Дата", "Метки"].map(function (h) {
      return el("span", { text: h });
    }));
    return el("div", { cls: "ltable" }, [head].concat(rows.map(function (t) { return listRow(t, ideas); })));
  }
  function ideaProjectId() {
    if (S.project) return S.project;
    if (S.ideaProject && S.projects.some(function (p) { return p.id === S.ideaProject; })) return S.ideaProject;
    if (S.projects.length === 1) return S.projects[0].id;
    return "";
  }
  async function addIdea(projectId, title, body) {
    var row = { project_id: projectId, title: title, status: "backlog", source: IDEA_SOURCE };
    if (body) row.body = body;
    if (S.member && S.member.member_key) { row.owner_type = "human"; row.owner = S.member.member_key; }
    var r = await sb.from("tasks").insert(row).select("id");
    if (r.error) throw r.error;
    if (!r.data || !r.data.length) throw new Error("Не добавлено (нет прав?)");
  }
  async function takeIdea(id) {
    var r = await sb.from("tasks").update({ status: "todo", source: null }).eq("id", id).select("id");
    if (r.error) throw r.error;
    if (!r.data || !r.data.length) throw new Error("Не обновлено (нет прав?)");
  }
  function takeButton(t) {
    var btn = el("button", { type: "button", cls: "take", text: "Взять в работу" });
    btn.addEventListener("click", function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (btn.disabled) return;
      btn.disabled = true;
      btn.textContent = "…";
      takeIdea(t.id).then(function () { S.ideaErr = ""; return refresh(); }).catch(async function (e) {
        if (await handleAuthErr(e)) return;
        S.ideaErr = "Ошибка: " + errMsg(e);
        renderTasks();
      });
    });
    return btn;
  }
  function ideaCard(t) { return taskCard(t, true); }
  function ideaForm() {
    var title = el("input", { type: "text", on: { input: function () { S.ideaTitle = title.value; } } });
    title.placeholder = "Новая идея";
    title.autocomplete = "off";
    title.value = S.ideaTitle || "";
    var body = el("textarea", { on: { input: function () { S.ideaBody = body.value; } } });
    body.placeholder = "Описание (необязательно)";
    body.value = S.ideaBody || "";
    var pick = !S.project && S.projects.length > 1;
    var proj = null;
    if (pick) {
      proj = el("select", { on: { change: function () { S.ideaProject = proj.value; } } });
      var blank = el("option", { text: "Выберите проект" });
      blank.value = "";
      proj.appendChild(blank);
      S.projects.forEach(function (p) { var o = el("option", { text: p.name || p.slug || "" }); o.value = p.id; proj.appendChild(o); });
      proj.value = ideaProjectId();
    }
    var err = el("div", { cls: "err small", text: S.ideaErr || "" });
    var btn = el("button", { cls: "primary", text: "Добавить", type: "submit" });
    return el("form", { cls: "idea-add", on: { submit: async function (ev) {
      ev.preventDefault();
      var name = title.value.trim();
      var pid = ideaProjectId();
      if (!name) { S.ideaErr = "Укажите название."; err.textContent = S.ideaErr; return; }
      if (!pid) { S.ideaErr = "Выберите проект."; err.textContent = S.ideaErr; return; }
      btn.disabled = true;
      S.ideaErr = "";
      err.textContent = "";
      try {
        await addIdea(pid, name, body.value.trim());
        S.ideaTitle = "";
        S.ideaBody = "";
        await refresh();
      } catch (e) {
        if (await handleAuthErr(e)) return;
        S.ideaErr = "Ошибка: " + errMsg(e);
        err.textContent = S.ideaErr;
        btn.disabled = false;
      }
    } } }, [proj, title, body, btn, err]);
  }
  function ideasColumn(items) {
    var list = items.filter(isIdea);
    var h = el("h3", {}, [el("span", { cls: "col-name", text: "Банк идей" }), el("span", { cls: "muted", text: String(list.length) })]);
    var col = el("div", { cls: "col ideas" }, [h, ideaForm()]);
    if (!list.length) col.appendChild(el("div", { cls: "muted small", text: "Пока пусто." }));
    list.forEach(function (t) { col.appendChild(ideaCard(t)); });
    return col;
  }
  function renderTaskBoard(n, items) {
    var board = el("div", { cls: "board" });
    board.appendChild(ideasColumn(items));
    COLS.forEach(function (c) {
      var rows = items.filter(function (t) { return t.status === c[0] && !isIdea(t); });
      var isDone = c[0] === "done";
      var h = el("h3", { on: isDone ? { click: function () { S.doneOpen = !S.doneOpen; renderTasks(); } } : {} }, [
        el("span", { cls: "col-name" }, [el("i", { cls: "sdot st-" + c[0] }), el("span", { text: (isDone ? (S.doneOpen ? "▾ " : "▸ ") : "") + c[1] })]),
        el("span", { cls: "muted", text: String(rows.length) })
      ]);
      var col = el("div", { cls: "col" + (isDone ? " collapsible" : "") }, [h]);
      if (!isDone || S.doneOpen) rows.forEach(function (t) { col.appendChild(taskCard(t, false)); });
      board.appendChild(col);
    });
    n.appendChild(board);
  }
  function renderTaskList(n, items) {
    var ideas = items.filter(isIdea);
    n.appendChild(el("div", { cls: "lgroup" }, [
      el("h3", {}, [el("span", { text: "Банк идей" }), el("span", { cls: "n", text: String(ideas.length) })]),
      el("div", { cls: "panel pad" }, [ideaForm()]),
      ideas.length ? listTable(ideas, true) : el("div", { cls: "muted small", text: "Пока пусто." })
    ]));
    COLS.forEach(function (c) {
      var rows = items.filter(function (t) { return t.status === c[0] && !isIdea(t); });
      if (!rows.length) return;
      var isDone = c[0] === "done";
      var head = el("h3", { cls: isDone ? "toggle" : "", on: isDone ? { click: function () { S.doneOpen = !S.doneOpen; renderTasks(); } } : {} }, [
        el("i", { cls: "sdot st-" + c[0] }),
        el("span", { text: (isDone ? (S.doneOpen ? "▾ " : "▸ ") : "") + c[1] }),
        el("span", { cls: "n", text: String(rows.length) })
      ]);
      var group = el("div", { cls: "lgroup" }, [head]);
      if (!isDone || S.doneOpen) group.appendChild(listTable(rows, false));
      n.appendChild(group);
    });
  }
  function renderTasks() {
    var n = ui.tasks; clear(n);
    var items = boardTasks();
    if (currentLayout() === "list") renderTaskList(n, items);
    else renderTaskBoard(n, items);
  }

  function renderJobs() {
    var n = ui.jobs; clear(n);
    n.appendChild(el("h2", { text: "Последние задачи для Claude Code" }));
    var l = el("div", { cls: "list" });
    var rows = S.jobs.filter(inView);
    if (!rows.length) l.appendChild(el("div", { cls: "muted", text: "Нет данных." }));
    rows.forEach(function (j) {
      l.appendChild(el("div", {}, [
        el("div", { cls: "badges" }, [badge(st(j.status), "s-" + j.status), badge(j.model_hint || "модель: —"), badge(prio(j.priority)), badge(pname(j.project_id))]),
        el("div", { cls: "pre", text: trunc(j.prompt, 160) }),
        el("div", { cls: "muted small", text: "от " + who(j.requested_by) + " · создано " + fmt(j.created_at) + " · старт " + fmt(j.started_at) + " · финиш " + fmt(j.finished_at) }),
        j.result ? el("div", { cls: "pre small", text: "Результат: " + trunc(j.result, 300) }) : null,
        j.usage_note ? el("div", { cls: "muted small", text: "Usage: " + j.usage_note }) : null
      ]));
    });
    n.appendChild(l);
  }
  var VCLS = { approved: "s-done", needs_changes: "p-high", error: "s-failed", comment: "" };
  function renderFeedback() {
    var n = ui.fb; clear(n);
    n.appendChild(el("h2", { text: "Последний фидбек" }));
    var l = el("div", { cls: "list" });
    var rows = S.feedback.filter(inView);
    if (!rows.length) l.appendChild(el("div", { cls: "muted", text: "Нет данных." }));
    rows.forEach(function (f) { l.appendChild(fbItem(f)); });
    n.appendChild(l);
  }
  function fbItem(f) {
    return el("div", {}, [
      el("div", { cls: "badges" }, [badge(VERDICT_RU[f.verdict] || f.verdict, VCLS[f.verdict] || ""), badge(who(f.author)), badge(fmt(f.created_at))]),
      el("div", { cls: "pre", text: f.text })
    ]);
  }
  // ---- author avatars (comments thread)
  var AUTH_ALIAS = { sultan: "sultan", "султан": "sultan", ilyas: "ilyas", "ильяс": "ilyas", kai: "kai", "кай": "kai", pisar: "pisar", "писарь": "pisar", scout: "scout", "скаут": "scout", closer: "closer", "клоузер": "closer", strateg: "strateg", "стратег": "strateg", kreativ: "kreativ", "креатив": "kreativ", abdulla: "abdulla", "абдулла": "abdulla", claude_code: "claude_code", "claude code": "claude_code", claude: "claude_code", "луи": "louis", louis: "louis", lui: "louis" };
  var BOT_KEYS = { louis: 1, pisar: 1, scout: 1, closer: 1, strateg: 1, kreativ: 1, abdulla: 1, claude_code: 1 };
  function authorInfo(a) {
    var raw = String(a || "").trim();
    var norm = raw.toLowerCase().replace(/\s*\(.*\)\s*$/, "").trim();
    var key = AUTH_ALIAS[norm] || null;
    if (!key && S.member && S.member.display_name && raw === S.member.display_name) key = AUTH_ALIAS[S.member.member_key] || S.member.member_key;
    var name = key ? (OWNER_RU[key] || raw) : (raw || "?");
    if (key === "sultan") return { key: key, name: name, cls: "av-sultan", ini: "С", human: true };
    if (key === "ilyas") return { key: key, name: name, cls: "av-ilyas", ini: "И", human: true };
    if (key === "kai") return { key: key, name: name, cls: "av-kai", ini: "🤖", human: false };
    if (key === "louis") return { key: key, name: "Луи", cls: "av-louis", ini: "Л", human: false };
    if (key && BOT_KEYS[key]) return { key: key, name: name, cls: "av-bot", ini: name.charAt(0).toUpperCase(), human: false };
    return { key: null, name: name, cls: "av-unknown", ini: (name.charAt(0) || "?").toUpperCase(), human: null };
  }
  function avatar(info) { return el("span", { cls: "av " + info.cls, text: info.ini }); }
  // a bot posting through a person's login signs the text "<Бот>: ..."; that bot is then the author
  var PREFIX_BOTS = { "луи": "louis", louis: "louis", kai: "kai", "кай": "kai", "писарь": "pisar", "скаут": "scout", "клоузер": "closer", "стратег": "strateg", "креатив": "kreativ", "абдулла": "abdulla" };
  function commentAuthor(author, text) {
    var t = String(text || "");
    var m = t.match(/^\s*([A-Za-zА-Яа-яЁё]+)\s*:\s*/);
    var bk = m ? PREFIX_BOTS[m[1].toLowerCase()] : null;
    if (bk) return { info: authorInfo(bk), text: t.slice(m[0].length) };
    return { info: authorInfo(author), text: displayText(t) };
  }
  function displayText(t) { return String(t || "").replace(/^\s*(Kai|Кай|Ответ)\s*:\s*/i, ""); }
  function chatItem(f) {
    var ca = commentAuthor(f.author, f.text), a = ca.info;
    var head = el("div", { cls: "chead" }, [
      el("span", { cls: "aname " + a.cls, text: a.name }),
      f.verdict && f.verdict !== "comment" ? badge(VERDICT_RU[f.verdict] || f.verdict, VCLS[f.verdict] || "") : null,
      el("span", { cls: "muted small", text: fmt(f.created_at) })
    ]);
    return el("div", { cls: "citem " + (a.human === true ? "c-human" : a.human === false ? "c-bot" : "c-unknown") }, [
      avatar(a),
      el("div", { cls: "cbody" }, [head, el("div", { cls: "pre", text: ca.text })])
    ]);
  }
  function decItem(d) {
    return el("div", {}, [
      el("div", { cls: "t", text: d.decision }),
      el("div", { cls: "muted small", text: who(d.decided_by) + " · " + fmt(d.decided_at) + (d.project_id ? " · " + pname(d.project_id) : "") }),
      d.why ? el("div", { cls: "pre small", text: "Почему: " + d.why }) : null,
      d.expected_impact ? el("div", { cls: "pre small", text: "Ожидание: " + d.expected_impact }) : null,
      d.actual_result ? el("div", { cls: "pre small", text: "Факт: " + d.actual_result }) : null
    ]);
  }
  function renderDecisions() {
    var n = ui.dec; clear(n);
    n.appendChild(el("h2", { text: "Решения" }));
    var l = el("div", { cls: "list" });
    var rows = S.decisions.filter(inView);
    if (!rows.length) l.appendChild(el("div", { cls: "muted", text: "Нет данных." }));
    rows.forEach(function (d) { l.appendChild(decItem(d)); });
    n.appendChild(l);
  }

  // ---- drawer
  function closeDrawer() { S.openTask = null; ui.drawer.classList.add("hidden"); clear(ui.drawer); }
  async function openDrawer(id) {
    S.openTask = id;
    var t = S.tasks.find(function (x) { return x.id === id; });
    if (!t) return;
    var d = ui.drawer; clear(d); d.classList.remove("hidden");
    d.appendChild(el("div", { cls: "muted", text: "Загрузка…" }));
    var fb = [], dec = [], msg = "";
    try {
      var r = await Promise.all([
        sb.from("feedback").select("*").eq("task_id", id).order("created_at", { ascending: false }),
        sb.from("decisions").select("*").eq("task_id", id).order("decided_at", { ascending: false })
      ]);
      if (r[0].error) throw r[0].error; if (r[1].error) throw r[1].error;
      fb = r[0].data || []; dec = r[1].data || [];
    } catch (e) { if (await handleAuthErr(e)) return; msg = "Ошибка загрузки: " + errMsg(e); }
    if (S.openTask !== id) return;
    clear(d);
    var status = el("select");
    STATUSES.forEach(function (s) { var o = el("option", { text: st(s) }); o.value = s; status.appendChild(o); });
    status.value = t.status;
    var out = el("div", { cls: "err small", text: msg });
    async function act(fn) {
      out.textContent = "";
      try { await fn(); await refresh(); if (S.openTask === id) openDrawer(id); }
      catch (e) { if (await handleAuthErr(e)) return; out.textContent = "Ошибка: " + errMsg(e); }
    }
    async function setStatus(s) {
      var r = await sb.from("tasks").update({ status: s }).eq("id", id).select("id");
      if (r.error) throw r.error;
      if (!r.data || !r.data.length) throw new Error("Не обновлено (нет прав?)");
    }
    async function addFb(verdict, text) {
      var r = await sb.from("feedback").insert({ project_id: t.project_id, task_id: id, author: author(), verdict: verdict, text: text });
      if (r.error) throw r.error;
    }
    d.appendChild(el("div", { cls: "row" }, [el("button", { type: "button", text: "Закрыть", on: { click: closeDrawer } })]));
    d.appendChild(el("div", { cls: "eyebrow", text: taskCode(t) }));
    d.appendChild(el("h2", { text: t.title }));
    d.appendChild(el("div", { cls: "kmeta" }, [statusPill(t.status), prioMark(t.priority), assigneeChip(t), dateChip(t), badge(pname(t.project_id))]));
    var labs = labelsRow(t);
    if (labs) d.appendChild(labs);
    if (!isIdea(t) && t.source) d.appendChild(el("div", { cls: "muted small", text: "Источник: " + t.source }));
    if (isIdea(t)) d.appendChild(el("div", { cls: "row" }, [el("button", { cls: "primary", type: "button", text: "Взять в работу", on: { click: function () { act(function () { return takeIdea(id); }); } } })]));
    d.appendChild(el("div", { cls: "row" }, [el("span", { text: "Статус:" }), status, el("button", { text: "Применить", on: { click: function () { if (status.value !== t.status) act(function () { return setStatus(status.value); }); } } })]));
    if (t.body) { d.appendChild(el("h3", { text: "Описание" })); d.appendChild(el("div", { cls: "pre", text: t.body })); }
    if (t.result) { d.appendChild(el("h3", { text: "Результат" })); d.appendChild(el("div", { cls: "pre", text: t.result })); }
    var links = Array.isArray(t.links) ? t.links : [];
    if (links.length) {
      d.appendChild(el("h3", { text: "Ссылки" }));
      links.forEach(function (l) {
        var u = l && safeUrl(l.url), label = (l && l.label) || (l && l.url) || "link";
        if (u) { var a = el("a", { text: label }); a.href = u; a.target = "_blank"; a.rel = "noopener noreferrer nofollow"; d.appendChild(el("div", {}, [a])); }
        else d.appendChild(el("div", { cls: "muted", text: label + " (ссылка заблокирована)" }));
      });
    }
    var subs = S.tasks.filter(function (x) { return x.parent_task_id === id; });
    if (subs.length) {
      d.appendChild(el("h3", { text: "Подзадачи" }));
      subs.forEach(function (s) { d.appendChild(el("div", { cls: "item card", on: { click: function () { openDrawer(s.id); } } }, [el("span", { text: s.title }), el("span", { cls: "muted small", text: " · " + s.status })])); });
    }
    if (t.status === "review") {
      var txt = el("textarea"); txt.placeholder = "Комментарий (обязателен для правок)";
      d.appendChild(el("h3", { text: "Проверка" }));
      d.appendChild(txt);
      d.appendChild(el("div", { cls: "row" }, [
        el("button", { cls: "primary", text: "Принять", on: { click: function () { act(async function () { await addFb("approved", txt.value.trim() || "Принято"); await setStatus("done"); }); } } }),
        el("button", { cls: "danger", text: "Нужны правки", on: { click: function () {
          if (!txt.value.trim()) { out.textContent = "Укажите, что исправить."; return; }
          act(async function () { await addFb("needs_changes", txt.value.trim()); await setStatus("in_progress"); });
        } } })
      ]));
    }
    var ct = el("textarea"); ct.placeholder = "Добавить комментарий";
    d.appendChild(el("h3", { text: "Комментарий" }));
    d.appendChild(ct);
    d.appendChild(el("div", { cls: "row" }, [el("button", { text: "Отправить", on: { click: function () {
      if (!ct.value.trim()) { out.textContent = "Пустой комментарий."; return; }
      act(function () { return addFb("comment", ct.value.trim()); });
    } } })]));
    d.appendChild(out);
    d.appendChild(el("h3", { text: "Фидбек" }));
    var fl = el("div", { cls: "chat" }); fb.slice().sort(function (a, b) { return new Date(a.created_at) - new Date(b.created_at); }).forEach(function (f) { fl.appendChild(chatItem(f)); });
    if (!fb.length) fl.appendChild(el("div", { cls: "muted", text: "Пока нет." }));
    d.appendChild(fl);
    d.appendChild(el("h3", { text: "Решения" }));
    var dl = el("div", { cls: "list" }); dec.forEach(function (x) { dl.appendChild(decItem(x)); });
    if (!dec.length) dl.appendChild(el("div", { cls: "muted", text: "Пока нет." }));
    d.appendChild(dl);
    d.appendChild(el("div", { cls: "muted small", text: "Создано " + fmt(t.created_at) + " · обновлено " + fmt(t.updated_at) }));
  }

  // ---- outreach (Dream100), read via ops.outreach_overview()
  var STAGE_RU = { email_sent: "письмо отправлено", email_draft: "черновик письма", sample_ready: "сэмпл готов", replied: "ответил", call_booked: "созвон назначен", won: "клиент", lost: "отказ" };
  var CH_RU = { email: "Email", linkedin: "LinkedIn", instagram: "Instagram" };
  var TOUCH_RU = { sent_day0: "Day0", sent_fu1: "FU1", sent_fu2: "FU2", awaiting_approval: "ждёт «да»", planned: "запланировано" };
  function dshort(d) { if (!d) return "—"; var x = new Date(String(d).length === 10 ? d + "T00:00:00" : d); return isNaN(x) ? "—" : x.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" }); }
  function link(href, text) { var u = safeUrl(href); if (!u) return el("span", { text: text || "—" }); var a = el("a", { text: text || u }); a.href = u; a.target = "_blank"; a.rel = "noopener noreferrer"; return a; }
  function stat(label, value, sub) { return el("div", { cls: "stat" }, [el("div", { cls: "v", text: value }), el("div", { cls: "muted small", text: label }), sub ? el("div", { cls: "muted small", text: sub }) : null]); }
  function td(kids, cls) { return el("td", { cls: cls || "" }, kids); }
  function txt(t, cls) { return el("div", { cls: cls || "", text: t }); }

  var PIPE_STAGES = [["sample_ready", "Сэмпл готов, ждёт отзыва"], ["email_draft", "Черновик письма"], ["email_sent", "Письмо отправлено"], ["replied", "Ответили"], ["call", "Созвон"], ["client", "Клиент"]];
  var STAGE_ALIAS = { call_booked: "call", won: "client" };
  var CHIP_RU = { sent: "отправлено", wait: "ждёт «да»", ok: "одобрено, не отправлено", none: "нет" };
  function renderPipeline(n) {
    if (S.pipelineErr) { n.appendChild(el("div", { cls: "err", text: S.pipelineErr })); return; }
    if (!S.pipeline) { n.appendChild(el("div", { cls: "muted", text: "Загрузка…" })); return; }
    var C = (S.pipeline.cards || []).map(function (c) { var k = STAGE_ALIAS[c.stage] || c.stage; return Object.assign({}, c, { stage: k }); });
    var known = PIPE_STAGES.map(function (x) { return x[0]; });
    var cols = PIPE_STAGES.slice();
    var other = C.filter(function (c) { return known.indexOf(c.stage) < 0; });
    if (other.length) cols.push(["__other", "Без этапа / другое"]);
    n.appendChild(el("div", { cls: "row small muted" }, [
      el("span", { text: "Брендов в воронке: " + C.length }),
      el("span", { cls: "legend" }, [el("i", { cls: "chip sent", text: "E" }), el("span", { text: " отправлено " }), el("i", { cls: "chip wait", text: "E" }), el("span", { text: " ждёт «да» " }), el("i", { cls: "chip ok", text: "E" }), el("span", { text: " одобрено, не отправлено " }), el("i", { cls: "chip none", text: "E" }), el("span", { text: " нет" })])
    ]));
    var board = el("div", { cls: "board pipe" });
    cols.forEach(function (st) {
      var items = st[0] === "__other" ? other : C.filter(function (c) { return c.stage === st[0]; });
      var col = el("div", { cls: "col" }, [el("h3", {}, [el("span", { text: st[1] }), el("span", { cls: "muted", text: items.length })])]);
      if (!items.length) col.appendChild(el("div", { cls: "muted small", text: st[0] === "client" ? "первый клиент — цель январь" : "пока 0" }));
      items.forEach(function (c) { col.appendChild(pipeCard(c, st[0] === "__other")); });
      board.appendChild(col);
    });
    n.appendChild(board);
    n.appendChild(el("div", { cls: "muted small", text: "Только просмотр: этапы меняют боты и Kai в базе Dream100 (pipeline, touches, planned_touches). Email-адреса не показываются." }));
  }
  function pipeCard(c, showStage) {
    var ch = c.channels || {};
    var chips = el("div", { cls: "chips" }, [["E", "email"], ["LI", "linkedin"], ["IG", "instagram"]].map(function (x) {
      var stt = ch[x[1]] || "none"; var i = el("i", { cls: "chip " + stt, text: x[0] }); i.title = (CH_RU[x[1]] || x[1]) + ": " + (CHIP_RU[stt] || stt); return i;
    }));
    var kids = [
      el("div", { cls: "top" }, [el("span", { cls: "t", text: c.name }), c.tier_label ? badge(c.tier_label) : null]),
      c.domain ? el("div", { cls: "small" }, [link("https://" + c.domain, c.domain)]) : null,
      txt(c.contact_name ? (c.contact_name + (c.contact_role ? " · " + c.contact_role : "")) : "контакт —", c.contact_name ? "small" : "small muted"),
      showStage ? txt("этап: " + (STAGE_RU[c.stage] || c.stage || "—"), "small muted") : null,
      txt("Последнее: " + (c.last_at ? dshort(c.last_at) + " · " + (CH_RU[c.last_channel] || c.last_channel || "") + " · " + (TOUCH_RU[c.last_status] || c.last_status || "") : "—"), "small"),
      txt("Следующее: " + (c.next_for ? dshort(c.next_for) + " · " + (CH_RU[c.next_channel] || c.next_channel || "") + " · " + trunc(c.next_kind, 24) + (c.next_status ? " · " + (TOUCH_RU[c.next_status] || c.next_status) : "") : "—"), "small"),
      c.overdue ? txt("просрочено планов: " + c.overdue, "small warn") : null,
      c.replies ? txt("ответов: " + c.replies, "small ok") : null,
      c.next_step ? txt("заметка: " + trunc(c.next_step, 60) + (c.next_date ? " (" + dshort(c.next_date) + ")" : ""), "small muted") : null,
      chips,
      c.sample_url ? el("div", { cls: "small" }, [link(c.sample_url, "сэмпл ↗")]) : txt("сэмпла на сайте нет", "small muted"),
      c.sample_summary ? txt(trunc(c.sample_summary, 80), "small muted") : null
    ];
    return el("div", { cls: "card pcard" }, kids);
  }
  function renderOutreach() {
    var n = ui.out; clear(n);
    var vBtn = function (k, label) { return el("button", { cls: S.outView === k ? "primary" : "", text: label, on: { click: function () { S.outView = k; try { localStorage.setItem("ops.outView", k); } catch (e) {} renderOutreach(); } } }); };
    n.appendChild(el("div", { cls: "row" }, [el("h2", { text: "Аутрич Dream100" }), el("span", { cls: "sp" }), el("span", { cls: "tabs" }, [vBtn("pipeline", "Воронка"), vBtn("table", "Таблица")])]));
    if (S.outreachErr) { n.appendChild(el("div", { cls: "err", text: S.outreachErr })); return; }
    if (!S.outreach) { n.appendChild(el("div", { cls: "muted", text: "Загрузка…" })); return; }
    var s = S.outreach.summary || {}, B = S.outreach.brands || [];
    n.appendChild(el("div", { cls: "stats" }, [
      stat("брендов получили касание", s.brands_touched, "в работе всего: " + s.brands_in_work),
      stat("касаний всего", s.touches_total, "Email " + s.touches_email + " · LinkedIn " + s.touches_linkedin + " · Instagram " + s.touches_instagram),
      stat("Day0 / FU1 / FU2", s.day0 + " / " + s.fu1 + " / " + s.fu2),
      stat("ответов", s.replies),
      stat("страниц с сэмплами", s.samples_live),
      stat("запланировано на 7 дней", s.planned_7d, "последнее касание: " + dshort(s.last_touch_at)),
      stat("просроченных планов", s.overdue_open, "дата прошла, касание не закрыто")
    ]));
    if (S.outView === "pipeline") { renderPipeline(n); return; }
    var pl = s.planned_list || [];
    n.appendChild(el("h3", { text: "Ближайшие касания (7 дней)" }));
    var l = el("div", { cls: "list" });
    if (!pl.length) l.appendChild(el("div", { cls: "muted", text: "Ничего не запланировано." }));
    pl.forEach(function (x) {
      l.appendChild(el("div", {}, [el("div", { cls: "badges" }, [badge(dshort(x.date)), badge(CH_RU[x.channel] || x.channel), badge(trunc(x.kind, 40)), badge(TOUCH_RU[x.status] || x.status, x.status === "awaiting_approval" ? "s-queued" : ""), el("strong", { text: " " + x.brand })])]));
    });
    n.appendChild(l);
    n.appendChild(el("h3", { text: "Бренды" }));
    var head = el("tr", {}, ["Бренд / сайт", "Контакт", "Касания", "Email · LI · IG", "Day0 · FU1 · FU2", "Последнее", "Следующее", "Этап / ответ", "Сэмпл"].map(function (h) { return el("th", { text: h }); }));
    var body = el("tbody");
    B.forEach(function (b) {
      var contact = b.contact_name ? [txt(b.contact_name), txt(b.contact_role || "", "muted small")] : [txt(b.contact_role || "—", "muted")];
      var nextKids = b.next_for ? [txt(dshort(b.next_for) + " · " + (CH_RU[b.next_channel] || b.next_channel || "")), txt(trunc(b.next_kind, 30) + (b.next_status ? " · " + (TOUCH_RU[b.next_status] || b.next_status) : ""), "muted small")] : [txt("—", "muted")];
      if (b.overdue) nextKids.push(txt("просрочено: " + b.overdue, "small warn"));
      var stageKids = [txt(STAGE_RU[b.stage] || b.stage || "—")];
      stageKids.push(txt(b.replies ? ("ответов: " + b.replies + (b.reply_type ? " (" + b.reply_type + ")" : "")) : "ответа нет", b.replies ? "small ok" : "muted small"));
      if (b.next_step) stageKids.push(txt("заметка: " + trunc(b.next_step, 40), "muted small"));
      body.appendChild(el("tr", {}, [
        td([el("strong", { text: b.name }), el("div", { cls: "small" }, [link("https://" + b.domain, b.domain)]), b.tier_label ? el("div", { cls: "badges" }, [badge(b.tier_label)]) : null]),
        td(contact),
        td([txt(b.total)], "num"),
        td([txt(b.email + " · " + b.linkedin + " · " + b.instagram)], "num"),
        td([txt(b.day0 + " · " + b.fu1 + " · " + b.fu2)], "num"),
        td(b.last_at ? [txt(dshort(b.last_at)), txt((CH_RU[b.last_channel] || b.last_channel || "") + " · " + (TOUCH_RU[b.last_status] || b.last_status || ""), "muted small")] : [txt("—", "muted")]),
        td(nextKids),
        td(stageKids),
        td([b.sample_url ? link(b.sample_url, "страница ↗") : txt("—", "muted")])
      ]));
    });
    n.appendChild(el("div", { cls: "tablewrap" }, [el("table", { cls: "out" }, [el("thead", {}, [head]), body])]));
    n.appendChild(el("div", { cls: "muted small", text: "Данные берутся напрямую из базы Dream100 (touches, planned_touches, pipeline, contacts, brands, mass_replies), без копий. Email-адреса не показываются." }));
  }

  boot().catch(async function (e) { if (await handleAuthErr(e)) return; showLogin("Ошибка: " + errMsg(e)); });
})();
