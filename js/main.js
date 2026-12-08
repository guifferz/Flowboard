import * as auth from "./auth.js";
import { setUser, migrateLegacy } from "./storage.js";
import { initApp } from "./app.js";

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

/* ---------- Entrada no app ---------- */
function startApp(user, { firstAccount = false } = {}) {
  setUser(user.id);
  // Os dados da versão antiga (sem login) vão para a primeira conta criada.
  if (firstAccount) migrateLegacy(user.id);
  $("#landing").hidden = true;
  $("#app").hidden = false;
  document.title = "FlowBoard";
  initApp(user, { onLogout: () => { auth.logout(); location.reload(); } });
}

/* ---------- Abas Entrar / Criar conta ---------- */
function showAuthTab(name) {
  $$("[data-auth]").forEach(b => {
    const on = b.dataset.auth === name;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", String(on));
  });
  $("#login-form").hidden = name !== "login";
  $("#register-form").hidden = name !== "register";
  $$(".auth-error").forEach(e => (e.hidden = true));
  $(name === "login" ? "#login-email" : "#register-name").focus();
}

function showError(form, message) {
  const box = form.querySelector(".auth-error");
  box.textContent = message;
  box.hidden = false;
}

async function handleSubmit(e, action) {
  e.preventDefault();
  const form = e.currentTarget, button = form.querySelector("button[type=submit]");
  form.querySelector(".auth-error").hidden = true;
  button.disabled = true;
  try {
    await action(form);
  } catch (err) {
    showError(form, err.message || "Algo deu errado. Tente de novo.");
  } finally {
    button.disabled = false;
  }
}

function setupLanding() {
  $("#landing").hidden = false;
  document.title = "FlowBoard · Organize seu dia";

  // Se já existe conta neste navegador, abre direto na aba "Entrar".
  showAuthTab(auth.hasAnyUser() ? "login" : "register");
  $$("[data-auth]").forEach(b => (b.onclick = () => showAuthTab(b.dataset.auth)));
  $$("[data-go-auth]").forEach(b => (b.onclick = () => {
    showAuthTab(b.dataset.goAuth);
    $("#auth-card").scrollIntoView({ behavior: "smooth", block: "center" });
  }));

  $("#login-form").addEventListener("submit", e => handleSubmit(e, async form => {
    const user = await auth.login(form.email.value, form.password.value);
    startApp(user);
  }));

  $("#register-form").addEventListener("submit", e => handleSubmit(e, async form => {
    if (form.password.value !== form.confirm.value) throw new Error("As senhas não são iguais.");
    const first = !auth.hasAnyUser();
    const user = await auth.register(form.name.value, form.email.value, form.password.value);
    startApp(user, { firstAccount: first });
  }));

  setupDemo();
}

/* ---------- Demonstração (somente visual, sem salvar nada) ---------- */
function setupDemo() {
  $$("[data-demo]").forEach(b => (b.onclick = () => {
    $$("[data-demo]").forEach(x => { const on = x === b; x.classList.toggle("active", on); x.setAttribute("aria-selected", String(on)); });
    $$(".demo-panel").forEach(p => p.classList.toggle("active", p.id === `demo-${b.dataset.demo}`));
  }));

  // Calendário de exemplo do mês atual com alguns dias marcados.
  const now = new Date(), y = now.getFullYear(), m = now.getMonth();
  const marks = { 3: ["medium"], 8: ["high", "low"], 12: ["medium"], 17: ["high"], 21: ["low", "medium"], 26: ["high"] };
  const grid = $("#demo-calendar-grid");
  grid.replaceChildren();
  ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].forEach(d => {
    const w = document.createElement("div"); w.className = "weekday"; w.textContent = d; grid.append(w);
  });
  const offset = (new Date(y, m, 1).getDay() + 6) % 7;
  const days = new Date(y, m + 1, 0).getDate();
  for (let i = 0; i < offset; i++) grid.append(document.createElement("span"));
  for (let d = 1; d <= days; d++) {
    const cell = document.createElement("div");
    cell.className = "calendar-day" + (d === now.getDate() ? " today" : "");
    const n = document.createElement("span"); n.className = "day-number"; n.textContent = d; cell.append(n);
    if (marks[d]) {
      const dots = document.createElement("span"); dots.className = "day-dots";
      marks[d].forEach(p => { const i = document.createElement("i"); i.className = `priority-dot ${p}`; dots.append(i); });
      cell.append(dots);
    }
    grid.append(cell);
  }
  $("#demo-month").textContent = now.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
}

/* ---------- Tema ---------- */
$("#land-theme")?.addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem("flowboard:theme", next); } catch {}
});

/* ---------- Início ---------- */
const user = auth.currentUser();
if (user) startApp(user);
else setupLanding();