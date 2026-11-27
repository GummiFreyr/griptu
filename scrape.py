#!/usr/bin/env python3
"""Scrape public Icelandic discount listings into deals.json for Gríptu.

Respects robots.txt:
  - Do not call /api/ on aha.is, heimkaup.is, byko.is, hagkaup.is, utsolur.is
  - aha.is crawl-delay is 10 seconds
  - Only public catalog/listing pages are requested
  - Elko search-only Algolia key is read from the /utsala page at runtime

Usage:
  python3 scrape.py
  python3 scrape.py --source hopkaup,aha
  python3 scrape.py --from-existing old.json --out deals.json
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import time
import urllib.request
from datetime import datetime, timezone
from typing import Any, Callable

try:
    from bs4 import BeautifulSoup
except ImportError:
    print("Install dependencies: pip install -r requirements.txt", file=sys.stderr)
    raise

USER_AGENT = (
    "GriptuDeals/1.0 (public listings only; polite; "
    "+https://github.com/GummiFreyr/griptu)"
)
TIMEOUT = 25
PAUSE_S = 1.0
AHA_PAUSE_S = 10.0  # robots.txt crawl-delay


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def fetch(url: str, *, pause: float = PAUSE_S, data: bytes | None = None,
          headers: dict[str, str] | None = None) -> bytes:
    if pause:
        time.sleep(pause)
    hdrs = {"User-Agent": USER_AGENT, "Accept": "*/*"}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=data, headers=hdrs, method="POST" if data else "GET")
    with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
        return resp.read()


def fetch_text(url: str, **kwargs: Any) -> str:
    return fetch(url, **kwargs).decode("utf-8", "replace")


def to_int(value: Any) -> int | None:
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return int(round(float(value)))
    s = re.sub(r"[^\d]", "", str(value).replace("\xa0", " "))
    return int(s) if s else None


def discount_pct(new: int | None, old: int | None, given: Any = None) -> int | None:
    if given is not None:
        try:
            g = float(given)
            if 0 < g <= 1:
                return int(round(g * 100))
            if g > 1:
                return int(round(g))
        except (TypeError, ValueError):
            pass
    if new and old and old > new > 0:
        return int(round((old - new) / old * 100))
    return None


def iso_or_none(value: Any) -> str | None:
    if not value:
        return None
    if isinstance(value, dict) and value.get("date"):
        return str(value["date"]).split(".")[0].replace(" ", "T")
    s = str(value).strip()
    if not s:
        return None
    raw = s[:-1] + "+00:00" if s.endswith("Z") else s
    try:
        dt = datetime.fromisoformat(raw)
        if dt.tzinfo:
            dt = dt.astimezone(timezone.utc)
        return dt.strftime("%Y-%m-%dT%H:%M:%SZ")
    except ValueError:
        return s


def deal(**kwargs: Any) -> dict[str, Any]:
    fields = [
        "id", "source", "title", "price_isk", "old_price_isk",
        "discount_pct", "category", "image", "url", "expires", "listed_at",
    ]
    return {k: kwargs.get(k) for k in fields}


# ----- Filters applied before writing deals.json -----

TWO_FOR_ONE_RE = re.compile(r"\b2\s*(fyrir|for)\s*1\b|2fyrir1|2\s*fyrir\s*1", re.I)

# Adult / sex-toy shelf (Elko "Unaðsvörur") — keep the public app family-friendly.
ADULT_RE = re.compile(r"una[ðd]sv[öo]ru|unadsvoru", re.I)

ALCOHOL_RE = re.compile(
    r"(?<![A-Za-zÁÉÍÓÚÝÞÆÖáéíóúýþæö])("
    r"áfeng(?:i|is|ur)?|afengi|"
    r"bjór(?:ar|inn|num)?|jólabjór|jólöl|"
    r"rauðvín|hvítvín|rósavín|kampavín|prosecco|"
    r"brennivín|koníak|cognac|whisky|whiskey|vodka|tequila|líkjör|likjor|"
    r"nikótín(?:púð(?:ar|i)?)?|nikotin|nicotine|snus|rafrett(?:ur|u)?|e-?sígarett|"
    r"vape|tóbak|tobak|peroni|tuborg|carlsberg|guinness|heineken|"
    r"beer|wines?"
    r")(?![A-Za-zÁÉÍÓÚÝÞÆÖáéíóúýþæö])",
    re.I,
)

# "vín" and "öl" as standalone words, after color names are stripped.
WINE_WORD_RE = re.compile(r"(?<![A-Za-zÁÉÍÓÚÝÞÆÖáéíóúýþæö])(vín|öl)(?![A-Za-zÁÉÍÓÚÝÞÆÖáéíóúýþæö])", re.I)
COLOR_STRIP_RE = re.compile(
    r"(kampavíns?|vínrauð[ur]?[a]?)\s*-?\s*lit(að|uð|aður|uðum)\b",
    re.I,
)


def _blob(item: dict[str, Any]) -> str:
    return " ".join(str(item.get(k) or "") for k in ("title", "category", "url", "source"))


def is_alcohol_or_nicotine(item: dict[str, Any]) -> bool:
    text = COLOR_STRIP_RE.sub(" ", _blob(item))
    if ALCOHOL_RE.search(text):
        return True
    if WINE_WORD_RE.search(text):
        return True
    return False


def is_adult(item: dict[str, Any]) -> bool:
    return bool(ADULT_RE.search(_blob(item)))


def infer_discount(item: dict[str, Any]) -> dict[str, Any]:
    """Fill in 2-for-1 as 50% when no percentage was parsed."""
    if not item.get("discount_pct") and TWO_FOR_ONE_RE.search(_blob(item)):
        item["discount_pct"] = 50
    return item


def has_discount(item: dict[str, Any]) -> bool:
    pct = item.get("discount_pct")
    if isinstance(pct, (int, float)) and pct > 0:
        return True
    price, old = item.get("price_isk"), item.get("old_price_isk")
    return bool(price and old and old > price)


def filter_deals(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    kept = []
    for item in items:
        infer_discount(item)
        if not item.get("title"):
            continue
        if not has_discount(item):
            continue
        if is_alcohol_or_nicotine(item):
            continue
        if is_adult(item):
            continue
        kept.append(item)
    return kept


# ----- Hópkaup: Next.js __NEXT_DATA__ on the public /oll-tilbod page -----

def scrape_hopkaup() -> list[dict[str, Any]]:
    html = fetch_text("https://www.hopkaup.is/oll-tilbod")
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html)
    if not m:
        raise RuntimeError("Hópkaup: no __NEXT_DATA__")
    data = json.loads(m.group(1))
    content = data["props"]["pageProps"]["categoryContent"]
    raw = []
    for key in ("popularDeals", "newestDeals", "restOfDeals"):
        raw.extend(content.get(key) or [])
    seen: set[Any] = set()
    deals = []
    for item in raw:
        did = item.get("id")
        if did in seen:
            continue
        seen.add(did)
        price = to_int(item.get("price"))
        old = to_int(item.get("originalPrice"))
        slug = item.get("url") or ""
        deals.append(deal(
            id=f"hopkaup:{did}",
            source="hopkaup",
            title=item.get("title"),
            price_isk=price,
            old_price_isk=old,
            discount_pct=discount_pct(price, old, item.get("discountPercentage")),
            category=item.get("dealProvider") or "Hópkaup",
            image=item.get("imageUrl"),
            url=f"https://www.hopkaup.is/{slug}" if slug else "https://www.hopkaup.is/oll-tilbod",
            expires=None,
            listed_at=iso_or_none(item.get("validFrom")),
        ))
    return deals


# ----- Aha: Nuxt payload on the public /tilbod-dagsins page (not /api/) -----

def _nuxt_resolve(payload: list[Any], idx: Any, seen: set[int] | None = None, depth: int = 0) -> Any:
    if not isinstance(idx, int) or depth > 25:
        return idx
    if seen is None:
        seen = set()
    if idx in seen or idx < 0 or idx >= len(payload):
        return None
    seen.add(idx)
    value = payload[idx]
    if isinstance(value, dict):
        return {k: _nuxt_resolve(payload, v, seen, depth + 1) for k, v in value.items()}
    if isinstance(value, list):
        return [_nuxt_resolve(payload, v, seen, depth + 1) for v in value]
    return value


def scrape_aha() -> list[dict[str, Any]]:
    html = fetch_text("https://www.aha.is/tilbod-dagsins", pause=AHA_PAUSE_S)
    m = re.search(r'<script[^>]*type="application/json"[^>]*>(.*?)</script>', html)
    if not m:
        raise RuntimeError("Aha: no NUXT JSON payload")
    payload = json.loads(m.group(1))
    deals = []
    for i, node in enumerate(payload):
        if not (isinstance(node, dict) and "newprice" in node and "entity_id" in node):
            continue
        item = _nuxt_resolve(payload, i)
        price = to_int(item.get("newprice"))
        old = to_int(item.get("oldprice"))
        image = item.get("image") or ""
        if image.startswith("/"):
            image = "https://img.aha.is/products" + image
        elif image and not image.startswith("http"):
            image = "https://img.aha.is/products/" + image.lstrip("/")
        slug = item.get("url_path") or ""
        category = item.get("business_name") or item.get("attribute_set_name") or "Tilboð dagsins"
        deals.append(deal(
            id=f"aha:{item.get('entity_id')}",
            source="aha",
            title=item.get("title"),
            price_isk=price,
            old_price_isk=old,
            discount_pct=discount_pct(price, old, item.get("discount")),
            category=category,
            image=image or None,
            url=f"https://www.aha.is/{slug}" if slug else "https://www.aha.is/tilbod-dagsins",
            expires=iso_or_none(item.get("special_to_date")),
            listed_at=iso_or_none(item.get("special_from_date")),
        ))
    return deals


# ----- Nettó: Webflow offer cards on the public /tilbod page -----

def scrape_netto() -> list[dict[str, Any]]:
    html = fetch_text("https://www.netto.is/tilbod")
    soup = BeautifulSoup(html, "lxml")
    deals = []
    for i, card in enumerate(soup.select(".offer-card_wrapper"), start=1):
        def txt(sel: str) -> str | None:
            el = card.select_one(sel)
            if not el:
                return None
            return re.sub(r"\s+", " ", el.get_text(" ", strip=True)) or None

        title = txt(".offer-card_title")
        if not title:
            continue
        desc = txt(".offer-card_description")
        unit = txt(".price-label_new-price-unit")
        price = to_int(txt(".price-label_new-price"))
        old = to_int(txt(".price-label_old-price"))
        disc_label = txt(".offer-card_discount-label-wrapper")
        given = None
        if disc_label:
            m = re.search(r"(\d+)\s*%", disc_label)
            if m:
                given = int(m.group(1))
        img = card.select_one("img")
        image = None
        if img:
            image = _largest_src(img)
        category = desc or "Matvörur"
        if unit:
            category = f"{category} · {unit}" if desc else unit
        slug = re.sub(r"[^a-z0-9]+", "-", title.lower())[:60].strip("-")
        deals.append(deal(
            id=f"netto:{slug}-{i}",
            source="netto",
            title=title,
            price_isk=price,
            old_price_isk=old,
            discount_pct=discount_pct(price, old, given),
            category=category,
            image=image,
            url="https://www.netto.is/tilbod",
            expires=None,
            listed_at=None,
        ))
    return deals



def _largest_src(img) -> str | None:
    """Pick the widest candidate from srcset, falling back to src."""
    best_url, best_w = img.get("src"), -1
    for part in (img.get("srcset") or "").split(","):
        part = part.strip()
        if not part:
            continue
        bits = part.rsplit(" ", 1)
        url = bits[0]
        width = 0
        if len(bits) == 2 and bits[1].endswith("w"):
            try:
                width = int(bits[1][:-1])
            except ValueError:
                width = 0
        if width >= best_w and url:
            best_w, best_url = width, url
    return best_url


# ----- Elko: public Algolia index, key taken from elko.is/utsala HTML -----

def _elko_algolia_creds(html: str) -> tuple[str, str, str]:
    m = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', html)
    if not m:
        raise RuntimeError("Elko: no __NEXT_DATA__")
    rc = json.loads(m.group(1)).get("runtimeConfig") or {}
    app = rc.get("algoliaApplicationId")
    key = rc.get("algoliaApiKey")
    prefix = rc.get("algoliaEnvPrefix")
    if not (app and key and prefix):
        raise RuntimeError("Elko: Algolia config missing from page")
    return app, key, prefix + "_products"


def _elko_query(app: str, key: str, index: str, page: int, hits: int = 100) -> dict[str, Any]:
    body = json.dumps({
        "query": "",
        "page": page,
        "hitsPerPage": hits,
        "filters": "listings.webshop.visible:true AND listings.webshop.price.discountAmount>0",
        "attributesToRetrieve": [
            "sku", "name", "firstImage", "product", "categoryLevels",
            "listings", "outlet",
        ],
    }).encode()
    url = f"https://{app}-dsn.algolia.net/1/indexes/{index}/query"
    raw = fetch(
        url,
        data=body,
        pause=0.25,
        headers={
            "X-Algolia-API-Key": key,
            "X-Algolia-Application-Id": app,
            "Content-Type": "application/json",
        },
    )
    return json.loads(raw)


def _elko_category(hit: dict[str, Any]) -> str:
    levels = hit.get("categoryLevels") or {}
    raw = levels.get("0") or levels.get(0) or ""
    name = re.sub(r"-\d+$", "", str(raw))
    name = name.replace("-", " ").strip()
    if not name:
        return "Raftæki"
    repl = {
        "heimilistaeki": "Heimilistæki",
        "snyrting og heilsa": "Snyrting og heilsa",
        "sjonvorp": "Sjónvörp",
        "tolvur": "Tölvur",
        "fartolvur": "Fartölvur",
        "leikjatolvur": "Leikjatölvur",
        "simar og ur": "Símar og úr",
        "stor heimilistaeki": "Stór heimilistæki",
        "hljod og mynd": "Hljóð og mynd",
        "ahugamal og farartaeki": "Áhugamál og farartæki",
        "unadsvorur": "Unaðsvörur",
        "jolavorur": "Jólavörur",
        "snurur og rafmagn": "Snúrur og rafmagn",
    }
    return repl.get(name, name[:1].upper() + name[1:])


def scrape_elko() -> list[dict[str, Any]]:
    html = fetch_text("https://elko.is/utsala")
    app, key, index = _elko_algolia_creds(html)
    deals: list[dict[str, Any]] = []
    page = 0
    total_pages = 1
    while page < total_pages:
        data = _elko_query(app, key, index, page)
        total_pages = int(data.get("nbPages") or 1)
        for hit in data.get("hits") or []:
            listing = ((hit.get("listings") or {}).get("webshop") or {}).get("price") or {}
            old = to_int(listing.get("price"))
            price = to_int(listing.get("discountedPrice") or listing.get("lowestPrice"))
            prod = hit.get("product") or {}
            slug = prod.get("slug") or ""
            sku = hit.get("sku") or hit.get("objectID")
            url = f"https://elko.is/vorur/{slug}/{sku}" if slug and sku else "https://elko.is/utsala"
            first = hit.get("firstImage") or {}
            imgs = first.get("image") or {}
            image = imgs.get("webpL") or imgs.get("jpgL") or imgs.get("webpS") or imgs.get("jpgS")
            deals.append(deal(
                id=f"elko:{sku}",
                source="elko",
                title=hit.get("name") or prod.get("name"),
                price_isk=price,
                old_price_isk=old,
                discount_pct=discount_pct(price, old),
                category=_elko_category(hit) + (" · outlet" if hit.get("outlet") else ""),
                image=image,
                url=url,
                expires=None,
                listed_at=None,
            ))
        page += 1
        if page > 30:
            break
    return deals


# ----- Perks: public HTML cards on /tilbod/ (membership perks) -----

def scrape_perks() -> list[dict[str, Any]]:
    html = fetch_text("https://perks.is/tilbod/")
    soup = BeautifulSoup(html, "lxml")
    deals = []
    for card in soup.select(".card"):
        partner = card.select_one(".partner")
        benefit = card.select_one(".benefit")
        club = card.select_one(".prov")
        when = card.select_one(".when")
        place = card.select_one(".place")
        link = card.select_one("a[href]")
        href = link.get("href") if link else None
        title_parts = []
        partner_txt = partner.get_text(" ", strip=True) if partner else ""
        benefit_txt = benefit.get_text(" ", strip=True) if benefit else ""
        if partner_txt:
            title_parts.append(partner_txt)
        if benefit_txt:
            title_parts.append(benefit_txt)
        title = " — ".join(title_parts)
        if not title:
            continue
        price = old = given = None
        m = re.search(r"([\d.]+)\s*kr", benefit_txt.replace("\xa0", " "), re.I)
        if m:
            price = to_int(m.group(1))
        m = re.search(r"(\d+)\s*%", benefit_txt)
        if m:
            given = int(m.group(1))
            if given and price and given < 100:
                old = int(round(price / (1 - given / 100)))
        if href and href.startswith("#"):
            url = "https://perks.is/tilbod/" + href
        elif href and href.startswith("/"):
            url = "https://perks.is" + href
        elif href and href.startswith("http"):
            url = href
        else:
            url = "https://perks.is/tilbod/"
        card_id = (href or title)[:80]
        card_id = re.sub(r"[^a-zA-Z0-9_-]+", "-", card_id).strip("-") or str(len(deals) + 1)
        when_txt = when.get_text(" ", strip=True) if when else ""
        expires = when_txt or None
        category = (club.get_text(" ", strip=True) if club else "Fríðindi")
        if place:
            loc = place.get_text(" ", strip=True)
            if loc:
                category = f"{category} · {loc}"
        deals.append(deal(
            id=f"perks:{card_id}",
            source="perks",
            title=title,
            price_isk=price,
            old_price_isk=old,
            discount_pct=discount_pct(price, old, given),
            category=category,
            image=None,
            url=url,
            expires=expires,
            listed_at=None,
        ))
    return deals


SCRAPERS: dict[str, Callable[[], list[dict[str, Any]]]] = {
    "hopkaup": scrape_hopkaup,
    "aha": scrape_aha,
    "netto": scrape_netto,
    "elko": scrape_elko,
    "perks": scrape_perks,
}


def write_payload(path: str, deals: list[dict[str, Any]], meta: dict[str, Any], generated: str) -> None:
    payload = {
        "generated_at": generated,
        "timezone": "UTC",
        "deal_count": len(deals),
        "sources": meta,
        "deals": deals,
    }
    with open(path, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
        f.write("\n")


def main() -> int:
    parser = argparse.ArgumentParser(description="Scrape Icelandic deals into deals.json")
    parser.add_argument("--source", default="hopkaup,aha,netto,elko,perks",
                        help="Comma-separated sources")
    parser.add_argument("--out", default="deals.json")
    parser.add_argument("--from-existing", default=None,
                        help="Filter an existing deals.json instead of fetching")
    args = parser.parse_args()

    if args.from_existing:
        with open(args.from_existing, encoding="utf-8") as f:
            data = json.load(f)
        raw = data.get("deals") or []
        kept = filter_deals(raw)
        meta = dict(data.get("sources") or {})
        meta["filtered"] = {
            "ok": True,
            "before": len(raw),
            "after": len(kept),
            "dropped": len(raw) - len(kept),
        }
        write_payload(args.out, kept, meta, data.get("generated_at") or now_iso())
        print(f"Filtered {len(raw)} → {len(kept)} deals into {args.out}")
        return 0

    sources = [s.strip() for s in args.source.split(",") if s.strip()]
    unknown = [s for s in sources if s not in SCRAPERS]
    if unknown:
        print(f"Unknown sources: {unknown}. Choose from {list(SCRAPERS)}", file=sys.stderr)
        return 2

    generated = now_iso()
    all_deals: list[dict[str, Any]] = []
    meta: dict[str, Any] = {}
    for name in sources:
        t0 = time.time()
        try:
            items = SCRAPERS[name]()
            items = [d for d in items if d.get("title")]
            meta[name] = {"ok": True, "count_raw": len(items), "seconds": round(time.time() - t0, 2)}
            print(f"{name:10} {len(items):5} raw  ({meta[name]['seconds']}s)")
            all_deals.extend(items)
        except Exception as exc:
            meta[name] = {"ok": False, "count_raw": 0, "error": str(exc)}
            print(f"{name:10} FAILED: {exc}", file=sys.stderr)

    kept = filter_deals(all_deals)
    meta["filtered"] = {"before": len(all_deals), "after": len(kept), "dropped": len(all_deals) - len(kept)}
    if not kept and not any(v.get("ok") for k, v in meta.items() if k != "filtered"):
        print("All sources failed; leaving existing deals.json untouched.", file=sys.stderr)
        return 1

    write_payload(args.out, kept, meta, generated)
    print(f"\nWrote {len(kept)} deals (dropped {len(all_deals) - len(kept)}) to {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
