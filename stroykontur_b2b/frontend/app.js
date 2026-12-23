const API_BASE = window.location.protocol.startsWith("http")
  ? `${window.location.origin}/api`
  : "http://127.0.0.1:8000/api";

const state = {
  role: "developer", // 'developer' | 'architect'
  view: "home",      // 'home' | 'bureaus' | 'arch_dashboard' | 'developers' | 'calculator' | 'admin'
  theme: "light",
  bureaus: [],
  developers: [],
  pendingAdmin: { accounts: [], developers: [], reviews: [], legal: [] },
  claims: [
    {
      id: "ПРТ-2026/014",
      date: "2026-11-19",
      contract: "ДГ-2026/014 • СХ «Северная Корона»",
      issue: "Задержка выдачи спецификации витражных конструкций на 3 рабочих дня.",
      impact: "-0.4 балла (заморожено до рассмотрения)",
      status: "pending",
      objection: ""
    },
    {
      id: "ПРТ-2025/092",
      date: "2026-08-04",
      contract: "ДГ-2025/092 • ГК «Основа-Девелопмент»",
      issue: "Замечание экспертизы по расчёту КЕО в секции 2 (снято за 2 рабочих дня).",
      impact: "0.0 (снято)",
      status: "resolved",
      objection: "Замечание устранено до выдачи сводного заключения, подписан АПП №2."
    }
  ],
  backendOnline: false,
  selectedRole: "developer",
  authToken: localStorage.getItem("sk_auth_token") || "",
  currentUser: null,
  myProfile: null,
  myProjects: [],
  adminToken: sessionStorage.getItem("sk_admin_token") || ""
};

// Фотографии архитектуры из Unsplash. Это иллюстративные изображения, не портфолио участников.
const SK_PHOTOS = {
  1: "https://images.unsplash.com/photo-1777229514251-f946a6833921?auto=format&fit=crop&w=1600&q=82",
  2: "https://images.unsplash.com/photo-1773637780053-420d886b77e4?auto=format&fit=crop&w=1400&q=82",
  3: "https://images.unsplash.com/photo-1754573061125-b43b1637b541?auto=format&fit=crop&w=1400&q=82",
  4: "https://images.unsplash.com/photo-1777229514251-f946a6833921?auto=format&fit=crop&w=1400&q=82",
  5: "https://images.unsplash.com/photo-1773637780053-420d886b77e4?auto=format&fit=crop&w=1400&q=82",
  6: "https://images.unsplash.com/photo-1754573061125-b43b1637b541?auto=format&fit=crop&w=1400&q=82",
  7: "https://images.unsplash.com/photo-1773637780053-420d886b77e4?auto=format&fit=crop&w=2000&q=84",
  8: "https://images.unsplash.com/photo-1754573061125-b43b1637b541?auto=format&fit=crop&w=1400&q=82",
  9: "https://images.unsplash.com/photo-1777229514251-f946a6833921?auto=format&fit=crop&w=1400&q=82",
  10: "https://images.unsplash.com/photo-1773637780053-420d886b77e4?auto=format&fit=crop&w=1400&q=82"
};
function skPhoto(n) { return SK_PHOTOS[n] || SK_PHOTOS[1]; }
function getArchPhotoFallback() { return SK_PHOTOS[1]; }
document.addEventListener("error", e => {
  const t = e.target;
  if (t && t.tagName === "IMG" && !t.dataset.skfb) {
    t.dataset.skfb = "1";
    t.style.display = "none";
    t.parentElement?.classList.add("image-unavailable");
  }
}, true);

document.addEventListener("DOMContentLoaded", async () => {
  applyTheme(state.theme);
  try {
    await checkBackendAndLoad();
  } catch (error) {
    console.error("Backend initialization failed:", error);
    state.backendOnline = false;
    try { loadFallbackData(); } catch (_) {}
  }
  if (state.authToken) {
    try {
      const me = await fetch(`${API_BASE}/accounts/me`, { headers: { Authorization: `Bearer ${state.authToken}` } });
      if (me.ok) { state.currentUser = await me.json(); state.role = state.currentUser.role; await refreshAllData(); if (state.currentUser.status === "approved") state.view = "cabinet"; }
      else { state.authToken = ""; localStorage.removeItem("sk_auth_token"); }
    } catch (_) {}
  }
  if (window.location.hash === "#admin") {
    state.view = "admin";
    state.adminToken = "";
  }
  renderNav();
  renderView();
});

function applyTheme(theme) {
  state.theme = theme;
  document.body.setAttribute("data-theme", theme);
  localStorage.setItem("sk_theme_homees", theme);
  const label = document.getElementById("themeLabel");
  if (label) {
    label.textContent = theme === "light" ? "Тёмная тема" : "Светлая тема";
  }
}

function toggleTheme() {
  applyTheme(state.theme === "light" ? "dark" : "light");
}

function toggleMobileNav() {
  const nav = document.getElementById("mainNav");
  const button = document.getElementById("mobileNavBtn");
  const isOpen = nav.classList.toggle("open");
  if (button) button.setAttribute("aria-expanded", String(isOpen));
}

async function checkBackendAndLoad() {
  try {
    const h = await fetch(`${API_BASE}/health`);
    if (h.ok) {
      state.backendOnline = true;
      const apiStatus = document.getElementById("apiStatusText");
      if (apiStatus) apiStatus.textContent = "Активно (FastAPI + SQLite)";
      await refreshAllData();
      return;
    }
  } catch (e) {
    // Fallback below
  }
  state.backendOnline = false;
  const apiStatus = document.getElementById("apiStatusText");
  if (apiStatus) apiStatus.textContent = "Автономный режим (запустите START_WINDOWS.bat)";
  loadFallbackData();
}

async function refreshAllData() {
  if (!state.backendOnline) return;
  const headers = state.authToken ? { Authorization: `Bearer ${state.authToken}` } : {};
  const [bRes, dRes] = await Promise.all([
    fetch(`${API_BASE}/bureaus`, { headers }),
    fetch(`${API_BASE}/developers`, { headers })
  ]);
  if (bRes.ok) state.bureaus = await bRes.json();
  if (dRes.ok) state.developers = await dRes.json();
  if (state.currentUser && state.authToken) {
    const pRes = await fetch(`${API_BASE}/accounts/me/profile`, { headers });
    if (pRes.ok) {
      const data = await pRes.json();
      state.myProfile = data;
      state.myProjects = data.projects || [];
      try { const dr = await fetch(`${API_BASE}/accounts/me/dashboard`, { headers: { Authorization: `Bearer ${state.authToken}` } }); state.myDash = dr.ok ? await dr.json() : null; } catch (e) { state.myDash = null; }
    }
  }
}

function updateAdminBadge() {
  const total =
    (state.pendingAdmin.accounts?.length || 0) +
    (state.pendingAdmin.developers?.length || 0) +
    (state.pendingAdmin.reviews?.length || 0) +
    (state.pendingAdmin.legal?.length || 0);
  const badge = document.getElementById("adminBadge");
  if (badge) badge.textContent = total;
}

function loadFallbackData() {
  state.bureaus = [
    {
      id: 1,
      name: "АБ «Модуль-Проект»",
      city: "Москва",
      sro: "СРО-П-045-11022014",
      founded: 2014,
      staff_count: 74,
      specialization: "Жилые комплексы бизнес- и комфорт-класса",
      stages: "АГР, ПД, РД, BIM",
      min_budget_mln: 18.0,
      rate_per_sqm: 2400,
      rating_overall: 94.8,
      m_deadlines: 96.0,
      m_expertise: 98.0,
      m_bim: 95.0,
      m_budget: 92.0,
      m_law: 93.0,
      projects_done: 42,
      active_contracts: 4,
      description: "Специализация на монолитно-каркасном домостроении, прохождении Мосгосэкспертизы с первого захода и сквозном BIM-моделировании LOD 400.",
      cover_image: skPhoto(3),
      portfolio: [
        { code: "ПР-2025/01", title: "ЖК «Квартал Набережный»", area: "84 000 м²", stage: "ПД + РД + Авторский надзор", expertise: "Положительное заключение МГЭ", year: 2025, image: skPhoto(3) },
        { code: "ПР-2024/14", title: "МФК «Северный Контур»", area: "52 500 м²", stage: "АГР + ПД (BIM)", expertise: "Свидетельство АГР получено", year: 2024, image: skPhoto(2) }
      ],
      reviews: [
        { author_company: "ГК «Основа-Девелопмент»", contract_code: "ДГ-2025/041", score: 9.6, comment: "Раздел ПД по корпусам 1–3 прошёл негосударственную экспертизу без замечаний по конструктиву.", created_at: "2026-10-14" }
      ]
    },
    {
      id: 2,
      name: "Проектный институт «ГрадИнжиниринг»",
      city: "Санкт-Петербург",
      sro: "СРО-П-112-08092011",
      founded: 2011,
      staff_count: 118,
      specialization: "Крупнопанельное и сборно-монолитное жильё, КОТ",
      stages: "ПД, РД, Генплан, Инженерные сети",
      min_budget_mln: 25.0,
      rate_per_sqm: 2100,
      rating_overall: 92.4,
      m_deadlines: 94.0,
      m_expertise: 95.0,
      m_bim: 89.0,
      m_budget: 93.0,
      m_law: 91.0,
      projects_done: 68,
      active_contracts: 6,
      description: "Комплексное проектирование территорий комплексного освоения (КОТ), внутриплощадочных магистральных сетей и социальных объектов.",
      cover_image: skPhoto(4),
      portfolio: [
        { code: "ПР-2025/08", title: "ЖР «Балтийская Дуга»", area: "140 000 м²", stage: "ППТ + ПД + РД", expertise: "Госэкспертиза СПб", year: 2025, image: skPhoto(4) },
        { code: "ПР-2024/19", title: "Школа на 1125 мест, Приморский р-н", area: "21 400 м²", stage: "ПД + РД", expertise: "Положительное заключение", year: 2024, image: skPhoto(5) }
      ],
      reviews: [
        { author_company: "СХ «Северная Корона»", contract_code: "ДГ-2025/118", score: 9.2, comment: "Сильный инженерный блок по наружным сетям.", created_at: "2026-11-02" }
      ]
    },
    {
      id: 3,
      name: "Студия «АрхТектоника»",
      city: "Екатеринбург",
      sro: "СРО-П-088-19042016",
      founded: 2016,
      staff_count: 48,
      specialization: "Общественные здания, бизнес-центры, редевелопмент",
      stages: "Концепция, АГР, ПД, BIM",
      min_budget_mln: 12.0,
      rate_per_sqm: 2650,
      rating_overall: 91.2,
      m_deadlines: 89.0,
      m_expertise: 93.0,
      m_bim: 96.0,
      m_budget: 88.0,
      m_law: 90.0,
      projects_done: 31,
      active_contracts: 3,
      description: "Архитектурные концепции высокой сложности, фасадные системы НВФ/СПК, информационное моделирование в Revit и Renga.",
      cover_image: skPhoto(2),
      portfolio: [
        { code: "ПР-2025/03", title: "БЦ «Исеть-Тауэр Блок Б»", area: "46 000 м²", stage: "АГР + ПД", expertise: "Негосударственная экспертиза", year: 2025, image: skPhoto(2) }
      ],
      reviews: []
    },
    {
      id: 4,
      name: "АМ «Вертикаль-Проект»",
      city: "Москва",
      sro: "СРО-П-019-22062012",
      founded: 2012,
      staff_count: 92,
      specialization: "Высотные жилые комплексы (100м+) и многоуровневые стилобаты",
      stages: "АГР, ПД, РД, СТУ, BIM",
      min_budget_mln: 35.0,
      rate_per_sqm: 3100,
      rating_overall: 96.1,
      m_deadlines: 97.0,
      m_expertise: 97.0,
      m_bim: 98.0,
      m_budget: 94.0,
      m_law: 95.0,
      projects_done: 54,
      active_contracts: 5,
      description: "Проектирование уникальных и высотных объектов, разработка и защита СТУ по пожарной безопасности и конструктивным решениям.",
      cover_image: skPhoto(6),
      portfolio: [
        { code: "ПР-2025/12", title: "ЖК «Триумф-Парк Высота»", area: "112 000 м²", stage: "АГР + ПД + РД", expertise: "ФАУ Главгосэкспертиза", year: 2025, image: skPhoto(6) }
      ],
      reviews: []
    }
  ];

  state.developers = [
    {
      id: 1,
      name: "ГК «Основа-Девелопмент»",
      inn: "7704819204",
      city: "Москва",
      segment: "Бизнес и комфорт-класс",
      volume_sqm: 640000,
      rating_overall: 93.5,
      m_payment: 96.0,
      m_tz_clarity: 91.0,
      m_copyright: 94.0,
      m_arbitration: 93.0,
      completed_objects: 19,
      avg_delay_days: 2,
      description: "Соблюдает график авансирования этапов ПД/РД в течение 5 банковских дней после подписания АПП.",
      reviews: []
    },
    {
      id: 2,
      name: "Строительный холдинг «Северная Корона»",
      inn: "7810492811",
      city: "Санкт-Петербург",
      segment: "Комплексное освоение территорий (КОТ)",
      volume_sqm: 920000,
      rating_overall: 89.2,
      m_payment: 88.0,
      m_tz_clarity: 86.0,
      m_copyright: 92.0,
      m_arbitration: 91.0,
      completed_objects: 27,
      avg_delay_days: 6,
      description: "Крупный заказчик с большим объёмом РД. Корректировки оформляются через допсоглашения.",
      reviews: []
    }
  ];
}

function setRole(role, targetView = null) {
  state.role = role;
  state.selectedRole = role;
  state.view = targetView || (state.currentUser ? "cabinet" : "auth");
  renderNav(); renderView();
}

function scrollHomeTo(id) {
  const target = document.getElementById(id);
  if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function openAdminPanel() {
  state.view = "admin";
  state.adminToken = "";
  window.location.hash = "admin";
  renderNav();
  renderView();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function switchView(view) {
  if (["arch_dashboard", "cabinet"].includes(view) &&
      (!state.currentUser || state.currentUser.status !== "approved")) {
    state.selectedRole = state.role;
    state.view = "auth";
    renderNav();
    renderView();
    return;
  }
  state.view = view;
  document.getElementById("mainNav").classList.remove("open");
  const mobileNavButton = document.getElementById("mobileNavBtn");
  if (mobileNavButton) mobileNavButton.setAttribute("aria-expanded", "false");
  renderNav(); renderView();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderNav() {
  const nav = document.getElementById("mainNav");
  if (state.view === "admin") { nav.innerHTML = ""; return; }
  const publicLinks = [
    { id: "bureaus", label: "Архитектурные бюро" },
    { id: "developers", label: "Застройщики" },
    { id: "calculator", label: "Калькулятор ПИР" }
  ];
  const accountLinks = state.currentUser && state.currentUser.status === "approved"
    ? [{ id: "cabinet", label: "Мой кабинет" }] : [];
  nav.innerHTML = [...accountLinks, ...publicLinks].map(link => {
    const active = state.view === link.id || (link.id === "cabinet" && state.view === "arch_dashboard");
    return `<button class="nav-link ${active ? "active" : ""}" ${active ? 'aria-current="page"' : ""} onclick="switchView('${link.id}')">${link.label}</button>`;
  }).join("") + (state.currentUser && state.currentUser.status === "approved"
    ? `<button class="nav-link" onclick="logoutAccount()">Выйти</button>`
    : `<button class="nav-link nav-login" onclick="beginLogin()">Войти</button>`);
}

function renderView() {
  const root = document.getElementById("appContainer");
  if (state.view === "home") root.innerHTML = renderHomeView();
  else if (state.view === "auth") root.innerHTML = renderAuthView();
  else if (state.view === "admin") root.innerHTML = renderAdminView();
  else if (state.view === "bureaus") root.innerHTML = renderBureausView();
  else if (state.view === "developers") root.innerHTML = renderDevelopersView();
  else if (state.view === "calculator") root.innerHTML = renderCalculatorView();
  else if (state.view === "arch_dashboard" || state.view === "cabinet") {
    root.innerHTML = state.currentUser && state.currentUser.status === "approved"
      ? renderCompanyDashboardView() : renderAuthView();
  }
  if (state.view === "admin" && state.adminToken) prepareAdminTablesForMobile();
}

/* ==================== АВТОРИЗАЦИЯ И РЕГИСТРАЦИЯ ==================== */
function beginRegistration(role = "developer") {
  state.selectedRole = role;
  state.role = role;
  state.view = "auth";
  renderNav();
  renderView();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function beginLogin() {
  state.view = "auth";
  renderNav();
  renderView();
  const loginEmail = document.getElementById("loginEmail");
  if (loginEmail) loginEmail.focus();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderAuthView() {
  const role = state.selectedRole || state.role || "developer";
  return `
    <section class="section-block auth-section">
      <div class="container auth-container">
        <button class="text-button" type="button" onclick="switchView('home')">← На главную</button>
        <div class="auth-card">
          <div class="mono-tag">СТРОЙКОНТУР B2B · ЛИЧНЫЙ ДОСТУП</div>
          <h2>Рабочее пространство</h2>
          <p>Войдите в существующую учётную запись или создайте аккаунт организации.</p>
          <div class="auth-tabs">
            <button type="button" class="active" id="loginTab" onclick="showAuthMode('login')">Вход</button>
            <button type="button" id="registerTab" onclick="showAuthMode('register')">Регистрация</button>
          </div>
          <div id="authLoginPanel">
            <form class="auth-form" onsubmit="submitLogin(event)">
              <label for="loginEmail">Электронная почта</label>
              <input id="loginEmail" type="email" autocomplete="username" required placeholder="name@company.ru">
              <label for="loginPassword">Пароль</label>
              <input id="loginPassword" type="password" autocomplete="current-password" required placeholder="Ваш пароль">
              <button class="btn-primary" type="submit">Войти в систему</button>
            </form>
          </div>
          <div id="authRegisterPanel" style="display:none">
            <div class="form-group">
              <label>Тип организации</label>
              <div class="auth-tabs role-tabs">
                <button type="button" id="roleDeveloper" class="${role === "developer" ? "active" : ""}" onclick="chooseAuthRole('developer')">Застройщик</button>
                <button type="button" id="roleArchitect" class="${role === "architect" ? "active" : ""}" onclick="chooseAuthRole('architect')">Архитектурное бюро</button>
              </div>
            </div>
            <form class="auth-form" onsubmit="submitRegistration(event)">
              <label for="regCompany">Название организации</label>
              <input id="regCompany" required minlength="2" maxlength="180" placeholder="ООО «Название»">
              <label for="regInn">ИНН</label>
              <input id="regInn" required inputmode="numeric" minlength="10" maxlength="12" pattern="[0-9]{10}|[0-9]{12}" placeholder="10 или 12 цифр">
              <label for="regContact">Контактное лицо</label>
              <input id="regContact" required minlength="2" maxlength="120" placeholder="Фамилия Имя">
              <label for="regEmail">Электронная почта</label>
              <input id="regEmail" type="email" required autocomplete="email" placeholder="name@company.ru">
              <label for="regPassword">Пароль (не менее 10 символов)</label>
              <input id="regPassword" type="password" required minlength="10" maxlength="128" autocomplete="new-password">
              <label for="regCity">Город</label>
              <input id="regCity" maxlength="120" placeholder="Москва">
              <label for="regSpecialization">Специализация</label>
              <input id="regSpecialization" maxlength="240" placeholder="Жилые комплексы, BIM, проектирование...">
              <label for="regWebsite">Сайт организации</label>
              <input id="regWebsite" type="url" maxlength="300" placeholder="https://">
              <label for="regDescription">Краткое описание</label>
              <textarea id="regDescription" maxlength="2000" rows="3" placeholder="Основные направления и опыт организации"></textarea>
              <button class="btn-primary" type="submit">Создать аккаунт</button>
            </form>
          </div>
          <div id="authMessage" class="auth-message" role="status" aria-live="polite"></div>
        </div>
      </div>
    </section>`;
}

function showAuthMode(mode) {
  const isRegister = mode === "register";
  document.getElementById("authLoginPanel").style.display = isRegister ? "none" : "block";
  document.getElementById("authRegisterPanel").style.display = isRegister ? "block" : "none";
  document.getElementById("loginTab").classList.toggle("active", !isRegister);
  document.getElementById("registerTab").classList.toggle("active", isRegister);
}

function chooseAuthRole(role) {
  state.selectedRole = role;
  document.getElementById("roleDeveloper").classList.toggle("active", role === "developer");
  document.getElementById("roleArchitect").classList.toggle("active", role === "architect");
}


async function submitLogin(event) {
  event.preventDefault();
  const message = document.getElementById("authMessage");
  const button = event.submitter || event.target.querySelector('button[type="submit"]');
  button.disabled = true;
  message.textContent = "Проверяем данные...";
  message.className = "auth-message";
  try {
    const response = await fetch(`${API_BASE}/accounts/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: document.getElementById("loginEmail").value.trim(),
        password: document.getElementById("loginPassword").value
      })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Не удалось выполнить вход");
    if (data.status !== "approved" || !data.access_token) {
      message.textContent = "Заявка организации ещё ожидает проверки администратором.";
      message.className = "auth-message";
      return;
    }
    state.authToken = data.access_token;
    localStorage.setItem("sk_auth_token", state.authToken);
    state.currentUser = data.user;
    state.role = data.user.role;
    state.selectedRole = data.user.role;
    state.view = "cabinet";
    await refreshAllData();
    renderNav();
    renderView();
  } catch (error) {
    message.textContent = error.message || "Ошибка входа";
    message.className = "auth-message error";
  } finally {
    button.disabled = false;
  }
}

async function submitRegistration(event) {
  event.preventDefault();
  const message = document.getElementById("authMessage");
  const button = event.submitter || event.target.querySelector('button[type="submit"]');
  button.disabled = true;
  message.textContent = "Создаём учётную запись...";
  message.className = "auth-message";
  const value = id => document.getElementById(id).value.trim();
  try {
    const response = await fetch(`${API_BASE}/accounts/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        role: state.selectedRole || state.role,
        company_name: value("regCompany"),
        inn: value("regInn"),
        contact_name: value("regContact"),
        email: value("regEmail"),
        password: document.getElementById("regPassword").value,
        city: value("regCity"),
        specialization: value("regSpecialization"),
        website_url: value("regWebsite"),
        description: value("regDescription")
      })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || "Не удалось отправить заявку");
    if (!data.access_token || !data.user) throw new Error("Регистрация завершилась без данных для входа. Попробуйте войти вручную.");
    state.authToken = data.access_token;
    localStorage.setItem("sk_auth_token", data.access_token);
    state.currentUser = data.user;
    state.role = data.user.role;
    state.selectedRole = data.user.role;
    event.target.reset();
    await refreshAllData();
    state.view = "cabinet";
    renderNav();
    renderView();
    window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (error) {
    message.textContent = error.message || "Ошибка регистрации";
    message.className = "auth-message error";
  } finally {
    button.disabled = false;
  }
}

/* ==================== ГЛАВНОЕ МЕНЮ, ВЫБОР РОЛИ И ПОДРОБНО О ПЛАТФОРМЕ ==================== */
function renderHomeView() {
  const heroImage = skPhoto(7);
  const sampleBureau = state.bureaus[0] || {};
  const sampleStages = String(sampleBureau.stages || "АГР, ПД, РД, BIM")
    .split(/[,;•]/).map(value => value.trim()).filter(Boolean).slice(0, 4);
  const sampleRating = Number(sampleBureau.rating_overall || 0);
  const sampleStaff = Number(sampleBureau.staff_count || 0);
  const sampleProjectsCount = Number(sampleBureau.projects_done || (sampleBureau.portfolio || []).length || 0);
  const initials = String(sampleBureau.name || "АБ").replace(/[«»"']/g, "").trim().split(/\s+/).slice(0, 2).map(part => part[0] || "").join("").toUpperCase() || "АБ";
  return `
    <section class="landing-hero">
      <div class="container landing-hero-grid">
        <div class="landing-copy">
          <div class="landing-eyebrow"><span></span> ИНФОРМАЦИОННАЯ ПЛАТФОРМА ДЛЯ СТРОИТЕЛЬНОЙ ОТРАСЛИ</div>
          <h1>Реестр участников<br><em>строительного рынка</em></h1>
          <p>СТРОЙКОНТУР объединяет проектные организации и застройщиков: помогает изучать профиль компаний, сопоставлять компетенции, предварительно оценивать стоимость ПИР и фиксировать договорные вопросы.</p>
          <div class="landing-actions">
            <button class="landing-primary" onclick="scrollHomeTo('roles')">Выбрать тип организации <span>→</span></button>
            <button class="landing-secondary" onclick="beginLogin()">Войти в систему</button>
          </div>
          <div class="landing-proof"><span class="proof-dot"></span><span>Демонстрационная версия · тестовые сведения</span></div>
        </div>
        <div class="landing-visual">
          <img src="${heroImage}" alt="Архитектура современного общественного здания" onerror="this.style.display='none';this.parentElement.classList.add('image-fallback')">
          <div class="landing-image-caption"><span>ВИЗУАЛЬНЫЙ ПРИМЕР</span><strong>Архитектура<br>и девелопмент</strong></div>
          <div class="landing-image-index">СТРОЙКОНТУР <span>/ B2B</span></div>
        </div>
      </div>
    </section>

    <section class="landing-role-choice" id="roles">
      <div class="container">
        <div class="landing-section-head">
          <div><div class="landing-eyebrow">УЧАСТНИКАМ ПЛАТФОРМЫ</div><h2>Два типа организаций —<br>единая рабочая среда</h2></div>
          <p>Выберите профиль, чтобы перейти к регистрации. Регистрация открывает демонстрационный личный кабинет. Проверка организации и реквизитов в этой версии не выполняется.</p>
        </div>
        <div class="role-gateway-grid">
          <button class="role-gateway-card role-choice-card" onclick="beginRegistration('architect')">
            <img src="${skPhoto(1)}" alt="Архитектурное бюро" loading="lazy">
            <span class="role-choice-overlay"></span>
            <span class="role-choice-content">
              <span class="landing-eyebrow">01 / ПРОЕКТИРОВЩИКАМ</span>
              <strong>Архитектурное бюро</strong>
              <small>Профиль организации, специализация, проектное портфолио и сведения о выполненных работах.</small>
              <b>Регистрация бюро <span>→</span></b>
            </span>
          </button>
          <button class="role-gateway-card role-choice-card" onclick="beginRegistration('developer')">
            <img src="${skPhoto(2)}" alt="Девелоперская компания" loading="lazy">
            <span class="role-choice-overlay"></span>
            <span class="role-choice-content">
              <span class="landing-eyebrow">02 / ЗАКАЗЧИКАМ</span>
              <strong>Застройщик / девелопер</strong>
              <small>Профиль девелопера, портфель объектов, подбор проектировщиков и оценка взаимодействия.</small>
              <b>Регистрация компании <span>→</span></b>
            </span>
          </button>
        </div>
        <div class="auth-existing">Уже есть учётная запись? <button class="text-button" onclick="beginLogin()">Перейти ко входу</button></div>
      </div>
    </section>

    <section class="landing-workflow" id="workflow">
      <div class="container">
        <div class="landing-section-head">
          <div><div class="landing-eyebrow">ПОРЯДОК РАБОТЫ</div><h2>От заявки до рабочего кабинета</h2></div>
          <p>В демонстрационной версии показан базовый сценарий взаимодействия участников с платформой.</p>
        </div>
        <div class="workflow-list">
          <article class="workflow-step"><span class="workflow-no">01</span><div><h3>Регистрация организации</h3><p>Представитель указывает реквизиты, контактные данные и специализацию компании.</p></div><span class="workflow-tag">ЗАЯВКА</span></article>
          <article class="workflow-step"><span class="workflow-no">02</span><div><h3>Проверка модератором</h3><p>Администратор рассматривает заявку и принимает решение о допуске в рабочую среду.</p></div><span class="workflow-tag">МОДЕРАЦИЯ</span></article>
          <article class="workflow-step"><span class="workflow-no">03</span><div><h3>Работа с инструментами</h3><p>Каталоги и предварительный расчёт доступны посетителям. После одобрения заявки открывается личный кабинет организации.</p></div><span class="workflow-tag">ДОСТУП</span></article>
        </div>
      </div>
    </section>

    <section class="workspace-preview" id="workspace">
      <div class="container">
        <div class="workspace-head">
          <div><div class="landing-eyebrow">ФРАГМЕНТ РАБОЧЕГО ИНТЕРФЕЙСА</div><h2>От сведений об организации — к предварительному расчёту</h2></div>
          <p>Ниже показаны два сценария платформы: пример профиля участника реестра и расчёт по условным параметрам объекта.</p>
        </div>
        <div class="workspace-grid">
          <article class="workspace-record">
            <div class="workspace-preview-topline"><span>01 / РЕЕСТР АРХИТЕКТУРНЫХ БЮРО</span><span class="workspace-preview-status">ДЕМО-ПРОФИЛЬ</span></div>
            <div class="workspace-company-line">
              <div class="workspace-monogram">${escapeHtml(initials)}</div>
              <div><h3 class="workspace-company-name">${escapeHtml(sampleBureau.name || "Архитектурное бюро")}</h3><div class="workspace-company-meta">${escapeHtml(sampleBureau.city || "Город не указан")} · ${sampleStaff > 0 ? `${sampleStaff} специалистов` : "штат не указан"}</div></div>
              <div class="workspace-score"><strong>${sampleRating > 0 ? sampleRating.toFixed(1) : "—"}</strong><span>ИНДЕКС ПРОФИЛЯ</span></div>
            </div>
            <div class="workspace-specialization">${escapeHtml(sampleBureau.specialization || "Специализация организации отображается в карточке реестра.")}</div>
            <div class="workspace-tags">${(sampleStages.length ? sampleStages : ["ПД", "РД"]).map(stage => `<span>${escapeHtml(stage)}</span>`).join("")}</div>
            <div class="workspace-record-footer"><div><small>ПРОЕКТНЫЙ ОПЫТ</small><strong>${sampleProjectsCount > 0 ? `${sampleProjectsCount} проектов` : "Портфолио формируется"}</strong></div><button class="workspace-text-link" onclick="switchView('bureaus')">Перейти в реестр →</button></div>
          </article>
          <article class="workspace-estimate">
            <div class="workspace-preview-topline"><span>02 / КАЛЬКУЛЯТОР ПИР</span><span>ПРИМЕР</span></div>
            <div class="workspace-estimate-kicker">ЖИЛОЙ КОМПЛЕКС · ПЯТЬ СТАДИЙ</div>
            <h3>113,08 млн ₽</h3>
            <p class="workspace-estimate-caption">Предварительная оценка на условных исходных данных. Не является сметой или коммерческим предложением.</p>
            <div class="workspace-estimate-data"><div><span>Наземная площадь</span><strong>42 000 м²</strong></div><div><span>Паркинг</span><strong>8 500 м²</strong></div></div>
            <div class="workspace-stage-line"><span>КОНЦЕПЦИЯ</span><span>АГР</span><span>ПД</span><span>РД</span><span>BIM</span></div>
            <button class="workspace-text-link" onclick="switchView('calculator')">Открыть калькулятор →</button>
          </article>
        </div>
        <p class="workspace-note">Организации, рейтинги, портфолио и расчётные значения в этом примере демонстрационные.</p>
      </div>
    </section>

    <section class="landing-section" id="platform">
      <div class="container">
        <div class="landing-section-head">
          <div><div class="landing-eyebrow">ФУНКЦИОНАЛЬНЫЕ МОДУЛИ</div><h2>Инструменты платформы</h2></div>
          <p>Каждый раздел решает отдельную задачу — от первичного поиска партнёра до предварительного расчёта и работы с договорными вопросами.</p>
        </div>
        <div class="module-register">
          <button class="module-row" onclick="switchView('bureaus')"><span class="module-code">01</span><span class="module-main"><strong>Реестр архитектурных бюро</strong><small>Профили, специализация, портфолио, показатели и отзывы.</small></span><span class="module-meta">КАТАЛОГ <b>↗</b></span></button>
          <button class="module-row" onclick="switchView('developers')"><span class="module-code">02</span><span class="module-main"><strong>Реестр застройщиков</strong><small>Профили девелоперов, параметры портфеля и сведения о взаимодействии.</small></span><span class="module-meta">КАТАЛОГ <b>↗</b></span></button>
          <button class="module-row" onclick="switchView('calculator')"><span class="module-code">03</span><span class="module-main"><strong>Калькулятор ПИР</strong><small>Предварительная оценка стоимости проектно-изыскательских работ по параметрам объекта.</small></span><span class="module-meta">РАСЧЁТ <b>↗</b></span></button>
          <button class="module-row" onclick="beginLogin()"><span class="module-code">04</span><span class="module-main"><strong>Правовой контур</strong><small>Обращения, замечания и история рассмотрения вопросов по договорным отношениям.</small></span><span class="module-meta">ОБРАЩЕНИЯ <b>↗</b></span></button>
        </div>
      </div>
    </section>

    <section class="landing-projects">
      <div class="container landing-projects-inner">
        <div class="landing-projects-copy">
          <div class="landing-eyebrow">ПРЕДМЕТНАЯ ОБЛАСТЬ</div>
          <h2>Проектирование, строительство, договорные отношения</h2>
          <p>Платформа ориентирована на взаимодействие двух сторон строительного проекта: заказчика и проектной организации. В центре — сведения о компании, её компетенциях, проектном опыте и исполнении обязательств.</p>
          <div class="landing-photo-note">Фотография используется как иллюстрация отрасли и не относится к портфолио зарегистрированной организации.</div>
        </div>
        <div class="landing-project-photo"><img src="${skPhoto(8)}" alt="Жилой комплекс и благоустроенная территория" loading="lazy"></div>
      </div>
    </section>

    <section class="landing-disclaimer">
      <div class="container landing-disclaimer-inner">
        <span class="disclaimer-mark">i</span>
        <div><strong>О демонстрационных данных</strong><p>Названия организаций, рейтинги, проекты и показатели в демонстрационной версии используются для показа сценариев работы. Они не являются подтверждённой рыночной статистикой или независимыми заключениями.</p></div>
      </div>
    </section>
  `;
}

function renderBureausView() {
  const cities = ["Все", ...new Set(state.bureaus.map(b => b.city))];
  return `
    <section class="section-block">
      <div class="container">
        <div class="section-head">
          <div>
            <div class="mono-tag">РЕЕСТР • ДЕМОНСТРАЦИОННЫЕ СВЕДЕНИЯ</div>
            <h2>Архитектурные бюро и проектные организации</h2>
            <p>Профили компаний, специализация, проектное портфолио и опубликованные отзывы. Данные в этой версии используются для демонстрации возможностей платформы.</p>
            <div class="notice" style="margin-top:12px;">Сведения и показатели не являются независимой проверкой компаний, подтверждённой рыночной статистикой или оценкой СРО.</div>
          </div>
        </div>

        <div class="filter-bar">
          <div>
            <label style="font-size:11.5px; font-weight:700; display:block; margin-bottom:4px;">Город дислокации</label>
            <select id="filterCity" onchange="filterBureausDOM()">
              ${cities.map(c => `<option value="${c}">${c}</option>`).join("")}
            </select>
          </div>
          <div>
            <label style="font-size:11.5px; font-weight:700; display:block; margin-bottom:4px;">Стадия проектирования</label>
            <select id="filterStage" onchange="filterBureausDOM()">
              <option value="Все">Все стадии (АГР, ПД, РД, BIM)</option>
              <option value="АГР">АГР (Архитектурно-град. решение)</option>
              <option value="ПД">ПД (Проектная документация)</option>
              <option value="РД">РД (Рабочая документация)</option>
              <option value="BIM">BIM-моделирование</option>
            </select>
          </div>
          <div>
            <label style="font-size:11.5px; font-weight:700; display:block; margin-bottom:4px;">Минимальный рейтинг</label>
            <select id="filterRating" onchange="filterBureausDOM()">
              <option value="0">Любой индекс (от 0)</option>
              <option value="90">От 90.0 баллов</option>
              <option value="93">От 93.0 баллов (Лидеры)</option>
            </select>
          </div>
          <div>
            <label style="font-size:11.5px; font-weight:700; display:block; margin-bottom:4px;">Поиск по названию / объекту</label>
            <input type="text" id="filterSearch" placeholder="Например: Модуль, высотные, BIM..." oninput="filterBureausDOM()" />
          </div>
        </div>

        <div class="grid-2" id="bureausListContainer">
          ${renderBureauCardsHTML(state.bureaus)}
        </div>
        ${state.currentUser && state.currentUser.status === "approved"
          ? state.currentUser.role === "architect"
            ? `<div class="card public-action-note"><div class="mono-tag">ПРОФИЛЬ ОРГАНИЗАЦИИ</div><h3>Управляйте карточкой своего бюро</h3><p>Заполните профиль и добавьте проекты, чтобы сведения об организации появились в реестре.</p><button class="btn-primary" onclick="switchView('cabinet')">Открыть личный кабинет</button></div>`
            : `<div class="notice public-action-note">Вы вошли как застройщик. Реестр архитектурных бюро доступен для просмотра.</div>`
          : `<div class="card public-action-note"><div class="mono-tag">УЧАСТИЕ В РЕЕСТРЕ</div><h3>Представляете архитектурное бюро?</h3><p>Создайте учётную запись, заполните профиль организации и добавьте проекты в личном кабинете.</p><button class="btn-primary" onclick="beginRegistration('architect')">Зарегистрировать бюро</button></div>`}
      </div>
    </section>
  `;
}



function filterBureausDOM() {
  const city = document.getElementById("filterCity").value;
  const stage = document.getElementById("filterStage").value;
  const minR = parseFloat(document.getElementById("filterRating").value || "0");
  const q = (document.getElementById("filterSearch").value || "").toLowerCase().trim();

  const filtered = state.bureaus.filter(b => {
    if (city !== "Все" && b.city !== city) return false;
    if (stage !== "Все" && !b.stages.includes(stage)) return false;
    if (b.rating_overall < minR) return false;
    if (q && !(b.name.toLowerCase().includes(q) || b.specialization.toLowerCase().includes(q) || b.description.toLowerCase().includes(q))) return false;
    return true;
  });

  document.getElementById("bureausListContainer").innerHTML = renderBureauCardsHTML(filtered);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[ch]));
}
function escapeAttribute(value) {
  return String(value || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function renderBureauCardsHTML(list) {
  if (!list.length) {
    return `<div class="card">По выбранным параметрам фильтрации проектные организации не найдены.</div>`;
  }
  return list.map(b => {
    const mainProj = (b.portfolio && b.portfolio.length) ? b.portfolio[0] : null;
    const coverImg = b.cover_image || (mainProj && mainProj.image) || getArchPhotoFallback(b.name, b.city);
    const fallbackDataUri = getArchPhotoFallback(mainProj ? mainProj.title : b.name, b.city);

    return `
      <div class="bureau-card">
        <div class="project-cover-wrap">
          <img
            class="project-cover-img"
            src="${escapeAttribute(coverImg)}"
            alt="Проект ${escapeAttribute(b.name)}"
            loading="lazy"
            onerror="this.onerror=null;this.src='${escapeAttribute(fallbackDataUri)}';"
          />
          <div class="project-cover-overlay">
            <div class="project-cover-top">
              <span class="cover-pill">${escapeHtml(b.stages)}</span>
              <span class="cover-rating-pill">${Number(b.rating_overall) > 0 ? `${b.rating_overall} / 100` : "Новый профиль"}</span>
            </div>
            <div class="project-cover-caption">
              <strong>${escapeHtml(mainProj ? mainProj.title : b.specialization)}</strong>
              <span>${mainProj ? `Площадь: ${escapeHtml(mainProj.area)} ${mainProj.expertise ? ` • ${escapeHtml(mainProj.expertise)}` : ""}` : `${escapeHtml(b.city)} • ${escapeHtml(b.sro)}`}</span>
            </div>
          </div>
        </div>

        <div class="bureau-card-body">
          <div class="card-header-row">
            <div>
              <div class="mono-tag">${escapeHtml(b.city)} • ${escapeHtml(b.sro || "СРО не указано")} • ${Number(b.staff_count) > 0 ? `Штат: ${b.staff_count} спец.` : "Штат не указан"}</div>
              <h3 style="font-size:18.5px;">${escapeHtml(b.name)}</h3>
              <div style="color:var(--text-secondary); font-size:12.5px; margin-top:2px;">${escapeHtml(b.specialization)}</div>
            </div>
          </div>

          <p style="color:var(--text-secondary); margin-bottom:10px;">${escapeHtml(b.description)}</p>

          ${Number(b.rating_overall) > 0 ? `<div class="rating-box"><div class="rating-header"><span style="font-weight:700;font-size:12px;">ДЕМОНСТРАЦИОННАЯ МОДЕЛЬ ПОКАЗАТЕЛЕЙ</span><span class="rating-score-big">${b.rating_overall} / 100</span></div>${renderMetricBar("Соблюдение сроков ПД/РД", b.m_deadlines)}${renderMetricBar("Прохождение экспертизы", b.m_expertise)}${renderMetricBar("Зрелость BIM (LOD 350–400)", b.m_bim)}${renderMetricBar("Точность сметного расчёта", b.m_budget)}${renderMetricBar("Договорная дисциплина", b.m_law)}</div>` : `<div class="notice">Новый участник реестра. Показатели будут сформированы после появления данных и опубликованных отзывов.</div>`}

          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; font-size:12.5px; color:var(--text-secondary); margin-bottom:14px;">
            <span>Ориентир ставки: <strong>${Number(b.rate_per_sqm) > 0 ? `~${b.rate_per_sqm} ₽/м²` : "не указана"}</strong></span>
            <span>Проектов в портфолио: <strong>${b.projects_done}</strong></span>
            <span>Опубликованных отзывов: <strong>${(b.reviews || []).length}</strong></span>
          </div>

          <div style="display:flex; gap:10px; flex-wrap:wrap; margin-top:auto;">
            <button class="btn-primary" onclick="openBureauModal(${b.id})">Портфолио объектов и отзывы</button>
            ${b.website_url ? `<a class="btn-outline bureau-website-link" href="${escapeAttribute(b.website_url)}" target="_blank" rel="noopener noreferrer">Официальный сайт ↗</a>` : `<span class="bureau-site-missing">Официальный сайт не указан</span>`}
            
          </div>
        </div>
      </div>
    `;
  }).join("");
}

function renderMetricBar(label, val) {
  return `
    <div class="metric-row">
      <span style="color:var(--text-secondary);">${label}</span>
      <div class="bar-track"><div class="bar-fill" style="width:${val}%"></div></div>
      <strong style="text-align:right; font-variant-numeric:tabular-nums;">${val}</strong>
    </div>
  `;
}

function renderArchDashboardView() { return renderCompanyDashboardView(); }

function renderCompanyProfileEditor() {
  const profile = state.myProfile || {};
  const account = profile.account || state.currentUser || {};
  const org = profile.organization || {};
  const projects = state.myProjects || [];
  const isArchitect = state.role === "architect";
  const label = isArchitect ? "АРХИТЕКТУРНОЕ БЮРО" : "ЗАСТРОЙЩИК / ДЕВЕЛОПЕР";
  const emptyRating = Number(org.rating_overall || 0) <= 0;
  return `<section class="section-block"><div class="container">
    <div class="section-head"><div><div class="mono-tag">ЛИЧНЫЙ КАБИНЕТ • ${label}</div><h2>${escapeHtml(account.company_name || "Моя организация")}</h2><p>Управляйте профилем организации и добавляйте проекты. После сохранения сведения будут отображаться в соответствующем реестре.</p></div><span class="status-pill ${emptyRating ? "pill-yellow" : "pill-green"}">${emptyRating ? "Новый участник • рейтинг формируется" : `Индекс: ${org.rating_overall} / 100`}</span></div>
    <div class="grid-2" style="align-items:start;margin-bottom:24px">
      <div class="card"><h3>Профиль организации</h3><form id="profileForm" class="auth-form" onsubmit="saveCompanyProfile(event)">
        <label>Название организации<input id="profileCompany" required maxlength="180" value="${escapeAttribute(account.company_name || "")}"></label>
        <label>Контактное лицо<input id="profileContact" required maxlength="120" value="${escapeAttribute(account.contact_name || "")}"></label>
        <label>Город / регион<input id="profileCity" maxlength="120" value="${escapeAttribute(account.city || org.city || "")}"></label>
        <label>${isArchitect ? "Специализация бюро" : "Профиль девелопера"}<input id="profileSpecialization" maxlength="240" value="${escapeAttribute(account.specialization || org.specialization || org.segment || "")}"></label>
        <label>Сайт организации<input id="profileWebsite" type="url" maxlength="300" value="${escapeAttribute(account.website_url || org.website_url || "")}" placeholder="https://example.com"></label>
        <label>Описание организации<textarea id="profileDescription" maxlength="2000" rows="4">${escapeHtml(account.description || org.description || "")}</textarea></label>
        <div><button class="btn-primary" type="submit">Сохранить профиль</button></div><div id="profileMessage" class="auth-message"></div>
      </form><div class="mono-tag" style="margin-top:14px">ИНН: ${escapeHtml(account.inn || "—")} • EMAIL: ${escapeHtml(account.email || "—")}</div></div>
      <div class="card"><h3>Показатели и статус</h3><div class="grid-2"><div><div class="mono-tag">СТАТУС</div><strong>Заявка одобрена</strong></div><div><div class="mono-tag">ПРОЕКТЫ В ПОРТФОЛИО</div><strong>${projects.length}</strong></div></div>
        ${emptyRating ? `<div class="notice" style="margin-top:16px">Организация только появилась в каталоге. Оценка пока не присвоена. Индекс появится после публикации отзывов и заполнения профильных показателей.</div>` : `<div class="rating-box" style="margin-top:16px"><strong>Текущий индекс: ${org.rating_overall} / 100</strong></div>`}
        <p style="color:var(--text-secondary);margin-top:14px">Публичная карточка: ${isArchitect ? "каталог архитектурных бюро" : "каталог застройщиков"}. Добавленные проекты будут связаны с этой организацией.</p>
      </div>
    </div>
    <div class="card"><div class="section-head"><div><div class="mono-tag">ПОРТФОЛИО</div><h3>${isArchitect ? "Проекты бюро" : "Проекты и объекты застройщика"}</h3><p>Добавьте описание, параметры объекта и изображение проекта. Файл изображения сохраняется вместе с записью.</p></div></div>
      <form id="projectForm" class="grid-2" onsubmit="addCompanyProject(event)">
        <div class="form-group"><label>Название проекта / объекта</label><input id="projectTitle" required maxlength="180" placeholder="Жилой комплекс / БЦ / общественное здание"></div>
        <div class="form-group"><label>Город</label><input id="projectCity" maxlength="120" placeholder="Москва"></div>
        <div class="form-group"><label>Площадь, м²</label><input id="projectArea" type="number" min="0" step="0.1" placeholder="25000"></div>
        <div class="form-group"><label>Стадия / статус</label><input id="projectStage" maxlength="120" placeholder="Концепция, АГР, ПД, РД / строительство"></div>
        <div class="form-group"><label>Год</label><input id="projectYear" type="number" min="0" max="2100" placeholder="2026"></div>
        <div class="form-group"><label>Изображение проекта (JPG, PNG, WebP; до 4 МБ)</label><input id="projectImage" type="file" accept="image/png,image/jpeg,image/webp"></div>
        <div class="form-group" style="grid-column:1/-1"><label>Описание</label><textarea id="projectDescription" rows="3" maxlength="2000" placeholder="Ключевые параметры, назначение, особенности проекта..."></textarea></div>
        <div><button class="btn-primary" type="submit">＋ Добавить проект в портфолио</button></div><div id="projectMessage" class="auth-message"></div>
      </form>
    </div>
    <div class="grid-2" style="margin-top:18px">${projects.length ? projects.map(p => `<article class="card">${p.image_data ? `<img src="${p.image_data}" alt="${escapeAttribute(p.title)}" style="width:100%;height:190px;object-fit:cover;border-radius:8px;margin-bottom:12px">` : `<div class="project-placeholder" style="height:150px;display:grid;place-items:center;background:var(--surface-2);border-radius:8px;margin-bottom:12px">ПРОЕКТ СТРОЙКОНТУР</div>`}<div class="mono-tag">${escapeHtml(p.city || "Регион не указан")} • ${p.year || "Год не указан"} • ${escapeHtml(p.stage || "Стадия не указана")}</div><h3>${escapeHtml(p.title)}</h3><p>${escapeHtml(p.description || "Описание не добавлено")}</p><div style="font-size:12px;color:var(--text-secondary)">Площадь: ${p.area_sqm ? Number(p.area_sqm).toLocaleString("ru-RU") + " м²" : "не указана"}</div><button class="btn-danger" style="margin-top:12px" onclick="deleteCompanyProject(${p.id})">Удалить проект</button></article>`).join("") : `<div class="card" style="grid-column:1/-1;text-align:center;padding:32px;color:var(--text-secondary)">Портфолио пока пустое. Добавьте первый проект — после сохранения он появится в публичной карточке организации.</div>`}</div>
  </div></section>`;
}

async function saveCompanyProfile(e) {
  e.preventDefault();
  const payload = {company_name:document.getElementById("profileCompany").value.trim(),contact_name:document.getElementById("profileContact").value.trim(),city:document.getElementById("profileCity").value.trim(),specialization:document.getElementById("profileSpecialization").value.trim(),website_url:document.getElementById("profileWebsite").value.trim(),description:document.getElementById("profileDescription").value.trim()};
  const msg=document.getElementById("profileMessage");
  try { const res=await fetch(`${API_BASE}/accounts/me/profile`,{method:"PATCH",headers:{"Content-Type":"application/json",Authorization:`Bearer ${state.authToken}`},body:JSON.stringify(payload)}); const d=await res.json(); if(!res.ok) throw new Error(d.detail||"Не удалось сохранить профиль"); await refreshAllData(); msg.textContent="Профиль сохранён"; msg.className="auth-message success"; renderNav(); }
  catch(err){msg.textContent=err.message;msg.className="auth-message error";}
}

async function addCompanyProject(e) {
  e.preventDefault();
  const msg=document.getElementById("projectMessage");
  const file=document.getElementById("projectImage").files[0];
  if(file && file.size > 4*1024*1024){msg.textContent="Изображение должно быть не больше 4 МБ";msg.className="auth-message error";return;}
  const send = async (image_data="") => {
    const payload={title:document.getElementById("projectTitle").value.trim(),city:document.getElementById("projectCity").value.trim(),area_sqm:Number(document.getElementById("projectArea").value||0),stage:document.getElementById("projectStage").value.trim(),year:Number(document.getElementById("projectYear").value||0),description:document.getElementById("projectDescription").value.trim(),image_data};
    const res=await fetch(`${API_BASE}/accounts/me/projects`,{method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${state.authToken}`},body:JSON.stringify(payload)});const d=await res.json();if(!res.ok)throw new Error(d.detail||"Не удалось добавить проект");
  };
  try { if(file){const image=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});await send(image);}else{await send();} await refreshAllData(); renderView(); }
  catch(err){msg.textContent=err.message;msg.className="auth-message error";}
}

async function deleteCompanyProject(id) {
  if(!confirm("Удалить проект из портфолио?")) return;
  const res=await fetch(`${API_BASE}/accounts/me/projects/${id}`,{method:"DELETE",headers:{Authorization:`Bearer ${state.authToken}`}});
  if(!res.ok){alert("Не удалось удалить проект");return;} await refreshAllData(); renderView();
}

function logoutAccount(){state.authToken="";state.currentUser=null;state.myProfile=null;state.myProjects=[];localStorage.removeItem("sk_auth_token");state.view="home";renderNav();renderView();}

function submitClaimObjection(idx) {
  const reason = prompt("Укажите обоснование и номер накладной/письма о передаче документации для юридического департамента:");
  if (!reason) return;
  state.claims[idx].objection = reason;
  state.claims[idx].status = "resolved";
  state.claims[idx].impact = "0.0 (оспорено по накладной)";
  renderView();
}

/* ==================== ВЕТКА 4: РЕЙТИНГ ЗАСТРОЙЩИКОВ И АККРЕДИТАЦИЯ ==================== */
function renderDevelopersView() {
  const cities = ["Все", ...new Set(state.developers.map(d => d.city).filter(Boolean))];
  const actionPanel = state.currentUser && state.currentUser.status === "approved"
    ? state.currentUser.role === "developer"
      ? `<div class="card public-action-note"><div class="mono-tag">УПРАВЛЕНИЕ ПРОФИЛЕМ</div>
          <h3>Данные вашей организации</h3>
          <p>Сведения о зарегистрированной компании и её портфолио редактируются в личном кабинете.</p>
          <button class="btn-primary" onclick="switchView('cabinet')">Открыть личный кабинет</button></div>`
      : `<div class="notice public-action-note">Вы вошли как архитектурное бюро. Реестр застройщиков доступен для просмотра.</div>`
    : `<div class="card public-action-note"><div class="mono-tag">УЧАСТИЕ В РЕЕСТРЕ</div>
        <h3>Представляете девелоперскую компанию?</h3>
        <p>Создайте учётную запись застройщика. После рассмотрения заявки организация появится в реестре.</p>
        <button class="btn-primary" onclick="beginRegistration('developer')">Зарегистрировать организацию</button></div>`;
  return `
    <section class="section-block">
      <div class="container">
        <div class="section-head">
          <div>
            <div class="mono-tag">РЕЕСТР • ДЕМОНСТРАЦИОННЫЕ СВЕДЕНИЯ</div>
            <h2>Застройщики и девелоперские компании</h2>
            <p>Профили компаний, параметры портфеля и опубликованные отзывы. Рейтинги и показатели в этой версии приведены для демонстрации работы системы.</p>
            <div class="notice" style="margin-top:12px;">Сведения не являются независимой проверкой, финансовым заключением или подтверждённой рыночной статистикой.</div>
          </div>
        </div>
        <div class="filter-bar">
          <div><label style="font-size:11.5px;font-weight:700;display:block;margin-bottom:4px;">Город</label>
            <select id="devFilterCity" onchange="filterDevelopersDOM()">${cities.map(city => `<option value="${escapeAttribute(city)}">${escapeHtml(city)}</option>`).join("")}</select>
          </div>
          <div><label style="font-size:11.5px;font-weight:700;display:block;margin-bottom:4px;">Поиск по названию или специализации</label>
            <input id="devFilterSearch" type="search" placeholder="Название компании, сегмент…" oninput="filterDevelopersDOM()" />
          </div>
        </div>
        <div class="grid-2" id="developersListContainer">${renderDeveloperCardsHTML(state.developers)}</div>
        ${actionPanel}
      </div>
    </section>`;
}

function renderDeveloperCardsHTML(list) {
  if (!list.length) return `<div class="empty-state"><h3>Компании не найдены</h3><p>Измените параметры поиска или сбросьте фильтр.</p></div>`;
  return list.map(d => `
    <article class="card developer-record">
      <div class="card-header-row">
        <div>
          <div class="mono-tag">ИНН ${escapeHtml(d.inn || "не указан")} · ${escapeHtml(d.city || "Город не указан")}</div>
          <h3 style="font-size:18px;">${escapeHtml(d.name)}</h3>
          <div style="font-size:12px;color:var(--text-secondary);">${escapeHtml(d.segment || "Специализация не указана")} · ${Number(d.volume_sqm) > 0 ? `Объём в строительстве: ${Number(d.volume_sqm).toLocaleString("ru-RU")} м²` : "Портфель объектов формируется"}</div>
        </div>
        <span class="status-pill ${Number(d.rating_overall) > 0 ? "pill-green" : "pill-yellow"}">${Number(d.rating_overall) > 0 ? `Индекс ${Number(d.rating_overall).toFixed(1)} / 100` : "Оценка не сформирована"}</span>
      </div>
      <p style="color:var(--text-secondary);margin:14px 0;">${escapeHtml(d.description || "Описание организации пока не добавлено.")}</p>
      ${(d.portfolio || []).length ? `<div class="mono-tag" style="margin-bottom:10px">ПРОЕКТЫ В ПОРТФОЛИО: ${d.portfolio.length}</div><div class="project-mini-list">${d.portfolio.slice(0,3).map(p => `<div style="padding:8px 0;border-top:1px solid var(--border-color)"><strong>${escapeHtml(p.title)}</strong><small style="display:block;color:var(--text-muted)">${escapeHtml(p.city || "")} · ${escapeHtml(p.stage || "")}</small></div>`).join("")}</div>` : ""}
      <div class="rating-box">
        ${Number(d.rating_overall) > 0
          ? `<div class="rating-header"><span style="font-weight:700;font-size:12px;">ПОКАЗАТЕЛИ ПРОФИЛЯ</span><span class="rating-score-big">${Number(d.rating_overall).toFixed(1)} / 100</span></div>${renderMetricBar("Платёжная дисциплина", d.m_payment)}${renderMetricBar("Полнота ТЗ и ИРД", d.m_tz_clarity)}${renderMetricBar("Соблюдение авторских прав", d.m_copyright)}${renderMetricBar("Данные по арбитражным спорам", d.m_arbitration)}`
          : `<div class="notice">Новый участник реестра. Показатели пока не сформированы.</div>`}
      </div>
      <button class="btn-primary" onclick="openDeveloperModal(${Number(d.id)})">Открыть карточку · отзывы ${(d.reviews || []).length}</button>
    </article>`).join("");
}

function filterDevelopersDOM() {
  const city = document.getElementById("devFilterCity").value;
  const query = (document.getElementById("devFilterSearch").value || "").toLowerCase().trim();
  const filtered = state.developers.filter(d => {
    if (city !== "Все" && d.city !== city) return false;
    const haystack = [d.name, d.segment, d.description, d.city].join(" ").toLowerCase();
    return !query || haystack.includes(query);
  });
  document.getElementById("developersListContainer").innerHTML = renderDeveloperCardsHTML(filtered);
}

/* ==================== ВЕТКА 5: ИНЖЕНЕРНЫЙ КАЛЬКУЛЯТОР СМЕТЫ ПИР ==================== */
function renderCalculatorView() {
  return `
    <section class="section-block">
      <div class="container">
        <div class="section-head">
          <div>
            <div class="mono-tag">ИНЖЕНЕРНО-ЭКОНОМИЧЕСКИЙ МОДУЛЬ</div>
            <h2>Расчёт стоимости и сроков проектно-изыскательских работ (ПИР)</h2>
            <p>Расчёт формируется по демонстрационной базовой ставке с коэффициентом типа объекта, с разбивкой по этапам закрытия актов приёмки-передачи (АПП).</p>
          </div>
        </div>

        <div class="grid-2">
          <div class="card">
            <h3 style="margin-bottom:14px;">Параметры объекта проектирования</h3>
            <form onsubmit="calculateDetailedBudget(event)">
              <div class="form-group">
                <label>Тип объекта строительства</label>
                <select id="fullCalcType">
                  <option value="residential">Жилой комплекс (комфорт / бизнес-класс)</option>
                  <option value="highrise">Высотный жилой комплекс (100м+ / СТУ)</option>
                  <option value="commercial">Бизнес-центр / Многофункциональный комплекс</option>
                  <option value="industrial">Логистический хаб / Индустриальный парк</option>
                </select>
              </div>
              <div class="grid-2">
                <div class="form-group">
                  <label>Наземная площадь (м²)</label>
                  <input type="number" id="fullCalcArea" value="42000" min="500" required />
                </div>
                <div class="form-group">
                  <label>Подземный паркинг / стилобат (м²)</label>
                  <input type="number" id="fullCalcParking" value="8500" min="0" />
                </div>
              </div>
              <div class="form-group">
                <label>Состав стадий договора</label>
                <div style="display:flex; gap:14px; flex-wrap:wrap; margin-top:6px;">
                  <label style="display:inline-flex;align-items:center;gap:6px;font-weight:500;"><input type="checkbox" name="stageChk" value="Концепция" checked /> Концепция</label>
                  <label style="display:inline-flex;align-items:center;gap:6px;font-weight:500;"><input type="checkbox" name="stageChk" value="АГР" checked /> АГР</label>
                  <label style="display:inline-flex;align-items:center;gap:6px;font-weight:500;"><input type="checkbox" name="stageChk" value="ПД" checked /> ПД (Экспертиза)</label>
                  <label style="display:inline-flex;align-items:center;gap:6px;font-weight:500;"><input type="checkbox" name="stageChk" value="РД" checked /> РД</label>
                  <label style="display:inline-flex;align-items:center;gap:6px;font-weight:500;"><input type="checkbox" name="stageChk" value="BIM" checked /> BIM LOD 350–400</label>
                </div>
              </div>
              <button type="submit" class="btn-primary">Выполнить расчёт сметы</button>
            </form>
          </div>

          <div class="card" id="detailedCalcResult">
            <div class="mono-tag">РЕЗУЛЬТАТ РАСЧЁТА</div>
            <h3 style="margin-bottom:8px;">Укажите параметры слева и нажмите «Выполнить расчёт сметы»</h3>
            <p style="color:var(--text-secondary);">Система сформирует бюджет по этапам АПП, и ориентировочный срок разработки.</p>
          </div>
        </div>
      </div>
    </section>
  `;
}

async function calculateDetailedBudget(e) {
  e.preventDefault();
  const result = document.getElementById("detailedCalcResult");
  const area = Number(document.getElementById("fullCalcArea").value);
  const parking = Number(document.getElementById("fullCalcParking").value || 0);
  const buildingType = document.getElementById("fullCalcType").value;
  const stages = Array.from(document.querySelectorAll("input[name='stageChk']:checked")).map(el => el.value);

  if (!Number.isFinite(area) || area <= 0 || area > 10000000) {
    result.innerHTML = `<div class="notice notice-error">Укажите корректную наземную площадь от 1 до 10 000 000 м².</div>`;
    return;
  }
  if (!Number.isFinite(parking) || parking < 0 || parking > 10000000) {
    result.innerHTML = `<div class="notice notice-error">Проверьте площадь подземной части.</div>`;
    return;
  }
  if (!stages.length) {
    result.innerHTML = `<div class="notice notice-error">Выберите хотя бы одну стадию проектирования.</div>`;
    return;
  }
  result.innerHTML = `<div class="mono-tag">РАСЧЁТ</div><p>Выполняется расчёт…</p>`;
  try {
    let data;
    if (state.backendOnline) {
      const response = await fetch(`${API_BASE}/calc/estimate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ area_sqm: area, parking_sqm: parking, building_type: buildingType, stages })
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.detail || "Не удалось выполнить расчёт");
      data = body;
    } else {
      data = calculateEstimateLocally(area, parking, buildingType, stages);
    }
    const fmt = value => Number(value || 0).toLocaleString("ru-RU");
    result.innerHTML = `
      <div class="mono-tag">РЕЗУЛЬТАТ ПРЕДВАРИТЕЛЬНОГО РАСЧЁТА</div>
      <h3 class="estimate-total">${fmt(data.total_mln)} млн ₽</h3>
      <p class="estimate-subtitle">${escapeHtml(data.building_label)} · ${fmt(area)} м² наземной площади${parking ? ` · ${fmt(parking)} м² подземной части` : ""}</p>
      <div class="estimate-facts">
        <div><span>Расчётная ставка</span><strong>${fmt(data.effective_rate_rub_sqm)} ₽/м²</strong></div>
        <div><span>Ориентировочный срок</span><strong>${data.estimated_months} мес.</strong></div>
        <div><span>Выбранные стадии</span><strong>${stages.map(escapeHtml).join(", ")}</strong></div>
      </div>
      <h4 class="estimate-breakdown-title">Распределение бюджета по стадиям</h4>
      <div class="table-wrap">
        <table class="data-table estimate-table">
          <thead><tr><th>Стадия</th><th>Доля</th><th>Сумма</th></tr></thead>
          <tbody>${data.breakdown.map(row => `<tr><td>${escapeHtml(row.stage)}</td><td>${Number(row.share_percent).toLocaleString("ru-RU")} %</td><td>${fmt(row.amount_rub)} ₽</td></tr>`).join("")}</tbody>
          <tfoot><tr><th colspan="2">Итого</th><th>${fmt(data.total_rub)} ₽</th></tr></tfoot>
        </table>
      </div>
      <p class="estimate-disclaimer">${escapeHtml(data.disclaimer)}</p>`;
    window._lastCalcText = `Предварительный бюджет ПИР: ${fmt(data.total_mln)} млн ₽. Ставка: ${fmt(data.effective_rate_rub_sqm)} ₽/м². Срок: ${data.estimated_months} мес.`;
  } catch (error) {
    result.innerHTML = `<div class="notice notice-error">${escapeHtml(error.message || "Ошибка расчёта. Попробуйте ещё раз.")}</div>`;
  }
}

function calculateEstimateLocally(area, parking, buildingType, stages) {
  const multipliers = { residential: 1, highrise: 1.32, commercial: 1.18, industrial: .78 };
  const labels = {
    residential: "Жилой комплекс (комфорт / бизнес-класс)",
    highrise: "Высотный жилой комплекс (100 м и выше)",
    commercial: "Бизнес-центр / многофункциональный комплекс",
    industrial: "Промышленный или логистический объект"
  };
  const weights = { "Концепция": .08, "АГР": .14, "ПД": .34, "РД": .36, "BIM": .08 };
  const multiplier = multipliers[buildingType] || 1;
  const weightSum = stages.reduce((sum, stage) => sum + (weights[stage] || 0), 0);
  const rate = 2350 * multiplier * weightSum;
  const total = Math.round(area * rate + parking * rate * .72);
  let allocated = 0;
  const breakdown = stages.map((stage, index) => {
    const share = weights[stage] / weightSum;
    const amount = index === stages.length - 1 ? total - allocated : Math.round(total * share);
    allocated += amount;
    return { stage, share_percent: Math.round(share * 1000) / 10, amount_rub: amount };
  });
  return {
    building_label: labels[buildingType] || labels.residential,
    effective_rate_rub_sqm: Math.round(rate),
    total_rub: total,
    total_mln: Math.round(total / 10000) / 100,
    estimated_months: Math.max(4, Math.round(area / 12000 + stages.length * 1.4)),
    breakdown,
    disclaimer: "Иллюстративная модель: базовая ставка 2 350 ₽/м² и коэффициенты заданы для демонстрации логики расчёта, а не получены из рыночного исследования. Не является сметой или офертой."
  };
}

/* ==================== ДЕМО-АДМИН-ПАНЕЛЬ ==================== */
function renderAdminAccessView() {
  return renderAdminView();
}

async function submitAdminAccess(event) {
  if (event) event.preventDefault();
  const field = document.getElementById("adminAccessToken");
  const token = field ? field.value.trim() : "";
  if (!token) { alert("Введите административный ключ, заданный владельцем демонстрации."); return; }
  state.adminToken = token;
  sessionStorage.setItem("sk_admin_token", token);
  try { await refreshAdminData(); renderView(); }
  catch (error) { state.adminToken = ""; sessionStorage.removeItem("sk_admin_token"); alert("Не удалось подтвердить доступ. Проверьте ключ."); }
}

function adminLogout() {
  state.adminToken = "";
  state.pendingAdmin = { accounts: [], developers: [], reviews: [], legal: [] };
  state.view = "home";
  window.location.hash = "";
  renderNav();
  renderView();
}

function prepareAdminTablesForMobile() {
  document.querySelectorAll("#appContainer .data-table").forEach(table => {
    const headers = Array.from(table.querySelectorAll("thead th")).map(th => th.textContent.trim());
    table.querySelectorAll("tbody tr").forEach(row => {
      Array.from(row.children).forEach((cell, index) => {
        if (headers[index]) cell.setAttribute("data-label", headers[index]);
      });
    });
  });
}

function renderAdminView() {
  if (!state.adminToken) return `<section class="section-block"><div class="container" style="max-width:620px"><div class="card"><div class="mono-tag">СЛУЖЕБНЫЙ РАЗДЕЛ</div><h2>Доступ администратора</h2><p>Административная панель закрыта в публичной демонстрации. Для доступа требуется ключ, заданный владельцем проекта через переменную STROYKONTUR_ADMIN_TOKEN.</p><form onsubmit="submitAdminAccess(event)"><label for="adminAccessToken">Административный ключ</label><input id="adminAccessToken" type="password" autocomplete="current-password" required><button class="btn-primary" type="submit">Проверить доступ</button></form><button class="btn-outline" onclick="adminLogout()">Вернуться на главную</button></div></div></section>`;
  const pAccounts = state.pendingAdmin.accounts || [];
  const pDevs = state.pendingAdmin.developers || [];
  const pRevs = state.pendingAdmin.reviews || [];
  const pLegal = state.pendingAdmin.legal || [];

  return `
    <section class="section-block">
      <div class="container">
        <div class="section-head">
          <div>
            <div class="mono-tag">ДЕМО-АДМИНИСТРИРОВАНИЕ</div>
            <h2>Очередь проверки организаций и обращений</h2>
            <p>Здесь можно проверить регистрационные заявки, рассмотреть новые карточки и модерировать отзывы. Изменения влияют на демонстрационные данные проекта.</p>
          </div>
          <div class="admin-actions"><button class="btn-outline" onclick="refreshAdminData()">Обновить данные</button><button class="btn-outline" onclick="adminLogout()">Вернуться на главную</button></div>
        </div>

        <div class="card" style="margin-bottom:24px;">
          <h3 style="margin-bottom:12px;">Заявки на регистрацию организаций (${pAccounts.length})</h3>
          ${pAccounts.length === 0 ? `<p style="color:var(--text-muted);">Новых заявок нет.</p>` : `
            <div class="table-wrap"><table class="data-table"><thead><tr><th>Организация</th><th>Направление</th><th>ИНН</th><th>Контакт</th><th>Email</th><th>Город / специализация</th><th>Решение</th></tr></thead><tbody>
            ${pAccounts.map(a => `<tr><td><strong>${escapeHtml(a.company_name)}</strong></td><td>${a.role === "architect" ? "Архитектурное бюро" : "Девелопер"}</td><td>${escapeHtml(a.inn)}</td><td>${escapeHtml(a.contact_name)}</td><td>${escapeHtml(a.email)}</td><td>${a.city || "—"}<br><small>${a.specialization || "—"}</small></td><td><button class="btn-success" onclick="moderateAccount(${a.id}, 'approve')">Одобрить</button> <button class="btn-danger" onclick="moderateAccount(${a.id}, 'reject')">Отклонить</button></td></tr>`).join("")}
            </tbody></table></div>`}
        </div>
        <div class="card" style="margin-bottom:24px;">
          <h3 style="margin-bottom:12px;">1. Заявки на аккредитацию новых застройщиков (${pDevs.length})</h3>
          ${pDevs.length === 0 ? `<p style="color:var(--text-muted);">Новых заявок на аккредитацию застройщиков нет.</p>` : `
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Организация</th>
                    <th>ИНН / Регион</th>
                    <th>Портфель (м²)</th>
                    <th>Сведения о проектах</th>
                    <th>Решение</th>
                  </tr>
                </thead>
                <tbody>
                  ${pDevs.map(d => `
                    <tr>
                      <td><strong>${escapeHtml(d.name)}</strong></td>
                      <td>${escapeHtml(d.inn)}<br><span style="color:var(--text-muted);">${escapeHtml(d.city)}</span></td>
                      <td>${Number(d.volume_sqm).toLocaleString()} м²</td>
                      <td>${escapeHtml(d.description)}</td>
                      <td style="white-space:nowrap;">
                        <button class="btn-success" onclick="moderateDeveloper(${d.id}, 'approve')">Подтвердить</button>
                        <button class="btn-danger" onclick="moderateDeveloper(${d.id}, 'reject')">Отклонить</button>
                      </td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          `}
        </div>

        <div class="card" style="margin-bottom:24px;">
          <h3 style="margin-bottom:12px;">2. Отзывы на подтверждении (${pRevs.length})</h3>
          ${pRevs.length === 0 ? `<p style="color:var(--text-muted);">Очередь верификации отзывов пуста.</p>` : `
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Объект оценки</th>
                    <th>Автор отзыва</th>
                    <th>Номер договора / АПП</th>
                    <th>Оценка</th>
                    <th>Текст отзыва</th>
                    <th>Решение</th>
                  </tr>
                </thead>
                <tbody>
                  ${pRevs.map(r => `
                    <tr>
                      <td><strong>${r.target_name || ("ID #" + r.target_id)}</strong><br><span style="font-size:11px;color:var(--text-muted);">${r.target_type === "bureau" ? "Архитектурное бюро" : "Застройщик"}</span></td>
                      <td>${escapeHtml(r.author_company)}</td>
                      <td><code>${escapeHtml(r.contract_code)}</code></td>
                      <td><strong>${r.score} / 10</strong></td>
                      <td>${escapeHtml(r.comment)}</td>
                      <td style="white-space:nowrap;">
                        <button class="btn-success" onclick="moderateReview(${r.id}, 'approve')">Подтвердить</button>
                        <button class="btn-danger" onclick="moderateReview(${r.id}, 'reject')">Отклонить</button>
                      </td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          `}
        </div>

        <div class="card">
          <h3 style="margin-bottom:12px;">3. Обращения в юридический департамент (${pLegal.length})</h3>
          ${pLegal.length === 0 ? `<p style="color:var(--text-muted);">Новых обращений на правовой аудит нет.</p>` : `
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Организация</th>
                    <th>Роль</th>
                    <th>Предмет проверки</th>
                    <th>Описание</th>
                    <th>Решение</th>
                  </tr>
                </thead>
                <tbody>
                  ${pLegal.map(l => `
                    <tr>
                      <td><strong>${escapeHtml(l.company_name)}</strong></td>
                      <td>${escapeHtml(l.role)}</td>
                      <td>${escapeHtml(l.contract_type)}</td>
                      <td>${escapeHtml(l.summary)}</td>
                      <td style="white-space:nowrap;">
                        <button class="btn-success" onclick="moderateLegal(${l.id}, 'approve')">Принять</button>
                        <button class="btn-danger" onclick="moderateLegal(${l.id}, 'reject')">Отклонить</button>
                      </td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          `}
        </div>
      </div>
    </section>
  `;
}

async function refreshAdminData() {
  const r = await fetch(`${API_BASE}/admin/pending`, {headers: {"X-Admin-Token": state.adminToken}});
  if (!r.ok) { alert("Нет доступа к административному разделу"); return; }
  state.pendingAdmin = await r.json(); renderView();
}
async function moderateAccount(id, action) {
  const res = await fetch(`${API_BASE}/admin/accounts/${id}/${action}`, {method:"POST", headers: {"X-Admin-Token": state.adminToken}});
  if (!res.ok) { alert("Не удалось изменить статус заявки"); return; }
  state.pendingAdmin.accounts = (state.pendingAdmin.accounts || []).filter(x => x.id !== id);
  await refreshAllData();
  renderView();
}
async function moderateDeveloper(id, action) {
  if (state.backendOnline) {
    const res = await fetch(`${API_BASE}/admin/developers/${id}/${action}`, { method: "POST", headers: {"X-Admin-Token": state.adminToken} });
    if (!res.ok) { alert("Не удалось обработать заявку"); return; }
    state.pendingAdmin.developers = (state.pendingAdmin.developers || []).filter(x => x.id !== id);
    await refreshAdminData();
  } else {
    const idx = state.pendingAdmin.developers.findIndex(x => x.id === id);
    if (idx !== -1) {
      const [item] = state.pendingAdmin.developers.splice(idx, 1);
      if (action === "approve") {
        state.developers.push({
          ...item,
          rating_overall: 85.0,
          m_payment: 85,
          m_tz_clarity: 85,
          m_copyright: 85,
          m_arbitration: 85,
          avg_delay_days: 4,
          reviews: []
        });
      }
    }
    updateAdminBadge();
  }
  renderView();
}

async function moderateLegal(id, action) {
  if (state.backendOnline) {
    const response = await fetch(`${API_BASE}/admin/legal/${id}/${action}`, { method: "POST", headers: {"X-Admin-Token": state.adminToken} });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      alert(data.detail || "Не удалось обработать юридическое обращение");
      return;
    }
    state.pendingAdmin.legal = (state.pendingAdmin.legal || []).filter(item => item.id !== id);
    await refreshAdminData();
  } else {
    state.pendingAdmin.legal = (state.pendingAdmin.legal || []).filter(item => item.id !== id);
    updateAdminBadge();
    renderView();
  }
}

async function moderateReview(id, action) {
  if (state.backendOnline) {
    const res = await fetch(`${API_BASE}/admin/reviews/${id}/${action}`, { method: "POST", headers: {"X-Admin-Token": state.adminToken} });
    if (!res.ok) { alert("Не удалось обработать отзыв"); return; }
    state.pendingAdmin.reviews = (state.pendingAdmin.reviews || []).filter(x => x.id !== id);
    await refreshAdminData();
  } else {
    const idx = state.pendingAdmin.reviews.findIndex(x => x.id === id);
    if (idx !== -1) {
      const [rev] = state.pendingAdmin.reviews.splice(idx, 1);
      if (action === "approve" && rev.target_type === "bureau") {
        const b = state.bureaus.find(x => x.id === rev.target_id);
        if (b) b.reviews.unshift(rev);
      }
    }
    updateAdminBadge();
  }
  renderView();
}

/* ==================== МОДАЛЬНЫЕ ОКНА: ПОРТФОЛИО И ОТЗЫВЫ ВНУТРИ КАРТОЧКИ ==================== */

function renderReviewForm(targetType, targetId) {
  if (!state.currentUser || state.currentUser.status !== "approved") {
    return `<div class="notice">Для отправки отзыва необходимо <button class="text-button" onclick="closeModal();beginLogin()">войти в систему</button>.</div>`;
  }
  const expectedRole = targetType === "bureau" ? "developer" : "architect";
  if (state.currentUser.role !== expectedRole) {
    return `<div class="notice">Отзыв об этой категории организации может оставить участник противоположной стороны: ${expectedRole === "developer" ? "застройщик" : "архитектурное бюро"}.</div>`;
  }
  return `<div class="card" style="background:var(--bg-subtle);">
    <h4 style="margin-bottom:8px;">Оставить отзыв</h4>
    <form onsubmit="submitReviewForm(event, '${targetType}', ${targetId})">
      <div class="grid-3">
        <div class="form-group"><label>Ваша организация</label><input type="text" value="${escapeAttribute(state.currentUser.company_name)}" readonly /></div>
        <div class="form-group"><label>Номер договора / АПП</label><input type="text" id="revContract" maxlength="60" placeholder="ДГ-2026/045" required /></div>
        <div class="form-group"><label>Оценка (1.0–10.0)</label><input type="number" step="0.1" min="1" max="10" id="revScore" value="9.0" required /></div>
      </div>
      <div class="form-group"><label>Комментарий по исполнению договора</label><textarea id="revComment" rows="2" maxlength="2000" required></textarea></div>
      <button type="submit" class="btn-primary">Отправить на модерацию</button>
    </form>
  </div>`;
}

function openBureauModal(bureauId) {
  const b = state.bureaus.find(x => x.id === bureauId);
  if (!b) return;

  document.getElementById("modalTag").textContent = `ДОСЬЕ АРХИТЕКТУРНОГО БЮРО • ${b.sro}`;
  document.getElementById("modalTitle").textContent = b.name;

  const portfolioHTML = (b.portfolio || []).map(p => {
    const pImg = p.image || b.cover_image || getArchPhotoFallback(p.title, b.city);
    const pFallback = getArchPhotoFallback(p.title, b.city);
    return `
      <div class="portfolio-item">
        <img
          class="portfolio-img"
          src="${escapeAttribute(pImg)}"
          alt="${escapeAttribute(p.title)}"
          onerror="this.onerror=null;this.src='${escapeAttribute(pFallback)}';"
        />
        <div class="portfolio-content">
          <div class="mono-tag">${escapeHtml(p.code || "ОБЪЕКТ")} • ${escapeHtml(p.year)} • ${escapeHtml(p.stage)}</div>
          <strong style="font-size:15px;">${escapeHtml(p.title)}</strong>
          <div style="font-size:12.5px; color:var(--text-secondary); margin-top:4px;">Общая площадь: <strong>${escapeHtml(p.area)}</strong></div>
          <div style="font-size:12px; color:var(--success); margin-top:2px;">Статус: ${escapeHtml(p.expertise || "Не указан")}</div>
        </div>
      </div>
    `;
  }).join("");

  const reviewsHTML = (b.reviews || []).length
    ? b.reviews.map(r => `
        <div class="review-card">
          <div style="display:flex; justify-content:space-between; font-size:12px; margin-bottom:4px; flex-wrap:wrap; gap:6px;">
            <strong>${escapeHtml(r.author_company)} (Договор ${escapeHtml(r.contract_code)})</strong>
            <span>Оценка: <strong>${r.score} / 10</strong> • ${r.created_at || ""}</span>
          </div>
          <div>${escapeHtml(r.comment)}</div>
        </div>
      `).join("")
    : `<p style="color:var(--text-muted); margin-bottom:12px;">Опубликованных отзывов пока нет.</p>`;

  document.getElementById("modalBody").innerHTML = `
    <p style="margin-bottom:16px; color:var(--text-secondary);">${escapeHtml(b.description)}</p>

    <h3 style="margin-bottom:10px;">Портфолио объектов архитектурного бюро</h3>
    <div class="grid-2" style="margin-bottom:20px;">${portfolioHTML}</div>

    <h3 style="margin-bottom:10px;">Отзывы после модерации</h3>
    <div style="margin-bottom:20px;">${reviewsHTML}</div>

    ${renderReviewForm("bureau", b.id)}
  `;
  const detailModal = document.getElementById("detailModal");
  detailModal.classList.add("open");
  detailModal.setAttribute("aria-hidden", "false");
  detailModal.querySelector(".modal-window")?.focus();
}

function openDeveloperModal(devId) {
  const d = state.developers.find(x => x.id === devId);
  if (!d) return;

  document.getElementById("modalTag").textContent = `ДОСЬЕ ЗАСТРОЙЩИКА • ИНН ${d.inn}`;
  document.getElementById("modalTitle").textContent = d.name;

  const reviewsHTML = (d.reviews || []).length
    ? d.reviews.map(r => `
        <div class="review-card">
          <div style="display:flex; justify-content:space-between; font-size:12px; margin-bottom:4px; flex-wrap:wrap; gap:6px;">
            <strong>${escapeHtml(r.author_company)} (Договор ${escapeHtml(r.contract_code)})</strong>
            <span>Оценка: <strong>${r.score} / 10</strong> • ${r.created_at || ""}</span>
          </div>
          <div>${escapeHtml(r.comment)}</div>
        </div>
      `).join("")
    : `<p style="color:var(--text-muted); margin-bottom:12px;">Опубликованных отзывов от проектных организаций пока нет.</p>`;

  document.getElementById("modalBody").innerHTML = `
    <p style="margin-bottom:16px; color:var(--text-secondary);">${escapeHtml(d.description)}</p>
    <h3 style="margin-bottom:10px;">Отзывы архитектурных бюро</h3>
    <div style="margin-bottom:20px;">${reviewsHTML}</div>

    ${renderReviewForm("developer", d.id)}
  `;
  const detailModal = document.getElementById("detailModal");
  detailModal.classList.add("open");
  detailModal.setAttribute("aria-hidden", "false");
  detailModal.querySelector(".modal-window")?.focus();
}

async function submitReviewForm(e, targetType, targetId) {
  e.preventDefault();
  if (!state.currentUser || state.currentUser.status !== "approved") {
    alert("Для отправки отзыва необходимо войти в одобренную учётную запись.");
    return;
  }
  const payload = {
    target_type: targetType,
    target_id: targetId,
    contract_code: document.getElementById("revContract").value.trim(),
    score: Number(document.getElementById("revScore").value),
    comment: document.getElementById("revComment").value.trim()
  };
  try {
    if (state.backendOnline) {
      const response = await fetch(`${API_BASE}/reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${state.authToken}` },
        body: JSON.stringify(payload)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.detail || "Не удалось отправить отзыв");
      alert(data.message || "Отзыв отправлен на модерацию.");
      await refreshAllData();
    } else {
      state.pendingAdmin.reviews.push({
        id: Date.now(),
        target_name: targetType === "bureau" ? "Архитектурное бюро #" + targetId : "Застройщик #" + targetId,
        ...payload
      });
      updateAdminBadge();
      alert("Отзыв передан в демонстрационную очередь модерации.");
    }
    closeModal();
  } catch (error) {
    alert(error.message || "Не удалось отправить отзыв.");
  }
}

function closeModal() {
  const detailModal = document.getElementById("detailModal");
  detailModal.classList.remove("open");
  detailModal.setAttribute("aria-hidden", "true");
}

function closeModalOnBackdrop(e) {
  if (e.target.id === "detailModal") closeModal();
}

/* ---------- Локальные архитектурные схемы платформы ---------- */
const SK_ASSET_ROOT = window.location.protocol === "file:" ? "img" : "/static/img";
/* ---------- Главная комната аккаунта ---------- */
function renderAccountHome() {
  const d = state.myDash;
  if (!d) return "";
  const e = escapeHtml, isA = state.role === "architect";
  const st = { pending: ["На модерации", "pill-yellow"], approved: ["Опубликован", "pill-green"], rejected: ["Отклонён", "pill-red"] };
  const pill = s => `<span class="status-pill ${(st[s] || ["", ""])[1]}">${e((st[s] || [s])[0])}</span>`;
  const kpi = (v, l) => `<div class="kpi"><div class="kpi-v">${v}</div><div class="kpi-l">${l}</div></div>`;
  const bar = (l, v) => `<div class="bar-row"><span>${e(l)}</span><div class="bar"><i style="width:${Math.max(0, Math.min(100, v))}%"></i></div><b>${v > 0 ? v : "—"}</b></div>`;
  const rows = (arr, f, empty) => arr.length ? arr.map(f).join("") : `<p class="empty-note">${empty}</p>`;
  const catalog = isA ? "bureaus" : "developers";
  return `<section class="section-block"><div class="container">
    <div class="section-head"><div><div class="mono-tag">ГЛАВНАЯ КОМНАТА • ${isA ? "АРХИТЕКТУРНОЕ БЮРО" : "ЗАСТРОЙЩИК"}</div>
      <h2>${e(state.currentUser ? state.currentUser.company_name : "Организация")}</h2>
      <p>На платформе с ${e(String(d.since || "").slice(0, 10))}. Здесь собраны рейтинг, проекты, отзывы и заявки вашей организации.</p></div></div>
    <div class="kpi-grid">
      ${kpi(d.rating > 0 ? d.rating.toFixed(1) : "—", "Индекс надёжности / 100")}
      ${kpi(d.rating > 0 ? `${d.rank} из ${d.total}` : `— из ${d.total}`, "Место в каталоге")}
      ${kpi(d.projects, "Проектов в портфолио")}
      ${kpi(d.area ? Math.round(d.area).toLocaleString("ru-RU") + " м²" : "—", "Суммарная площадь")}
      ${kpi(d.reviews_received, "Опубликованных отзывов")}
      ${kpi(d.pending_in, "Отзывов на модерации")}
    </div>
    <div class="grid-2" style="margin-top:18px">
      <article class="card"><div class="mono-tag">ЗАПОЛНЕННОСТЬ ПРОФИЛЯ • ${d.completeness}%</div>
        <div class="bar" style="margin:10px 0 14px"><i style="width:${d.completeness}%"></i></div>
        ${d.checklist.map(c => `<div class="check-row ${c.done ? "done" : ""}">${c.done ? "■" : "□"} ${e(c.label)}</div>`).join("")}
        <p class="empty-note">Ниже на странице можно изменить данные организации и добавить проекты.</p></article>
      <article class="card"><div class="mono-tag">ПОКАЗАТЕЛИ РЕПУТАЦИИ</div>
        ${d.metrics.map(m => bar(m.label, m.value)).join("")}
        ${d.rating > 0 ? "" : `<p class="empty-note">Показатели появятся после первых подтверждённых отзывов по договорам.</p>`}</article>
    </div>
    <div class="grid-2" style="margin-top:18px">
      <article class="card"><div class="mono-tag">ОТЗЫВЫ О ВАС</div>
        ${rows(d.received, r => `<div class="feed-row"><b>${e(r.author_company)}</b> • договор ${e(r.contract_code)} • ${e(r.score)}/10<p>${e(r.comment)}</p></div>`, "Пока нет опубликованных отзывов.")}</article>
      <article class="card"><div class="mono-tag">ВАШИ ОТЗЫВЫ И ЗАЯВКИ</div>
        ${rows(d.sent, r => `<div class="feed-row">${pill(r.status)} ${e(r.target_name)} • договор ${e(r.contract_code)} • ${e(r.score)}/10</div>`, "Вы ещё не оставляли отзывов.")}
        ${rows(d.legal, r => `<div class="feed-row">${pill(r.status)} Правовой аудит: ${e(r.contract_type)}</div>`, "")}</article>
    </div>
    <div class="quick-actions">
      <button class="btn-primary" onclick="switchView('${catalog}')">Открыть каталог</button>
      <button class="btn-outline" onclick="switchView('calculator')">Калькулятор сметы ПИР</button>
    </div>
  </div></section>`;
}
function renderCompanyDashboardView() { return renderAccountHome() + renderCompanyProfileEditor() + renderLegalForm(); }

function renderLegalForm() {
  return `<section class="container" style="padding-bottom:48px"><div class="card" style="padding:22px;background:var(--bg-surface)">
    <h3>Правовой контур: новое обращение</h3>
    <form onsubmit="submitLegal(event)" style="display:grid;gap:12px;margin-top:14px">
      <label>Тип договора<select id="legalType"><option>Договор на ПИР</option><option>Авторский надзор</option><option>Другое</option></select></label>
      <label>Суть вопроса<textarea id="legalText" rows="4" minlength="10" maxlength="2000" required></textarea></label>
      <button class="btn-primary" style="justify-self:start;padding:11px 16px">Отправить обращение</button>
      <div id="legalMsg" role="status"></div>
    </form></div></section>`;
}

async function submitLegal(event) {
  event.preventDefault();
  const form = event.target, msg = form.querySelector("#legalMsg");
  try {
    const res = await fetch(`${API_BASE}/legal/audit`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${state.authToken}` },
      body: JSON.stringify({
        contract_type: form.querySelector("#legalType").value,
        summary: form.querySelector("#legalText").value
      })
    });
    if (!res.ok) throw new Error();
    form.reset();
    msg.textContent = "Обращение отправлено. Оно появилось в админ-панели.";
  } catch (_) {
    msg.textContent = "Не удалось отправить. Проверьте, что в тексте не меньше 10 символов.";
  }
}
