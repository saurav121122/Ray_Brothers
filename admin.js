import {initializeApp} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {getAuth,signInWithEmailAndPassword,signOut,onAuthStateChanged} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {getFirestore,collection,onSnapshot,doc,addDoc,updateDoc,deleteDoc,query,orderBy} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {firebaseConfig,SHOP} from "./firebase-config.js";
const app=initializeApp(firebaseConfig),auth=getAuth(app),db=getFirestore(app),$=id=>document.getElementById(id);
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let unsub=[];
$("login").onsubmit=async e=>{e.preventDefault();const em=$("em").value,pw=$("pw").value;$("login").reset();$("lerr").textContent="";try{await signInWithEmailAndPassword(auth,em,pw)}catch(x){const M={"auth/invalid-credential":"Wrong email or password, or this admin user was not created in Firebase.","auth/wrong-password":"Wrong password.","auth/user-not-found":"No such user in Firebase Authentication.","auth/operation-not-allowed":"Email/Password sign-in is not enabled in Firebase.","auth/configuration-not-found":"Email/Password sign-in is not enabled in Firebase.","auth/unauthorized-domain":"This website domain is not added in Firebase Authentication > Settings > Authorized domains.","auth/invalid-api-key":"Firebase config in firebase-config.js is wrong (apiKey).","auth/api-key-not-valid.-please-pass-a-valid-api-key.":"Firebase config in firebase-config.js is wrong (apiKey).","auth/network-request-failed":"Network problem. Check your internet.","auth/too-many-requests":"Too many attempts. Wait a few minutes and retry."};$("lerr").textContent=(M[x.code]||"Login failed.")+" ("+(x.code||"unknown")+")"}};
$("out").onclick=()=>signOut(auth);
onAuthStateChanged(auth,u=>{unsub.forEach(f=>f());unsub=[];const ok=u&&u.email===SHOP.adminEmail;if(!ok)$("login").reset();
$("login").classList.toggle("hide",!!ok);$("app").classList.toggle("hide",!ok);$("out").classList.toggle("hide",!ok);
if(u&&!ok){$("lerr").textContent="This account is not the admin.";signOut(auth)}
if(ok){unsub.push(onSnapshot(collection(db,"products"),s=>products(s.docs.map(d=>({id:d.id,...d.data()})))));
unsub.push(onSnapshot(query(collection(db,"orders"),orderBy("createdAt","desc")),s=>orders(s.docs.map(d=>d.data()))))}});
const tab=n=>{$("dash").classList.toggle("hide",n!=1);$("items").classList.toggle("hide",n!=2);$("t1").classList.toggle("on",n==1);$("t2").classList.toggle("on",n==2)};
$("t1").onclick=()=>tab(1);$("t2").onclick=()=>tab(2);
$("add").onsubmit=async e=>{e.preventDefault();await addDoc(collection(db,"products"),{name:$("n").value.trim(),price:+$("p").value,stock:+$("s").value,image:$("i").value.trim(),category:$("c").value.trim(),unit:$("u").value.trim(),minQty:Math.max(1,+$("m").value||1)});e.target.reset()};
function products(L){
$("plist").innerHTML="<tr><th>Name</th><th>Price ₹</th><th>Stock</th><th>Category</th><th>Unit</th><th>Min qty</th><th>Image URL</th><th></th></tr>"+L.map(p=>`<tr data-id="${p.id}"><td><input value="${esc(p.name)}" data-f="name"></td><td><input type="number" step="0.01" value="${Number(p.price)}" data-f="price"></td><td><input type="number" value="${Number(p.stock)}" data-f="stock"></td><td><input value="${esc(p.category||"")}" data-f="category"></td><td><input value="${esc(p.unit||"")}" data-f="unit"></td><td><input type="number" min="1" value="${Number(p.minQty||1)}" data-f="minQty"></td><td><input value="${esc(p.image||"")}" data-f="image"></td><td><button data-save>Save</button> <button data-del class="danger">Delete</button></td></tr>`).join("");
$("low").innerHTML="<tr><th>Item</th><th>Stock</th></tr>"+L.filter(p=>p.stock<=5).map(p=>`<tr><td>${esc(p.name)}</td><td>${Number(p.stock)}</td></tr>`).join("")}
$("plist").onclick=async e=>{const tr=e.target.closest("tr"),id=tr&&tr.dataset.id;if(!id)return;
if(e.target.dataset.del!==undefined){if(confirm("Delete this item?"))await deleteDoc(doc(db,"products",id))}
if(e.target.dataset.save!==undefined){const v={};tr.querySelectorAll("input").forEach(i=>v[i.dataset.f]=i.type=="number"?+i.value:i.value.trim());await updateDoc(doc(db,"products",id),v);e.target.textContent="Saved";setTimeout(()=>e.target.textContent="Save",1200)}};
function orders(L){const rev=L.reduce((a,o)=>a+o.total,0),units=L.reduce((a,o)=>a+o.items.reduce((x,i)=>x+i.qty,0),0);
$("stats").innerHTML=[["Revenue","₹"+rev],["Orders",L.length],["Units sold",units],["Average order","₹"+(L.length?Math.round(rev/L.length):0)]].map(s=>`<div class="stat">${s[0]}<b>${s[1]}</b></div>`).join("");
const days=[...Array(7)].map((_,k)=>{const d=new Date();d.setDate(d.getDate()-6+k);return{k:d.toDateString(),l:d.toLocaleDateString("en-IN",{weekday:"short"}),v:0}});
const T={};L.forEach(o=>{const d=(o.createdAt?o.createdAt.toDate():new Date()).toDateString(),x=days.find(y=>y.k===d);if(x)x.v+=o.total;o.items.forEach(i=>{T[i.name]=T[i.name]||{q:0,r:0};T[i.name].q+=i.qty;T[i.name].r+=i.qty*i.price})});
const mx=Math.max(1,...days.map(d=>d.v));$("bars").innerHTML=days.map(d=>`<div>₹${d.v}<i style="height:${d.v/mx*80}%"></i>${d.l}</div>`).join("");
$("top").innerHTML="<tr><th>Item</th><th>Qty sold</th><th>Revenue</th></tr>"+Object.entries(T).sort((a,b)=>b[1].q-a[1].q).slice(0,5).map(([n,t])=>`<tr><td>${esc(n)}</td><td>${t.q}</td><td>₹${t.r}</td></tr>`).join("");
$("orders").innerHTML="<tr><th>Date</th><th>Name</th><th>Mobile</th><th>Items</th><th>Total</th></tr>"+L.slice(0,20).map(o=>`<tr><td>${(o.createdAt?o.createdAt.toDate():new Date()).toLocaleString("en-IN")}</td><td>${esc(o.name)}</td><td>${esc(o.phone)}</td><td>${o.items.map(i=>esc(i.name)+" x"+i.qty).join(", ")}</td><td>₹${o.total}</td></tr>`).join("")}
