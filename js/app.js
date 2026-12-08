import {
  loadTasks, saveTasks, loadProjects, saveProjects, loadActiveProject, saveActiveProject,
  saveTheme, isSeeded, markSeeded, wasNotified, markNotified, normalizeTask, normalizeProject,
} from "./storage.js";

/* ============================ Constantes e utilitários ============================ */
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

const STATUSES = ["todo", "doing", "done"];
const STATUS_LABEL = { todo: "A fazer", doing: "Em andamento", done: "Concluído" };
const PRIORITY_LABEL = { high: "Alta", medium: "Média", low: "Baixa" };
const PRIORITY_ORDER = { high: 0, medium: 1, low: 2 };
const FOCUS_SECONDS = 25 * 60;

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
const pad = n => String(n).padStart(2, "0");
const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayISO = () => isoDate(new Date());
const parseDay = s => new Date(`${s}T12:00:00`);
const dateLabel = s => (s ? parseDay(s).toLocaleDateString("pt-BR", { day: "2-digit", month: "short" }).replace(".", "") : "");

function addDays(iso, n) { const d = parseDay(iso); d.setDate(d.getDate() + n); return isoDate(d); }
function addMonths(iso, n) {
  const d = parseDay(iso), day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return isoDate(d);
}
function nextDue(task) {
  if (task.repeat === "daily") return addDays(task.due, 1);
  if (task.repeat === "weekly") return addDays(task.due, 7);
  return addMonths(task.due, 1);
}

function el(tag, cls, txt) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt !== undefined) e.textContent = txt;
  return e;
}

/* ============================ Estado ============================ */
let currentUser, onLogout;
let tasks = [], projects = [], activeProject = "all";
let view = "board", editingId = null, draggingId = null;
let calDate = new Date(), selectedDate = todayISO();
let toastTimer = null;
const timer = { remaining: FOCUS_SECONDS, endAt: 0, id: null };

let taskDialog, projectDialog, form;

const isLate = t => !!t.due && t.due < todayISO() && t.status !== "done";
const currentTasks = () => tasks.filter(t => activeProject === "all" || t.projectId === activeProject);

function visibleTasks() {
  const q = $("#search").value.trim().toLowerCase();
  const pr = $("#priority-filter").value, st = $("#status-filter").value, ca = $("#category-filter").value;
  return currentTasks().filter(t =>
    (!q || `${t.title} ${t.desc} ${t.category} ${t.tags.join(" ")}`.toLowerCase().includes(q)) &&
    (pr === "all" || t.priority === pr) &&
    (st === "all" || t.status === st) &&
    (ca === "all" || t.category === ca)
  );
}

function commit() {
  if (!saveTasks(tasks)) alert("Não foi possível salvar. O armazenamento do navegador pode estar cheio. Exporte um backup.");
  render();
}

function toast(msg, undo) {
  const box = $("#toast");
  clearTimeout(toastTimer);
  box.replaceChildren(document.createTextNode(msg));
  if (undo) {
    const b = el("button", "", "Desfazer");
    b.onclick = () => { undo(); box.hidden = true; };
    box.append(b);
  }
  box.hidden = false;
  toastTimer = setTimeout(() => (box.hidden = true), 5000);
}

/* ============================ Regras de tarefa ============================ */
// Muda o status de uma tarefa. Se for concluída e repetir, cria a próxima ocorrência uma única vez.
function setStatus(t, status) {
  if (t.status === status) return;
  t.status = status;
  if (status !== "done") { t.completedAt = ""; return; }
  t.completedAt = new Date().toISOString();
  if (t.repeat !== "none" && t.due && !t.nextCreated) {
    t.nextCreated = true;
    tasks.push({
      ...t, id: uid(), status: "todo", due: nextDue(t), completedAt: "", nextCreated: false,
      subtasks: t.subtasks.map(s => ({ ...s, id: uid(), done: false })),
      createdAt: new Date().toISOString(),
    });
  }
}

function moveTask(id, status) {
  const t = tasks.find(x => x.id === id);
  if (!t || t.status === status) return;
  setStatus(t, status);
  commit();
}

function deleteTask(id) {
  const i = tasks.findIndex(t => t.id === id);
  if (i < 0) return;
  const [t] = tasks.splice(i, 1);
  commit();
  toast(`"${t.title}" foi excluída.`, () => { tasks.splice(i, 0, t); commit(); });
}

/* ============================ Renderização ============================ */
function taskCard(t) {
  const li = el("li", `task-card p-${t.priority}${t.status === "done" ? " is-done" : ""}`);
  li.draggable = true;
  li.dataset.id = t.id;
  li.append(el("h3", "", t.title));
  if (t.desc) li.append(el("p", "task-desc", t.desc));

  const meta = el("div", "task-meta");
  meta.append(el("span", `priority-pill ${t.priority}`, PRIORITY_LABEL[t.priority]));
  if (t.category) meta.append(el("span", "category-pill", t.category));
  if (t.due) meta.append(el("span", `due-pill${isLate(t) ? " late" : ""}`, `📅 ${dateLabel(t.due)}`));
  if (t.repeat !== "none") meta.append(el("span", "category-pill", "↻ repete"));
  li.append(meta);

  if (t.tags.length) {
    const row = el("div", "tag-row");
    t.tags.forEach(x => row.append(el("span", "tag", `#${x}`)));
    li.append(row);
  }

  if (t.subtasks.length) {
    const done = t.subtasks.filter(s => s.done).length;
    const sub = el("div", "sub-progress");
    sub.append(el("span", "", `${done}/${t.subtasks.length} etapas`));
    const track = el("i");
    track.style.setProperty("--pct", `${(done / t.subtasks.length) * 100}%`);
    sub.append(track);
    li.append(sub);

    const list = el("div", "subtask-checklist");
    t.subtasks.forEach(s => {
      const label = el("label", "subtask-check");
      const input = el("input");
      input.type = "checkbox";
      input.checked = s.done;
      input.dataset.subtask = s.id;
      label.append(input, el("span", s.done ? "checked" : "", s.title));
      list.append(label);
    });
    li.append(list);
  }

  const controls = el("div", "card-actions");
  const idx = STATUSES.indexOf(t.status);
  const add = (label, act, txt) => {
    const b = el("button", "icon-button", txt);
    b.type = "button"; b.title = label; b.dataset.action = act;
    b.setAttribute("aria-label", label);
    controls.append(b);
  };
  if (idx > 0) add(`Mover para ${STATUS_LABEL[STATUSES[idx - 1]]}`, "prev", "‹");
  if (idx < 2) add(idx === 1 ? "Concluir" : `Mover para ${STATUS_LABEL[STATUSES[idx + 1]]}`, "next", idx === 1 ? "✓" : "›");
  add("Editar", "edit", "✎");
  add("Excluir", "delete", "×");
  li.append(controls);
  return li;
}

function sortTasks(list) {
  return list.sort((a, b) =>
    PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] ||
    (a.due || "9999").localeCompare(b.due || "9999"));
}

function renderBoard() {
  const visible = visibleTasks();
  for (const s of STATUSES) {
    const list = $(`[data-list="${s}"]`);
    const items = sortTasks(visible.filter(t => t.status === s));
    const nodes = items.map(taskCard);
    if (!nodes.length) {
      const msg = { todo: "Nada por fazer. Que tal criar uma tarefa?", doing: "Arraste algo para cá quando começar.", done: "As conquistas aparecem aqui." }[s];
      nodes.push(el("li", "empty", msg));
    }
    list.replaceChildren(...nodes);
    $(`[data-count="${s}"]`).textContent = currentTasks().filter(t => t.status === s).length;
  }
  const all = currentTasks(), done = all.filter(t => t.status === "done").length;
  const pct = all.length ? Math.round((done / all.length) * 100) : 0;
  $("#stat-done").textContent = done;
  $("#stat-total").textContent = all.length;
  $("#bar-fill").style.width = `${pct}%`;
  $("#progress-percent").textContent = `${pct}%`;
}

function renderProjects() {
  const box = $("#project-list");
  box.replaceChildren();
  const add = (id, name, removable) => {
    const row = el("div", "project-row");
    const b = el("button", `project-item${activeProject === id ? " active" : ""}`);
    b.type = "button";
    b.append(el("span", "project-icon", id === "all" ? "🗂️" : "📁"), el("span", "project-name", name));
    b.onclick = () => { activeProject = id; saveActiveProject(id); render(); };
    row.append(b);
    if (removable) {
      const del = el("button", "project-del", "×");
      del.type = "button"; del.title = "Excluir projeto"; del.setAttribute("aria-label", `Excluir projeto ${name}`);
      del.onclick = () => deleteProject(id);
      row.append(del);
    }
    box.append(row);
  };
  add("all", "Todos os projetos", false);
  projects.forEach(p => add(p.id, p.name, projects.length > 1));
}

function renderFilters() {
  const cats = [...new Set(currentTasks().map(t => t.category).filter(Boolean))].sort();
  const sel = $("#category-filter"), old = sel.value;
  sel.replaceChildren(new Option("Todas as categorias", "all"), ...cats.map(c => new Option(c, c)));
  sel.value = cats.includes(old) ? old : "all";
}

function renderCalendar() {
  const y = calDate.getFullYear(), m = calDate.getMonth();
  const offset = (new Date(y, m, 1).getDay() + 6) % 7;
  const start = new Date(y, m, 1 - offset);
  $("#calendar-month").textContent = calDate.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });

  const grid = $("#calendar-grid");
  grid.replaceChildren();
  ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].forEach(x => grid.append(el("div", "weekday", x)));

  const today = todayISO();
  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = isoDate(d);
    const dayTasks = currentTasks().filter(t => t.due === key);
    const cls = ["calendar-day", d.getMonth() !== m && "outside", key === selectedDate && "selected", key === today && "today"].filter(Boolean).join(" ");
    const b = el("button", cls);
    b.type = "button";
    b.append(el("span", "day-number", String(d.getDate())));
    if (dayTasks.length) {
      const dots = el("span", "day-dots");
      sortTasks([...dayTasks]).slice(0, 4).forEach(t => dots.append(el("i", `priority-dot ${t.priority}`)));
      if (dayTasks.length > 4) dots.append(el("small", "", `+${dayTasks.length - 4}`));
      b.append(dots);
    }
    b.onclick = () => { selectedDate = key; renderCalendar(); };
    grid.append(b);
  }

  const dayList = sortTasks(currentTasks().filter(t => t.due === selectedDate));
  $("#agenda-title").textContent = `Tarefas de ${parseDay(selectedDate).toLocaleDateString("pt-BR", { day: "numeric", month: "long" })}`;
  const agenda = $("#agenda-list");
  agenda.replaceChildren();
  if (!dayList.length) agenda.append(el("p", "muted", "Nenhuma tarefa com prazo neste dia. Dia livre! 🌿"));
  dayList.forEach(t => {
    const row = el("div", "agenda-item");
    row.append(el("span", `priority-dot ${t.priority}`), el("strong", "", t.title), el("small", "", STATUS_LABEL[t.status]));
    const edit = el("button", "ghost small-button", "Editar");
    edit.type = "button";
    edit.onclick = () => openTask(t);
    row.append(edit);
    agenda.append(row);
  });
}

function renderStats() {
  const all = currentTasks();
  const count = fn => all.filter(fn).length;
  const done = count(t => t.status === "done");
  $("#metric-total").textContent = all.length;
  $("#metric-done").textContent = done;
  $("#metric-rate").textContent = `${all.length ? Math.round((done / all.length) * 100) : 0}% de conclusão`;
  $("#metric-doing").textContent = count(t => t.status === "doing");
  $("#metric-late").textContent = count(isLate);

  const bars = (sel, entries) => {
    const box = $(sel);
    box.replaceChildren();
    entries.forEach(([name, n, cls]) => {
      const row = el("div", "bar-row");
      row.append(el("span", "", name), el("b", "", String(n)));
      const track = el("div", "analytics-track"), fill = el("i", cls);
      fill.style.width = `${all.length ? (n / all.length) * 100 : 0}%`;
      track.append(fill);
      row.append(track);
      box.append(row);
    });
  };
  bars("#status-bars", STATUSES.map(s => [STATUS_LABEL[s], count(t => t.status === s), s]));
  bars("#priority-bars", ["high", "medium", "low"].map(p => [PRIORITY_LABEL[p], count(t => t.priority === p), p]));
}

function renderFocus() {
  const open = currentTasks().filter(t => t.status !== "done");
  const sel = $("#focus-task-select"), old = sel.value;
  sel.replaceChildren(new Option("Escolha uma tarefa", ""), ...open.map(t => new Option(t.title, t.id)));
  sel.value = open.some(t => t.id === old) ? old : "";
  $("#focus-done").disabled = !sel.value;
}

function render() {
  renderProjects(); renderFilters(); renderBoard(); renderCalendar(); renderStats(); renderFocus();
  const project = projects.find(p => p.id === activeProject);
  $("#view-title").textContent = { board: project ? project.name : "Todos os projetos", calendar: "Calendário", stats: "Produtividade", focus: "Modo foco" }[view];
  $("#board-toolbar").hidden = view !== "board";
  $$(".view").forEach(x => x.classList.toggle("active", x.id === `view-${view}`));
  $$(".nav-item").forEach(x => x.classList.toggle("active", x.dataset.view === view));
}

/* ============================ Tarefas: formulário ============================ */
function openTask(t = null) {
  editingId = t?.id || null;
  $("#dialog-title").textContent = t ? "Editar tarefa" : "Nova tarefa";
  const f = form.elements;
  f.title.value = t?.title || "";
  f.desc.value = t?.desc || "";
  f.priority.value = t?.priority || "medium";
  f.status.value = t?.status || "todo";
  f.due.value = t?.due || "";
  f.category.value = t?.category || "";
  f.tags.value = (t?.tags || []).join(", ");
  f.subtasks.value = (t?.subtasks || []).map(s => s.title).join("\n");
  f.reminder.value = t?.reminder || "none";
  f.repeat.value = t?.repeat || "none";
  taskDialog.showModal();
  f.title.focus();
}

function submitTask(e) {
  e.preventDefault();
  const f = form.elements;
  const title = f.title.value.trim();
  if (!title) { f.title.focus(); return; }

  const old = tasks.find(t => t.id === editingId);
  // Mantém o "feito" das subtarefas pelo título, mesmo que a ordem mude.
  const doneByTitle = new Map((old?.subtasks || []).map(s => [s.title, s]));
  const subtasks = f.subtasks.value.split("\n").map(x => x.trim()).filter(Boolean).map(x => {
    const prev = doneByTitle.get(x);
    return { id: prev?.id || uid(), title: x, done: prev?.done || false };
  });

  const status = f.status.value;
  const data = {
    title, desc: f.desc.value.trim(), priority: f.priority.value, due: f.due.value,
    category: f.category.value.trim() || "Geral",
    tags: f.tags.value.split(",").map(x => x.trim().replace(/^#/, "")).filter(Boolean),
    subtasks, reminder: f.reminder.value, repeat: f.repeat.value,
  };

  if (old) {
    Object.assign(old, data);
    setStatus(old, status);
  } else {
    const projectId = (activeProject === "all" ? projects[0]?.id : activeProject) || "default";
    const task = { id: uid(), ...data, status: "todo", projectId, nextCreated: false, createdAt: new Date().toISOString(), completedAt: "" };
    tasks.push(task);
    setStatus(task, status);
  }
  taskDialog.close();
  commit();
  toast(old ? "Tarefa atualizada." : "Tarefa criada.");
  if (data.reminder !== "none" && "Notification" in window && Notification.permission === "default") Notification.requestPermission();
}

/* ============================ Projetos ============================ */
function deleteProject(id) {
  const p = projects.find(x => x.id === id);
  if (!p || projects.length < 2) return;
  const n = tasks.filter(t => t.projectId === id).length;
  if (!confirm(`Excluir o projeto "${p.name}"${n ? ` e suas ${n} tarefa(s)` : ""}? Isso não pode ser desfeito.`)) return;
  tasks = tasks.filter(t => t.projectId !== id);
  projects = projects.filter(x => x.id !== id);
  saveProjects(projects);
  if (activeProject === id) { activeProject = "all"; saveActiveProject("all"); }
  commit();
  toast("Projeto excluído.");
}

/* ============================ Backup ============================ */
function exportBackup() {
  const payload = { version: 2, tasks, projects, exportedAt: new Date().toISOString() };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `flowboard-backup-${todayISO()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast("Backup exportado.");
}

async function importBackup(e) {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.tasks) || !Array.isArray(data.projects)) throw new Error();
    let imported = data.tasks.map(normalizeTask).filter(Boolean);
    let importedProjects = data.projects.map(normalizeProject).filter(Boolean);
    if (!importedProjects.length) importedProjects = [{ id: "default", name: "Meu projeto" }];
    if (!confirm(`Importar ${imported.length} tarefa(s) e ${importedProjects.length} projeto(s)? Isso substitui os dados atuais.`)) return;
    // Tarefas que apontam para um projeto inexistente vão para o primeiro projeto.
    const ids = new Set(importedProjects.map(p => p.id));
    imported = imported.map(t => (ids.has(t.projectId) ? t : { ...t, projectId: importedProjects[0].id }));
    tasks = imported;
    projects = importedProjects;
    saveProjects(projects);
    activeProject = "all";
    saveActiveProject("all");
    commit();
    toast("Backup restaurado.");
  } catch {
    alert("Arquivo inválido. Selecione um backup exportado pelo FlowBoard.");
  }
  e.target.value = "";
}

/* ============================ Modo foco ============================ */
function renderTimer() {
  const mm = pad(Math.floor(timer.remaining / 60)), ss = pad(timer.remaining % 60);
  $("#timer-display").textContent = `${mm}:${ss}`;
  document.title = timer.id ? `${mm}:${ss} · FlowBoard` : "FlowBoard";
}

function pauseTimer() {
  clearInterval(timer.id);
  timer.id = null;
  $("#timer-start").textContent = timer.remaining < FOCUS_SECONDS ? "▶ Continuar" : "▶ Iniciar";
  renderTimer();
}

function tick() {
  timer.remaining = Math.max(0, Math.ceil((timer.endAt - Date.now()) / 1000));
  if (timer.remaining > 0) { renderTimer(); return; }
  timer.remaining = FOCUS_SECONDS;
  pauseTimer();
  if ("Notification" in window && Notification.permission === "granted") new Notification("FlowBoard", { body: "Bloco de foco concluído. Hora de uma pausa!" });
  toast("Bloco de foco concluído! Respire um pouco. 🌿");
}

function toggleTimer() {
  if (timer.id) { timer.remaining = Math.max(0, Math.ceil((timer.endAt - Date.now()) / 1000)); pauseTimer(); return; }
  timer.endAt = Date.now() + timer.remaining * 1000;
  timer.id = setInterval(tick, 250);
  $("#timer-start").textContent = "⏸ Pausar";
  renderTimer();
}

function resetTimer() {
  timer.remaining = FOCUS_SECONDS;
  pauseTimer();
}

/* ============================ Lembretes ============================ */
function checkReminders() {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const now = Date.now();
  tasks.forEach(t => {
    if (!t.due || t.status === "done" || t.reminder === "none") return;
    const at = new Date(`${t.due}T09:00:00`).getTime() - (t.reminder === "hour" ? 3600000 : 0);
    if (now >= at && now < at + 86400000 && !wasNotified(t.id, t.due)) {
      new Notification(`Lembrete · ${t.title}`, { body: t.due === todayISO() ? "O prazo é hoje." : "Esta tarefa tem prazo chegando." });
      markNotified(t.id, t.due);
    }
  });
}

/* ============================ Eventos ============================ */
function bindEvents() {
  const board = $("#board");

  board.addEventListener("click", e => {
    const btn = e.target.closest("[data-action]");
    const card = btn?.closest(".task-card");
    const t = card && tasks.find(x => x.id === card.dataset.id);
    if (!t) return;
    const idx = STATUSES.indexOf(t.status);
    const act = btn.dataset.action;
    if (act === "edit") openTask(t);
    if (act === "delete") deleteTask(t.id);
    if (act === "next" && idx < 2) moveTask(t.id, STATUSES[idx + 1]);
    if (act === "prev" && idx > 0) moveTask(t.id, STATUSES[idx - 1]);
  });

  board.addEventListener("change", e => {
    const input = e.target.closest("input[data-subtask]");
    const task = input && tasks.find(t => t.id === input.closest(".task-card")?.dataset.id);
    const sub = task?.subtasks.find(s => s.id === input.dataset.subtask);
    if (sub) { sub.done = input.checked; commit(); }
  });

  board.addEventListener("dragstart", e => {
    const c = e.target.closest(".task-card");
    if (!c) return;
    draggingId = c.dataset.id;
    e.dataTransfer.setData("text/plain", draggingId);
    e.dataTransfer.effectAllowed = "move";
    c.classList.add("dragging");
  });
  board.addEventListener("dragend", () => {
    $$(".dragging,.over").forEach(x => x.classList.remove("dragging", "over"));
    draggingId = null;
  });
  board.addEventListener("dragover", e => {
    const col = e.target.closest(".column");
    if (col && draggingId) { e.preventDefault(); col.classList.add("over"); }
  });
  board.addEventListener("dragleave", e => {
    const col = e.target.closest(".column");
    if (col && !col.contains(e.relatedTarget)) col.classList.remove("over");
  });
  board.addEventListener("drop", e => {
    const col = e.target.closest(".column");
    if (!col || !draggingId) return;
    e.preventDefault();
    col.classList.remove("over");
    moveTask(draggingId, col.dataset.status);
  });

  form.addEventListener("submit", submitTask);
  $("#new-task").onclick = () => openTask();
  $("#cancel").onclick = $("#close-dialog").onclick = () => taskDialog.close();
  taskDialog.addEventListener("click", e => { if (e.target === taskDialog) taskDialog.close(); });

  $$(".nav-item").forEach(b => (b.onclick = () => { view = b.dataset.view; render(); }));
  $("#search").oninput = renderBoard;
  ["priority-filter", "status-filter", "category-filter"].forEach(id => ($(`#${id}`).onchange = renderBoard));

  $("#theme-toggle").onclick = () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    saveTheme(next);
  };

  $("#add-project").onclick = () => { projectDialog.showModal(); $("#project-name").focus(); };
  $("#close-project").onclick = $("#cancel-project").onclick = () => projectDialog.close();
  $("#project-form").onsubmit = e => {
    e.preventDefault();
    const name = $("#project-name").value.trim();
    if (!name) return;
    const p = { id: uid(), name: name.slice(0, 40) };
    projects.push(p);
    saveProjects(projects);
    activeProject = p.id;
    saveActiveProject(p.id);
    projectDialog.close();
    $("#project-name").value = "";
    render();
    toast("Projeto criado.");
  };

  $("#cal-prev").onclick = () => { calDate = new Date(calDate.getFullYear(), calDate.getMonth() - 1, 1); renderCalendar(); };
  $("#cal-next").onclick = () => { calDate = new Date(calDate.getFullYear(), calDate.getMonth() + 1, 1); renderCalendar(); };
  $("#cal-today").onclick = () => { calDate = new Date(); selectedDate = todayISO(); renderCalendar(); };

  $("#backup-export").onclick = exportBackup;
  $("#backup-import").onchange = importBackup;

  $("#timer-start").onclick = toggleTimer;
  $("#timer-reset").onclick = resetTimer;
  $("#focus-task-select").onchange = () => ($("#focus-done").disabled = !$("#focus-task-select").value);
  $("#focus-done").onclick = () => {
    const id = $("#focus-task-select").value;
    if (!id) return;
    moveTask(id, "done");
    toast("Tarefa concluída. Bom trabalho! 🎉");
  };

  $("#logout").onclick = () => onLogout();

  document.addEventListener("keydown", e => {
    if (e.target.matches("input,textarea,select") || taskDialog.open || projectDialog.open) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "n") { e.preventDefault(); openTask(); }
    if (e.key === "/") { e.preventDefault(); view = "board"; render(); $("#search").focus(); }
    if (view === "focus") {
      if (e.code === "Space" && !e.target.closest("button")) { e.preventDefault(); toggleTimer(); }
      if (k === "r") resetTimer();
    }
  });

  document.addEventListener("visibilitychange", () => { if (!document.hidden) checkReminders(); });
}

/* ============================ Início ============================ */
function greeting() {
  const h = new Date().getHours();
  const hello = h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
  const day = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  return `${hello}, ${currentUser.name.split(" ")[0]} · ${day}`;
}

function welcomeTask() {
  return {
    id: uid(), title: "Conheça o FlowBoard", desc: "Edite esta tarefa, defina um prazo e experimente o quadro, o calendário e o modo foco.",
    priority: "high", status: "todo", due: "", category: "Pessoal", tags: ["comece-aqui"],
    subtasks: [{ id: uid(), title: "Criar uma tarefa", done: false }, { id: uid(), title: "Mover entre colunas", done: false }],
    projectId: projects[0]?.id || "default", reminder: "none", repeat: "none", nextCreated: false,
    createdAt: new Date().toISOString(), completedAt: "",
  };
}

export function initApp(user, options = {}) {
  currentUser = user;
  onLogout = options.onLogout || (() => {});
  taskDialog = $("#task-dialog");
  projectDialog = $("#project-dialog");
  form = $("#task-form");

  tasks = loadTasks();
  projects = loadProjects();
  activeProject = loadActiveProject();
  if (activeProject !== "all" && !projects.some(p => p.id === activeProject)) activeProject = "all";

  // A tarefa de boas-vindas aparece só uma vez por conta (corrige o bug de reaparecer após apagar tudo).
  if (!isSeeded()) {
    if (!tasks.length) { tasks = [welcomeTask()]; saveTasks(tasks); }
    markSeeded();
  }

  $("#user-name").textContent = user.name;
  $("#user-avatar").textContent = user.name.trim().charAt(0).toUpperCase();
  $("#today-label").textContent = greeting();

  bindEvents();
  render();
  renderTimer();
  checkReminders();
  setInterval(checkReminders, 60000);
}