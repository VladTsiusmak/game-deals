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

async function loadWishlist() {
  const { items } = await api("/wishlist");
  $("wishlist").replaceChildren(...items.map(wishlistItem));
  if (!items.length) $("wishlist").append(el("li", "Поки порожньо. Знайдіть гру і натисніть «Стежити».", "empty"));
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
    await loadWishlist();
    sessionStorage.setItem("apiKey", apiKey);
    $("key").value = "";
    showLoggedIn(true);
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

$("load-deals").onclick = () => run(async () => {
  const { items } = await api("/deals?limit=16");
  $("deals").replaceChildren(...items.map(dealCard));
});

if (apiKey) run(async () => {
  await loadWishlist();
  showLoggedIn(true);
});
