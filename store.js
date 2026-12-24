import {initializeApp} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {getFirestore,collection,onSnapshot,doc,writeBatch,serverTimestamp,increment} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {firebaseConfig,SHOP} from "./firebase-config.js";
const db=getFirestore(initializeApp(firebaseConfig)),$=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let cat="All",products=[],cart=JSON.parse(localStorage.getItem("cart")||"{}");
document.title=SHOP.name;$("shop").textContent=SHOP.name;
const save=()=>localStorage.setItem("cart",JSON.stringify(cart));
const lines=()=>Object.entries(cart).map(([id,q])=>({p:products.find(x=>x.id===id),qty:q})).filter(l=>l.p&&l.p.stock>0).map(l=>({p:l.p,qty:Math.min(l.qty,l.p.stock)}));
onSnapshot(collection(db,"products"),s=>{products=s.docs.map(d=>({id:d.id,...d.data()}));draw();drawCart()},()=>{$("grid").innerHTML='<p class="err">Could not load items. Please check the Firebase config and rules.</p>'});
function draw(){const q=$("q").value.toLowerCase(),cs=["All",...new Set(products.map(p=>p.category).filter(Boolean))];if(!cs.includes(cat))cat="All";
$("cats").innerHTML=cs.length>1?cs.map(c=>`<button data-cat="${esc(c)}" class="${c===cat?"on":""}">${esc(c)}</button>`).join(""):"";
$("grid").innerHTML=products.filter(p=>p.name.toLowerCase().includes(q)&&(cat==="All"||p.category===cat)).map(p=>`<div class="card">${p.image?`<img src="${esc(p.image)}" alt="" onerror="this.style.display='none'">`:""}<h3>${esc(p.name)}</h3><p>₹${Number(p.price)}${p.unit?" / "+esc(p.unit):""}</p>${p.minQty>1?`<small>Minimum order: ${Number(p.minQty)}</small>`:""}${p.stock>=(p.minQty||1)?`<button data-add="${p.id}">Add to cart</button>`:`<span class="err">Out of stock</span>`}</div>`).join("")||"<p>No items available yet.</p>"}
function drawCart(){const L=lines();$("cnt").textContent=L.reduce((a,l)=>a+l.qty,0);
$("lines").innerHTML=L.map(l=>`<div class="line"><span>${esc(l.p.name)}<br>₹${Number(l.p.price)}${l.p.unit?" / "+esc(l.p.unit):""}</span><span><button data-dec="${l.p.id}">−</button> ${l.qty} <button data-inc="${l.p.id}">+</button></span></div>`).join("")||"<p>Your cart is empty.</p>";
$("tot").textContent=L.reduce((a,l)=>a+l.qty*Number(l.p.price),0)}
document.addEventListener("click",e=>{const d=e.target.dataset;if(!d)return;
const set=(id,n)=>{const p=products.find(x=>x.id===id);const m=Math.max(1,p.minQty||1),cur=cart[id]||0;n=Math.max(0,n);if(n>0&&n<m)n=n>cur?m:0;n=Math.min(n,p.stock);if(n<m)n=0;n?cart[id]=n:delete cart[id];save();drawCart()};
if(d.cat){cat=d.cat;draw()}if(d.add)set(d.add,(cart[d.add]||0)+1);if(d.inc)set(d.inc,(cart[d.inc]||0)+1);if(d.dec)set(d.dec,(cart[d.dec]||0)-1)});
$("q").oninput=draw;$("cartBtn").onclick=()=>$("cart").classList.remove("hide");$("close").onclick=()=>$("cart").classList.add("hide");
$("checkout").onclick=()=>{if(!lines().length){$("cerr").textContent="Your cart is empty. Please add an item first.";return}$("cerr").textContent="";$("err").textContent="";$("modal").classList.remove("hide")};
$("cancel").onclick=()=>$("modal").classList.add("hide");
$("f").onsubmit=async e=>{e.preventDefault();
const name=$("name").value.trim(),phone=$("phone").value.replace(/\D/g,"").replace(/^91(?=\d{10}$)/,"");
if(!/^[6-9]\d{9}$/.test(phone)){$("err").textContent="Enter a valid 10-digit Indian mobile number.";return}
const items=lines().map(l=>({id:l.p.id,name:l.p.name,price:Number(l.p.price),unit:l.p.unit||"",qty:l.qty}));if(!items.length)return;
const total=items.reduce((a,i)=>a+i.price*i.qty,0);
try{const b=writeBatch(db);b.set(doc(collection(db,"orders")),{name,phone,items,total,createdAt:serverTimestamp()});
items.forEach(i=>b.update(doc(db,"products",i.id),{stock:increment(-i.qty)}));await b.commit();
const msg=`New order\nName: ${name}\nMobile: +91${phone}\n\n${items.map(i=>`${i.name}${i.unit?" ("+i.unit+")":""} x ${i.qty} = ₹${i.price*i.qty}`).join("\n")}\n\nTotal: ₹${total}`;
cart={};save();location.href=`https://wa.me/${SHOP.whatsapp}?text=${encodeURIComponent(msg)}`}
catch(x){$("err").textContent="Could not place order ("+(x.code||"error")+"). Stock may have changed, please check your cart and retry."}};

const mn=$("menu");$("menuBtn").onclick=()=>{mn.classList.toggle("hide");$("menuBtn").setAttribute("aria-expanded",!mn.classList.contains("hide"))};
mn.onclick=e=>{const a=e.target.closest("a");if(!a)return;mn.classList.add("hide");if(a.dataset.go==="home"){e.preventDefault();cat="All";draw();scrollTo({top:0,behavior:"smooth"})}};
$("aboutTxt").textContent=SHOP.about||"Ray Brother's is your neighbourhood general store for daily needs and packing items.";
$("contactTxt").innerHTML=[SHOP.phone&&`Phone: <a href="tel:${esc(SHOP.phone)}">${esc(SHOP.phone)}</a>`,`WhatsApp: <a href="https://wa.me/${esc(SHOP.whatsapp)}">Chat with us</a>`,SHOP.email&&`Email: <a href="mailto:${esc(SHOP.email)}">${esc(SHOP.email)}</a>`,SHOP.address&&`Address: ${esc(SHOP.address)}`].filter(Boolean).join("<br>");
$("since").textContent="Since "+(SHOP.since||"1940");$("tag").textContent=SHOP.tagline||"Trust in every pack";

let slides=[],si=0,timer;
const safe=u=>/^(https?:|#|\/)/.test(u||"");
const run=()=>{clearInterval(timer);if(slides.length>1)timer=setInterval(()=>go(si+1),4000)};
onSnapshot(collection(db,"banners"),s=>{slides=s.docs.map(d=>d.data()).filter(b=>b.active&&b.image).sort((a,b)=>(a.order||0)-(b.order||0));build()},()=>{});
function build(){const sl=$("slider");clearInterval(timer);if(!slides.length){sl.classList.add("hide");return}sl.classList.remove("hide");
$("track").innerHTML=slides.map(b=>{const c=`<img src="${esc(b.image)}" alt="${esc(b.title||"Banner")}" draggable="false">${b.title?`<span class="cap">${esc(b.title)}</span>`:""}`;return safe(b.link)?`<a class="slide" href="${esc(b.link)}">${c}</a>`:`<div class="slide">${c}</div>`}).join("");
$("dots").innerHTML=slides.length>1?slides.map((_,i)=>`<button data-s="${i}" aria-label="Banner ${i+1}"></button>`).join(""):"";go(0);run()}
function go(i){si=(i+slides.length)%slides.length;$("track").style.transform=`translateX(-${si*100}%)`;[...$("dots").children].forEach((d,k)=>d.classList.toggle("on",k===si))}
$("dots").onclick=e=>{const i=e.target.dataset.s;if(i!==undefined){go(+i);run()}};
let x0=null;$("slider").addEventListener("touchstart",e=>{x0=e.touches[0].clientX},{passive:true});
$("slider").addEventListener("touchend",e=>{if(x0===null||slides.length<2)return;const dx=e.changedTouches[0].clientX-x0;if(Math.abs(dx)>40){go(si+(dx<0?1:-1));run()}x0=null});

let mem=[],mi=0,mt;
const mrun=()=>{clearInterval(mt);if(mem.length>1)mt=setInterval(()=>mgo(mi+1),4500)};
onSnapshot(collection(db,"team"),s=>{mem=s.docs.map(d=>d.data()).filter(m=>m.active&&m.name).sort((a,b)=>(a.order||0)-(b.order||0));mbuild()},()=>{});
function mbuild(){const t=$("team");clearInterval(mt);if(!mem.length){t.classList.add("hide");return}t.classList.remove("hide");
$("ttrack").innerHTML=mem.map(m=>`<div class="tslide">${m.photo?`<img class="avatar" src="${esc(m.photo)}" alt="${esc(m.name)}" onerror="this.style.visibility='hidden'">`:`<div class="avatar ini">${esc(m.name[0].toUpperCase())}</div>`}<h4>${esc(m.name)}</h4><b>${esc(m.role||"")}</b><p>${esc(m.about||"")}</p></div>`).join("");
$("tdots").innerHTML=mem.length>1?mem.map((_,i)=>`<button data-m="${i}" aria-label="Member ${i+1}"></button>`).join(""):"";mgo(0);mrun()}
function mgo(i){mi=(i+mem.length)%mem.length;$("ttrack").style.transform=`translateX(-${mi*100}%)`;[...$("tdots").children].forEach((d,k)=>d.classList.toggle("on",k===mi))}
$("tdots").onclick=e=>{const i=e.target.dataset.m;if(i!==undefined){mgo(+i);mrun()}};
let tx=null;const ts=document.querySelector(".tslider");ts.addEventListener("touchstart",e=>{tx=e.touches[0].clientX},{passive:true});
ts.addEventListener("touchend",e=>{if(tx===null||mem.length<2)return;const dx=e.changedTouches[0].clientX-tx;if(Math.abs(dx)>40){mgo(mi+(dx<0?1:-1));mrun()}tx=null});

$("yr").textContent=new Date().getFullYear();
$("fname").textContent=$("fname2").textContent=SHOP.name;
$("ftag").textContent="Since "+(SHOP.since||"1940")+" · "+(SHOP.tagline||"Trust in every pack");
$("fcontact").innerHTML=[SHOP.address&&`<span class="ic">📍</span><span>${esc(SHOP.address)}</span>`,SHOP.phone&&`<span class="ic">📞</span><a href="tel:${esc(SHOP.phone)}">${esc(SHOP.phone)}</a>`,SHOP.email&&`<span class="ic">✉️</span><a href="mailto:${esc(SHOP.email)}">${esc(SHOP.email)}</a>`,`<span class="ic">💬</span><a href="https://wa.me/${esc(SHOP.whatsapp)}">Chat on WhatsApp</a>`].filter(Boolean).map(x=>`<div class="crow">${x}</div>`).join("");
document.querySelector(".foot").onclick=e=>{const a=e.target.closest("a");if(a&&a.dataset.go==="home"){e.preventDefault();cat="All";draw();scrollTo({top:0,behavior:"smooth"})}};
addEventListener("scroll",()=>$("up").classList.toggle("hide",scrollY<300),{passive:true});
$("up").onclick=()=>scrollTo({top:0,behavior:"smooth"});
