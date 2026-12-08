// Contas locais. IMPORTANTE: sem servidor, isto organiza e separa os dados de cada pessoa
// neste navegador, mas NÃO é segurança de verdade. Quem tem acesso ao navegador pode ler
// o localStorage. Para proteção real é preciso backend (veja o README).

const USERS_KEY = "flowboard:users";
const SESSION_KEY = "flowboard:session";
const ITERATIONS = 150000;
const encoder = new TextEncoder();

const toHex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
const fromHex = hex => Uint8Array.from(hex.match(/../g).map(h => parseInt(h, 16)));

function readUsers() {
  try {
    const list = JSON.parse(localStorage.getItem(USERS_KEY));
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}
const writeUsers = list => localStorage.setItem(USERS_KEY, JSON.stringify(list));
const publicUser = u => ({ id: u.id, name: u.name, email: u.email });

async function hashPassword(password, saltHex) {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Seu navegador bloqueou a criptografia. Abra o app por localhost ou HTTPS.");
  }
  const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: fromHex(saltHex), iterations: ITERATIONS, hash: "SHA-256" },
    material, 256
  );
  return toHex(bits);
}

const validEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

export function hasAnyUser() { return readUsers().length > 0; }

export async function register(name, email, password) {
  name = name.trim();
  email = email.trim().toLowerCase();
  if (name.length < 2) throw new Error("Digite seu nome.");
  if (!validEmail(email)) throw new Error("Digite um e-mail válido.");
  if (password.length < 8) throw new Error("A senha precisa ter pelo menos 8 caracteres.");
  const users = readUsers();
  if (users.some(u => u.email === email)) throw new Error("Já existe uma conta com esse e-mail.");
  const salt = toHex(crypto.getRandomValues(new Uint8Array(16)));
  const user = {
    id: crypto.randomUUID(),
    name: name.slice(0, 40),
    email,
    salt,
    hash: await hashPassword(password, salt),
    createdAt: new Date().toISOString(),
  };
  users.push(user);
  writeUsers(users);
  localStorage.setItem(SESSION_KEY, user.id);
  return publicUser(user);
}

export async function login(email, password) {
  email = email.trim().toLowerCase();
  const user = readUsers().find(u => u.email === email);
  // Mesma mensagem para e-mail inexistente e senha errada.
  const fail = new Error("E-mail ou senha incorretos.");
  if (!user) throw fail;
  if ((await hashPassword(password, user.salt)) !== user.hash) throw fail;
  localStorage.setItem(SESSION_KEY, user.id);
  return publicUser(user);
}

export function currentUser() {
  try {
    const id = localStorage.getItem(SESSION_KEY);
    const user = id && readUsers().find(u => u.id === id);
    return user ? publicUser(user) : null;
  } catch { return null; }
}

export function logout() {
  try { localStorage.removeItem(SESSION_KEY); } catch {}
}