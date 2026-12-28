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
let products = [];
let cart = loadCart();
let submitting = false;

document.title = SHOP.name || "Shop";
$("shop").textContent = SHOP.name || "Shop";

const save = () => {
  try {
    localStorage.setItem("cart", JSON.stringify(cart));
  } catch {
    // Ignore storage quota/privacy mode failures
  }
};

const minOf = p => Math.max(1, Math.floor(Number(p.minQty) || 1));
const stockOf = p => Math.max(0, Math.floor(Number(p.stock) || 0));

// Bulk (slab) pricing: p.tiers = [{min, price}]; quantity >= min gets that price
const tiersOf = p => (Array.isArray(p.tiers) ? p.tiers : [])
  .map(t => ({ min: Math.floor(Number(t.min)), price: Number(t.price) }))
  .filter(t => t.min > 1 && t.price > 0)
  .sort((a, b) => a.min - b.min);
const unitPrice = (p, q) => {
  let pr = Number(p.price) || 0;
  for (const t of tiersOf(p)) if (q >= t.min) pr = t.price;
  return pr;
};
const bulkHtml = p => {
  const t = tiersOf(p);
  return t.length ? `<div class="bulks">${t.map(x => `<span class="dsc"><i class="bi">%</i><span>Buy ${x.min} or more at ₹${money(x.price)} each</span></span>`).join("")}</div>` : "";
};
const nextHint = (p, q) => {
  const t = tiersOf(p).find(x => x.min > q);
  return t ? `<br><small class="bulk">Add ${t.min - q} more for ₹${money(t.price)} each</small>` : "";
};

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

onSnapshot(
  collection(db, "products"),
  s => {
    products = s.docs.map(d => ({ id: d.id, ...d.data() }));
    pruneCart();
    draw();
    drawCart();
  },
  err => {
    console.error("Failed to load products:", err);
    $("grid").innerHTML = '<p class="err">Could not load items. Please check the Firebase config and rules.</p>';
  }
);

function draw() {
  const q = $("q").value.trim().toLowerCase();
  const cs = ["All", ...new Set(products.map(p => p.category).filter(Boolean))];
  if (!cs.includes(cat)) cat = "All";

  $("cats").innerHTML = cs.length > 1
    ? cs.map(c => `<button type="button" data-cat="${esc(c)}" class="${c === cat ? "on" : ""}">${esc(c)}</button>`).join("")
    : "";

  const filtered = products.filter(p =>
    String(p.name || "").toLowerCase().includes(q) &&
    (cat === "All" || p.category === cat)
  );

  $("grid").innerHTML = filtered.map(p => {
    const min = minOf(p);
    const st = stockOf(p);
    const inCart = cart[p.id] || 0;
    const imgHtml = isSafeUrl(p.image)
      ? `<img src="${esc(p.image)}" alt="${esc(p.name || "Item")}" loading="lazy" onerror="this.style.display='none'">`
      : "";
    return `<div class="card">
      ${imgHtml}
      <h3>${esc(p.name || "Unnamed item")}</h3>
      <p>₹${money(p.price)}${p.unit ? " / " + esc(p.unit) : ""}</p>
      ${bulkHtml(p)}
      ${min > 1 ? `<small class="mut">Minimum order: ${min}</small>` : ""}
      ${st >= min
        ? `<button type="button" data-add="${esc(p.id)}">${inCart ? `Add more (${inCart})` : "Add to cart"}</button>`
        : `<span class="err">Out of stock</span>`}
    </div>`;
  }).join("") || "<p>No items available yet.</p>";
}

function drawCart() {
  const L = lines();
  $("cnt").textContent = L.reduce((a, l) => a + l.qty, 0);
  $("lines").innerHTML = L.map(l => `
    <div class="line">
      <span>${esc(l.p.name || "Item")}<br>₹${money(unitPrice(l.p, l.qty))}${unitPrice(l.p, l.qty) < (Number(l.p.price) || 0) ? ` <s>₹${money(l.p.price)}</s> bulk rate` : ""}${l.p.unit ? " / " + esc(l.p.unit) : ""}${nextHint(l.p, l.qty)}</span>
      <span>
        <button type="button" data-dec="${esc(l.p.id)}" aria-label="Decrease quantity">−</button>
        ${l.qty}
        <button type="button" data-inc="${esc(l.p.id)}" aria-label="Increase quantity">+</button>
      </span>
    </div>
  `).join("") || "<p>Your cart is empty.</p>";
  $("tot").textContent = money(L.reduce((a, l) => a + l.qty * unitPrice(l.p, l.qty), 0));
}

function setQty(id, n) {
  const p = products.find(x => x.id === id);
  if (!p) return;
  const min = minOf(p);
  const st = stockOf(p);
  const cur = cart[id] || 0;
  let next = Math.max(0, Math.floor(Number(n) || 0));
  if (next > 0 && next < min) next = next > cur ? min : 0;
  next = Math.min(next, st);
  if (next < min) next = 0;
  if (next) cart[id] = next;
  else delete cart[id];
  save();
  drawCart();
}

document.addEventListener("click", e => {
  const btn = e.target.closest("[data-cat],[data-add],[data-inc],[data-dec]");
  if (btn) {
    const d = btn.dataset;
    if (d.cat !== undefined) {
      cat = d.cat;
      draw();
    } else if (d.add !== undefined) {
      const id = d.add;
      setQty(id, (cart[id] || 0) + 1);
      const count = cart[id] || 0;
      if (count) {
        btn.classList.add("added");
        btn.textContent = `Added (${count})`;
        clearTimeout(btn._t);
        btn._t = setTimeout(() => {
          btn.classList.remove("added");
          btn.textContent = `Add more (${cart[id] || 0})`;
        }, 900);
      }
    } else if (d.inc !== undefined) {
      setQty(d.inc, (cart[d.inc] || 0) + 1);
      draw();
    } else if (d.dec !== undefined) {
      setQty(d.dec, (cart[d.dec] || 0) - 1);
      draw();
    }
    return;
  }

  // Close dropdown menu when clicking outside
  const mn = $("menu");
  if (!mn.classList.contains("hide") && !e.target.closest("#menu") && !e.target.closest("#menuBtn")) {
    mn.classList.add("hide");
    $("menuBtn").setAttribute("aria-expanded", "false");
  }
});

document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  $("modal").classList.add("hide");
  $("okModal").classList.add("hide");
  $("cart").classList.add("hide");
  $("menu").classList.add("hide");
  $("menuBtn").setAttribute("aria-expanded", "false");
});

$("q").oninput = draw;
$("cartBtn").onclick = () => $("cart").classList.remove("hide");
$("close").onclick = () => $("cart").classList.add("hide");
$("checkout").onclick = () => {
  if (!lines().length) {
    $("cerr").textContent = "Your cart is empty. Please add an item first.";
    return;
  }
  $("cerr").textContent = "";
  $("err").textContent = "";
  $("modal").classList.remove("hide");
};
$("cancel").onclick = () => $("modal").classList.add("hide");
$("okClose").onclick = () => $("okModal").classList.add("hide");

$("f").onsubmit = async e => {
  e.preventDefault();
  if (submitting) return;
  const name = $("name").value.trim();
  const phone = $("phone").value.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
  if (name.length < 2 || name.length > 60) {
    $("err").textContent = "Enter your full name (2 to 60 characters).";
    return;
  }
  if (!/^[6-9]\d{9}$/.test(phone)) {
    $("err").textContent = "Enter a valid 10-digit Indian mobile number.";
    return;
  }
  const items = lines().map(l => ({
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

    const itemLines = items
      .map(i => `${i.name}${i.unit ? " (" + i.unit + ")" : ""} x ${i.qty} = ₹${money(i.price * i.qty)}`)
      .join("\n");
    const msg = `New order\nName: ${name}\nMobile: +91${phone}\n\n${itemLines}\n\nTotal: ₹${money(total)}`;
    const waHref = `https://wa.me/${wa}?text=${encodeURIComponent(msg)}`;

    cart = {};
    save();
    draw();
    drawCart();
    $("f").reset();
    $("modal").classList.add("hide");
    $("cart").classList.add("hide");

    $("okSum").textContent = `${itemLines}\n\nTotal: ₹${money(total)}`;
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

// Header dropdown menu (positioned dynamically below header so wrapping never misaligns it)
const mn = $("menu");
const placeMenu = () => {
  const bottom = $("hdr").getBoundingClientRect().bottom;
  mn.style.top = `${Math.max(0, Math.round(bottom) + 6)}px`;
  document.documentElement.style.scrollPaddingTop = `${Math.round(bottom) + 12}px`;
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

const waBase = waNum();
$("aboutTxt").textContent = SHOP.about || "Ray Brother's is your neighbourhood general store for daily needs and packing items.";
$("contactTxt").innerHTML = [
  SHOP.phone && `Phone: <a href="tel:${esc(SHOP.phone)}">${esc(SHOP.phone)}</a>`,
  waBase && `WhatsApp: <a href="https://wa.me/${esc(waBase)}">Chat with us</a>`,
  SHOP.email && `Email: <a href="mailto:${esc(SHOP.email)}">${esc(SHOP.email)}</a>`,
  SHOP.address && `Address: ${esc(SHOP.address)}`
].filter(Boolean).join("<br>");
$("since").textContent = "Since " + (SHOP.since || "1940");
$("tag").textContent = SHOP.tagline || "Trust in every pack";

// Banners slideshow
let slides = [], si = 0, timer;
const run = () => {
  clearInterval(timer);
  if (slides.length > 1) timer = setInterval(() => go(si + 1), 4000);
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
  $("track").innerHTML = slides.map(b => {
    const content = `<img src="${esc(b.image)}" alt="${esc(b.title || "Banner")}" draggable="false" loading="lazy">${b.title ? `<span class="cap">${esc(b.title)}</span>` : ""}`;
    return isSafeUrl(b.link, true)
      ? `<a class="slide" href="${esc(b.link)}">${content}</a>`
      : `<div class="slide">${content}</div>`;
  }).join("");
  $("dots").innerHTML = slides.length > 1
    ? slides.map((_, i) => `<button type="button" data-s="${i}" aria-label="Banner ${i + 1}"></button>`).join("")
    : "";
  go(0);
  run();
}
function go(i) {
  si = (i + slides.length) % slides.length;
  $("track").style.transform = `translateX(-${si * 100}%)`;
  [...$("dots").children].forEach((d, k) => d.classList.toggle("on", k === si));
}
$("dots").onclick = e => {
  const i = e.target.dataset.s;
  if (i !== undefined) { go(+i); run(); }
};
let x0 = null;
$("slider").addEventListener("touchstart", e => { x0 = e.touches[0].clientX; }, { passive: true });
$("slider").addEventListener("touchend", e => {
  if (x0 === null || slides.length < 2) return;
  const dx = e.changedTouches[0].clientX - x0;
  if (Math.abs(dx) > 40) { go(si + (dx < 0 ? 1 : -1)); run(); }
  x0 = null;
});

// Team slideshow
let mem = [], mi = 0, mt;
const mrun = () => {
  clearInterval(mt);
  if (mem.length > 1) mt = setInterval(() => mgo(mi + 1), 4500);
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
  $("ttrack").innerHTML = mem.map(m => {
    const ini = esc(String(m.name)[0].toUpperCase());
    const avatar = isSafeUrl(m.photo)
      ? `<img class="avatar" src="${esc(m.photo)}" alt="${esc(m.name)}" loading="lazy" onerror="this.classList.add('hide');this.nextElementSibling.classList.remove('hide')"><div class="avatar ini hide">${ini}</div>`
      : `<div class="avatar ini">${ini}</div>`;
    return `<div class="tslide">${avatar}<h4>${esc(m.name)}</h4><b>${esc(m.role || "")}</b><p>${esc(m.about || "")}</p></div>`;
  }).join("");
  $("tdots").innerHTML = mem.length > 1
    ? mem.map((_, i) => `<button type="button" data-m="${i}" aria-label="Member ${i + 1}"></button>`).join("")
    : "";
  mgo(0);
  mrun();
}
function mgo(i) {
  mi = (i + mem.length) % mem.length;
  $("ttrack").style.transform = `translateX(-${mi * 100}%)`;
  [...$("tdots").children].forEach((d, k) => d.classList.toggle("on", k === mi));
}
$("tdots").onclick = e => {
  const i = e.target.dataset.m;
  if (i !== undefined) { mgo(+i); mrun(); }
};
let tx = null;
const ts = document.querySelector(".tslider");
ts.addEventListener("touchstart", e => { tx = e.touches[0].clientX; }, { passive: true });
ts.addEventListener("touchend", e => {
  if (tx === null || mem.length < 2) return;
  const dx = e.changedTouches[0].clientX - tx;
  if (Math.abs(dx) > 40) { mgo(mi + (dx < 0 ? 1 : -1)); mrun(); }
  tx = null;
});

// Footer & back-to-top
$("yr").textContent = new Date().getFullYear();
$("fname").textContent = $("fname2").textContent = SHOP.name || "Shop";
$("ftag").textContent = "Since " + (SHOP.since || "1940") + " · " + (SHOP.tagline || "Trust in every pack");
$("fcontact").innerHTML = [
  SHOP.address && `<span class="ic">📍</span><span>${esc(SHOP.address)}</span>`,
  SHOP.phone && `<span class="ic">📞</span><a href="tel:${esc(SHOP.phone)}">${esc(SHOP.phone)}</a>`,
  SHOP.email && `<span class="ic">✉️</span><a href="mailto:${esc(SHOP.email)}">${esc(SHOP.email)}</a>`,
  waBase && `<span class="ic">💬</span><a href="https://wa.me/${esc(waBase)}">Chat on WhatsApp</a>`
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
