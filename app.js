const SUPABASE_URL = "https://qvgrjqnafmtkxpgpxggkv.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_HvUhBSyfODfu7KSpEYoqlA_t2NM0tmG";

const sbClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

const STORAGE_KEY = "pos_starter_products_v1";
const STORAGE_SALES_KEY = "kmt_pos_sales_v1";
const STORAGE_PURCHASES_KEY = "kmt_pos_purchases_v1";
const ROLE_KEY = "kmt_pos_active_role";

const defaultProducts = [
  { id: 1, name: "ရေသန့် (1L)", price: 1000, stock: 50 },
  { id: 2, name: "ကော်ဖီထုပ်", price: 1500, stock: 30 },
  { id: 3, name: "မုန့်ထုပ်", price: 2000, stock: 40 },
  { id: 4, name: "ဘောပင်", price: 800, stock: 100 }
];

let currentUser = null;
let currentRole = localStorage.getItem(ROLE_KEY) === "staff" ? "staff" : "owner";
let products = loadProducts();
let salesHistory = loadFromStorage(STORAGE_SALES_KEY, []);
let purchaseHistory = loadFromStorage(STORAGE_PURCHASES_KEY, []);
let cart = [];

function loadFromStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return Array.isArray(fallback) ? [...fallback] : fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return Array.isArray(fallback) ? [...fallback] : fallback;
  }
}

function loadProducts() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...defaultProducts];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length ? parsed : [...defaultProducts];
  } catch {
    return [...defaultProducts];
  }
}

function saveProductsToStorage() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(products));
  localStorage.setItem(STORAGE_SALES_KEY, JSON.stringify(salesHistory));
  localStorage.setItem(STORAGE_PURCHASES_KEY, JSON.stringify(purchaseHistory));
}

function setSyncStatus(text) {
  const el = document.getElementById("syncStatus");
  if (el) el.textContent = text;
}

function formatMoney(amount) {
  return Number(amount || 0).toLocaleString("en-US") + " Ks";
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// --- Auth & Role ---
async function signInUser() {
  const email = document.getElementById("authEmail").value.trim();
  const password = document.getElementById("authPassword").value;
  const statusEl = document.getElementById("authStatus");
  statusEl.textContent = "Login ဝင်နေပါသည်...";

  const { data, error } = await sbClient.auth.signInWithPassword({ email, password });
  if (error) {
    statusEl.textContent = "Login မအောင်မြင်ပါ: " + error.message;
    return;
  }
  await onAuthenticated(data.user);
}

async function signUpUser() {
  const email = document.getElementById("authEmail").value.trim();
  const password = document.getElementById("authPassword").value;
  const statusEl = document.getElementById("authStatus");
  statusEl.textContent = "အကောင့်ဆောက်နေပါသည်...";

  const { data, error } = await sbClient.auth.signUp({ email, password });
  if (error) {
    statusEl.textContent = "အကောင့်ဆောက်မရပါ: " + error.message;
    return;
  }
  if (data.user) {
    await sbClient.from("user_profiles").upsert({
      id: data.user.id,
      email: data.user.email,
      role: "staff"
    });
    statusEl.textContent = "အကောင့်ဆောက်ပြီးပါပြီ။ Login ဝင်နိုင်ပါပြီ (လိုအပ်ပါက Email verify လုပ်ပါ)။";
  }
}

async function signOutUser() {
  await sbClient.auth.signOut();
  currentUser = null;
  currentRole = "staff";
  localStorage.setItem(ROLE_KEY, "staff");
  document.getElementById("posApp").style.display = "none";
  document.getElementById("authScreen").style.display = "block";
}

async function onAuthenticated(user) {
  currentUser = user;
  document.getElementById("authScreen").style.display = "none";
  document.getElementById("posApp").style.display = "block";

  const { data: profile } = await sbClient
    .from("user_profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile) {
    await sbClient.from("user_profiles").upsert({
      id: user.id,
      email: user.email,
      role: "staff"
    });
    currentRole = "staff";
  } else {
    currentRole = profile.role === "owner" ? "owner" : "staff";
  }
  localStorage.setItem(ROLE_KEY, currentRole);

  const badge = document.getElementById("userBadge");
  if (badge) badge.textContent = `${user.email} (${currentRole.toUpperCase()})`;

  const purchaseTab = document.getElementById("tabPurchase");
  if (purchaseTab) {
    purchaseTab.style.display = currentRole === "owner" ? "inline-block" : "none";
  }

  await syncAllFromCloud();
  switchTab("pos");
}

async function syncAllFromCloud() {
  if (!currentUser) {
    setSyncStatus("Local Mode");
    renderProducts();
    renderCart();
    renderSalesHistory();
    renderPurchaseOptionsAndHistory();
    return;
  }
  setSyncStatus("Syncing...");
  try {
    const { data: prodRows, error: pErr } = await sbClient
      .from("products")
      .select("*")
      .order("id", { ascending: true });
    if (!pErr && Array.isArray(prodRows) && prodRows.length) {
      products = prodRows;
    }

    const { data: saleRows, error: sErr } = await sbClient
      .from("sales")
      .select("*")
      .order("created_at", { ascending: false });
    if (!sErr && Array.isArray(saleRows)) {
      salesHistory = saleRows;
    }

    if (currentRole === "owner") {
      const { data: purRows, error: puErr } = await sbClient
        .from("purchases")
        .select("*")
        .order("created_at", { ascending: false });
      if (!puErr && Array.isArray(purRows)) {
        purchaseHistory = purRows;
      }
    }

    saveProductsToStorage();
    renderProducts();
    renderCart();
    renderSalesHistory();
    renderPurchaseOptionsAndHistory();
    setSyncStatus("Cloud Synced");
  } catch {
    setSyncStatus("Offline / Local");
  }
}

// --- Tabs ---
function switchTab(tabName) {
  const savedRole = localStorage.getItem(ROLE_KEY);
  if (savedRole === "owner" || savedRole === "staff") {
    currentRole = savedRole;
  }

  if (tabName === "purchase" && currentRole !== "owner") {
    alert("အဝယ်စာရင်းကို Owner သာ ကြည့်ရှု/ထည့်သွင်းနိုင်ပါသည်။");
    return;
  }

  const viewPos = document.getElementById("viewPos");
  const viewSales = document.getElementById("viewSales");
  const viewPurchase = document.getElementById("viewPurchase");
  if (viewPos) viewPos.style.display = tabName === "pos" ? "grid" : "none";
  if (viewSales) viewSales.style.display = tabName === "sales" ? "block" : "none";
  if (viewPurchase) viewPurchase.style.display = tabName === "purchase" ? "block" : "none";

  document.getElementById("tabPos")?.classList.toggle("active", tabName === "pos");
  document.getElementById("tabSales")?.classList.toggle("active", tabName === "sales");
  document.getElementById("tabPurchase")?.classList.toggle("active", tabName === "purchase");

  if (tabName === "sales") renderSalesHistory();
  if (tabName === "purchase") renderPurchaseOptionsAndHistory();
}

// --- Products ---
function renderProducts() {
  const grid = document.getElementById("productsGrid");
  if (!grid) return;
  const keyword = (document.getElementById("searchInput")?.value || "").trim().toLowerCase();

  const filtered = products.filter(p =>
    p.name.toLowerCase().includes(keyword)
  );

  if (filtered.length === 0) {
    grid.innerHTML = `<p class="muted">ပစ္စည်း မတွေ့ပါ။ "+ ပစ္စည်းထည့်မည်" ကို နှိပ်ပြီး ထည့်နိုင်ပါသည်။</p>`;
    return;
  }

  grid.innerHTML = filtered.map(p => {
    const stockNum = Number(p.stock || 0);
    const outOfStock = stockNum <= 0;
    return `
      <div class="product-card">
        <div>
          <div class="product-name">${escapeHtml(p.name)}</div>
          <div class="product-price">${formatMoney(p.price)}</div>
          <div class="muted" style="font-size: 12px;">လက်ကျန်: ${stockNum}${outOfStock ? " (လက်ကျန်ကုန်ပါပြီ)" : ""}</div>
        </div>
        <div class="product-actions">
          <button class="btn-primary btn-sm" onclick="addToCart(${p.id})" ${outOfStock ? "disabled" : ""}>+ ထည့်</button>
          <div>
            <button class="btn-danger btn-sm" onclick="deleteProduct(${p.id})">ဖျက်</button>
          </div>
        </div>
      </div>
    `;
  }).join("");
}

function openProductModal(productId = null) {
  const modal = document.getElementById("productModal");
  const title = document.getElementById("productModalTitle");
  const idInput = document.getElementById("editProductId");
  const nameInput = document.getElementById("prodName");
  const priceInput = document.getElementById("prodPrice");
  const stockInput = document.getElementById("prodStock");

  if (productId !== null) {
    const prod = products.find(p => p.id === productId);
    if (!prod) return;
    title.textContent = "ပစ္စည်းပြင်ရန်";
    idInput.value = prod.id;
    nameInput.value = prod.name;
    priceInput.value = prod.price;
    if (stockInput) stockInput.value = prod.stock ?? 0;
  } else {
    title.textContent = "ပစ္စည်းအသစ်ထည့်ရန်";
    idInput.value = "";
    nameInput.value = "";
    priceInput.value = "";
    if (stockInput) stockInput.value = "0";
  }

  modal.classList.add("open");
  nameInput.focus();
}

function closeProductModal() {
  document.getElementById("productModal").classList.remove("open");
}

async function saveProduct() {
  const idVal = document.getElementById("editProductId").value;
  const name = document.getElementById("prodName").value.trim();
  const price = parseFloat(document.getElementById("prodPrice").value);
  const stock = parseFloat(document.getElementById("prodStock")?.value) || 0;

  if (!name || isNaN(price) || price < 0) {
    alert("ပစ္စည်းအမည်နှင့် မှန်ကန်သော ဈေးနှုန်းကို ထည့်ပေးပါ။");
    return;
  }

  if (idVal) {
    const id = Number(idVal);
    const prod = products.find(p => p.id === id);
    if (prod) {
      prod.name = name;
      prod.price = price;
      prod.stock = stock;
    }
    const cartItem = cart.find(c => c.id === id);
    if (cartItem) {
      cartItem.name = name;
      cartItem.price = price;
      if (cartItem.qty > Math.max(0, Number(stock))) {
        cartItem.qty = Math.max(0, Number(stock));
        if (cartItem.qty === 0) {
          cart = cart.filter(c => c.id !== id);
        }
      }
    }
    if (currentUser) {
      await sbClient.from("products").update({ name, price, stock, updated_at: new Date().toISOString() }).eq("id", id);
    }
  } else {
    if (currentUser) {
      const { data } = await sbClient
        .from("products")
        .insert({ user_id: currentUser.id, name, price, stock })
        .select()
        .single();
      if (data) products.push(data);
    } else {
      const nextId = products.length ? Math.max(...products.map(p => p.id)) + 1 : 1;
      products.push({ id: nextId, name, price, stock });
    }
  }

  saveProductsToStorage();
  renderProducts();
  if (typeof renderCart === "function") {
    renderCart();
  }
  closeProductModal();
}

async function deleteProduct(productId) {
  if (!confirm("ဤပစ္စည်းကို ဖျက်မှာ သေချာပါသလား?")) return;
  if (currentUser) {
    await sbClient.from("products").delete().eq("id", productId);
  }
  products = products.filter(p => p.id !== productId);
  cart = cart.filter(c => c.id !== productId);
  saveProductsToStorage();
  renderProducts();
  if (typeof renderCart === "function") {
    renderCart();
  }
}

function exportData() {
  const blob = new Blob([JSON.stringify({ products, salesHistory, purchaseHistory }, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "pos-products-backup.json";
  a.click();
  URL.revokeObjectURL(url);
}

async function importData(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const imported = JSON.parse(reader.result);
      const list = Array.isArray(imported) ? imported : imported.products;
      if (!Array.isArray(list)) throw new Error("Invalid format");
      products = list.map((item, idx) => ({
        id: Number(item.id) || idx + 1,
        name: String(item.name || "Item"),
        price: Number(item.price) || 0,
        stock: Number(item.stock) || 0
      }));
      if (currentUser) {
        for (const p of products) {
          await sbClient.from("products").insert({
            user_id: currentUser.id,
            name: p.name,
            price: p.price,
            stock: p.stock
          });
        }
        await syncAllFromCloud();
      } else {
        saveProductsToStorage();
        renderProducts();
      }
      alert("Data ပြန်ထည့်ပြီးပါပြီ။");
    } catch {
      alert("JSON ဖိုင်ပုံစံ မမှန်ပါ။");
    }
  };
  reader.readAsText(file);
  event.target.value = "";
}

// --- Cart & Checkout ---
function addToCart(productId) {
  const prod = products.find(p => p.id === productId);
  if (!prod) return;

  const availableStock = Math.max(0, Number(prod.stock || 0));
  if (availableStock <= 0) {
    alert(`${prod.name} လက်ကျန်ကုန်နေပါသည်။ အဝယ်စာရင်းထဲ လက်ကျန်အရင်ထည့်ပါ။`);
    renderProducts();
    return;
  }

  const existing = cart.find(item => item.id === productId);
  const currentInCart = existing ? Number(existing.qty || 0) : 0;

  if (currentInCart + 1 > availableStock) {
    alert(`${prod.name} ၏ လက်ကျန်မှာ ${availableStock} ခုသာ ရှိပါသည်။`);
    return;
  }

  if (existing) {
    existing.qty += 1;
  } else {
    cart.push({ id: prod.id, name: prod.name, price: prod.price, qty: 1 });
  }
  renderCart();
}

function changeQty(productId, delta) {
  const item = cart.find(i => i.id === productId);
  if (!item) return;

  if (delta > 0) {
    const prod = products.find(p => p.id === productId);
    const availableStock = prod ? Math.max(0, Number(prod.stock || 0)) : 0;
    if (item.qty + delta > availableStock) {
      alert(`${item.name} ၏ လက်ကျန်မှာ ${availableStock} ခုသာ ရှိပါသည်။`);
      return;
    }
  }

  item.qty += delta;
  if (item.qty <= 0) {
    cart = cart.filter(i => i.id !== productId);
  }
  renderCart();
}

function removeFromCart(productId) {
  cart = cart.filter(i => i.id !== productId);
  renderCart();
}

function clearCart() {
  cart = [];
  const paidInput = document.getElementById("paidInput");
  if (paidInput) paidInput.value = 0;
  renderCart();
}

function getTotals() {
  const subtotal = cart.reduce((sum, item) => sum + item.price * item.qty, 0);
  const taxRate = Math.max(0, parseFloat(document.getElementById("taxInput")?.value) || 0);
  const taxAmount = Math.round((subtotal * taxRate) / 100);
  const total = subtotal + taxAmount;
  const paid = Math.max(0, parseFloat(document.getElementById("paidInput")?.value) || 0);
  const change = paid > 0 ? Math.max(0, paid - total) : 0;

  return { subtotal, taxRate, taxAmount, total, paid, change };
}

function renderCart() {
  const cartList = document.getElementById("cartList");
  if (!cartList) return;

  if (cart.length === 0) {
    cartList.innerHTML = `<p class="muted">ဝယ်ယူသည့်စာရင်းထဲတွင် ပစ္စည်းမရှိသေးပါ။</p>`;
  } else {
    cartList.innerHTML = cart.map(item => `
      <div class="cart-item">
        <div>
          <div><strong>${escapeHtml(item.name)}</strong></div>
          <div class="muted">${formatMoney(item.price)} x ${item.qty} = <strong>${formatMoney(item.price * item.qty)}</strong></div>
        </div>
        <div class="qty-controls">
          <button class="btn-sm" onclick="changeQty(${item.id}, -1)">-</button>
          <span>${item.qty}</span>
          <button class="btn-sm" onclick="changeQty(${item.id}, 1)">+</button>
          <button class="btn-danger btn-sm" onclick="removeFromCart(${item.id})">x</button>
        </div>
      </div>
    `).join("");
  }

  const { subtotal, taxAmount, total, change } = getTotals();
  const subEl = document.getElementById("subtotalText");
  const taxEl = document.getElementById("taxAmountText");
  const totEl = document.getElementById("totalText");
  const chgEl = document.getElementById("changeText");
  if (subEl) subEl.textContent = formatMoney(subtotal);
  if (taxEl) taxEl.textContent = formatMoney(taxAmount);
  if (totEl) totEl.textContent = formatMoney(total);
  if (chgEl) chgEl.textContent = formatMoney(change);
}

function openReceiptModal() {
  if (cart.length === 0) {
    alert("ဘောက်ချာထုတ်ရန် ဝယ်ယူသည့်စာရင်းထဲတွင် ပစ္စည်းထည့်ပါ။");
    return;
  }

  for (const item of cart) {
    const prod = products.find(p => p.id === item.id);
    const availableStock = prod ? Math.max(0, Number(prod.stock || 0)) : 0;
    if (availableStock <= 0 || item.qty > availableStock) {
      alert(`${item.name} လက်ကျန် မလုံလောက်ပါ (လက်ကျန်: ${availableStock} ခု)။`);
      return;
    }
  }

  const { subtotal, taxRate, taxAmount, total, paid, change } = getTotals();
  const now = new Date().toLocaleString();

  const lines = [
    "====================================",
    "             POS RECEIPT            ",
    "====================================",
    `Date: ${now}`,
    "------------------------------------",
    ...cart.map(i => `${i.name} x${i.qty}\n  ${formatMoney(i.price)}  ->  ${formatMoney(i.price * i.qty)}`),
    "------------------------------------",
    `Subtotal : ${formatMoney(subtotal)}`,
    `Tax (${taxRate}%) : ${formatMoney(taxAmount)}`,
    `TOTAL    : ${formatMoney(total)}`,
    `Paid     : ${formatMoney(paid)}`,
    `Change   : ${formatMoney(change)}`,
    "====================================",
    "        Thank You! Come Again!       ",
    "===================================="
  ];

  document.getElementById("receiptArea").textContent = lines.join("\n");
  document.getElementById("receiptModal").classList.add("open");
}

function closeReceiptModal() {
  document.getElementById("receiptModal").classList.remove("open");
}

async function completeOrder() {
  if (cart.length === 0) return;

  for (const item of cart) {
    const prod = products.find(p => p.id === item.id);
    const availableStock = prod ? Math.max(0, Number(prod.stock || 0)) : 0;
    if (availableStock <= 0 || item.qty > availableStock) {
      alert(`${item.name} လက်ကျန် မလုံလောက်ပါ (လက်ကျန်: ${availableStock} ခု)။`);
      return;
    }
  }

  const { subtotal, taxRate, taxAmount, total, paid, change } = getTotals();
  const receiptNo = "RCP-" + Date.now();

  const saleRecord = {
    id: Date.now(),
    user_id: currentUser ? currentUser.id : null,
    receipt_no: receiptNo,
    items: cart.map(i => ({ id: i.id, name: i.name, price: i.price, qty: i.qty })),
    subtotal,
    tax_rate: taxRate,
    tax_amount: taxAmount,
    total,
    paid,
    change_amount: change,
    created_at: new Date().toISOString()
  };

  for (const item of cart) {
    const prod = products.find(p => p.id === item.id);
    if (prod) {
      prod.stock = Math.max(0, Number(prod.stock || 0) - item.qty);
      if (currentUser) {
        await sbClient.from("products").update({ stock: prod.stock }).eq("id", prod.id);
      }
    }
  }

  if (currentUser) {
    const { data } = await sbClient
      .from("sales")
      .insert({
        user_id: currentUser.id,
        receipt_no: receiptNo,
        items: saleRecord.items,
        subtotal,
        tax_rate: taxRate,
        tax_amount: taxAmount,
        total,
        paid,
        change_amount: change
      })
      .select()
      .single();
    salesHistory.unshift(data || saleRecord);
  } else {
    salesHistory.unshift(saleRecord);
  }

  saveProductsToStorage();
  renderProducts();
  renderSalesHistory();
  clearCart();
  closeReceiptModal();
}

// --- Sales History & Delete ---
function renderSalesHistory() {
  const tbody = document.getElementById("salesHistoryBody");
  if (!tbody) return;

  if (salesHistory.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="muted">ဘောက်ချာစာရင်း မရှိသေးပါ။</td></tr>`;
    return;
  }

  tbody.innerHTML = salesHistory.map(s => {
    const itemsText = Array.isArray(s.items)
      ? s.items.map(i => `${escapeHtml(i.name)} x${i.qty}`).join(", ")
      : "";
    return `
      <tr>
        <td>${escapeHtml(s.receipt_no || String(s.id))}</td>
        <td>${new Date(s.created_at).toLocaleString()}</td>
        <td>${itemsText}</td>
        <td><strong>${formatMoney(s.total)}</strong></td>
        <td><button class="btn-danger btn-sm" onclick="deleteSale(${s.id})">ဖျက်မည်</button></td>
      </tr>
    `;
  }).join("");
}

async function deleteSale(saleId) {
  if (!confirm("ဤဘောက်ချာကို ဖျက်မှာ သေချာပါသလား?")) return;
  if (currentUser) {
    await sbClient.from("sales").delete().eq("id", saleId);
  }
  salesHistory = salesHistory.filter(s => s.id !== saleId);
  saveProductsToStorage();
  renderSalesHistory();
}

// --- Purchase / Stock-in (Owner Only) ---
function findMatchingProductFromInput(rawVal) {
  const cleaned = String(rawVal || "").trim();
  if (!cleaned) return null;

  const byId = products.find(p => String(p.id) === cleaned);
  if (byId) return byId;

  const byExactName = products.find(p => p.name.trim().toLowerCase() === cleaned.toLowerCase());
  if (byExactName) return byExactName;

  const beforeParen = cleaned.split(" (လက်ကျန်:")[0].trim();
  if (beforeParen) {
    const byDisplayName = products.find(p => p.name.trim().toLowerCase() === beforeParen.toLowerCase());
    if (byDisplayName) return byDisplayName;
  }

  return null;
}

function syncPurchaseSellPriceInput() {
  const input = document.getElementById("purchaseProductSelect");
  const sellInput = document.getElementById("purchaseSellPrice");
  if (!input || !sellInput) return;

  const prod = findMatchingProductFromInput(input.value);
  if (prod) {
    sellInput.value = Number(prod.price || 0);
  }
}

function renderPurchaseOptionsAndHistory() {
  const input = document.getElementById("purchaseProductSelect");
  const datalist = document.getElementById("purchaseProductDatalist");
  const tbody = document.getElementById("purchaseHistoryBody");
  if (!input || !tbody) return;

  if (datalist) {
    datalist.innerHTML = products
      .map(p => `<option value="${escapeHtml(p.name)}">လက်ကျန်: ${Number(p.stock || 0)} | ဈေး: ${Number(p.price || 0).toLocaleString("en-US")}</option>`)
      .join("");
  }

  input.oninput = syncPurchaseSellPriceInput;
  input.onchange = syncPurchaseSellPriceInput;
  syncPurchaseSellPriceInput();

  if (purchaseHistory.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="muted">အဝယ်စာရင်း မရှိသေးပါ။</td></tr>`;
    return;
  }

  tbody.innerHTML = purchaseHistory.map(pu => {
    const currentProd = products.find(p => Number(p.id) === Number(pu.product_id) || p.name === pu.product_name);
    const sellPriceVal = pu.sell_price !== undefined ? pu.sell_price : (currentProd ? currentProd.price : 0);
    return `
      <tr>
        <td>${new Date(pu.created_at).toLocaleString()}</td>
        <td>${escapeHtml(pu.product_name)}</td>
        <td>${Number(pu.qty)}</td>
        <td>${formatMoney(pu.unit_cost)}</td>
        <td>${formatMoney(sellPriceVal)}</td>
        <td><strong>${formatMoney(pu.total_cost)}</strong></td>
        <td>
          <div class="price-edit-group">
            <button class="btn-sm" onclick="editPurchasePrices(${pu.id})">ဝယ်/ရောင်းပြင်</button>
          </div>
        </td>
      </tr>
    `;
  }).join("");
}

async function editPurchasePrices(purchaseId) {
  const savedRole = localStorage.getItem(ROLE_KEY);
  if (savedRole === "owner" || savedRole === "staff") {
    currentRole = savedRole;
  }
  if (currentRole !== "owner") {
    alert("အဝယ်/ရောင်းဈေး ပြင်ခွင့်ကို Owner သာ ရရှိပါသည်။");
    return;
  }

  const record = purchaseHistory.find(pu => Number(pu.id) === Number(purchaseId));
  if (!record) return;

  const currentProd = products.find(p => Number(p.id) === Number(record.product_id) || p.name === record.product_name);
  const oldSellPrice = record.sell_price !== undefined ? record.sell_price : (currentProd ? currentProd.price : 0);

  const costInput = prompt(`${record.product_name} (အရေအတွက်: ${record.qty}) အတွက် ဝယ်ဈေးအသစ် ရိုက်ထည့်ပါ:`, String(record.unit_cost || 0));
  if (costInput === null) return;
  const newUnitCost = parseFloat(costInput);
  if (isNaN(newUnitCost) || newUnitCost < 0) {
    alert("မှန်ကန်သော ဝယ်ဈေး ရိုက်ထည့်ပါ။");
    return;
  }

  const sellInput = prompt(`${record.product_name} အတွက် ရောင်းဈေးအသစ် ရိုက်ထည့်ပါ:`, String(oldSellPrice || 0));
  if (sellInput === null) return;
  const newSellPrice = parseFloat(sellInput);
  if (isNaN(newSellPrice) || newSellPrice < 0) {
    alert("မှန်ကန်သော ရောင်းဈေး ရိုက်ထည့်ပါ။");
    return;
  }

  const newTotalCost = Number(record.qty || 0) * newUnitCost;
  record.unit_cost = newUnitCost;
  record.sell_price = newSellPrice;
  record.total_cost = newTotalCost;

  if (currentProd) {
    currentProd.price = newSellPrice;
    const cartItem = cart.find(c => Number(c.id) === Number(currentProd.id));
    if (cartItem) {
      cartItem.price = newSellPrice;
    }
    if (currentUser) {
      await sbClient
        .from("products")
        .update({ price: newSellPrice, updated_at: new Date().toISOString() })
        .eq("id", currentProd.id);
    }
  }

  if (currentUser && record.id) {
    await sbClient
      .from("purchases")
      .update({ unit_cost: newUnitCost, sell_price: newSellPrice, total_cost: newTotalCost })
      .eq("id", record.id);
  }

  saveProductsToStorage();
  renderProducts();
  if (typeof renderCart === "function") {
    renderCart();
  }
  renderPurchaseOptionsAndHistory();
  alert("ဝယ်ဈေးနှင့် ရောင်းဈေး ပြင်ပြီးပါပြီ။");
}

async function addPurchaseRecord() {
  const savedRole = localStorage.getItem(ROLE_KEY);
  if (savedRole === "owner" || savedRole === "staff") {
    currentRole = savedRole;
  }

  if (currentRole !== "owner") {
    alert("အဝယ်စာရင်း ထည့်သွင်းခွင့်ကို Owner သာ ရရှိပါသည်။");
    return;
  }

  const rawInputVal = (document.getElementById("purchaseProductSelect")?.value || "").trim();
  const qty = parseFloat(document.getElementById("purchaseQty")?.value) || 0;
  const unitCost = parseFloat(document.getElementById("purchaseUnitCost")?.value) || 0;
  const rawSellVal = document.getElementById("purchaseSellPrice")?.value;
  const sellPrice = rawSellVal !== undefined && rawSellVal !== "" ? parseFloat(rawSellVal) : null;

  if (!rawInputVal || qty <= 0) {
    alert("ပစ္စည်းအမည်နှင့် မှန်ကန်သော အရေအတွက်ကို ထည့်ပေးပါ။");
    return;
  }

  if (sellPrice !== null && (isNaN(sellPrice) || sellPrice < 0)) {
    alert("မှန်ကန်သော ရောင်းဈေးကို ထည့်ပေးပါ။");
    return;
  }

  let prod = findMatchingProductFromInput(rawInputVal);
  let isNewProduct = false;

  if (!prod) {
    isNewProduct = true;
    const initialPrice = sellPrice !== null ? sellPrice : 0;
    if (currentUser) {
      const { data } = await sbClient
        .from("products")
        .insert({ user_id: currentUser.id, name: rawInputVal, price: initialPrice, stock: 0 })
        .select()
        .single();
      prod = data || {
        id: Date.now(),
        name: rawInputVal,
        price: initialPrice,
        stock: 0
      };
      products.push(prod);
    } else {
      const nextId = products.length ? Math.max(...products.map(p => Number(p.id) || 0)) + 1 : 1;
      prod = { id: nextId, name: rawInputVal, price: initialPrice, stock: 0 };
      products.push(prod);
    }
  }

  const totalCost = qty * unitCost;
  prod.stock = Number(prod.stock || 0) + qty;
  if (sellPrice !== null) {
    prod.price = sellPrice;
    const cartItem = cart.find(c => Number(c.id) === Number(prod.id));
    if (cartItem) {
      cartItem.price = sellPrice;
    }
  }

  const finalSellPrice = Number(prod.price || 0);

  if (currentUser) {
    const prodUpdate = { stock: prod.stock };
    if (sellPrice !== null) {
      prodUpdate.price = sellPrice;
      prodUpdate.updated_at = new Date().toISOString();
    }
    await sbClient.from("products").update(prodUpdate).eq("id", prod.id);

    const { data } = await sbClient
      .from("purchases")
      .insert({
        user_id: currentUser.id,
        product_id: prod.id,
        product_name: prod.name,
        qty,
        unit_cost: unitCost,
        sell_price: finalSellPrice,
        total_cost: totalCost
      })
      .select()
      .single();

    purchaseHistory.unshift(data || {
      id: Date.now(),
      product_id: prod.id,
      product_name: prod.name,
      qty,
      unit_cost: unitCost,
      sell_price: finalSellPrice,
      total_cost: totalCost,
      created_at: new Date().toISOString()
    });
  } else {
    purchaseHistory.unshift({
      id: Date.now(),
      product_id: prod.id,
      product_name: prod.name,
      qty,
      unit_cost: unitCost,
      sell_price: finalSellPrice,
      total_cost: totalCost,
      created_at: new Date().toISOString()
    });
  }

  saveProductsToStorage();
  renderProducts();
  if (typeof renderCart === "function") {
    renderCart();
  }
  renderPurchaseOptionsAndHistory();

  const prodInputEl = document.getElementById("purchaseProductSelect");
  const qtyEl = document.getElementById("purchaseQty");
  if (prodInputEl) prodInputEl.value = "";
  if (qtyEl) qtyEl.value = "1";

  alert(
    isNewProduct
      ? `ပစ္စည်းသစ် "${prod.name}" ကို ထည့်သွင်းပြီး အဝယ်စာရင်းနှင့် လက်ကျန် သိမ်းပြီးပါပြီ။`
      : "အဝယ်စာရင်း၊ လက်ကျန်နှင့် ရောင်းဈေး အပ်ဒိတ်ပြီးပါပြီ။"
  );
}

window.handlePurchaseSubmit = addPurchaseRecord;

renderProducts();
renderCart();
renderPurchaseOptionsAndHistory();

(async function initApp() {
  try {
    const { data } = await sbClient.auth.getSession();
    if (data && data.session && data.session.user) {
      await onAuthenticated(data.session.user);
    }
  } catch {
    setSyncStatus("Local Mode");
  }
})();