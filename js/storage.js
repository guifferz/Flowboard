// Leitura e gravação local. Cada usuário tem seu próprio "espaço" no localStorage.

const THEME_KEY = "flowboard:theme";
const LEGACY_TASKS = ["flowboard:tasks:v2", "flowboard:tasks:v1"];
const LEGACY_PROJECTS = "flowboard:projects:v1";
const LEGACY_ACTIVE = "flowboard:active-project";
const LEGACY_DONE_KEY = "flowboard:legacy-migrated";

let userId = "guest";
const key = name => `flowboard:u:${userId}:${name}`;

export function setUser(id) { userId = id; }

function readJSON(k, fallback) {
  try {
    const raw = localStorage.getItem(k);
    return raw === null ? fallback : JSON.parse(raw);
  } catch { return fallback; }
}

// ---------- Normalização (usada ao carregar e ao importar backups) ----------
const isDate = s => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const text = (v, max) => (typeof v === "string" ? v : "").slice(0, max);

export function normalizeSubtask(s) {
  if (!s || typeof s.title !== "string" || !s.title.trim()) return null;
  return {
    id: typeof s.id === "string" ? s.id : `${Date.now()}-${Math.random()}`,
    title: text(s.title, 120),
    done: !!s.done,
  };
}

export function normalizeTask(t) {
  if (!t || typeof t.id !== "string" || typeof t.title !== "string") return null;
  if (!["todo", "doing", "done"].includes(t.status)) return null;
  if (!["low", "medium", "high"].includes(t.priority)) return null;
  return {
    id: t.id,
    title: text(t.title, 100),
    desc: text(t.desc, 500),
    priority: t.priority,
    status: t.status,
    due: isDate(t.due) ? t.due : "",
    category: text(t.category, 30) || "Geral",
    tags: Array.isArray(t.tags) ? t.tags.filter(x => typeof x === "string").slice(0, 10) : [],
    subtasks: Array.isArray(t.subtasks) ? t.subtasks.map(normalizeSubtask).filter(Boolean) : [],
    projectId: typeof t.projectId === "string" ? t.projectId : "default",
    reminder: ["none", "day", "hour"].includes(t.reminder) ? t.reminder : "none",
    repeat: ["none", "daily", "weekly", "monthly"].includes(t.repeat) ? t.repeat : "none",
    nextCreated: !!t.nextCreated, // evita criar a próxima repetição duas vezes
    createdAt: t.createdAt || new Date().toISOString(),
    completedAt: t.completedAt || "",
  };
}

export function normalizeProject(p) {
  if (!p || typeof p.id !== "string" || typeof p.name !== "string" || !p.name.trim()) return null;
  return { id: p.id, name: text(p.name, 40) };
}

// ---------- Tarefas, projetos e preferências ----------
export function loadTasks() {
  const data = readJSON(key("tasks"), []);
  return Array.isArray(data) ? data.map(normalizeTask).filter(Boolean) : [];
}

export function saveTasks(tasks) {
  try { localStorage.setItem(key("tasks"), JSON.stringify(tasks)); return true; }
  catch { return false; }
}

export function loadProjects() {
  const data = readJSON(key("projects"), null);
  const list = Array.isArray(data) ? data.map(normalizeProject).filter(Boolean) : [];
  return list.length ? list : [{ id: "default", name: "Meu projeto" }];
}

export function saveProjects(projects) {
  try { localStorage.setItem(key("projects"), JSON.stringify(projects)); } catch {}
}

export function loadActiveProject() { try { return localStorage.getItem(key("active-project")) || "all"; } catch { return "all"; } }
export function saveActiveProject(id) { try { localStorage.setItem(key("active-project"), id); } catch {} }

export function isSeeded() { try { return localStorage.getItem(key("seeded")) === "1"; } catch { return true; } }
export function markSeeded() { try { localStorage.setItem(key("seeded"), "1"); } catch {} }

export function wasNotified(taskId, due) { try { return localStorage.getItem(key(`notified:${taskId}:${due}`)) === "1"; } catch { return true; } }
export function markNotified(taskId, due) { try { localStorage.setItem(key(`notified:${taskId}:${due}`), "1"); } catch {} }

export function saveTheme(theme) { try { localStorage.setItem(THEME_KEY, theme); } catch {} }

// ---------- Migração dos dados da versão sem login ----------
// Os dados antigos (sem conta) passam para a primeira conta criada, uma única vez.
export function migrateLegacy(id) {
  try {
    if (localStorage.getItem(LEGACY_DONE_KEY)) return false;
    const tasksKey = LEGACY_TASKS.find(k => localStorage.getItem(k) !== null);
    if (!tasksKey) return false;
    const prev = userId;
    userId = id;
    if (localStorage.getItem(key("tasks")) === null) {
      localStorage.setItem(key("tasks"), localStorage.getItem(tasksKey));
      const projects = localStorage.getItem(LEGACY_PROJECTS);
      if (projects) localStorage.setItem(key("projects"), projects);
      const active = localStorage.getItem(LEGACY_ACTIVE);
      if (active) localStorage.setItem(key("active-project"), active);
      localStorage.setItem(key("seeded"), "1");
    }
    localStorage.setItem(LEGACY_DONE_KEY, id);
    userId = prev;
    return true;
  } catch { return false; }
}