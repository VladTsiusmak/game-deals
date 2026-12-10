const $ = (id) => document.getElementById(id);
// sessionStorage: ключ зникає після закриття вкладки
let apiKey = sessionStorage.getItem("apiKey") || "";

async function api(path, method = "GET", body) {
  const response = await fetch(API_URL + path, {
    method,
    headers: { "X-API-Key": apiKey, ...(body && { "Content-Type": "application/json" }) },
    body: body && JSON.stringify(body),
  });
  if (response.status === 204) return null;
  const data = await response.json();
  if (!response.ok) {
    throw new Error(typeof data.detail === "string" ? data.detail : "Некоректні дані");
  }
  return data;
}

// Вікно з подробицями про гру
function openDetails(title, ...nodes) {
  $("details-title").textContent = title;
  $("details-body").replaceChildren(...nodes);
  $("details").showModal();
}

// GET /games/{game_id}: порівняння цін у магазинах
async function showOffers(gameId) {
  const game = await api(`/games/${gameId}`);
  const offers = game.offers.map((offer) => {
    const link = el("a", offer.store);
    link.href = offer.url;
    link.target = "_blank";
    link.rel = "noopener";
    return box("li", "", link, el("span", money(offer.price), "price"));
  });
  openDetails(game.title,
    el("p", `Найнижча ціна за весь час: ${money(game.cheapest_ever)}`),
    box("ul", "offers", ...offers));
}

function svg(tag, attributes) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

// Графік: суцільна лінія - ціна, пунктир - бажана ціна
function chart(prices, target) {
  const top = Math.max(...prices, target) * 1.1;
  const x = (i) => prices.length === 1 ? 250 : 10 + (i * 480) / (prices.length - 1);
  const y = (price) => 190 - (price / top) * 180;
  const root = svg("svg", { viewBox: "0 0 500 200", role: "img", "aria-label": "Графік цін" });
  root.append(
    svg("line", { x1: 0, x2: 500, y1: y(target), y2: y(target) }),
    svg("polyline", { points: prices.map((p, i) => `${x(i)},${y(p)}`).join(" ") }),
    ...prices.map((p, i) => svg("circle", { cx: x(i), cy: y(p), r: 5 })),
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
    el("span", money(point.price), "price")));
  openDetails(item.title,
    chart(items.map((point) => point.price), item.target_price),
    el("p", `Пунктир - ваша бажана ціна ${money(item.target_price)}`),
    box("ul", "offers", ...rows));
}

// Обгортка: показує помилки користувачу
async function run(action) {
  $("message").textContent = "";
  try { await action(); }
  catch (error) { $("message").textContent = error.message; }
}

// Текст вставляється через textContent, а не innerHTML, щоб не було XSS
function el(tag, text = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

function box(tag, className, ...children) {
  const node = el(tag, "", className);
  node.append(...children.filter(Boolean));
  return node;
}

function button(label, action, className = "") {
  const node = el("button", label, className);
  node.type = "button";
  node.onclick = () => run(action);
  return node;
}

function image(src) {
  if (!src) return null;
  const node = el("img");
  node.src = src;
  node.alt = "";
  node.loading = "lazy";
  return node;
}

const money = (value) => `$${Number(value).toFixed(2)}`;

function askPrice(current) {
  const answer = prompt("Бажана ціна, $", current);
  if (answer === null) return null;
  const price = Number(answer.replace(",", "."));
  if (!(price > 0)) throw new Error("Ціна має бути додатним числом");
  return price;
}

function wishlistItem(item) {
  const now = item.last_price === null ? "ціна невідома" : `зараз ${money(item.last_price)}`;
  const status = item.target_reached ? "Час купувати: " : "";
  return box("li", item.target_reached ? "item reached" : "item",
    box("div", "info", el("strong", item.title),
      el("small", `${status}${now}, чекаю ${money(item.target_price)}`)),
    button("Магазини", () => showOffers(item.game_id)),
    button("Історія", () => showHistory(item)),
    button("Змінити ціну", async () => {
      const price = askPrice(item.target_price);
      if (price === null) return;
      await api(`/wishlist/${item.id}`, "PATCH", { target_price: price });
      await loadWishlist();
    }),
    button("Видалити", async () => {
      await api(`/wishlist/${item.id}`, "DELETE");
      await loadWishlist();
    }),
  );
}

let wishlist = [];

const SORTS = {
  new: (a, b) => b.id - a.id,
  price: (a, b) => (a.last_price ?? Infinity) - (b.last_price ?? Infinity),
  title: (a, b) => a.title.localeCompare(b.title),
  reached: (a, b) => Number(b.target_reached) - Number(a.target_reached),
};

// Сортуємо вже отриманий список, без нового запиту до API
function renderWishlist() {
  const items = [...wishlist].sort(SORTS[$("sort").value]);
  $("wishlist").replaceChildren(...items.map(wishlistItem));
  if (!items.length) $("wishlist").append(el("li", "Поки порожньо. Знайдіть гру і натисніть «Стежити».", "empty"));
}

// GET /stats
async function loadStats() {
  const stats = await api("/stats");
  const tiles = [
    [stats.games, "ігор у списку"],
    [stats.reached, "уже вигідно купити"],
    [money(stats.total_price), "коштує весь список"],
    [stats.requests_made, "запитів з вашим ключем"],
  ];
  $("stats").replaceChildren(...tiles.map(([value, label]) =>
    box("li", "", el("strong", value), el("span", label))));
  $("stats").hidden = false;
}

async function loadWishlist() {
  wishlist = (await api("/wishlist")).items;
  renderWishlist();
  await loadStats();
}

// GET /stores: заповнює список магазинів для фільтра
async function loadStores() {
  const { items } = await api("/stores");
  const options = items.map((store) => {
    const option = el("option", store.name);
    option.value = store.id;
    return option;
  });
  $("store").replaceChildren($("store").options[0], ...options);
}

function gameCard(game) {
  return box("li", "card",
    image(game.thumb),
    el("strong", game.title),
    box("div", "meta", el("span", "від"), el("span", money(game.cheapest), "price")),
    button("Стежити", async () => {
      const price = askPrice(game.cheapest);
      if (price === null) return;
      await api("/wishlist", "POST", { game_id: game.game_id, target_price: price });
      await loadWishlist();
      $("message").textContent = `«${game.title}» додано до списку`;
    }, "primary"),
    button("Ціни в магазинах", () => showOffers(game.game_id)),
  );
}

function dealCard(deal) {
  const link = el("a", deal.title);
  link.href = deal.url;
  link.target = "_blank";
  link.rel = "noopener";
  return box("li", "card",
    image(deal.thumb),
    link,
    box("div", "meta", el("span", deal.store), el("span", `-${deal.savings_percent}%`, "badge")),
    box("div", "meta", el("span", money(deal.normal_price), "old"), el("span", money(deal.price), "price")),
  );
}

function showLoggedIn(loggedIn) {
  $("key-form").hidden = loggedIn;
  $("logout").hidden = !loggedIn;
}

$("key-form").onsubmit = (event) => {
  event.preventDefault();
  apiKey = $("key").value.trim();
  run(async () => {
    await start();
    sessionStorage.setItem("apiKey", apiKey);
    $("key").value = "";
  });
};

$("logout").onclick = () => {
  sessionStorage.removeItem("apiKey");
  location.reload();
};

$("search-form").onsubmit = (event) => {
  event.preventDefault();
  run(async () => {
    const { items } = await api(`/games/search?title=${encodeURIComponent($("title").value)}`);
    $("results").replaceChildren(...items.map(gameCard));
    if (!items.length) $("results").append(el("li", "Нічого не знайдено", "empty"));
  });
};

$("check").onclick = () => run(async () => {
  await api("/wishlist/check", "POST");
  await loadWishlist();
});

let page = 0;

async function loadDeals(nextPage) {
  const query = new URLSearchParams({ limit: 12, page: nextPage });
  if ($("store").value) query.set("store_id", $("store").value);
  if ($("max-price").value) query.set("max_price", $("max-price").value);
  const { items } = await api(`/deals?${query}`);
  if (nextPage === 0) $("deals").replaceChildren();
  $("deals").append(...items.map(dealCard));
  if (!$("deals").children.length) $("deals").append(el("li", "Нічого не знайдено", "empty"));
  page = nextPage;
  $("more").hidden = items.length < 12 || page >= 50;
}

$("load-deals").onclick = () => run(() => loadDeals(0));
$("more").onclick = () => run(() => loadDeals(page + 1));
$("sort").onchange = renderWishlist;
$("close").onclick = () => $("details").close();

// Службовий ендпоінт, ключ не потрібен
fetch(`${API_URL}/version`).then((r) => r.json()).then((v) => {
  $("version").textContent = `· версія ${v.version} (${v.git_commit})`;
}).catch(() => {});

async function start() {
  await loadWishlist();
  showLoggedIn(true);
  await loadStores();
}

if (apiKey) run(start);
