import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore,
  collection,
  onSnapshot,
  doc,
  writeBatch,
  serverTimestamp,
  increment
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, SHOP } from "./firebase-config.js";

const db = getFirestore(initializeApp(firebaseConfig));
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));
const money = n => {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
};
const waNum = () => String(SHOP.whatsapp || "").replace(/\D/g, "");
const isSafeUrl = (u, allowHash = false) => {
  const s = String(u || "").trim();
  if (!s) return false;
  if (s.startsWith("#")) return allowHash;
  if (/^https?:\/\//i.test(s) || s.startsWith("/")) return true;
  // Allow relative paths without a URI scheme (blocks javascript:, data:, vbscript:, etc.)
  return !/^[a-z][a-z0-9+.-]*:/i.test(s);
};

function loadCart() {
  try {
    const raw = JSON.parse(localStorage.getItem("cart") || "{}");
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      const n = Math.floor(Number(v));
      if (Number.isFinite(n) && n > 0) out[k] = n;
    }
    return out;
  } catch {
    return {};
  }
}

let cat = "All";
let sortBy = "default";
let inStockOnly = false;
let dealsOnly = false;
let products = [];
let cart = loadCart();
let submitting = false;
let lastCnt = 0;
let previewId = null;
let toastTimer;

document.title = `${SHOP.name || "Shop"} — General Store & Packing Items`;
$("shop").textContent = SHOP.name || "Shop";

const toast = msg => {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2000);
};

const save = () => {
  try {
    localStorage.setItem("cart", JSON.stringify(cart));
  } catch {
    // Ignore storage quota/privacy mode failures
  }
};

const minOf = p => Math.max(1, Math.floor(Number(p.minQty) || 1));
const stockOf = p => Math.max(0, Math.floor(Number(p.stock) || 0));

// Bulk (slab) pricing: p.tiers = [{min, price}]; strictly lower than base price and valid numbers.
const tiersOf = p => {
  const base = Number(p.price) || 0;
  const minQty = minOf(p);
  if (base <= 0 || !Array.isArray(p.tiers)) return [];
  const raw = p.tiers
    .filter(t => t && typeof t === "object")
    .map(t => ({ min: Math.floor(Number(t.min)), price: Number(t.price) }))
    .filter(t => Number.isFinite(t.min) && t.min > 1 && t.min >= minQty && Number.isFinite(t.price) && t.price > 0 && t.price < base)
    .sort((a, b) => a.min - b.min || a.price - b.price);
  const out = [];
  for (const t of raw) {
    if (out.length && t.min === out[out.length - 1].min) continue;
    if (out.length && t.price >= out[out.length - 1].price) continue;
    out.push(t);
  }
  return out;
};
const unitPrice = (p, q) => {
  let pr = Number(p.price) || 0;
  for (const t of tiersOf(p)) if (q >= t.min) pr = t.price;
  return pr;
};
const activeTier = (p, q) => {
  let best = null;
  for (const t of tiersOf(p)) if (q >= t.min) best = t;
  return best;
};
const nextTier = (p, q) => tiersOf(p).find(t => t.min > q) || null;
const pctOff = (base, price) => base > 0 && price < base ? Math.round((1 - price / base) * 100) : 0;

const bulkHtml = (p, q = 0) => {
  const t = tiersOf(p);
  if (!t.length) return "";
  const cur = activeTier(p, q);
  return `<div class="bulks">${t.map(x => {
    const isAct = cur && cur.min === x.min;
    const off = pctOff(Number(p.price) || 0, x.price);
    return `<span class="dsc${isAct ? " active" : ""}">
      <i class="bi">${isAct ? "✓" : "%"}</i>
      <span>Buy ${x.min}+ at ₹${money(x.price)} each${off ? ` (${off}% off)` : ""}</span>
    </span>`;
  }).join("")}</div>`;
};

const nextHintBtn = (p, q) => {
  const nt = nextTier(p, q);
  if (!nt || nt.min > stockOf(p)) return "";
  const addMore = nt.min - q;
  return `<button type="button" class="bulk" data-set-qty="${esc(p.id)}" data-qty="${nt.min}">⚡ Add ${addMore} more for ₹${money(nt.price)} each</button>`;
};

const totalSavings = L => Math.round(L.reduce((a, l) => {
  const base = Number(l.p.price) || 0;
  const eff = unitPrice(l.p, l.qty);
  return a + Math.max(0, base - eff) * l.qty;
}, 0) * 100) / 100;

const catIcon = c => {
  const s = String(c || "").toLowerCase();
  if (s.includes("silver") || s.includes("pouch")) return "✨";
  if (s.includes("tissue")) return "🧻";
  if (s.includes("milky") || s.includes("carry") || s.includes("bag") || s.includes("plastic")) return "🛍️";
  if (s.includes("stationery")) return "✏️";
  if (s.includes("grocery")) return "🛒";
  return "📦";
};
const placeholderColor = id => {
  let h = 0;
  const s = String(id || "");
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 5;
  return h ? ` c${h}` : "";
};
const placeholderHtml = p => `
  <div class="no-img${placeholderColor(p.id)}">
    <span class="ni-ic" aria-hidden="true">${catIcon(p.category)}</span>
    <span class="ni-lbl">${esc(p.name || "Item")}</span>
  </div>
`;

const lines = () => Object.entries(cart)
  .map(([id, q]) => ({ p: products.find(x => x.id === id), qty: Math.floor(Number(q) || 0) }))
  .filter(l => {
    if (!l.p) return false;
    const min = minOf(l.p);
    const st = stockOf(l.p);
    return st >= min && l.qty >= min;
  })
  .map(l => ({ p: l.p, qty: Math.min(l.qty, stockOf(l.p)) }));

function pruneCart() {
  let changed = false;
  for (const [id, q] of Object.entries(cart)) {
    const p = products.find(x => x.id === id);
    if (!p) { delete cart[id]; changed = true; continue; }
    const min = minOf(p);
    const st = stockOf(p);
    if (st < min || q < min) { delete cart[id]; changed = true; continue; }
    if (q > st) { cart[id] = st; changed = true; }
  }
  if (changed) save();
}

function actionHtml(p) {
  const min = minOf(p);
  const st = stockOf(p);
  const inCart = cart[p.id] || 0;
  if (st < min) return `<span class="out-pill">Out of stock</span>`;
  if (inCart > 0) {
    return `<div class="stepper">
      <button type="button" data-dec="${esc(p.id)}" aria-label="Decrease quantity of ${esc(p.name || "item")}">−</button>
      <span>${inCart}</span>
      <button type="button" data-inc="${esc(p.id)}" aria-label="Increase quantity of ${esc(p.name || "item")}">+</button>
    </div>`;
  }
  return `<button type="button" class="add-btn" data-add="${esc(p.id)}">+ Add to cart</button>`;
}

onSnapshot(
  collection(db, "products"),
  s => {
    products = s.docs.map(d => ({ id: d.id, ...d.data() }));
    pruneCart();
    draw();
    drawCart();
    if (previewId) renderPreview(previewId);
  },
  err => {
    console.error("Failed to load products:", err);
    $("grid").innerHTML = '<div class="empty-state"><p class="err">Could not load items. Please check the Firebase config and rules.</p></div>';
  }
);

function draw() {
  const qRaw = $("q").value;
  const q = qRaw.trim().toLowerCase();
  $("qClear").classList.toggle("hide", !qRaw.length);

  const anyDeals = products.some(p => tiersOf(p).length > 0);
  $("dealsWrap").classList.toggle("hide", !anyDeals);
  if (!anyDeals && dealsOnly) { dealsOnly = false; $("dealsOnly").checked = false; }

  const counts = { All: products.length };
  for (const p of products) {
    if (p.category) counts[p.category] = (counts[p.category] || 0) + 1;
  }
  const cs = ["All", ...Object.keys(counts).filter(k => k !== "All")];
  if (!cs.includes(cat)) cat = "All";

  $("cats").innerHTML = cs.length > 1
    ? cs.map(c => `<button type="button" data-cat="${esc(c)}" class="${c === cat ? "on" : ""}">${esc(c)} (${counts[c]})</button>`).join("")
    : "";

  let filtered = products.filter(p => {
    const matchText = !q ||
      String(p.name || "").toLowerCase().includes(q) ||
      String(p.category || "").toLowerCase().includes(q);
    const matchCat = cat === "All" || p.category === cat;
    const matchStock = !inStockOnly || stockOf(p) >= minOf(p);
    const matchDeal = !dealsOnly || tiersOf(p).length > 0;
    return matchText && matchCat && matchStock && matchDeal;
  });

  if (sortBy === "price-asc") filtered = [...filtered].sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0));
  else if (sortBy === "price-desc") filtered = [...filtered].sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0));
  else if (sortBy === "name-asc") filtered = [...filtered].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));

  $("resCnt").textContent = products.length
    ? `Showing ${filtered.length} of ${products.length} items`
    : "";

  if (!filtered.length) {
    const hasFilters = q || cat !== "All" || inStockOnly || dealsOnly;
    $("grid").innerHTML = `<div class="empty-state">
      <b>${hasFilters ? "No matching items found" : "No items available yet"}</b>
      <p>${hasFilters ? "Try a different search, category, or reset your filters." : "Please check back soon!"}</p>
      ${hasFilters ? `<button type="button" class="pri" data-reset-filters>Reset filters</button>` : ""}
    </div>`;
    return;
  }

  $("grid").innerHTML = filtered.map((p, idx) => {
    const min = minOf(p);
    const st = stockOf(p);
    const inCart = cart[p.id] || 0;
    const base = Number(p.price) || 0;
    const eff = unitPrice(p, inCart);
    const tiers = tiersOf(p);
    const badge = st < min
      ? `<span class="sbadge out">Out of stock</span>`
      : st <= 5
        ? `<span class="sbadge low">Only ${st} left!</span>`
        : "";
    const dealBadge = tiers.length && st >= min
      ? `<span class="sbadge deal">Bulk %</span>`
      : "";
    const media = isSafeUrl(p.image)
      ? `<img src="${esc(p.image)}" alt="${esc(p.name || "Item")}" loading="lazy" onerror="this.classList.add('hide');this.nextElementSibling.classList.remove('hide')">${placeholderHtml(p).replace('class="no-img', 'class="no-img hide')}`
      : placeholderHtml(p);

    const delay = Math.min(idx * 24, 240);
    return `<div class="card" style="animation-delay:${delay}ms">
      <div class="img-box" data-preview="${esc(p.id)}" role="button" tabindex="0" aria-label="View details for ${esc(p.name || "item")}">
        ${media}
        ${badge}
        ${dealBadge}
      </div>
      <h3 data-preview="${esc(p.id)}">${esc(p.name || "Unnamed item")}</h3>
      <p class="price">₹${money(eff)}${eff < base ? ` <s>₹${money(base)}</s>` : ""}${p.unit ? ` <small>/ ${esc(p.unit)}</small>` : ""}</p>
      ${bulkHtml(p, inCart)}
      ${inCart > 0 ? nextHintBtn(p, inCart) : ""}
      ${min > 1 ? `<span class="min-lbl">Min order: ${min}</span>` : ""}
      <div class="card-act">${actionHtml(p)}</div>
    </div>`;
  }).join("");
}

function drawCart() {
  const L = lines();
  const cnt = L.reduce((a, l) => a + l.qty, 0);
  const tot = L.reduce((a, l) => a + l.qty * unitPrice(l.p, l.qty), 0);
  const saved = totalSavings(L);

  const badge = $("cnt");
  badge.textContent = cnt;
  if (cnt !== lastCnt && cnt > 0) {
    badge.classList.remove("pop");
    void badge.offsetWidth;
    badge.classList.add("pop");
  }
  lastCnt = cnt;

  $("clearCart").classList.toggle("hide", !L.length);
  $("lines").innerHTML = L.map(l => {
    const base = Number(l.p.price) || 0;
    const eff = unitPrice(l.p, l.qty);
    const isBulk = eff < base;
    return `<div class="line">
      <div class="line-info">
        <b>${esc(l.p.name || "Item")}</b>
        <small>₹${money(eff)}${isBulk ? ` <s>₹${money(base)}</s><span class="bulk-tag">bulk rate</span>` : ""}${l.p.unit ? " / " + esc(l.p.unit) : ""}</small>
        <span class="line-sub">₹${money(eff * l.qty)}</span>
        ${nextHintBtn(l.p, l.qty)}
      </div>
      <div class="line-ctrl">
        <button type="button" data-dec="${esc(l.p.id)}" aria-label="Decrease quantity">−</button>
        <span>${l.qty}</span>
        <button type="button" data-inc="${esc(l.p.id)}" aria-label="Increase quantity">+</button>
      </div>
    </div>`;
  }).join("") || '<p class="mut" style="text-align:center;padding:24px 0">Your cart is empty.<br>Tap + Add to cart on any item!</p>';

  $("cartSave").textContent = saved > 0 ? `🎉 You save ₹${money(saved)} with bulk rates!` : "";
  $("cartSave").classList.toggle("hide", saved <= 0);
  $("tot").textContent = money(tot);
  $("cbCnt").textContent = `${cnt} ${cnt === 1 ? "item" : "items"} in cart`;
  $("cbTot").textContent = money(tot);
  $("cbSave").textContent = saved > 0 ? `Save ₹${money(saved)}` : "";
  $("cbSave").classList.toggle("hide", saved <= 0);
  $("cartBar").classList.toggle("hide", !L.length);
}

function setQty(id, n, notify = false) {
  const p = products.find(x => x.id === id);
  if (!p) return;
  const min = minOf(p);
  const st = stockOf(p);
  const cur = cart[id] || 0;
  const prevBulk = activeTier(p, cur);
  let next = Math.max(0, Math.floor(Number(n) || 0));
  if (next > 0 && next < min) next = next > cur ? min : 0;
  const hitMax = next > st;
  next = Math.min(next, st);
  if (next < min) next = 0;

  if (next) cart[id] = next;
  else delete cart[id];

  save();
  drawCart();
  draw();
  if (previewId === id) renderPreview(id);

  if (notify) {
    const newBulk = activeTier(p, next);
    if (newBulk && (!prevBulk || newBulk.min > prevBulk.min)) {
      toast(`🎉 Bulk rate unlocked: ₹${money(newBulk.price)} each!`);
    } else if (hitMax && next === st) {
      toast(`Max stock available: ${st}`);
    } else if (next > cur) {
      toast(`Added ${p.name || "item"} (${next})`);
    } else if (next === 0 && cur > 0) {
      toast(`Removed ${p.name || "item"}`);
    }
  }
}

function openCart() {
  $("cartOverlay").classList.remove("hide");
  $("cart").classList.remove("hide");
}
function closeCart() {
  $("cartOverlay").classList.add("hide");
  $("cart").classList.add("hide");
}

function renderPreview(id) {
  const p = products.find(x => x.id === id);
  if (!p) { closePreview(); return; }
  previewId = id;
  const min = minOf(p);
  const st = stockOf(p);
  const inCart = cart[p.id] || 0;
  const base = Number(p.price) || 0;
  const eff = unitPrice(p, inCart);
  const media = isSafeUrl(p.image)
    ? `<img src="${esc(p.image)}" alt="${esc(p.name || "Item")}" onerror="this.classList.add('hide');this.nextElementSibling.classList.remove('hide')">${placeholderHtml(p).replace('class="no-img', 'class="no-img hide')}`
    : placeholderHtml(p);

  $("pvMedia").innerHTML = media;
  $("pvCat").textContent = p.category || "";
  $("pvCat").classList.toggle("hide", !p.category);
  $("pvName").textContent = p.name || "Unnamed item";
  $("pvPrice").innerHTML = `₹${money(eff)}${eff < base ? ` <s>₹${money(base)}</s>` : ""}${p.unit ? ` <small>/ ${esc(p.unit)}</small>` : ""}`;
  $("pvBulks").innerHTML = bulkHtml(p, inCart) + (inCart > 0 ? nextHintBtn(p, inCart) : "");
  const metaParts = [
    st < min ? "Out of stock" : st <= 5 ? `Only ${st} left in stock` : "In stock",
    min > 1 ? `Minimum order: ${min}` : ""
  ].filter(Boolean);
  $("pvMeta").textContent = metaParts.join(" · ");
  $("pvAct").innerHTML = actionHtml(p);
  $("previewModal").classList.remove("hide");
}
function closePreview() {
  previewId = null;
  $("previewModal").classList.add("hide");
}

document.addEventListener("click", e => {
  if (e.target.closest("[data-reset-filters]")) {
    $("q").value = "";
    cat = "All";
    inStockOnly = false;
    $("inStockOnly").checked = false;
    dealsOnly = false;
    $("dealsOnly").checked = false;
    sortBy = "default";
    $("sort").value = "default";
    draw();
    return;
  }

  const jumpBtn = e.target.closest("[data-set-qty]");
  if (jumpBtn) {
    setQty(jumpBtn.dataset.setQty, Number(jumpBtn.dataset.qty), true);
    return;
  }

  const pvEl = e.target.closest("[data-preview]");
  if (pvEl) {
    renderPreview(pvEl.dataset.preview);
    return;
  }

  const btn = e.target.closest("[data-cat],[data-add],[data-inc],[data-dec]");
  if (btn) {
    const d = btn.dataset;
    if (d.cat !== undefined) {
      cat = d.cat;
      draw();
    } else if (d.add !== undefined) {
      setQty(d.add, (cart[d.add] || 0) + 1, true);
    } else if (d.inc !== undefined) {
      setQty(d.inc, (cart[d.inc] || 0) + 1, true);
    } else if (d.dec !== undefined) {
      setQty(d.dec, (cart[d.dec] || 0) - 1, true);
    }
    return;
  }

  const mn = $("menu");
  if (!mn.classList.contains("hide") && !e.target.closest("#menu") && !e.target.closest("#menuBtn")) {
    mn.classList.add("hide");
    $("menuBtn").setAttribute("aria-expanded", "false");
  }
});

["previewModal", "modal", "okModal"].forEach(mid => {
  $(mid).addEventListener("click", e => {
    if (e.target.id === mid) {
      if (mid === "previewModal") closePreview();
      else $(mid).classList.add("hide");
    }
  });
});

document.addEventListener("keydown", e => {
  if (e.key === "Enter" || e.key === " ") {
    const pv = e.target.closest?.("[data-preview]");
    if (pv) { e.preventDefault(); renderPreview(pv.dataset.preview); return; }
  }
  if (e.key !== "Escape") return;
  closePreview();
  $("modal").classList.add("hide");
  $("okModal").classList.add("hide");
  closeCart();
  $("menu").classList.add("hide");
  $("menuBtn").setAttribute("aria-expanded", "false");
});

$("q").oninput = draw;
$("qClear").onclick = () => { $("q").value = ""; draw(); $("q").focus(); };
$("sort").onchange = () => { sortBy = $("sort").value; draw(); };
$("inStockOnly").onchange = () => { inStockOnly = $("inStockOnly").checked; draw(); };
$("dealsOnly").onchange = () => { dealsOnly = $("dealsOnly").checked; draw(); };

$("cartBtn").onclick = openCart;
$("cbBtn").onclick = openCart;
$("close").onclick = closeCart;
$("cartOverlay").onclick = closeCart;
$("clearCart").onclick = () => {
  if (!Object.keys(cart).length) return;
  if (!confirm("Clear all items from your cart?")) return;
  cart = {};
  save();
  draw();
  drawCart();
  toast("Cart cleared");
};

$("checkout").onclick = () => {
  const L = lines();
  if (!L.length) {
    $("cerr").textContent = "Your cart is empty. Please add an item first.";
    return;
  }
  const cnt = L.reduce((a, l) => a + l.qty, 0);
  const tot = L.reduce((a, l) => a + l.qty * unitPrice(l.p, l.qty), 0);
  const saved = totalSavings(L);
  $("orderSum").textContent = `Order summary: ${cnt} ${cnt === 1 ? "item" : "items"} · Total ₹${money(tot)}${saved > 0 ? ` (Saved ₹${money(saved)}!)` : ""}`;
  $("cerr").textContent = "";
  $("err").textContent = "";
  $("modal").classList.remove("hide");
};
$("cancel").onclick = () => $("modal").classList.add("hide");
$("pvClose").onclick = closePreview;
$("okClose").onclick = () => $("okModal").classList.add("hide");

$("f").onsubmit = async e => {
  e.preventDefault();
  if (submitting) return;
  const name = $("name").value.trim();
  const phone = $("phone").value.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
  const note = $("note").value.trim();
  if (name.length < 2 || name.length > 60) {
    $("err").textContent = "Enter your full name (2 to 60 characters).";
    return;
  }
  if (!/^[6-9]\d{9}$/.test(phone)) {
    $("err").textContent = "Enter a valid 10-digit Indian mobile number.";
    return;
  }
  const L = lines();
  const items = L.map(l => ({
    id: l.p.id,
    name: String(l.p.name || "Item"),
    price: unitPrice(l.p, l.qty),
    unit: String(l.p.unit || ""),
    qty: l.qty
  }));
  if (!items.length) {
    $("err").textContent = "Your cart is empty or items are out of stock.";
    return;
  }
  const saved = totalSavings(L);
  const total = Math.round(items.reduce((a, i) => a + i.price * i.qty, 0) * 100) / 100;
  const wa = waNum();
  if (!wa) {
    $("err").textContent = "Shop WhatsApp number is not configured.";
    return;
  }

  submitting = true;
  const confirmBtn = $("confirmBtn");
  const prevLabel = confirmBtn.textContent;
  confirmBtn.disabled = true;
  confirmBtn.textContent = "Placing order...";
  $("err").textContent = "";

  try {
    // Keep exact Firestore keys required by firestore.rules; optional note & savings breakdown go in WhatsApp text.
    const b = writeBatch(db);
    b.set(doc(collection(db, "orders")), {
      name,
      phone,
      items,
      total,
      createdAt: serverTimestamp()
    });
    items.forEach(i => b.update(doc(db, "products", i.id), { stock: increment(-i.qty) }));
    await b.commit();

    const itemLines = L.map(l => {
      const base = Number(l.p.price) || 0;
      const eff = unitPrice(l.p, l.qty);
      const tag = eff < base ? ` (bulk rate, was ₹${money(base)})` : "";
      return `${l.p.name || "Item"}${l.p.unit ? " (" + l.p.unit + ")" : ""} x ${l.qty} = ₹${money(eff * l.qty)}${tag}`;
    }).join("\n");
    const noteLine = note ? `\nNote: ${note}` : "";
    const saveLine = saved > 0 ? `\nBulk savings: ₹${money(saved)}` : "";
    const msg = `New order\nName: ${name}\nMobile: +91${phone}${noteLine}\n\n${itemLines}\n${saveLine}\nTotal: ₹${money(total)}`;
    const waHref = `https://wa.me/${wa}?text=${encodeURIComponent(msg)}`;

    cart = {};
    save();
    draw();
    drawCart();
    $("f").reset();
    $("modal").classList.add("hide");
    closeCart();

    $("okSum").textContent = `${itemLines}${noteLine ? "\n" + noteLine.trim() : ""}${saveLine ? "\n" + saveLine.trim() : ""}\n\nTotal: ₹${money(total)}`;
    $("waLink").href = waHref;
    $("okModal").classList.remove("hide");
  } catch (x) {
    console.error("Order failed:", x);
    $("err").textContent = `Could not place order (${x.code || "error"}). Stock may have changed, please check your cart and retry.`;
  } finally {
    submitting = false;
    confirmBtn.disabled = false;
    confirmBtn.textContent = prevLabel;
  }
};

// Header dropdown menu
const mn = $("menu");
const placeMenu = () => {
  const bottom = $("hdr").getBoundingClientRect().bottom;
  mn.style.top = `${Math.max(0, Math.round(bottom) + 6)}px`;
  document.documentElement.style.scrollPaddingTop = `${Math.round(bottom) + 14}px`;
};
$("menuBtn").onclick = () => {
  placeMenu();
  mn.classList.toggle("hide");
  $("menuBtn").setAttribute("aria-expanded", String(!mn.classList.contains("hide")));
};
addEventListener("resize", () => {
  if (!mn.classList.contains("hide")) placeMenu();
}, { passive: true });
mn.onclick = e => {
  const a = e.target.closest("a");
  if (!a) return;
  mn.classList.add("hide");
  $("menuBtn").setAttribute("aria-expanded", "false");
  if (a.dataset.go === "home") {
    e.preventDefault();
    cat = "All";
    draw();
    scrollTo({ top: 0, behavior: "smooth" });
  }
};

// Shop info & WhatsApp buttons
const waBase = waNum();
const formatAddr = addr => esc(addr).replace(/(Kolkata-\d+)$/i, '<span class="nowrap">$1</span>');
$("aboutTxt").textContent = SHOP.about || "Ray Brother's is your neighbourhood general store for daily needs and packing items.";
$("contactTxt").innerHTML = [
  SHOP.phone && `Phone: <a href="tel:${esc(SHOP.phone)}">${esc(SHOP.phone)}</a>`,
  waBase && `WhatsApp: <a href="https://wa.me/${esc(waBase)}" target="_blank" rel="noopener noreferrer">Chat with us</a>`,
  SHOP.email && `Email: <a href="mailto:${esc(SHOP.email)}">${esc(SHOP.email)}</a>`,
  SHOP.address && `Address: ${formatAddr(SHOP.address)}`
].filter(Boolean).join("<br>");
$("since").textContent = "Since " + (SHOP.since || "1940");
$("tag").textContent = SHOP.tagline || "Trust in every pack";

if (waBase) {
  const helloUrl = `https://wa.me/${waBase}?text=${encodeURIComponent(`Hello ${SHOP.name || "Shop"}, I would like to enquire about an item.`)}`;
  $("waFloat").href = helloUrl;
  $("waFloat").classList.remove("hide");
  $("ctaWa").href = helloUrl;
} else {
  $("ctaWa").classList.add("hide");
}

$("shareBtn").onclick = async () => {
  const shareData = {
    title: SHOP.name || "Ray Brother's",
    text: SHOP.about || "Browse items with bulk discounts and order easily on WhatsApp!",
    url: location.href.split("#")[0]
  };
  try {
    if (navigator.share) {
      await navigator.share(shareData);
      return;
    }
  } catch (err) {
    if (err?.name === "AbortError") return;
  }
  try {
    await navigator.clipboard.writeText(shareData.url);
    toast("Shop link copied!");
  } catch {
    toast("Copy the link from your browser bar to share.");
  }
};

// Banners slideshow
let slides = [], si = 0, timer, bPaused = false;
const restartProg = () => {
  const bar = $("bProg");
  bar.classList.remove("go");
  if (slides.length > 1 && !bPaused) {
    void bar.offsetWidth;
    bar.classList.add("go");
  }
};
const run = () => {
  clearInterval(timer);
  restartProg();
  if (slides.length > 1 && !bPaused) {
    timer = setInterval(() => go(si + 1), 4500);
  }
};
onSnapshot(
  collection(db, "banners"),
  s => {
    slides = s.docs
      .map(d => d.data())
      .filter(b => b.active && isSafeUrl(b.image))
      .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
    build();
  },
  err => console.error("Failed to load banners:", err)
);
function build() {
  const sl = $("slider");
  clearInterval(timer);
  if (!slides.length) { sl.classList.add("hide"); return; }
  sl.classList.remove("hide");
  const multi = slides.length > 1;
  $("bPrev").classList.toggle("hide", !multi);
  $("bNext").classList.toggle("hide", !multi);
  $("track").innerHTML = slides.map(b => {
    const content = `<img src="${esc(b.image)}" alt="${esc(b.title || "Banner")}" draggable="false">${b.title ? `<span class="cap">${esc(b.title)}</span>` : ""}`;
    return isSafeUrl(b.link, true)
      ? `<a class="slide" href="${esc(b.link)}">${content}</a>`
      : `<div class="slide">${content}</div>`;
  }).join("");
  $("dots").innerHTML = multi
    ? slides.map((_, i) => `<button type="button" data-s="${i}" aria-label="Banner ${i + 1}"></button>`).join("")
    : "";
  go(0);
  run();
}
function go(i) {
  si = (i + slides.length) % slides.length;
  $("track").style.transform = `translate3d(-${si * 100}%, 0, 0)`;
  [...$("dots").children].forEach((d, k) => d.classList.toggle("on", k === si));
  restartProg();
}
$("dots").onclick = e => {
  const i = e.target.dataset.s;
  if (i !== undefined) { go(+i); run(); }
};
$("bPrev").onclick = () => { go(si - 1); run(); };
$("bNext").onclick = () => { go(si + 1); run(); };
$("slider").addEventListener("mouseenter", () => { bPaused = true; clearInterval(timer); $("bProg").classList.remove("go"); });
$("slider").addEventListener("mouseleave", () => { bPaused = false; run(); });
let x0 = null;
$("slider").addEventListener("touchstart", e => { x0 = e.touches[0].clientX; bPaused = true; clearInterval(timer); }, { passive: true });
$("slider").addEventListener("touchend", e => {
  bPaused = false;
  if (x0 !== null && slides.length > 1) {
    const dx = e.changedTouches[0].clientX - x0;
    if (Math.abs(dx) > 40) go(si + (dx < 0 ? 1 : -1));
  }
  x0 = null;
  run();
});

// Team slideshow
let mem = [], mi = 0, mt, mPaused = false;
const mrun = () => {
  clearInterval(mt);
  if (mem.length > 1 && !mPaused) mt = setInterval(() => mgo(mi + 1), 4500);
};
onSnapshot(
  collection(db, "team"),
  s => {
    mem = s.docs
      .map(d => d.data())
      .filter(m => m.active && m.name)
      .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
    mbuild();
  },
  err => console.error("Failed to load team:", err)
);
function mbuild() {
  const t = $("team");
  clearInterval(mt);
  if (!mem.length) { t.classList.add("hide"); return; }
  t.classList.remove("hide");
  const multi = mem.length > 1;
  $("tPrev").classList.toggle("hide", !multi);
  $("tNext").classList.toggle("hide", !multi);
  $("ttrack").innerHTML = mem.map(m => {
    const ini = esc(String(m.name)[0].toUpperCase());
    const avatar = isSafeUrl(m.photo)
      ? `<img class="avatar" src="${esc(m.photo)}" alt="${esc(m.name)}" loading="lazy" onerror="this.classList.add('hide');this.nextElementSibling.classList.remove('hide')"><div class="avatar ini hide">${ini}</div>`
      : `<div class="avatar ini">${ini}</div>`;
    return `<div class="tslide">${avatar}<h4>${esc(m.name)}</h4><b>${esc(m.role || "")}</b><p>${esc(m.about || "")}</p></div>`;
  }).join("");
  $("tdots").innerHTML = multi
    ? mem.map((_, i) => `<button type="button" data-m="${i}" aria-label="Member ${i + 1}"></button>`).join("")
    : "";
  mgo(0);
  mrun();
}
function mgo(i) {
  mi = (i + mem.length) % mem.length;
  $("ttrack").style.transform = `translate3d(-${mi * 100}%, 0, 0)`;
  [...$("tdots").children].forEach((d, k) => d.classList.toggle("on", k === mi));
}
$("tdots").onclick = e => {
  const i = e.target.dataset.m;
  if (i !== undefined) { mgo(+i); mrun(); }
};
$("tPrev").onclick = () => { mgo(mi - 1); mrun(); };
$("tNext").onclick = () => { mgo(mi + 1); mrun(); };
const ts = document.querySelector(".tslider");
ts.addEventListener("mouseenter", () => { mPaused = true; clearInterval(mt); });
ts.addEventListener("mouseleave", () => { mPaused = false; mrun(); });
let tx = null;
ts.addEventListener("touchstart", e => { tx = e.touches[0].clientX; mPaused = true; clearInterval(mt); }, { passive: true });
ts.addEventListener("touchend", e => {
  mPaused = false;
  if (tx !== null && mem.length > 1) {
    const dx = e.changedTouches[0].clientX - tx;
    if (Math.abs(dx) > 40) mgo(mi + (dx < 0 ? 1 : -1));
  }
  tx = null;
  mrun();
});

// Smooth scroll reveal
const reveals = document.querySelectorAll(".reveal");
if ("IntersectionObserver" in window) {
  const io = new IntersectionObserver(entries => {
    entries.forEach(en => {
      if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
    });
  }, { threshold: 0.08 });
  reveals.forEach(el => io.observe(el));
} else {
  reveals.forEach(el => el.classList.add("in"));
}

// Footer & back-to-top
$("yr").textContent = new Date().getFullYear();
$("fname").textContent = $("fname2").textContent = SHOP.name || "Shop";
$("ftag").textContent = "Since " + (SHOP.since || "1940") + " · " + (SHOP.tagline || "Trust in every pack");
$("fcontact").innerHTML = [
  SHOP.address && `<span class="ic">📍</span><span>${formatAddr(SHOP.address)}</span>`,
  SHOP.phone && `<span class="ic">📞</span><a href="tel:${esc(SHOP.phone)}">${esc(SHOP.phone)}</a>`,
  SHOP.email && `<span class="ic">✉️</span><a href="mailto:${esc(SHOP.email)}">${esc(SHOP.email)}</a>`,
  waBase && `<span class="ic">💬</span><a href="https://wa.me/${esc(waBase)}" target="_blank" rel="noopener noreferrer">Chat on WhatsApp</a>`
].filter(Boolean).map(x => `<div class="crow">${x}</div>`).join("");
document.querySelector(".foot").onclick = e => {
  const a = e.target.closest("a");
  if (a && a.dataset.go === "home") {
    e.preventDefault();
    cat = "All";
    draw();
    scrollTo({ top: 0, behavior: "smooth" });
  }
};
addEventListener("scroll", () => $("up").classList.toggle("hide", scrollY < 300), { passive: true });
$("up").onclick = () => scrollTo({ top: 0, behavior: "smooth" });
