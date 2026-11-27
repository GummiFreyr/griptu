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

const state = { q: "", cat: "all", source: "all", sort: "discount", deals: [], generatedAt: null };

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
  return state.deals.filter((d) => {
    if (!hasDiscount(d)) return false;
    if (state.cat !== "all" && d._cat !== state.cat) return false;
    if (state.source !== "all" && d.source !== state.source) return false;
    if (!matchesQuery(d, q)) return false;
    return true;
  });
}

function sortDeals(list) {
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

function cardHTML(d) {
  const pct = d.discount_pct ? `−${d.discount_pct}%` : "";
  const src = SOURCE_NAME[d.source] || d.source;
  const club = clubBadge(d);
  const unit = unitLabel(d);
  const img = d.image
    ? `<img src="${esc(d.image)}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'ph',textContent:'%'}))">`
    : `<div class="ph">%</div>`;
  const old = d.old_price_isk && d.price_isk && d.old_price_isk > d.price_isk
    ? `<span class="old">${isk(d.old_price_isk)}</span>` : "";
  const price = d.price_isk != null ? `<span class="price">${isk(d.price_isk)}</span>` : "";
  const fill = d.source === "hopkaup" || d.source === "aha";
  return `<a class="card" href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">
    <div class="media ${fill ? "is-fill" : "is-product"}">
      ${img}
      <span class="source-pill"><span class="dot ${esc(d.source)}"></span>${esc(src)}</span>
      ${pct ? `<span class="badge">${pct}</span>` : ""}
    </div>
    <div class="body">
      <div class="title">${esc(d.title)}</div>
      <div class="prices">${price}${old}</div>
      ${(club || unit) ? `<div class="meta">${club ? `<span class="club">${esc(club)}</span>` : ""}${unit ? `<span class="unit">${esc(unit)}</span>` : ""}</div>` : ""}
    </div>
  </a>`;
}

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/"/g, "&quot;");
}

function renderChips(el, items, current, onPick) {
  el.innerHTML = items.map((c) =>
    `<button type="button" class="chip" data-id="${c.id}" aria-pressed="${c.id === current}">${c.label}</button>`
  ).join("");
  el.onclick = (e) => {
    const btn = e.target.closest("button[data-id]");
    if (btn) onPick(btn.dataset.id);
  };
}

function render() {
  const items = sortDeals(filtered());
  const searching = state.q.trim().length > 0;
  const onHome = !searching && state.cat === "all" && state.source === "all";
  const hotSource = onHome ? sortDeals(state.deals.filter(hasDiscount)).sort((a, b) => (b.discount_pct || 0) - (a.discount_pct || 0)) : [];
  const hot = uniqueByTitle(hotSource).slice(0, 6);
  const hotWrap = document.getElementById("hot-wrap");
  if (hot.length >= 3 && onHome) {
    hotWrap.hidden = false;
    document.getElementById("hot").innerHTML = hot.map(cardHTML).join("");
  } else {
    hotWrap.hidden = true;
    document.getElementById("hot").innerHTML = "";
  }

  const count = items.length;
  document.getElementById("list-title").textContent =
    state.cat === "all" && !searching && state.source === "all"
      ? `Öll tilboð (${count})`
      : `Tilboð (${count})`;
  document.getElementById("list").innerHTML = items.map(cardHTML).join("");
  document.getElementById("empty").hidden = count > 0;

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
}

async function start() {
  wire();
  renderChips(document.getElementById("cats"), CATS, state.cat, () => {});
  renderChips(document.getElementById("sources"), SOURCES, state.source, () => {});
  try {
    const res = await fetch("./deals.json?t=" + Date.now(), { cache: "no-store" });
    if (!res.ok) throw new Error("Gat ekki sótt tilboð");
    const data = await res.json();
    const deals = (data.deals || []).filter(hasDiscount).map((d) => ({ ...d, _cat: categorize(d) }));
    state.deals = deals;
    state.generatedAt = data.generated_at;
    document.getElementById("updated").textContent = formatUpdated(data.generated_at);
    render();
  } catch (err) {
    document.getElementById("empty").hidden = false;
    document.getElementById("empty").textContent = "Gat ekki sótt tilboðin. Reyndu að endurhlaða síðunni.";
  }
}

start();
