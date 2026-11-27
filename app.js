const CATS = [
  { id: "all", label: "Allt" },
  { id: "bio", label: "Bíó & afþreying" },
  { id: "matur", label: "Matur & veitingar" },
  { id: "matvara", label: "Matvara" },
  { id: "raftaeki", label: "Raftæki" },
  { id: "upplifun", label: "Upplifun" },
  { id: "annad", label: "Annað" },
];

const SOURCES = [
  { id: "all", label: "Allir" },
  { id: "hopkaup", label: "Hópkaup" },
  { id: "aha", label: "Aha" },
  { id: "netto", label: "Nettó" },
  { id: "elko", label: "Elko" },
  { id: "perks", label: "Perks" },
];

const SOURCE_NAME = {
  hopkaup: "Hópkaup",
  aha: "Aha",
  netto: "Nettó",
  elko: "Elko",
  perks: "Perks",
};

const MONTHS = [
  "janúar", "febrúar", "mars", "apríl", "maí", "júní",
  "júlí", "ágúst", "september", "október", "nóvember", "desember",
];

const PAGE = 40;
const SAVED_KEY = "griptu-saved";
const INSTALL_KEY = "griptu-install-hide";
const HEART = `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 20s-7.1-4.35-9.25-8.15C1.2 9.2 2.15 5.9 5.45 5.2c1.85-.4 3.7.5 6.55 2.75 2.85-2.25 4.7-3.15 6.55-2.75 3.3.7 4.25 4 2.7 6.65C19.1 15.65 12 20 12 20z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`;

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const state = {
  q: "",
  cat: "all",
  source: "all",
  sort: "discount",
  tab: "home",
  deals: [],
  byId: new Map(),
  view: [],
  shown: 0,
  saved: loadSaved(),
  generatedAt: null,
  open: null,
};

function loadSaved() {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_KEY) || "[]");
    return Array.isArray(raw) ? raw.map(String) : [];
  } catch {
    return [];
  }
}

function persistSaved() {
  localStorage.setItem(SAVED_KEY, JSON.stringify(state.saved));
}

function isSaved(id) {
  return state.saved.includes(String(id));
}

function toggleSave(id) {
  id = String(id);
  const i = state.saved.indexOf(id);
  if (i >= 0) state.saved.splice(i, 1);
  else state.saved.unshift(id);
  persistSaved();
  syncHearts(id);
  if (state.tab === "saved") render();
}

function syncHearts(id) {
  const on = isSaved(id);
  document.querySelectorAll(`[data-save="${cssAttr(id)}"]`).forEach((el) => {
    el.setAttribute("aria-pressed", String(on));
    const label = el.querySelector("span");
    if (label) label.textContent = on ? "Vistað" : "Vista";
    if (el.classList.contains("heart")) el.setAttribute("aria-label", on ? "Taka úr vistuðum" : "Vista");
  });
  const sheetSave = document.getElementById("sheet-save");
  if (state.open && String(state.open.id) === String(id)) {
    sheetSave.setAttribute("aria-pressed", String(on));
    sheetSave.querySelector("span").textContent = on ? "Vistað" : "Vista";
  }
}

function cssAttr(s) {
  return String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function fold(s) {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ð/g, "d")
    .replace(/þ/g, "th");
}

function hasDiscount(d) {
  return (d.discount_pct && d.discount_pct > 0) ||
    (d.price_isk && d.old_price_isk && d.old_price_isk > d.price_isk);
}

function categorize(d) {
  const t = fold([d.title, d.category, d.url, d.source].join(" "));

  if (d.source === "netto") return "matvara";

  const photo = /myndavel|myndabok|myndataka|losmynd|innromm/.test(t);
  if (!photo && /(smarabio|sambio|laugarasbio|biomidi|bio mid|gjafabref i bio|kvikmynd|\bbio\b|skemmtisvaedi)/.test(t)) {
    return "bio";
  }
  if (/\bpila\b|\boche\b|leikhus|tonleikar|islenskrar tonlistar|\bharpa\b|spilatimi|karaoke|next level gaming|leikjatolv/.test(t)) {
    return "bio";
  }

  if (/(borgari|veiting|kvoldverdur|hadegis|brunch|pizz|sushi|veitingasta|matsedl|vaeng|bistro|ostborg|kjukling|kaffi|kokteil|2 fyrir 1|veitingahus|grill)/.test(t)) {
    return "matur";
  }

  if (d.source === "elko" || /(sjonvarp|fartolv|thvottavel|isskap|\bsimi\b|samsung galaxy|iphone|eufy|playstation|\bxbox\b|heyrnartol|spinning hjol)/.test(t)) {
    return "raftaeki";
  }

  if (d.source === "aha" && fold(d.category) !== "store item") return "upplifun";
  if (/(nudd|namskeid|gisting|\bhotel\b|slokun|\bspa\b|hudun|ferd fyrir|hellu|geosea|ondun|upplifun|fjorhjol|lava|demantshud)/.test(t)) {
    return "upplifun";
  }
  return "annad";
}

function clubBadge(d) {
  if (d.source !== "perks") return null;
  const name = (d.category || "").split("·")[0].trim();
  if (/arion/i.test(name)) return "Arion klúbbur";
  if (/nova/i.test(name)) return "Nova klúbbur";
  if (/síminn|siminn/i.test(name)) return "Síminn";
  if (/íslandsbanki|islandsbanki/i.test(name)) return "Íslandsbanki";
  if (name) return name.replace(/einkaklúbburinn/i, "klúbbur").trim();
  return "Klúbbur";
}

function unitLabel(d) {
  if (d.source !== "netto") return null;
  const m = (d.category || "").match(/kr\.\s*[^\s]+/i);
  return m ? m[0] : null;
}

function isk(n) {
  if (n == null || n === "") return "";
  return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " kr.";
}

function formatUpdated(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const h = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `Uppfært: ${d.getDate()}. ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${h}:${min}`;
}

function formatExpires(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `Gildir til ${d.getDate()}. ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function numericId(d) {
  const m = String(d.id || "").match(/(\d+)(?!.*\d)/);
  return m ? Number(m[1]) : 0;
}

function listedTime(d) {
  if (d.listed_at) {
    const t = Date.parse(d.listed_at);
    if (!Number.isNaN(t)) return t;
  }
  return numericId(d);
}

function matchesQuery(d, q) {
  if (!q) return true;
  const hay = fold([d.title, d.category, SOURCE_NAME[d.source] || "", clubBadge(d) || ""].join(" "));
  if (!hay.includes(q)) return false;
  if (q.length <= 3) {
    return hay.split(/[^a-z0-9]+/).some((tok) => tok === q || tok.endsWith(q));
  }
  return true;
}

function filtered() {
  const q = fold(state.q.trim());
  if (state.tab === "saved") {
    const set = new Set(state.saved);
    const found = state.deals.filter((d) => set.has(String(d.id)) && hasDiscount(d));
    found.sort((a, b) => state.saved.indexOf(String(a.id)) - state.saved.indexOf(String(b.id)));
    return found;
  }
  return state.deals.filter((d) => {
    if (!hasDiscount(d)) return false;
    if (state.cat !== "all" && d._cat !== state.cat) return false;
    if (state.source !== "all" && d.source !== state.source) return false;
    if (!matchesQuery(d, q)) return false;
    return true;
  });
}

function sortDeals(list) {
  if (state.tab === "saved") return list.slice();
  const arr = list.slice();
  if (state.sort === "price") {
    arr.sort((a, b) => (a.price_isk ?? 1e12) - (b.price_isk ?? 1e12));
  } else if (state.sort === "newest") {
    arr.sort((a, b) => listedTime(b) - listedTime(a));
  } else {
    arr.sort((a, b) => (b.discount_pct || 0) - (a.discount_pct || 0) || (a.price_isk ?? 0) - (b.price_isk ?? 0));
  }
  return arr;
}

function mediaClass(d) {
  return d.source === "hopkaup" || d.source === "aha" ? "is-fill" : "is-product";
}

function imgHTML(d) {
  if (!d.image) return `<div class="ph">%</div>`;
  return `<img src="${esc(d.image)}" alt="" loading="lazy" decoding="async">`;
}

function cardHTML(d, i) {
  const pct = d.discount_pct ? `−${d.discount_pct}%` : "";
  const src = SOURCE_NAME[d.source] || d.source;
  const club = clubBadge(d);
  const unit = unitLabel(d);
  const old = d.old_price_isk && d.price_isk && d.old_price_isk > d.price_isk
    ? `<span class="old">${isk(d.old_price_isk)}</span>` : "";
  const price = d.price_isk != null ? `<span class="price">${isk(d.price_isk)}</span>` : "";
  const saved = isSaved(d.id);
  const enterClass = !reduceMotion && i != null && i < 12 ? " enter" : "";
  const delay = enterClass ? ` style="--i:${i}"` : "";
  return `<article class="card${enterClass}"${delay} data-id="${esc(d.id)}" role="button" tabindex="0">
    <div class="media ${mediaClass(d)}">
      ${imgHTML(d)}
      <span class="source-pill"><span class="dot ${esc(d.source)}"></span>${esc(src)}</span>
      ${pct ? `<span class="badge">${pct}</span>` : ""}
    </div>
    <div class="body">
      <div class="title-row">
        <div class="title">${esc(d.title)}</div>
        <button type="button" class="heart" data-save="${esc(d.id)}" aria-pressed="${saved}" aria-label="${saved ? "Taka úr vistuðum" : "Vista"}">${HEART}</button>
      </div>
      <div class="prices">${price}${old}</div>
      ${(club || unit) ? `<div class="meta">${club ? `<span class="club">${esc(club)}</span>` : ""}${unit ? `<span class="unit">${esc(unit)}</span>` : ""}</div>` : ""}
    </div>
  </article>`;
}

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/"/g, "&quot;");
}

function fadeImages(root) {
  root.querySelectorAll(".media img").forEach((img) => {
    const show = () => img.classList.add("is-in");
    if (img.complete && img.naturalWidth) show();
    else {
      img.addEventListener("load", show, { once: true });
      img.addEventListener("error", () => {
        img.replaceWith(Object.assign(document.createElement("div"), { className: "ph", textContent: "%" }));
      }, { once: true });
    }
  });
}

function renderChips(el, items, current, onPick) {
  if (!el.dataset.ready) {
    el.innerHTML = items.map((c) =>
      `<button type="button" class="chip" data-id="${c.id}" aria-pressed="${c.id === current}">${c.label}</button>`
    ).join("");
    el.dataset.ready = "1";
    el.onclick = (e) => {
      const btn = e.target.closest("button[data-id]");
      if (btn) onPick(btn.dataset.id);
    };
  }
  el.querySelectorAll("button[data-id]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.id === current));
  });
}

function paintList(slice, replace, offset) {
  const list = document.getElementById("list");
  const html = slice.map((d, i) => cardHTML(d, replace ? i : offset + i)).join("");
  if (replace) list.innerHTML = html;
  else list.insertAdjacentHTML("beforeend", html);
  fadeImages(list);
}

function loadMore() {
  if (state.shown >= state.view.length) return;
  const next = state.view.slice(state.shown, state.shown + PAGE);
  const offset = state.shown;
  state.shown += next.length;
  paintList(next, false, offset);
  document.getElementById("more").hidden = state.shown >= state.view.length;
}

let io;
function ensureIO() {
  if (io) return;
  io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) loadMore();
  }, { rootMargin: "800px 0px" });
  io.observe(document.getElementById("more"));
}

function setTabChrome() {
  const title = document.getElementById("app-title");
  const tag = document.getElementById("tagline");
  if (state.tab === "search") {
    title.textContent = "Leita";
    tag.textContent = "Finndu tilboð";
  } else if (state.tab === "saved") {
    title.textContent = "Vistað";
    tag.textContent = "Þín vistuðu tilboð";
  } else {
    title.textContent = "Gríptu";
    tag.textContent = "Tilboð á Íslandi";
  }
  document.body.classList.toggle("tab-home", state.tab === "home");
  document.body.classList.toggle("tab-search", state.tab === "search");
  document.body.classList.toggle("tab-saved", state.tab === "saved");
  document.querySelectorAll(".tabbar .tab").forEach((btn) => {
    const on = btn.dataset.tab === state.tab;
    btn.classList.toggle("is-on", on);
    btn.setAttribute("aria-selected", String(on));
  });
}

function render() {
  const items = sortDeals(filtered());
  const searching = state.q.trim().length > 0;
  const onHome = state.tab === "home" && !searching && state.cat === "all" && state.source === "all";
  const hotSource = onHome ? sortDeals(state.deals.filter(hasDiscount)).sort((a, b) => (b.discount_pct || 0) - (a.discount_pct || 0)) : [];
  const hot = uniqueByTitle(hotSource).slice(0, 6);
  const hotWrap = document.getElementById("hot-wrap");
  if (hot.length >= 3 && onHome) {
    hotWrap.hidden = false;
    const track = document.getElementById("hot");
    track.innerHTML = hot.map((d, i) => cardHTML(d, i)).join("");
    fadeImages(track);
  } else {
    hotWrap.hidden = true;
    document.getElementById("hot").innerHTML = "";
  }

  const count = items.length;
  const title = document.getElementById("list-title");
  if (state.tab === "saved") title.textContent = count ? `Vistuð tilboð (${count})` : "Vistuð tilboð";
  else if (state.cat === "all" && !searching && state.source === "all" && state.tab === "home") title.textContent = `Öll tilboð (${count})`;
  else title.textContent = `Tilboð (${count})`;

  state.view = items;
  state.shown = Math.min(PAGE, items.length);
  paintList(items.slice(0, state.shown), true, 0);

  const empty = document.getElementById("empty");
  empty.hidden = count > 0;
  if (state.tab === "saved") {
    empty.textContent = "Engin vistuð tilboð. Ýttu á hjartað til að vista.";
  } else {
    empty.textContent = "Ekkert fannst. Prófaðu annað leitarorð eða flokk.";
  }

  document.getElementById("more").hidden = state.shown >= count;
  ensureIO();

  renderChips(document.getElementById("cats"), CATS, state.cat, (id) => { state.cat = id; render(); });
  renderChips(document.getElementById("sources"), SOURCES, state.source, (id) => { state.source = id; render(); });
}

function uniqueByTitle(list) {
  const seen = new Set();
  const out = [];
  for (const d of list) {
    const k = fold(d.title).slice(0, 40);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(d);
  }
  return out;
}

function setTab(tab) {
  if (state.tab === tab) {
    window.scrollTo({ top: 0, behavior: reduceMotion ? "auto" : "smooth" });
    return;
  }
  state.tab = tab;
  if (tab !== "search") {
    state.q = "";
    const q = document.getElementById("q");
    if (q.value) q.value = "";
  }
  setTabChrome();
  render();
  window.scrollTo(0, 0);
  document.body.classList.remove("is-scrolled");
  if (tab === "search") {
    requestAnimationFrame(() => document.getElementById("q").focus());
  }
}

function openSheet(d) {
  state.open = d;
  const fill = mediaClass(d);
  const pct = d.discount_pct ? `−${d.discount_pct}%` : "";
  const src = SOURCE_NAME[d.source] || d.source;
  const media = document.getElementById("sheet-media");
  media.className = `sheet-media ${fill}`;
  media.innerHTML = `${imgHTML(d)}${pct ? `<span class="badge">${pct}</span>` : ""}`;
  const img = media.querySelector("img");
  if (img) {
    const show = () => img.classList.add("is-in");
    if (img.complete && img.naturalWidth) show();
    else img.addEventListener("load", show, { once: true });
  }
  document.getElementById("sheet-source").innerHTML = `<span class="dot ${esc(d.source)}"></span>${esc(src)}`;
  document.getElementById("sheet-title").textContent = d.title;
  const old = d.old_price_isk && d.price_isk && d.old_price_isk > d.price_isk
    ? `<span class="old">${isk(d.old_price_isk)}</span>` : "";
  const price = d.price_isk != null ? `<span class="price">${isk(d.price_isk)}</span>` : "";
  document.getElementById("sheet-prices").innerHTML = price + old;
  const exp = document.getElementById("sheet-exp");
  const expText = formatExpires(d.expires);
  exp.hidden = !expText;
  exp.textContent = expText;
  const saved = isSaved(d.id);
  const save = document.getElementById("sheet-save");
  save.dataset.save = d.id;
  save.setAttribute("aria-pressed", String(saved));
  save.querySelector("span").textContent = saved ? "Vistað" : "Vista";
  const open = document.getElementById("sheet-open");
  open.href = d.url || "#";
  const sheet = document.getElementById("sheet");
  const panel = document.getElementById("sheet-panel");
  panel.style.transform = "";
  sheet.hidden = false;
  requestAnimationFrame(() => {
    sheet.classList.add("is-open");
    document.body.classList.add("sheet-open");
  });
}

function closeSheet() {
  const sheet = document.getElementById("sheet");
  const panel = document.getElementById("sheet-panel");
  sheet.classList.remove("is-open");
  document.body.classList.remove("sheet-open");
  panel.style.transform = "";
  state.open = null;
  const done = () => { if (!sheet.classList.contains("is-open")) sheet.hidden = true; };
  if (reduceMotion) done();
  else setTimeout(done, 360);
}

function wireSheet() {
  document.getElementById("sheet-backdrop").addEventListener("click", closeSheet);
  document.getElementById("sheet-close").addEventListener("click", closeSheet);
  document.getElementById("sheet-save").addEventListener("click", (e) => {
    const id = e.currentTarget.dataset.save;
    if (id) toggleSave(id);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.body.classList.contains("sheet-open")) closeSheet();
  });

  const panel = document.getElementById("sheet-panel");
  const grab = document.getElementById("sheet-grab");
  let dragging = false, startY = 0, lastY = 0, lastT = 0, vx = 0;

  function setY(dy) {
    const y = Math.max(0, dy);
    const mid = window.matchMedia("(min-width: 700px)").matches;
    panel.style.transform = mid ? `translateX(-50%) translateY(${y}px)` : `translateY(${y}px)`;
    const backdrop = document.getElementById("sheet-backdrop");
    backdrop.style.opacity = String(Math.max(0.15, 1 - y / 420));
  }

  function onDown(e) {
    if (e.target.closest("a, button, input")) return;
    if (e.target.closest(".sheet-body, .sheet-media") && panel.scrollTop > 2) return;
    dragging = true;
    startY = lastY = e.clientY;
    lastT = performance.now();
    vx = 0;
    panel.classList.add("is-dragging");
    if (e.pointerId != null) panel.setPointerCapture(e.pointerId);
  }

  function onMove(e) {
    if (!dragging) return;
    const now = performance.now();
    const y = e.clientY;
    const dt = Math.max(1, now - lastT);
    vx = (y - lastY) / dt;
    lastY = y;
    lastT = now;
    setY(y - startY);
  }

  function onUp() {
    if (!dragging) return;
    dragging = false;
    panel.classList.remove("is-dragging");
    const dy = Math.max(0, lastY - startY);
    const backdrop = document.getElementById("sheet-backdrop");
    backdrop.style.opacity = "";
    if (dy > 110 || vx > 0.6) {
      closeSheet();
    } else {
      panel.style.transform = "";
    }
  }

  grab.addEventListener("pointerdown", onDown);
  panel.addEventListener("pointerdown", onDown);
  panel.addEventListener("pointermove", onMove);
  panel.addEventListener("pointerup", onUp);
  panel.addEventListener("pointercancel", onUp);
}

function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

function isSafariIOS() {
  const ua = navigator.userAgent || "";
  const iOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const webkit = /WebKit/.test(ua);
  const other = /CriOS|FxiOS|EdgiOS|OPiOS|Chrome|Android/.test(ua);
  return iOS && webkit && !other;
}

function maybeInstallBanner() {
  if (localStorage.getItem(INSTALL_KEY) || isStandalone() || !isSafariIOS()) return;
  const el = document.getElementById("install");
  el.hidden = false;
  document.body.classList.add("has-banner");
  document.getElementById("install-dismiss").addEventListener("click", () => {
    el.hidden = true;
    document.body.classList.remove("has-banner");
    localStorage.setItem(INSTALL_KEY, "1");
  });
}

function wire() {
  const q = document.getElementById("q");
  let t;
  q.addEventListener("input", () => {
    clearTimeout(t);
    t = setTimeout(() => { state.q = q.value; render(); }, 80);
  });
  document.getElementById("sort").addEventListener("change", (e) => {
    state.sort = e.target.value;
    render();
  });
  document.querySelector(".tabbar").addEventListener("click", (e) => {
    const tab = e.target.closest(".tab");
    if (tab) setTab(tab.dataset.tab);
  });
  document.addEventListener("click", (e) => {
    const heart = e.target.closest("button.heart[data-save]");
    if (heart) {
      e.preventDefault();
      e.stopPropagation();
      toggleSave(heart.dataset.save);
      return;
    }
    const card = e.target.closest(".card[data-id]");
    if (card) {
      const d = state.byId.get(card.dataset.id);
      if (d) openSheet(d);
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const card = e.target.closest?.(".card[data-id]");
    if (!card || e.target.closest("button")) return;
    e.preventDefault();
    const d = state.byId.get(card.dataset.id);
    if (d) openSheet(d);
  });

  let scrolled = false;
  window.addEventListener("scroll", () => {
    const on = window.scrollY > 28;
    if (on !== scrolled) {
      scrolled = on;
      document.body.classList.toggle("is-scrolled", on);
    }
  }, { passive: true });

  wireSheet();
  maybeInstallBanner();
}

async function start() {
  wire();
  setTabChrome();
  renderChips(document.getElementById("cats"), CATS, state.cat, () => {});
  renderChips(document.getElementById("sources"), SOURCES, state.source, () => {});
  try {
    const res = await fetch("./deals.json?t=" + Date.now(), { cache: "no-store" });
    if (!res.ok) throw new Error("Gat ekki sótt tilboð");
    const data = await res.json();
    const deals = (data.deals || []).filter(hasDiscount).map((d) => ({ ...d, _cat: categorize(d) }));
    state.deals = deals;
    state.byId = new Map(deals.map((d) => [String(d.id), d]));
    state.generatedAt = data.generated_at;
    document.getElementById("updated").textContent = formatUpdated(data.generated_at);
    render();
  } catch (err) {
    document.getElementById("empty").hidden = false;
    document.getElementById("empty").textContent = "Gat ekki sótt tilboðin. Reyndu að endurhlaða síðunni.";
    document.getElementById("list").innerHTML = "";
  }
}

start();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}
