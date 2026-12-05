(function () {
  "use strict";
  var C = window.BOARD_CONFIG;
  var sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY, { db: { schema: "ops" } });
  var root = document.getElementById("root");

  var S = { user: null, member: null, projects: [], tasks: [], jobs: [], pending: [], feedback: [], decisions: [], project: "", timer: null, openTask: null, doneOpen: false, updated: null };
  var COLS = [["todo", "К выполнению"], ["in_progress", "В работе"], ["review", "На проверке"], ["waiting_sultan", "Ждёт Султана"], ["waiting_client", "Ждёт клиента"], ["backlog", "Бэклог"], ["done", "Готово"]];
  var STATUSES = ["backlog", "todo", "in_progress", "review", "waiting_sultan", "waiting_client", "done", "canceled"];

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
    } } }, [el("h2", { text: "Ops Board" }), email, pass, btn, err]);
    root.appendChild(form);
  }

  async function boot() {
    var r = await sb.auth.getSession();
    var session = r.data && r.data.session;
    if (!session) return showLogin();
    S.user = session.user;
    var m = await sb.from("members").select("*").limit(1);
    if (m.error) { return showNoAccess("Ошибка: " + errMsg(m.error)); }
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
      el("h2", { text: msg }),
      el("button", { text: "Выйти", on: { click: signOut } })
    ]));
  }
  async function signOut() { await sb.auth.signOut(); S.member = null; showLogin(); }

  // ---- shell
  var ui = {};
  function renderShell() {
    clear(root);
    ui.filter = el("select", { on: { change: function () { S.project = ui.filter.value; render(); } } });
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
    var head = el("header", {}, [
      el("strong", { text: "Ops Board" }),
      el("span", { cls: "muted small", text: author() + " · " + (S.user.email || "") }),
      ui.filter,
      el("span", { cls: "sp" }),
      ui.stamp,
      el("button", { text: "Обновить", on: { click: function () { refresh(); } } }),
      el("button", { text: "Сменить пароль", on: { click: function () { pwForm.classList.toggle("hidden"); } } }),
      el("button", { text: "Выйти", on: { click: signOut } }),
      pwForm
    ]);
    ui.sultan = el("section"); ui.tasks = el("section"); ui.jobs = el("section"); ui.fb = el("section"); ui.dec = el("section");
    ui.drawer = el("div", { cls: "hidden" }); ui.drawer.id = "drawer";
    root.appendChild(head);
    root.appendChild(el("main", {}, [ui.err, ui.sultan, ui.tasks, ui.jobs, ui.fb, ui.dec]));
    root.appendChild(ui.drawer);
  }

  // ---- data
  async function refresh() {
    ui.err.textContent = "";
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
      ui.err.textContent = "Не удалось загрузить данные: " + errMsg(e);
    }
  }
  function startTimer() {
    stopTimer();
    S.timer = setInterval(function () { if (!document.hidden && S.member && !S.openTask) refresh(); }, 60000);
  }
  function stopTimer() { if (S.timer) clearInterval(S.timer); S.timer = null; }
  document.addEventListener("visibilitychange", function () { if (!document.hidden && S.member && !S.openTask && S.updated && Date.now() - S.updated > 60000) refresh(); });

  // ---- render
  function render() {
    // project filter
    var cur = S.project; clear(ui.filter);
    var o = el("option", { text: "Все проекты" }); o.value = ""; ui.filter.appendChild(o);
    S.projects.forEach(function (p) { var x = el("option", { text: p.name || p.slug }); x.value = p.id; ui.filter.appendChild(x); });
    ui.filter.value = cur;
    ui.stamp.textContent = S.updated ? "Обновлено: " + S.updated.toLocaleTimeString("ru-RU") : "";
    if (!S.projects.length) ui.err.textContent = "Нет видимых проектов (возможно, ограничено правами доступа).";
    renderSultan(); renderTasks(); renderJobs(); renderFeedback(); renderDecisions();
  }

  function renderSultan() {
    var n = ui.sultan; clear(n);
    n.appendChild(el("h2", { text: "Ждёт Султана" }));
    var ts = S.tasks.filter(function (t) { return t.status === "waiting_sultan"; });
    if (!ts.length && !S.pending.length) n.appendChild(el("div", { cls: "muted", text: "Ничего не ждёт." }));
    ts.forEach(function (t) {
      n.appendChild(el("div", { cls: "item card", on: { click: function () { openDrawer(t.id); } } }, [
        el("div", { cls: "t", text: t.title }),
        el("div", { cls: "muted small", text: pname(t.project_id) + " · " + age(t.updated_at || t.created_at) }),
        el("div", { cls: "pre", text: trunc(t.result || t.body, 400) })
      ]));
    });
    S.pending.forEach(function (j) {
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

  function card(t) {
    var b = el("div", { cls: "badges" });
    if (t.owner_type) b.appendChild(badge((t.owner_type === "agent" ? "🤖 " : "👤 ") + (t.owner ? who(t.owner) : t.owner_type), t.owner_type === "agent" ? "b-agent" : "b-human"));
    if (t.priority && t.priority !== "normal") b.appendChild(badge(prio(t.priority), "p-" + t.priority)); else if (t.priority) b.appendChild(badge(prio(t.priority)));
    if (t.week_label) b.appendChild(badge(t.week_label));
    if (t.due_date) b.appendChild(badge("до " + t.due_date));
    if (S.project === "") b.appendChild(badge(pname(t.project_id)));
    return el("div", { cls: "card", on: { click: function () { openDrawer(t.id); } } }, [el("div", { cls: "t", text: t.title }), b]);
  }
  function renderTasks() {
    var n = ui.tasks; clear(n);
    n.appendChild(el("h2", { text: "Задачи" }));
    var board = el("div", { cls: "board" });
    COLS.forEach(function (c) {
      var items = S.tasks.filter(function (t) { return t.status === c[0] && !t.parent_task_id; });
      var isDone = c[0] === "done";
      var h = el("h3", { on: isDone ? { click: function () { S.doneOpen = !S.doneOpen; renderTasks(); } } : {} }, [el("span", { text: (isDone ? (S.doneOpen ? "▾ " : "▸ ") : "") + c[1] }), el("span", { cls: "muted", text: items.length })]);
      var col = el("div", { cls: "col" + (isDone ? " collapsible" : "") }, [h]);
      if (!isDone || S.doneOpen) items.forEach(function (t) { col.appendChild(card(t)); });
      board.appendChild(col);
    });
    n.appendChild(board);
  }

  function renderJobs() {
    var n = ui.jobs; clear(n);
    n.appendChild(el("h2", { text: "Последние задачи для Claude Code" }));
    var l = el("div", { cls: "list" });
    if (!S.jobs.length) l.appendChild(el("div", { cls: "muted", text: "Нет данных." }));
    S.jobs.forEach(function (j) {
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
    if (!S.feedback.length) l.appendChild(el("div", { cls: "muted", text: "Нет данных." }));
    S.feedback.forEach(function (f) { l.appendChild(fbItem(f)); });
    n.appendChild(l);
  }
  function fbItem(f) {
    return el("div", {}, [
      el("div", { cls: "badges" }, [badge(VERDICT_RU[f.verdict] || f.verdict, VCLS[f.verdict] || ""), badge(who(f.author)), badge(fmt(f.created_at))]),
      el("div", { cls: "pre", text: f.text })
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
    if (!S.decisions.length) l.appendChild(el("div", { cls: "muted", text: "Нет данных." }));
    S.decisions.forEach(function (d) { l.appendChild(decItem(d)); });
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
    } catch (e) { msg = "Ошибка загрузки: " + errMsg(e); }
    if (S.openTask !== id) return;
    clear(d);
    var status = el("select");
    STATUSES.forEach(function (s) { var o = el("option", { text: st(s) }); o.value = s; status.appendChild(o); });
    status.value = t.status;
    var out = el("div", { cls: "err small", text: msg });
    async function act(fn) {
      out.textContent = "";
      try { await fn(); await refresh(); if (S.openTask === id) openDrawer(id); }
      catch (e) { out.textContent = "Ошибка: " + errMsg(e); }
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
    d.appendChild(el("div", { cls: "row" }, [el("button", { text: "✕ Закрыть", on: { click: closeDrawer } })]));
    d.appendChild(el("h2", { text: t.title }));
    d.appendChild(el("div", { cls: "badges" }, [badge(pname(t.project_id)), badge(st(t.status)), badge(prio(t.priority)), badge((t.owner_type === "agent" ? "агент" : t.owner_type === "human" ? "человек" : "?") + ": " + who(t.owner)), t.week_label ? badge(t.week_label) : null, t.due_date ? badge("до " + t.due_date) : null, t.source ? badge("src: " + t.source) : null]));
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
    var fl = el("div", { cls: "list" }); fb.forEach(function (f) { fl.appendChild(fbItem(f)); });
    if (!fb.length) fl.appendChild(el("div", { cls: "muted", text: "Пока нет." }));
    d.appendChild(fl);
    d.appendChild(el("h3", { text: "Решения" }));
    var dl = el("div", { cls: "list" }); dec.forEach(function (x) { dl.appendChild(decItem(x)); });
    if (!dec.length) dl.appendChild(el("div", { cls: "muted", text: "Пока нет." }));
    d.appendChild(dl);
    d.appendChild(el("div", { cls: "muted small", text: "Создано " + fmt(t.created_at) + " · обновлено " + fmt(t.updated_at) }));
  }

  boot().catch(function (e) { showLogin("Ошибка: " + errMsg(e)); });
})();
