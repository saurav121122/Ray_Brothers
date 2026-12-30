import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  collection,
  onSnapshot,
  doc,
  addDoc,
  updateDoc,
  deleteDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));
const money = n => {
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
};
const isSafeUrl = (u, allowHash = false) => {
  const s = String(u || "").trim();
  if (!s) return false;
  if (s.startsWith("#")) return allowHash;
  if (/^https?:\/\//i.test(s) || s.startsWith("/")) return true;
  return !/^[a-z][a-z0-9+.-]*:/i.test(s);
};
const showErr = msg => { $("aerr").textContent = msg || ""; };
const flashBtn = (btn, text = "Saved") => {
  clearTimeout(btn._t);
  btn.textContent = text;
  btn._t = setTimeout(() => { btn.textContent = "Save"; }, 1200);
};
let unsub = [];
let allOrders = [];
let allProducts = [];
let showAllOrders = false;
$("login").onsubmit = async e => {
  e.preventDefault();
  const em = $("em").value.trim();
  const pw = $("pw").value;
  const btn = $("loginBtn");
  btn.disabled = true;
  $("lerr").textContent = "";
  try {
    await signInWithEmailAndPassword(auth, em, pw);
    $("login").reset();
  } catch (x) {
    const M = {
      "auth/invalid-credential": "Wrong email or password, or this admin user was not created in Firebase.",
      "auth/wrong-password": "Wrong password.",
      "auth/user-not-found": "No such user in Firebase Authentication.",
      "auth/operation-not-allowed": "Email/Password sign-in is not enabled in Firebase.",
      "auth/configuration-not-found": "Email/Password sign-in is not enabled in Firebase.",
      "auth/unauthorized-domain": "This website domain is not added in Firebase Authentication > Settings > Authorized domains.",
      "auth/invalid-api-key": "Firebase config in firebase-config.js is wrong (apiKey).",
      "auth/api-key-not-valid.-please-pass-a-valid-api-key.": "Firebase config in firebase-config.js is wrong (apiKey).",
      "auth/network-request-failed": "Network problem. Check your internet.",
      "auth/too-many-requests": "Too many attempts. Wait a few minutes and retry."
    };
    $("lerr").textContent = (M[x.code] || "Login failed.") + " (" + (x.code || "unknown") + ")";
  } finally {
    btn.disabled = false;
  }
};
$("out").onclick = () => signOut(auth);
function clearListeners() {
  unsub.forEach(f => f());
  unsub = [];
}
onAuthStateChanged(auth, u => {
  clearListeners();
  showErr("");
  if (!u) {
    $("login").classList.remove("hide");
    $("app").classList.add("hide");
    $("out").classList.add("hide");
    return;
  }
  // Verify admin access via Firestore rules (orders is admin-only read).
  let verified = false;
  const startOtherListeners = () => {
    unsub.push(onSnapshot(
      collection(db, "products"),
      s => {
        allProducts = s.docs.map(d => ({ id: d.id, ...d.data() }));
        products(allProducts);
      },
      err => showErr("Could not load items: " + (err.code || err.message))
    ));
    unsub.push(onSnapshot(
      collection(db, "banners"),
      s => {
        const list = s.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
        banners(list);
      },
      err => showErr("Could not load banners: " + (err.code || err.message))
    ));
    unsub.push(onSnapshot(
      collection(db, "team"),
      s => {
        const list = s.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0));
        team(list);
      },
      err => showErr("Could not load team members: " + (err.code || err.message))
    ));
  };
  unsub.push(onSnapshot(
    collection(db, "orders"),
    s => {
      if (!verified) {
        verified = true;
        $("lerr").textContent = "";
        $("login").classList.add("hide");
        $("app").classList.remove("hide");
        $("out").classList.remove("hide");
        startOtherListeners();
      }
      allOrders = s.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      renderOrders();
    },
    err => {
      console.error("Admin orders read failed:", err);
      if (err.code === "permission-denied") {
        $("lerr").textContent = "This account is not authorized as admin. Check firestore.rules matches your admin email.";
        signOut(auth);
      } else {
        $("lerr").textContent = "Could not load admin dashboard (" + (err.code || "error") + ").";
        $("login").classList.remove("hide");
        $("app").classList.add("hide");
        $("out").classList.add("hide");
      }
    }
  ));
});
const tab = n => {
  ["dash", "items", "bn", "tm"].forEach((id, k) => $(id).classList.toggle("hide", n !== k + 1));
  [1, 2, 3, 4].forEach(k => $("t" + k).classList.toggle("on", n === k));
  showErr("");
};
$("t1").onclick = () => tab(1);
$("t2").onclick = () => tab(2);
$("t3").onclick = () => tab(3);
$("t4").onclick = () => tab(4);
$("oall").onclick = () => {
  showAllOrders = !showAllOrders;
  renderOrders();
};
// Bulk rates: "10:95, 50:90" -> [{min:10, price:95}, {min:50, price:90}]. Returns null if the text is invalid.
const parseTiers = text => {
  const s = String(text || "").trim();
  if (!s) return [];
  const out = [];
  for (const part of s.split(",")) {
    const m = part.trim().match(/^(\d+)\s*:\s*(\d+(?:\.\d{1,2})?)$/);
    if (!m) return null;
    const min = Number(m[1]);
    const price = Math.round(Number(m[2]) * 100) / 100;
    if (min < 2 || price <= 0) return null;
    out.push({ min, price });
  }
  out.sort((a, b) => a.min - b.min);
  for (let i = 1; i < out.length; i++) {
    if (out[i].min === out[i - 1].min || out[i].price >= out[i - 1].price) return null;
  }
  return out;
};
const tiersText = p => (Array.isArray(p.tiers) ? p.tiers : [])
  .filter(t => t && Number.isFinite(Number(t.min)) && Number.isFinite(Number(t.price)))
  .map(t => `${t.min}:${t.price}`).join(", ");
// Products
function validateProduct(v) {
  if (!v.name) return "Item name is required.";
  if (!Number.isFinite(v.price) || v.price < 0) return "Price must be 0 or higher.";
  if (!Number.isInteger(v.stock) || v.stock < 0) return "Stock must be a whole number (0 or higher).";
  if (!Number.isInteger(v.minQty) || v.minQty < 1) return "Min order qty must be a whole number (1 or higher).";
  if (v.image && !isSafeUrl(v.image)) return "Image URL is invalid.";
  if (v.tiers === null) return "Bulk rates must look like 10:95, 50:90 (quantity:price, up to 2 decimals). Quantity must be 2 or more, and price must go down as quantity goes up.";
  if (v.tiers && v.tiers.some(t => t.price >= v.price)) return "Each bulk price must be lower than the normal price.";
  if (v.tiers && v.tiers.some(t => t.min <= v.minQty)) return "Each bulk quantity must be higher than Min order qty.";
  return "";
}
$("add").onsubmit = async e => {
  e.preventDefault();
  showErr("");
  const data = {
    name: $("n").value.trim(),
    price: Number($("p").value),
    stock: Number($("s").value),
    image: $("i").value.trim(),
    category: $("c").value.trim(),
    unit: $("u").value.trim(),
    minQty: Number($("m").value),
    tiers: parseTiers($("br").value)
  };
  const err = validateProduct(data);
  if (err) { showErr(err); return; }
  const btn = e.target.querySelector("button[type=submit],button:not([type])");
  if (btn) btn.disabled = true;
  try {
    await addDoc(collection(db, "products"), data);
    e.target.reset();
  } catch (x) {
    console.error("Add item failed:", x);
    showErr("Could not add item (" + (x.code || x.message) + ").");
  } finally {
    if (btn) btn.disabled = false;
  }
};
$("pq").oninput = () => products(allProducts);
function products(L) {
  const q = ($("pq").value || "").trim().toLowerCase();
  const shown = q
    ? L.filter(p => String(p.name || "").toLowerCase().includes(q) || String(p.category || "").toLowerCase().includes(q))
    : L;
  $("plist").innerHTML = "<tr><th>Name</th><th>Price ₹</th><th>Stock</th><th>Category</th><th>Unit</th><th>Min qty</th><th>Bulk rates (qty:price)</th><th>Image URL</th><th></th></tr>" +
    (shown.map(p => `<tr data-id="${esc(p.id)}">
      <td><input value="${esc(p.name)}" data-f="name"></td>
      <td><input type="number" min="0" step="0.01" value="${Number(p.price) || 0}" data-f="price"></td>
      <td><input type="number" min="0" step="1" value="${Number(p.stock) || 0}" data-f="stock"></td>
      <td><input value="${esc(p.category || "")}" data-f="category" list="cl"></td>
      <td><input value="${esc(p.unit || "")}" data-f="unit"></td>
      <td><input type="number" min="1" step="1" value="${Math.max(1, Number(p.minQty) || 1)}" data-f="minQty"></td>
      <td><input value="${esc(tiersText(p))}" data-f="tiers" placeholder="10:95, 50:90"></td>
      <td><input value="${esc(p.image || "")}" data-f="image"></td>
      <td><button type="button" data-save>Save</button> <button type="button" data-del class="danger">Delete</button></td>
    </tr>`).join("") || '<tr><td colspan="9" class="mut">No matching items.</td></tr>');
  const lowItems = L.filter(p => (Number(p.stock) || 0) <= 5);
  $("low").innerHTML = "<tr><th>Item</th><th>Stock</th></tr>" +
    (lowItems.map(p => `<tr><td>${esc(p.name)}</td><td>${Number(p.stock) || 0}</td></tr>`).join("") ||
      '<tr><td colspan="2" class="mut">No low-stock items.</td></tr>');
}
$("plist").onclick = async e => {
  const btn = e.target.closest("button");
  const tr = e.target.closest("tr");
  const id = tr && tr.dataset.id;
  if (!btn || !id) return;
  showErr("");
  if (btn.dataset.del !== undefined) {
    if (!confirm("Delete this item?")) return;
    btn.disabled = true;
    try {
      await deleteDoc(doc(db, "products", id));
    } catch (x) {
      console.error("Delete item failed:", x);
      showErr("Could not delete item (" + (x.code || x.message) + ").");
      btn.disabled = false;
    }
    return;
  }
  if (btn.dataset.save !== undefined) {
    const v = {};
    tr.querySelectorAll("input").forEach(i => {
      v[i.dataset.f] = i.type === "number" ? Number(i.value) : i.value.trim();
    });
    if ("tiers" in v) v.tiers = parseTiers(v.tiers);
    const err = validateProduct(v);
    if (err) { showErr(err); return; }
    btn.disabled = true;
    try {
      await updateDoc(doc(db, "products", id), v);
      flashBtn(btn);
    } catch (x) {
      console.error("Update item failed:", x);
      showErr("Could not save item (" + (x.code || x.message) + ").");
    } finally {
      btn.disabled = false;
    }
  }
};
// Orders & analytics
function renderOrders() {
  const L = allOrders;
  const rev = L.reduce((a, o) => a + (Number(o.total) || 0), 0);
  const units = L.reduce((a, o) => a + (Array.isArray(o.items) ? o.items : []).reduce((x, i) => x + (Number(i.qty) || 0), 0), 0);
  $("stats").innerHTML = [
    ["Revenue", "₹" + money(rev)],
    ["Orders", L.length],
    ["Units sold", units],
    ["Average order", "₹" + money(L.length ? rev / L.length : 0)]
  ].map(s => `<div class="stat">${s[0]}<b>${s[1]}</b></div>`).join("");
  const days = [...Array(7)].map((_, k) => {
    const d = new Date();
    d.setDate(d.getDate() - 6 + k);
    return { k: d.toDateString(), l: d.toLocaleDateString("en-IN", { weekday: "short" }), v: 0 };
  });
  const T = {};
  L.forEach(o => {
    if (o.createdAt && typeof o.createdAt.toDate === "function") {
      const ds = o.createdAt.toDate().toDateString();
      const bucket = days.find(y => y.k === ds);
      if (bucket) bucket.v += Number(o.total) || 0;
    }
    (Array.isArray(o.items) ? o.items : []).forEach(i => {
      const key = i.id || i.name || "unknown";
      T[key] = T[key] || { name: i.name || "Unnamed item", q: 0, r: 0 };
      T[key].q += Number(i.qty) || 0;
      T[key].r += (Number(i.qty) || 0) * (Number(i.price) || 0);
    });
  });
  const mx = Math.max(1, ...days.map(d => d.v));
  $("bars").innerHTML = days.map(d =>
    `<div><span>₹${money(d.v)}</span><i style="height:${d.v / mx * 72}%"></i><span>${d.l}</span></div>`
  ).join("");
  const topRows = Object.values(T).sort((a, b) => b.q - a.q).slice(0, 5);
  $("top").innerHTML = "<tr><th>Item</th><th>Qty sold</th><th>Revenue</th></tr>" +
    (topRows.map(t => `<tr><td>${esc(t.name)}</td><td>${t.q}</td><td>₹${money(t.r)}</td></tr>`).join("") ||
      '<tr><td colspan="3" class="mut">No sales yet.</td></tr>');
  const toggleBtn = $("oall");
  toggleBtn.classList.toggle("hide", L.length <= 20);
  toggleBtn.textContent = showAllOrders ? "Show latest 20" : `Show all (${L.length})`;
  const shown = showAllOrders ? L : L.slice(0, 20);
  $("orders").innerHTML = "<tr><th>Date</th><th>Name</th><th>Mobile</th><th>Items</th><th>Total</th><th></th></tr>" +
    (shown.map(o => {
      const dt = o.createdAt && typeof o.createdAt.toDate === "function"
        ? o.createdAt.toDate().toLocaleString("en-IN")
        : "Pending";
      const itemsTxt = (Array.isArray(o.items) ? o.items : [])
        .map(i => `${esc(i.name || "Item")} x${Number(i.qty) || 0}`)
        .join(", ");
      return `<tr data-id="${esc(o.id)}">
        <td>${esc(dt)}</td>
        <td>${esc(o.name || "")}</td>
        <td>${esc(o.phone || "")}</td>
        <td>${itemsTxt}</td>
        <td>₹${money(o.total)}</td>
        <td><button type="button" data-del-order class="danger">Delete</button></td>
      </tr>`;
    }).join("") || '<tr><td colspan="6" class="mut">No orders yet.</td></tr>');
}
$("orders").onclick = async e => {
  const btn = e.target.closest("[data-del-order]");
  const tr = e.target.closest("tr");
  const id = tr && tr.dataset.id;
  if (!btn || !id) return;
  if (!confirm("Delete this order record?")) return;
  showErr("");
  btn.disabled = true;
  try {
    await deleteDoc(doc(db, "orders", id));
  } catch (x) {
    console.error("Delete order failed:", x);
    showErr("Could not delete order (" + (x.code || x.message) + ").");
    btn.disabled = false;
  }
};
// Banners
function validateBanner(v) {
  if (!v.image || !isSafeUrl(v.image)) return "A valid banner image link is required.";
  if (v.link && !isSafeUrl(v.link, true)) return "Click link is invalid.";
  if (!Number.isInteger(v.order) || v.order < 1) return "Order must be a whole number (1 or higher).";
  return "";
}
$("addb").onsubmit = async e => {
  e.preventDefault();
  showErr("");
  const data = {
    image: $("bi").value.trim(),
    title: $("bt").value.trim(),
    link: $("bl").value.trim(),
    order: Number($("bo").value),
    active: true
  };
  const err = validateBanner(data);
  if (err) { showErr(err); return; }
  const btn = e.target.querySelector("button[type=submit],button:not([type])");
  if (btn) btn.disabled = true;
  try {
    await addDoc(collection(db, "banners"), data);
    e.target.reset();
  } catch (x) {
    console.error("Add banner failed:", x);
    showErr("Could not add banner (" + (x.code || x.message) + ").");
  } finally {
    if (btn) btn.disabled = false;
  }
};
function banners(L) {
  $("blist").innerHTML = "<tr><th>Preview</th><th>Image link</th><th>Caption</th><th>Order</th><th>Show</th><th>Click link</th><th></th></tr>" +
    (L.map(b => {
      const thumb = isSafeUrl(b.image)
        ? `<img class="thumb-b" src="${esc(b.image)}" alt="" onerror="this.style.visibility='hidden'">`
        : '<div class="thumb-b"></div>';
      return `<tr data-id="${esc(b.id)}">
        <td>${thumb}</td>
        <td><input value="${esc(b.image || "")}" data-f="image"></td>
        <td><input value="${esc(b.title || "")}" data-f="title"></td>
        <td><input type="number" min="1" step="1" value="${Math.max(1, Number(b.order) || 1)}" data-f="order"></td>
        <td><input type="checkbox" data-f="active" ${b.active ? "checked" : ""}></td>
        <td><input value="${esc(b.link || "")}" data-f="link"></td>
        <td><button type="button" data-save>Save</button> <button type="button" data-del class="danger">Delete</button></td>
      </tr>`;
    }).join("") || '<tr><td colspan="7" class="mut">No banners yet.</td></tr>');
}
$("blist").onclick = async e => {
  const btn = e.target.closest("button");
  const tr = e.target.closest("tr");
  const id = tr && tr.dataset.id;
  if (!btn || !id) return;
  showErr("");
  if (btn.dataset.del !== undefined) {
    if (!confirm("Delete this banner?")) return;
    btn.disabled = true;
    try {
      await deleteDoc(doc(db, "banners", id));
    } catch (x) {
      console.error("Delete banner failed:", x);
      showErr("Could not delete banner (" + (x.code || x.message) + ").");
      btn.disabled = false;
    }
    return;
  }
  if (btn.dataset.save !== undefined) {
    const v = {};
    tr.querySelectorAll("input").forEach(i => {
      v[i.dataset.f] = i.type === "checkbox" ? i.checked : i.type === "number" ? Number(i.value) : i.value.trim();
    });
    const err = validateBanner(v);
    if (err) { showErr(err); return; }
    btn.disabled = true;
    try {
      await updateDoc(doc(db, "banners", id), v);
      flashBtn(btn);
    } catch (x) {
      console.error("Update banner failed:", x);
      showErr("Could not save banner (" + (x.code || x.message) + ").");
    } finally {
      btn.disabled = false;
    }
  }
};
// Team
function validateMember(v) {
  if (!v.name) return "Member name is required.";
  if (v.photo && !isSafeUrl(v.photo)) return "Photo link is invalid.";
  if (!Number.isInteger(v.order) || v.order < 1) return "Order must be a whole number (1 or higher).";
  return "";
}
$("addm").onsubmit = async e => {
  e.preventDefault();
  showErr("");
  const data = {
    photo: $("mp").value.trim(),
    name: $("mn").value.trim(),
    role: $("mr").value.trim(),
    about: $("mw").value.trim(),
    order: Number($("mo").value),
    active: true
  };
  const err = validateMember(data);
  if (err) { showErr(err); return; }
  const btn = e.target.querySelector("button[type=submit],button:not([type])");
  if (btn) btn.disabled = true;
  try {
    await addDoc(collection(db, "team"), data);
    e.target.reset();
  } catch (x) {
    console.error("Add member failed:", x);
    showErr("Could not add member (" + (x.code || x.message) + ").");
  } finally {
    if (btn) btn.disabled = false;
  }
};
function team(L) {
  $("mlist").innerHTML = "<tr><th>Photo</th><th>Name</th><th>Position</th><th>Words</th><th>Order</th><th>Show</th><th>Photo link</th><th></th></tr>" +
    (L.map(m => {
      const ini = esc(String(m.name || "?")[0].toUpperCase());
      const thumb = isSafeUrl(m.photo)
        ? `<img class="thumb-m" src="${esc(m.photo)}" alt="" onerror="this.classList.add('hide');this.nextElementSibling.classList.remove('hide')"><div class="thumb-m thumb-ini hide">${ini}</div>`
        : `<div class="thumb-m thumb-ini">${ini}</div>`;
      return `<tr data-id="${esc(m.id)}">
        <td>${thumb}</td>
        <td><input value="${esc(m.name || "")}" data-f="name"></td>
        <td><input value="${esc(m.role || "")}" data-f="role"></td>
        <td><input value="${esc(m.about || "")}" data-f="about"></td>
        <td><input type="number" min="1" step="1" value="${Math.max(1, Number(m.order) || 1)}" data-f="order"></td>
        <td><input type="checkbox" data-f="active" ${m.active ? "checked" : ""}></td>
        <td><input value="${esc(m.photo || "")}" data-f="photo"></td>
        <td><button type="button" data-save>Save</button> <button type="button" data-del class="danger">Delete</button></td>
      </tr>`;
    }).join("") || '<tr><td colspan="8" class="mut">No team members yet.</td></tr>');
}
$("mlist").onclick = async e => {
  const btn = e.target.closest("button");
  const tr = e.target.closest("tr");
  const id = tr && tr.dataset.id;
  if (!btn || !id) return;
  showErr("");
  if (btn.dataset.del !== undefined) {
    if (!confirm("Delete this member?")) return;
    btn.disabled = true;
    try {
      await deleteDoc(doc(db, "team", id));
    } catch (x) {
      console.error("Delete member failed:", x);
      showErr("Could not delete member (" + (x.code || x.message) + ").");
      btn.disabled = false;
    }
    return;
  }
  if (btn.dataset.save !== undefined) {
    const v = {};
    tr.querySelectorAll("input").forEach(i => {
      v[i.dataset.f] = i.type === "checkbox" ? i.checked : i.type === "number" ? Number(i.value) : i.value.trim();
    });
    const err = validateMember(v);
    if (err) { showErr(err); return; }
    btn.disabled = true;
    try {
      await updateDoc(doc(db, "team", id), v);
      flashBtn(btn);
    } catch (x) {
      console.error("Update member failed:", x);
      showErr("Could not save member (" + (x.code || x.message) + ").");
    } finally {
      btn.disabled = false;
    }
  }
};
