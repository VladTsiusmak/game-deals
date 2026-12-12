const $ = (id) => document.getElementById(id);

// Дрібні налаштування (тема, останні пошуки) живуть у localStorage. Якщо браузер його блокує, сайт працює без них.
const prefs = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* ігноруємо */ } },
};
// Ключ API тримаємо в sessionStorage: він зникає після закриття вкладки
let apiKey = "";
try { apiKey = sessionStorage.getItem("apiKey") || ""; } catch { /* ігноруємо */ }

/* ---------- Звернення до API ---------- */

async function api(path, method = "GET", body, signal) {
  const response = await fetch(API_URL + path, {
    method,
    signal,
    headers: { "X-API-Key": apiKey, ...(body && { "Content-Type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  if (response.status === 204) return null;
  let data = null;
  try { data = await response.json(); } catch { /* тіло не JSON */ }
  if (!response.ok) {
    let message = typeof data?.detail === "string" ? data.detail : "Некоректні дані";
    if (response.status === 429) {
      message = `Забагато запитів. Спробуйте за ${response.headers.get("Retry-After") || "кілька"} с.`;
    }
    if (response.status === 503) message = "CheapShark тимчасово недоступний. Спробуйте пізніше.";
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return data;
}

// Обгортка: помилку показує повідомленням, а не мовчки губить
async function run(action) {
  try { await action(); }
  catch (error) {
    if (error.name === "AbortError") return;
    toast(error.message, true);
    if (error.status === 401) logout();
  }
}

/* ---------- Допоміжне для інтерфейсу ---------- */

// Текст вставляється через textContent, а не innerHTML, щоб не було XSS
function el(tag, text = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function box(tag, className, ...children) {
  const node = el(tag, "", className);
  node.append(...children.filter(Boolean));
  return node;
}

function button(label, action, className = "btn") {
  const node = el("button", label, className);
  node.type = "button";
  node.onclick = () => run(action);
  return node;
}

function image(src, className = "") {
  if (!src) return null;
  const node = el("img", "", className);
  node.src = src;
  node.alt = "";
  node.loading = "lazy";
  node.onerror = () => node.remove();
  return node;
}

function link(text, href, className = "") {
  const node = el("a", text, className);
  node.href = href;
  node.target = "_blank";
  node.rel = "noopener";
  return node;
}

const money = (value) => `$${Number(value).toFixed(2)}`;

function toast(text, isError = false) {
  const node = el("div", text, isError ? "toast error" : "toast");
  $("toasts").append(node);
  setTimeout(() => node.remove(), 5000);
}

/* ---------- Тема ---------- */

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $("theme").textContent = theme === "light" ? "☾" : "☀";
}
applyTheme(prefs.get("theme") || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"));
$("theme").onclick = () => {
  const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
  prefs.set("theme", next);
  applyTheme(next);
};

/* ---------- Вікно з подробицями ---------- */

function openDetails(title, ...nodes) {
  $("details-title").textContent = title;
  $("details-body").replaceChildren(...nodes);
  if (!$("details").open) $("details").showModal();
}
$("close").onclick = () => $("details").close();
$("details").addEventListener("click", (event) => {
  if (event.target === $("details")) $("details").close(); // клік по затемненню
});

/* ---------- Гра: порівняння цін і вибір бажаної ціни ---------- */

// GET /games/{id}. Якщо гра вже у списку, форма змінює її бажану ціну.
async function openGame(gameId) {
  const game = await api(`/games/${gameId}`);
  const item = wishlist.find((entry) => entry.game_id === gameId);
  const current = game.current_cheapest;

  const offers = game.offers.map((offer) => box("li", "",
    link(offer.store, offer.url), el("span", money(offer.price), "p")));

  const input = el("input");
  input.type = "number";
  input.min = "0.01";
  input.max = "1000";
  input.step = "0.01";
  input.id = "target-price";
  input.required = true;
  input.autofocus = true; // фокус одразу в полі ціни, а не на кнопці закриття
  input.value = (item ? item.target_price : current ? current * 0.8 : game.cheapest_ever).toFixed(2);

  const presets = [];
  if (current) {
    for (const percent of [10, 25, 50]) {
      const chip = el("button", `−${percent}%`, "chip");
      chip.type = "button";
      chip.onclick = () => { input.value = (current * (1 - percent / 100)).toFixed(2); };
      presets.push(chip);
    }
  }
  const lowest = el("button", "Як мінімум за весь час", "chip");
  lowest.type = "button";
  lowest.onclick = () => { input.value = game.cheapest_ever.toFixed(2); };
  presets.push(lowest);

  const label = el("label", "Бажана ціна, $");
  label.htmlFor = "target-price";
  const form = box("form", "target", label,
    box("div", "row-in", input, el("button", item ? "Зберегти" : "Стежити за ціною", "btn primary")),
    box("div", "chips", ...presets));
  form.onsubmit = (event) => {
    event.preventDefault();
    run(async () => {
      const price = Number(input.value);
      if (!(price > 0)) throw new Error("Ціна має бути додатним числом");
      if (item) await api(`/wishlist/${item.id}`, "PATCH", { target_price: price });
      else await api("/wishlist", "POST", { game_id: gameId, target_price: price });
      $("details").close();
      await loadWishlist();
      toast(`«${game.title}» у списку, бажана ціна ${money(price)}`);
    });
  };

  openDetails(game.title,
    image(game.thumb, "dlg-pic"),
    box("div", "facts",
      box("div", "", el("strong", current ? money(current) : "—"), el("span", "найнижча ціна зараз")),
      box("div", "", el("strong", money(game.cheapest_ever)), el("span", "мінімум за весь час"))),
    box("ul", "offers", ...offers),
    form);
}

/* ---------- Історія цін ---------- */

function svg(tag, attributes) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

// Лінія: ціна в кожній перевірці. Зелений пунктир: бажана ціна.
function chart(points, target) {
  const W = 520, H = 210, left = 54, right = 14, top = 16, bottom = 16;
  const prices = points.map((point) => point.price);
  const low = Math.min(...prices, target) * 0.9;
  const high = Math.max(...prices, target) * 1.05;
  const x = (i) => points.length === 1 ? (left + W - right) / 2 : left + (i * (W - left - right)) / (points.length - 1);
  const y = (price) => top + (1 - (price - low) / (high - low || 1)) * (H - top - bottom);

  const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart", role: "img", "aria-label": "Графік цін" });
  const label = (text, yy) => { const t = svg("text", { x: left - 8, y: yy, "text-anchor": "end" }); t.textContent = text; return t; };
  root.append(
    label(money(high), top + 8), label(money(low), H - bottom),
    svg("line", { class: "goal", x1: left, x2: W - right, y1: y(target), y2: y(target) }),
    svg("polyline", { points: points.map((p, i) => `${x(i)},${y(p.price)}`).join(" ") }),
    ...points.map((p, i) => {
      const dot = svg("circle", { cx: x(i), cy: y(p.price), r: 5 });
      const tip = svg("title", {});
      tip.textContent = `${new Date(p.checked_at).toLocaleString("uk-UA")}: ${money(p.price)}`;
      dot.append(tip);
      return dot;
    }),
  );
  return root;
}

// GET /wishlist/{id}/history
async function showHistory(item) {
  const { items } = await api(`/wishlist/${item.id}/history`);
  if (!items.length) {
    openDetails(item.title, el("p", "Історії ще немає. Натисніть «Перевірити ціни»."));
    return;
  }
  const rows = items.slice(-8).reverse().map((point) => box("li", "",
    el("span", new Date(point.checked_at).toLocaleString("uk-UA")),
    el("span", money(point.price), "p")));
  openDetails(item.title, chart(items, item.target_price),
    el("p", `Зелений пунктир: ваша бажана ціна ${money(item.target_price)}`),
    box("ul", "offers", ...rows));
}

/* ---------- Список бажаного ---------- */

let wishlist = [];

const progressOf = (item) => item.last_price ? Math.min(1, item.target_price / item.last_price) : 0;
const SORTS = {
  new: (a, b) => b.id - a.id,
  close: (a, b) => progressOf(b) - progressOf(a),
  price: (a, b) => (a.last_price ?? Infinity) - (b.last_price ?? Infinity),
  title: (a, b) => a.title.localeCompare(b.title, "uk"),
};

function wishlistItem(item) {
  const last = item.last_price;
  let status = "Ціни ще немає. Натисніть «Перевірити ціни».";
  if (last !== null) {
    status = item.target_reached ? "Час купувати" : `Ще треба здешевшати на ${money(last - item.target_price)}`;
  }
  const bar = el("i");
  bar.style.width = `${Math.round(progressOf(item) * 100)}%`;
  return box("li", item.target_reached ? "item reached" : "item",
    box("div", "", el("div", item.title, "name"), el("small", status, "status")),
    box("div", "",
      box("div", "meter", bar),
      box("div", "meter-label", el("span", last === null ? "зараз —" : `зараз ${money(last)}`),
        el("span", `ціль ${money(item.target_price)}`))),
    box("div", "acts",
      button("Змінити ціль", () => openGame(item.game_id)),
      button("Історія", () => showHistory(item)),
      button("Видалити", async () => {
        await api(`/wishlist/${item.id}`, "DELETE");
        await loadWishlist();
        toast(`«${item.title}» видалено зі списку`);
      }, "btn ghost")),
  );
}

function renderWishlist() {
  const items = [...wishlist].sort(SORTS[$("sort").value]);
  $("wishlist").replaceChildren(...items.map(wishlistItem));
  if (!items.length) {
    $("wishlist").append(el("li", "Список порожній. Знайдіть гру вгорі сторінки й додайте її.", "empty"));
  }
  $("export").disabled = !items.length;
}

// GET /stats
async function loadStats() {
  const stats = await api("/stats");
  const tile = (value, text, className = "") => box("div", className, el("strong", value), el("span", text));
  $("stats").replaceChildren(
    tile(stats.games, "ігор у списку"),
    tile(stats.reached, "досягли цілі", stats.reached ? "good" : ""),
    tile(money(stats.total_price), "коштує весь список зараз"),
    tile(stats.requests_made, "запитів з вашим ключем"),
  );
  $("stats").hidden = false;
}

async function loadWishlist() {
  wishlist = (await api("/wishlist")).items;
  renderWishlist();
  await loadStats();
}

$("sort").onchange = renderWishlist;

// POST /wishlist/check: нові ціни для всього списку
async function checkPrices(silent) {
  const before = new Set(wishlist.filter((item) => item.target_reached).map((item) => item.id));
  await api("/wishlist/check", "POST");
  await loadWishlist();
  for (const item of wishlist.filter((entry) => entry.target_reached && !before.has(entry.id))) {
    const text = `«${item.title}» подешевшала до ${money(item.last_price)}`;
    toast(text);
    try {
      if (Notification.permission === "granted") new Notification("Час купувати", { body: text });
    } catch { /* сповіщення недоступні */ }
  }
  if (!silent) toast("Ціни оновлено");
}

$("check").onclick = () => {
  $("check").disabled = true;
  run(() => checkPrices(false)).finally(() => { $("check").disabled = false; });
};

let autoTimer = null;
function setAuto(on) {
  clearInterval(autoTimer);
  autoTimer = on ? setInterval(() => run(() => checkPrices(true)), 5 * 60 * 1000) : null;
}
$("auto").onchange = () => {
  prefs.set("auto", $("auto").checked ? "1" : "0");
  setAuto($("auto").checked);
  try { if ($("auto").checked) Notification.requestPermission(); } catch { /* ігноруємо */ }
};

// Експорт у CSV із крапкою з комою, щоб Excel в українській локалі відкрив стовпці правильно
$("export").onclick = () => {
  const cell = (value) => {
    let text = String(value ?? "");
    if (/^[=+\-@]/.test(text)) text = `'${text}`; // захист від формул у Excel
    return `"${text.replaceAll('"', '""')}"`;
  };
  const rows = [["Назва", "Бажана ціна", "Остання ціна", "Досягнуто", "Перевірено"],
    ...wishlist.map((i) => [i.title, i.target_price, i.last_price, i.target_reached ? "так" : "ні", i.checked_at])];
  const blob = new Blob(["﻿" + rows.map((row) => row.map(cell).join(";")).join("\r\n")],
    { type: "text/csv;charset=utf-8" });
  const a = el("a");
  a.href = URL.createObjectURL(blob);
  a.download = "wishlist.csv";
  a.click();
  URL.revokeObjectURL(a.href);
};

/* ---------- Пошук і автопідказки ---------- */

function gameCard(game) {
  return box("li", "card",
    box("div", "pic", image(game.thumb), el("span", money(game.cheapest), "tag")),
    box("div", "body", el("div", game.title, "name"),
      el("div", "найнижча ціна зараз", "row"),
      button("Стежити", () => openGame(game.game_id), "btn primary")));
}

function skeletons(count) {
  return Array.from({ length: count }, () => el("li", "", "skeleton"));
}

// Повний пошук, натискання «Знайти»
async function doSearch(query) {
  addRecent(query);
  $("results-section").hidden = false;
  $("results").replaceChildren(...skeletons(4));
  try {
    const { items } = await api(`/games/search?title=${encodeURIComponent(query)}&limit=12`);
    $("results").replaceChildren(...items.map(gameCard));
    if (!items.length) $("results").append(el("li", "Нічого не знайдено. Перевірте назву або спробуйте англійською.", "empty"));
  } catch (error) {
    $("results-section").hidden = true;
    throw error;
  }
  $("results-section").scrollIntoView({ behavior: "smooth", block: "start" });
}

$("clear-results").onclick = () => { $("results-section").hidden = true; };

// Останні пошуки
function renderRecent() {
  let recent = [];
  try { recent = JSON.parse(prefs.get("recent") || "[]"); } catch { /* зіпсований запис */ }
  $("recent").replaceChildren(...recent.map((query) => {
    const chip = el("button", query, "chip");
    chip.type = "button";
    chip.onclick = () => { $("title").value = query; run(() => doSearch(query)); };
    return chip;
  }));
  $("recent").hidden = !recent.length;
}

function addRecent(query) {
  let recent = [];
  try { recent = JSON.parse(prefs.get("recent") || "[]"); } catch { /* зіпсований запис */ }
  recent = [query, ...recent.filter((entry) => entry.toLowerCase() !== query.toLowerCase())].slice(0, 6);
  prefs.set("recent", JSON.stringify(recent));
  renderRecent();
}

// Автопідказки: запит іде через 300 мс після останнього натискання, попередній запит скасовується,
// а відповіді кешуються, щоб не витрачати ліміт запитів на ключ.
const suggestCache = new Map();
let suggestTimer = null;
let suggestAbort = null;
let suggestItems = [];
let suggestIndex = -1;

function hideSuggest() {
  $("suggest").hidden = true;
  $("title").setAttribute("aria-expanded", "false");
  $("title").removeAttribute("aria-activedescendant");
  suggestIndex = -1;
}

function showSuggest(nodes) {
  $("suggest").replaceChildren(...nodes);
  $("suggest").hidden = false;
  $("title").setAttribute("aria-expanded", "true");
}

function suggestNote(text) {
  suggestItems = [];
  showSuggest([el("li", text, "note")]);
}

// Виділяє введений фрагмент у назві
function highlight(text, query) {
  const at = text.toLowerCase().indexOf(query.toLowerCase());
  if (at < 0) return [text];
  return [text.slice(0, at), el("mark", text.slice(at, at + query.length)), text.slice(at + query.length)];
}

function pickSuggestion(game) {
  hideSuggest();
  $("title").value = game.title;
  addRecent(game.title);
  run(() => openGame(game.game_id));
}

function renderSuggest(items, query) {
  suggestItems = items;
  suggestIndex = -1;
  if (!items.length) { suggestNote("Нічого не знайдено. Спробуйте іншу назву."); return; }
  showSuggest(items.map((game, i) => {
    const name = el("span", "", "name");
    name.append(...highlight(game.title, query));
    const li = box("li", "", image(game.thumb) ?? el("span"), name, el("span", `від ${money(game.cheapest)}`, "from"));
    li.id = `option-${i}`;
    li.setAttribute("role", "option");
    // mousedown, а не click: поле вводу не втрачає фокус, і підказки не зникають раніше часу
    li.onmousedown = (event) => { event.preventDefault(); pickSuggestion(game); };
    return li;
  }));
}

function setActive(index) {
  const options = [...$("suggest").children];
  suggestIndex = (index + options.length) % options.length;
  options.forEach((option, i) => option.setAttribute("aria-selected", String(i === suggestIndex)));
  $("title").setAttribute("aria-activedescendant", options[suggestIndex].id);
  options[suggestIndex].scrollIntoView({ block: "nearest" });
}

async function fetchSuggest(query) {
  const key = query.toLowerCase();
  let items = suggestCache.get(key);
  if (!items) {
    suggestAbort?.abort();
    suggestAbort = new AbortController();
    suggestNote("Шукаю…");
    try {
      items = (await api(`/games/search?title=${encodeURIComponent(query)}&limit=6`, "GET", undefined, suggestAbort.signal)).items;
    } catch (error) {
      if (error.name !== "AbortError") suggestNote(error.message);
      return;
    }
    suggestCache.set(key, items);
  }
  if ($("title").value.trim().toLowerCase() === key) renderSuggest(items, query);
}

$("title").addEventListener("input", () => {
  clearTimeout(suggestTimer);
  const query = $("title").value.trim();
  if (query.length < 2) { suggestAbort?.abort(); hideSuggest(); return; }
  suggestTimer = setTimeout(() => fetchSuggest(query), 300);
});

$("title").addEventListener("keydown", (event) => {
  if (event.key === "Escape") { hideSuggest(); return; }
  const open = !$("suggest").hidden && suggestItems.length;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    if (!open) return;
    event.preventDefault();
    setActive(suggestIndex + (event.key === "ArrowDown" ? 1 : -1));
  } else if (event.key === "Enter" && open && suggestIndex >= 0) {
    event.preventDefault();
    pickSuggestion(suggestItems[suggestIndex]);
  }
});

$("title").addEventListener("blur", hideSuggest);

$("search-form").onsubmit = (event) => {
  event.preventDefault();
  clearTimeout(suggestTimer);
  suggestAbort?.abort();
  hideSuggest();
  run(() => doSearch($("title").value.trim()));
};

// Швидкий пошук: клавіша «/»
document.addEventListener("keydown", (event) => {
  const typing = ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName);
  if (event.key === "/" && !typing && !$("app").hidden && !$("details").open) {
    event.preventDefault();
    $("title").focus();
  }
});

/* ---------- Знижки ---------- */

const deals = { sort: "DealRating", page: 0, items: [], more: false };

function dealCard(deal) {
  return box("li", "card",
    box("div", "pic", image(deal.thumb), el("span", money(deal.price), "tag")),
    box("div", "body", link(deal.title, deal.url, "name"),
      box("div", "row", el("span", deal.store), el("span", `−${deal.savings_percent}%`, "off")),
      box("div", "row", el("span", money(deal.normal_price), "old"),
        el("span", `економія ${money(deal.normal_price - deal.price)}`))));
}

// Фільтр за мінімальною знижкою працює на вже завантажених картках
function renderDeals() {
  const min = Number($("min-savings").value);
  $("min-savings-out").textContent = min;
  const shown = deals.items.filter((deal) => deal.savings_percent >= min);
  $("deals").replaceChildren(...shown.map(dealCard));
  if (!shown.length) {
    $("deals").append(el("li", min ? "Немає знижок із таким порогом. Зменште його або покажіть ще." : "Знижок за цими умовами немає.", "empty"));
  }
  $("more").hidden = !deals.more;
}

// GET /deals
async function loadDeals(page) {
  if (page === 0) $("deals").replaceChildren(...skeletons(8));
  const query = new URLSearchParams({ limit: 12, page, sort: deals.sort });
  if ($("store").value) query.set("store_id", $("store").value);
  if ($("max-price").value) query.set("max_price", $("max-price").value);
  const { items } = await api(`/deals?${query}`);
  deals.items = page === 0 ? items : [...deals.items, ...items];
  deals.page = page;
  deals.more = items.length === 12 && page < 50;
  renderDeals();
}

$("sort-deals").onclick = (event) => {
  const chip = event.target.closest("[data-sort]");
  if (!chip) return;
  deals.sort = chip.dataset.sort;
  for (const other of $("sort-deals").children) other.classList.toggle("on", other === chip);
  run(() => loadDeals(0));
};
$("store").onchange = () => run(() => loadDeals(0));
$("max-price").onchange = () => run(() => loadDeals(0));
$("min-savings").oninput = renderDeals;
$("more").onclick = () => run(() => loadDeals(deals.page + 1));

// GET /stores: список магазинів для фільтра
async function loadStores() {
  const { items } = await api("/stores");
  const options = items.map((store) => {
    const option = el("option", store.name);
    option.value = store.id;
    return option;
  });
  $("store").replaceChildren($("store").options[0], ...options);
}

/* ---------- Вхід і вихід ---------- */

function showApp(on) {
  $("gate").hidden = on;
  $("app").hidden = !on;
  $("nav").hidden = !on;
  $("logout").hidden = !on;
}

async function start() {
  await loadWishlist(); // перший запит перевіряє, чи ключ правильний
  showApp(true);
  renderRecent();
  $("auto").checked = prefs.get("auto") === "1";
  setAuto($("auto").checked);
  run(loadStores);
  run(() => loadDeals(0));
}

function logout() {
  try { sessionStorage.removeItem("apiKey"); } catch { /* ігноруємо */ }
  apiKey = "";
  setAuto(false);
  wishlist = [];
  showApp(false);
}

$("key-form").onsubmit = (event) => {
  event.preventDefault();
  apiKey = $("key").value.trim();
  run(async () => {
    await start();
    try { sessionStorage.setItem("apiKey", apiKey); } catch { /* ігноруємо */ }
    $("key").value = "";
  });
};
$("logout").onclick = logout;

// Службовий ендпоінт, ключ не потрібен
fetch(`${API_URL}/version`).then((r) => r.json()).then((v) => {
  $("version").textContent = `Версія ${v.version}, коміт ${v.git_commit}`;
}).catch(() => {});

if (apiKey) run(start).then(() => { if ($("app").hidden) logout(); });
