import { useEffect, useMemo, useRef, useState } from "react";

/* ============================== Constants ============================== */
const STORAGE_KEY = 'stocklite_data_v1';
const DATA_VERSION = 1;
const CASH_CUSTOMER_ID = 'cust_cash_default';
const PAYMENT_METHODS = ['Cash','Bank Transfer','JazzCash','Easypaisa','Cheque','Other'];

/* ============================== Helpers ============================== */
function uid(prefix){
  return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2,8);
}
function nowIso(){ return new Date().toISOString(); }
function round2(n){ return Math.round((Number(n)+Number.EPSILON) * 100) / 100; }
function deepClone(obj){ return JSON.parse(JSON.stringify(obj)); }
function todayInputValue(){ return new Date().toISOString().slice(0,10); }

function formatDate(iso){
  if(!iso) return '—';
  const d = new Date(iso);
  if(isNaN(d)) return '—';
  return d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'});
}
function formatDateTime(iso){
  if(!iso) return '—';
  const d = new Date(iso);
  if(isNaN(d)) return '—';
  return d.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}) + ', ' +
    d.toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'});
}
function formatPKR(amount){
  const n = Math.round(Number(amount) || 0);
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  let str = String(abs);
  let lastThree = str.slice(-3);
  let rest = str.slice(0, -3);
  if(rest !== ''){
    rest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    lastThree = ',' + lastThree;
  }
  return sign + 'Rs ' + rest + lastThree;
}

/* ============================== Storage ============================== */
function createDefaultData(){
  return {
    version: DATA_VERSION,
    products: [],
    customers: [{
      id: CASH_CUSTOMER_ID, shopName:'Cash Customer', ownerName:'Walk-in', mobile:'', address:'',
      openingBalance:0, pendingBalance:0, active:true, createdAt: nowIso(), isDefault:true
    }],
    sales: [], saleItems: [], payments: [], stockMovements: [],
    settings: { businessName: 'StockLite' }
  };
}
function validateDataShape(d){
  if(!d || typeof d !== 'object') return false;
  const keys = ['products','customers','sales','saleItems','payments','stockMovements'];
  return keys.every(k => Array.isArray(d[k]));
}
function loadData(){
  try{
    const raw = localStorage.getItem(STORAGE_KEY);
    if(!raw){ const fresh = createDefaultData(); saveData(fresh); return fresh; }
    const parsed = JSON.parse(raw);
    if(!validateDataShape(parsed)){ const fresh = createDefaultData(); saveData(fresh); return fresh; }
    if(!parsed.customers.some(c=>c.id===CASH_CUSTOMER_ID)){
      parsed.customers.unshift({
        id: CASH_CUSTOMER_ID, shopName:'Cash Customer', ownerName:'Walk-in', mobile:'', address:'',
        openingBalance:0, pendingBalance:0, active:true, createdAt: nowIso(), isDefault:true
      });
    }
    return parsed;
  }catch(e){
    const fresh = createDefaultData(); saveData(fresh); return fresh;
  }
}
function saveData(data){
  try{ localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); }
  catch(e){ console.error('Failed to save StockLite data', e); }
}
function nextInvoiceNumber(data){
  let n = data.sales.length + 1;
  const existing = new Set(data.sales.map(s=>s.invoiceNumber));
  let num = 'INV-' + String(n).padStart(5,'0');
  while(existing.has(num)){ n++; num = 'INV-' + String(n).padStart(5,'0'); }
  return num;
}
function nextReceiptNumber(data){
  let n = data.payments.length + 1;
  const existing = new Set(data.payments.map(p=>p.receiptNumber));
  let num = 'RCT-' + String(n).padStart(5,'0');
  while(existing.has(num)){ n++; num = 'RCT-' + String(n).padStart(5,'0'); }
  return num;
}

/* ============================== Mutations ============================== */
function addProduct(data, payload){
  const name = (payload.name||'').trim();
  if(!name) throw new Error('Product name is required.');
  const salePrice = Number(payload.salePrice);
  if(!Number.isFinite(salePrice) || salePrice < 0) throw new Error('Sale price cannot be negative.');
  const openingStock = Number(payload.stock);
  if(!Number.isFinite(openingStock) || openingStock < 0) throw new Error('Stock cannot be negative.');
  const lowStockLimit = Number(payload.lowStockLimit);
  if(!Number.isFinite(lowStockLimit) || lowStockLimit < 0) throw new Error('Low-stock limit cannot be negative.');

  const newData = deepClone(data);
  const timestamp = nowIso();
  const product = { id: uid('prod'), name, salePrice: round2(salePrice), stock: openingStock,
    lowStockLimit, active:true, createdAt: timestamp };
  newData.products.push(product);
  if(openingStock > 0){
    newData.stockMovements.push({ id: uid('mv'), productId: product.id, productName: product.name,
      type:'Opening Stock', quantity: openingStock, previousStock: 0, newStock: openingStock,
      date: timestamp, note:'Initial stock on product creation' });
  }
  return newData;
}
function editProduct(data, id, payload){
  const name = (payload.name||'').trim();
  if(!name) throw new Error('Product name is required.');
  const salePrice = Number(payload.salePrice);
  if(!Number.isFinite(salePrice) || salePrice < 0) throw new Error('Sale price cannot be negative.');
  const lowStockLimit = Number(payload.lowStockLimit);
  if(!Number.isFinite(lowStockLimit) || lowStockLimit < 0) throw new Error('Low-stock limit cannot be negative.');
  const newData = deepClone(data);
  const product = newData.products.find(p=>p.id===id);
  if(!product) throw new Error('Product not found.');
  product.name = name; product.salePrice = round2(salePrice); product.lowStockLimit = lowStockLimit;
  return newData;
}
function adjustStock(data, id, type, quantity, note){
  const qty = Number(quantity);
  if(!Number.isFinite(qty) || qty <= 0) throw new Error('Enter a quantity greater than zero.');
  const newData = deepClone(data);
  const product = newData.products.find(p=>p.id===id);
  if(!product) throw new Error('Product not found.');
  const prevStock = product.stock;
  const timestamp = nowIso();
  if(type === 'add'){
    product.stock = round2(prevStock + qty);
    newData.stockMovements.push({id:uid('mv'), productId:product.id, productName:product.name, type:'Stock Added',
      quantity: qty, previousStock: prevStock, newStock: product.stock, date: timestamp, note: note||''});
  }else{
    if(qty > prevStock) throw new Error('Cannot reduce more than the available stock (' + prevStock + ').');
    product.stock = round2(prevStock - qty);
    newData.stockMovements.push({id:uid('mv'), productId:product.id, productName:product.name, type:'Manual Reduction',
      quantity: -qty, previousStock: prevStock, newStock: product.stock, date: timestamp, note: note||''});
  }
  return newData;
}
function toggleProductActive(data, id, active){
  const newData = deepClone(data);
  const product = newData.products.find(p=>p.id===id);
  if(!product) throw new Error('Product not found.');
  product.active = active;
  return newData;
}
function addCustomer(data, payload){
  const shopName = (payload.shopName||'').trim();
  if(!shopName) throw new Error('Shop name is required.');
  const opening = Number(payload.openingBalance) || 0;
  if(opening < 0) throw new Error('Opening balance cannot be negative.');
  const newData = deepClone(data);
  const customer = { id: uid('cust'), shopName, ownerName:(payload.ownerName||'').trim(),
    mobile:(payload.mobile||'').trim(), address:(payload.address||'').trim(),
    openingBalance: round2(opening), pendingBalance: round2(opening), active:true, createdAt: nowIso() };
  newData.customers.push(customer);
  return newData;
}
function editCustomer(data, id, payload){
  const shopName = (payload.shopName||'').trim();
  if(!shopName) throw new Error('Shop name is required.');
  const opening = Number(payload.openingBalance) || 0;
  if(opening < 0) throw new Error('Opening balance cannot be negative.');
  const newData = deepClone(data);
  const customer = newData.customers.find(c=>c.id===id);
  if(!customer) throw new Error('Customer not found.');
  const delta = round2(opening - customer.openingBalance);
  customer.shopName = shopName;
  customer.ownerName = (payload.ownerName||'').trim();
  customer.mobile = (payload.mobile||'').trim();
  customer.address = (payload.address||'').trim();
  customer.openingBalance = round2(opening);
  customer.pendingBalance = round2(customer.pendingBalance + delta);
  return newData;
}
function toggleCustomerActive(data, id, active){
  const newData = deepClone(data);
  const customer = newData.customers.find(c=>c.id===id);
  if(!customer) throw new Error('Customer not found.');
  if(customer.isDefault && !active) throw new Error('The default Cash Customer cannot be deactivated.');
  customer.active = active;
  return newData;
}
function createSale(data, payload){
  const customer = data.customers.find(c=>c.id===payload.customerId);
  if(!customer) throw new Error('Please select a customer.');
  if(!customer.active) throw new Error('Cannot sell to an inactive customer.');
  const items = (payload.items||[]).filter(it => it.productId);
  if(items.length === 0) throw new Error('Add at least one product to the sale.');

  const qtyByProduct = {};
  for(const it of items){
    const product = data.products.find(p=>p.id===it.productId);
    if(!product) throw new Error('A selected product could not be found.');
    if(!product.active) throw new Error(product.name + ' is inactive and cannot be sold.');
    const qty = Number(it.qty);
    if(!Number.isFinite(qty) || qty <= 0) throw new Error('Enter a valid quantity for ' + product.name + '.');
    const price = Number(it.price);
    if(!Number.isFinite(price) || price < 0) throw new Error('Enter a valid price for ' + product.name + '.');
    qtyByProduct[it.productId] = (qtyByProduct[it.productId]||0) + qty;
  }
  for(const pid in qtyByProduct){
    const product = data.products.find(p=>p.id===pid);
    if(qtyByProduct[pid] > product.stock){
      throw new Error('Not enough stock for ' + product.name + '. Available: ' + product.stock + ', requested: ' + qtyByProduct[pid] + '.');
    }
  }
  const totalBill = round2(items.reduce((sum,it)=> sum + Number(it.qty)*Number(it.price), 0));
  const paidAmount = Number(payload.paidAmount);
  if(!Number.isFinite(paidAmount) || paidAmount < 0) throw new Error('Enter a valid paid amount.');
  if(round2(paidAmount) > totalBill) throw new Error('Paid amount cannot exceed the total bill.');
  const remaining = round2(totalBill - paidAmount);
  let status = 'Partial';
  if(remaining <= 0) status = 'Paid';
  else if(paidAmount <= 0) status = 'Credit';

  const newData = deepClone(data);
  const newCustomer = newData.customers.find(c=>c.id===payload.customerId);
  const invoiceNumber = nextInvoiceNumber(newData);
  const saleId = uid('sale');
  const timestamp = nowIso();

  const saleItemsRecords = items.map(it=>{
    const product = newData.products.find(p=>p.id===it.productId);
    const qty = Number(it.qty), price = Number(it.price);
    return { id: uid('item'), saleId, invoiceNumber, productId: product.id, productName: product.name,
      price: round2(price), qty, lineTotal: round2(qty*price) };
  });

  for(const pid in qtyByProduct){
    const product = newData.products.find(p=>p.id===pid);
    const prevStock = product.stock;
    product.stock = round2(product.stock - qtyByProduct[pid]);
    newData.stockMovements.push({ id: uid('mv'), productId: product.id, productName: product.name, type:'Sale',
      quantity: -qtyByProduct[pid], previousStock: prevStock, newStock: product.stock, date: timestamp,
      note: 'Sale ' + invoiceNumber });
  }

  newCustomer.pendingBalance = round2(newCustomer.pendingBalance + remaining);

  const sale = { id: saleId, invoiceNumber, customerId: payload.customerId, customerName: newCustomer.shopName,
    date: timestamp, totalBill, paidAmount: round2(paidAmount), remaining, status, note: payload.note || '', createdAt: timestamp };
  newData.sales.push(sale);
  newData.saleItems.push(...saleItemsRecords);

  return { data: newData, sale };
}
function createPayment(data, payload){
  const customer = data.customers.find(c=>c.id===payload.customerId);
  if(!customer) throw new Error('Please select a customer.');
  const amount = Number(payload.amount);
  if(!Number.isFinite(amount) || amount <= 0) throw new Error('Enter a payment amount greater than zero.');
  if(round2(amount) > customer.pendingBalance) throw new Error('Payment cannot exceed the pending balance of ' + formatPKR(customer.pendingBalance) + '.');
  if(!payload.date) throw new Error('Select a payment date.');

  const newData = deepClone(data);
  const newCustomer = newData.customers.find(c=>c.id===payload.customerId);
  const receiptNumber = nextReceiptNumber(newData);
  const payment = { id: uid('pay'), receiptNumber, customerId: payload.customerId, customerName: newCustomer.shopName,
    amount: round2(amount), date: payload.date, method: payload.method || 'Cash', note: payload.note || '', createdAt: nowIso() };
  newCustomer.pendingBalance = round2(newCustomer.pendingBalance - amount);
  newData.payments.push(payment);
  return { data: newData, payment };
}
function loadDemoData(){
  let data = createDefaultData();
  const timestamp = nowIso();
  const demoProducts = [
    {name:'Sunflower Cooking Oil 5L', salePrice:2800, stock:40, lowStockLimit:10},
    {name:'Basmati Rice 10kg Bag', salePrice:3200, stock:25, lowStockLimit:8},
    {name:'Tea Whitener 400g', salePrice:650, stock:6, lowStockLimit:10},
    {name:'Detergent Powder 1kg', salePrice:420, stock:4, lowStockLimit:10},
    {name:'Biscuits Family Pack', salePrice:180, stock:90, lowStockLimit:20},
  ];
  const productIds = [];
  demoProducts.forEach(p=>{
    const product = {id:uid('prod'), name:p.name, salePrice:p.salePrice, stock:p.stock, lowStockLimit:p.lowStockLimit, active:true, createdAt:timestamp};
    data.products.push(product);
    data.stockMovements.push({id:uid('mv'), productId:product.id, productName:product.name, type:'Opening Stock',
      quantity:p.stock, previousStock:0, newStock:p.stock, date:timestamp, note:'Demo data'});
    productIds.push(product.id);
  });
  const demoCustomers = [
    {shopName:'Al-Madina General Store', ownerName:'Tariq Mahmood', mobile:'0300-1234567', address:'Main Bazaar, Lahore', openingBalance:1500},
    {shopName:'Khan Traders', ownerName:'Imran Khan', mobile:'0321-9876543', address:'GT Road, Gujranwala', openingBalance:0},
    {shopName:'City Mart', ownerName:'Sana Fatima', mobile:'0333-4567890', address:'Model Town, Lahore', openingBalance:0},
  ];
  const customerIds = [];
  demoCustomers.forEach(c=>{
    const customer = {id:uid('cust'), shopName:c.shopName, ownerName:c.ownerName, mobile:c.mobile, address:c.address,
      openingBalance:c.openingBalance, pendingBalance:c.openingBalance, active:true, createdAt:timestamp};
    data.customers.push(customer);
    customerIds.push(customer.id);
  });
  const cashId = data.customers.find(c=>c.isDefault).id;

  let res = createSale(data, {customerId:cashId, items:[{productId:productIds[4], qty:5, price:demoProducts[4].salePrice}],
    paidAmount: 5*demoProducts[4].salePrice, note:'Walk-in demo sale'});
  data = res.data;

  res = createSale(data, {customerId:customerIds[0], items:[
      {productId:productIds[0], qty:3, price:demoProducts[0].salePrice},
      {productId:productIds[1], qty:2, price:demoProducts[1].salePrice}
    ], paidAmount:0, note:'Credit sale demo'});
  data = res.data;

  const totalPartial = 4*demoProducts[2].salePrice;
  res = createSale(data, {customerId:customerIds[1], items:[{productId:productIds[2], qty:4, price:demoProducts[2].salePrice}],
    paidAmount: Math.round(totalPartial/2), note:'Partial payment demo'});
  data = res.data;

  let payRes = createPayment(data, {customerId:customerIds[0], amount:1000, date: todayInputValue(), method:'Cash', note:'Partial recovery'});
  data = payRes.data;

  payRes = createPayment(data, {customerId:customerIds[1], amount: Math.round(totalPartial/4), date: todayInputValue(), method:'JazzCash', note:'Installment'});
  data = payRes.data;

  return data;
}
function restoreFromJSON(jsonText){
  let parsed;
  try{ parsed = JSON.parse(jsonText); }catch(e){ throw new Error('This file is not valid JSON.'); }
  const requiredArrays = ['products','customers','sales','saleItems','payments','stockMovements'];
  const hasAll = requiredArrays.every(k => Array.isArray(parsed[k]));
  if(!hasAll) throw new Error('This does not look like a StockLite backup file.');
  const newData = {
    version: DATA_VERSION, products: parsed.products, customers: parsed.customers, sales: parsed.sales,
    saleItems: parsed.saleItems, payments: parsed.payments, stockMovements: parsed.stockMovements,
    settings: parsed.settings || {businessName:'StockLite'}
  };
  if(!newData.customers.some(c=>c.isDefault)){
    newData.customers.unshift({ id: CASH_CUSTOMER_ID, shopName:'Cash Customer', ownerName:'Walk-in', mobile:'', address:'',
      openingBalance:0, pendingBalance:0, active:true, createdAt: nowIso(), isDefault:true });
  }
  return newData;
}

/* ============================== CSV / Export ============================== */
function toCSVValue(v){
  if(v === null || v === undefined) return '';
  let s = String(v);
  if(/[",\n]/.test(s)) s = '"' + s.replace(/"/g,'""') + '"';
  return s;
}
function arrayToCSV(headers, rows){
  const lines = [headers.map(toCSVValue).join(',')];
  rows.forEach(r => lines.push(r.map(toCSVValue).join(',')));
  return '\uFEFF' + lines.join('\r\n');
}
function downloadFile(filename, content, mime){
  const blob = new Blob([content], {type: mime});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(()=>URL.revokeObjectURL(url), 1000);
}
function exportProductsCSV(data){
  const headers = ['ID','Name','Sale Price','Current Stock','Low Stock Limit','Status','Created Date'];
  const rows = data.products.map(p=>[p.id,p.name,p.salePrice,p.stock,p.lowStockLimit,p.active?'Active':'Inactive',formatDate(p.createdAt)]);
  downloadFile('stocklite-products-'+Date.now()+'.csv', arrayToCSV(headers,rows), 'text/csv;charset=utf-8;');
}
function exportCustomersCSV(data){
  const headers = ['ID','Shop Name','Owner Name','Mobile','Address','Opening Balance','Pending Balance','Status','Created Date'];
  const rows = data.customers.map(c=>[c.id,c.shopName,c.ownerName,c.mobile,c.address,c.openingBalance,c.pendingBalance,c.active?'Active':'Inactive',formatDate(c.createdAt)]);
  downloadFile('stocklite-customers-'+Date.now()+'.csv', arrayToCSV(headers,rows), 'text/csv;charset=utf-8;');
}
function exportSalesCSV(data){
  const headers = ['Invoice Number','Date','Customer','Total Bill','Paid Amount','Remaining','Status','Note'];
  const rows = data.sales.map(s=>[s.invoiceNumber, formatDateTime(s.date), s.customerName, s.totalBill, s.paidAmount, s.remaining, s.status, s.note]);
  downloadFile('stocklite-sales-'+Date.now()+'.csv', arrayToCSV(headers,rows), 'text/csv;charset=utf-8;');
}
function exportSaleItemsCSV(data){
  const headers = ['Invoice Number','Product','Quantity','Price','Line Total'];
  const rows = data.saleItems.map(i=>[i.invoiceNumber, i.productName, i.qty, i.price, i.lineTotal]);
  downloadFile('stocklite-sale-items-'+Date.now()+'.csv', arrayToCSV(headers,rows), 'text/csv;charset=utf-8;');
}
function exportPaymentsCSV(data){
  const headers = ['Receipt Number','Date','Customer','Amount','Method','Note'];
  const rows = data.payments.map(p=>[p.receiptNumber, formatDate(p.date), p.customerName, p.amount, p.method, p.note]);
  downloadFile('stocklite-payments-'+Date.now()+'.csv', arrayToCSV(headers,rows), 'text/csv;charset=utf-8;');
}
function exportStockMovementsCSV(data){
  const headers = ['Date','Product','Type','Quantity','Previous Stock','New Stock','Note'];
  const rows = data.stockMovements.map(m=>[formatDateTime(m.date), m.productName, m.type, m.quantity, m.previousStock, m.newStock, m.note]);
  downloadFile('stocklite-stock-movements-'+Date.now()+'.csv', arrayToCSV(headers,rows), 'text/csv;charset=utf-8;');
}
function exportJSONBackup(data){
  const payload = {
    exportDate: nowIso(), dataVersion: data.version, products: data.products, customers: data.customers,
    sales: data.sales, saleItems: data.saleItems, payments: data.payments, stockMovements: data.stockMovements,
    settings: data.settings
  };
  downloadFile('stocklite-backup-'+Date.now()+'.json', JSON.stringify(payload,null,2), 'application/json');
}

/* ============================== Dashboard calc ============================== */
function computeDashboard(data){
  const totalProducts = data.products.length;
  const totalStockUnits = data.products.reduce((s,p)=>s+p.stock,0);
  const todayStr = new Date().toDateString();
  const todaysSales = data.sales.filter(s=> new Date(s.date).toDateString()===todayStr);
  const todaysSalesTotal = todaysSales.reduce((s,x)=>s+x.totalBill,0);
  const totalSales = data.sales.reduce((s,x)=>s+x.totalBill,0);
  const totalReceived = data.sales.reduce((s,x)=>s+x.paidAmount,0) + data.payments.reduce((s,x)=>s+x.amount,0);
  const totalPending = data.customers.reduce((s,c)=>s+c.pendingBalance,0);
  const lowStockProducts = data.products.filter(p=>p.active && p.stock<=p.lowStockLimit);
  const recentSales = [...data.sales].sort((a,b)=> new Date(b.date)-new Date(a.date)).slice(0,6);
  const topPending = [...data.customers].filter(c=>c.pendingBalance>0).sort((a,b)=>b.pendingBalance-a.pendingBalance).slice(0,6);
  return { totalProducts, totalStockUnits, todaysSalesCount: todaysSales.length, todaysSalesTotal,
    totalSalesCount: data.sales.length, totalSales, totalReceived, totalPending,
    lowStockCount: lowStockProducts.length, lowStockProducts, recentSales, topPending };
}

/* ============================== Small shared UI ============================== */
function Icon({name, size=17}){
  const s = size;
  const common = {width:s, height:s, viewBox:'0 0 24 24', fill:'none', stroke:'currentColor', strokeWidth:'2', strokeLinecap:'round', strokeLinejoin:'round'};
  switch(name){
    case 'dashboard': return <svg {...common}><rect x="3" y="3" width="7" height="9"/><rect x="14" y="3" width="7" height="5"/><rect x="14" y="12" width="7" height="9"/><rect x="3" y="16" width="7" height="5"/></svg>;
    case 'products': return <svg {...common}><path d="M21 8 12 3 3 8v8l9 5 9-5V8Z"/><path d="M3 8l9 5 9-5"/><path d="M12 13v8"/></svg>;
    case 'customers': return <svg {...common}><circle cx="9" cy="8" r="3.2"/><path d="M2.5 20c0-3.5 3-6 6.5-6s6.5 2.5 6.5 6"/><circle cx="17.5" cy="8.5" r="2.4"/><path d="M15.8 14.3c2.7.3 4.7 2.5 4.7 5.7"/></svg>;
    case 'sale': return <svg {...common}><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2 3h2.4l2.3 12.2a2 2 0 0 0 2 1.6h8.4a2 2 0 0 0 2-1.6L21 7H6"/></svg>;
    case 'payments': return <svg {...common}><rect x="2.5" y="5.5" width="19" height="13" rx="2"/><path d="M2.5 10h19"/><path d="M6 15h4"/></svg>;
    case 'history': return <svg {...common}><path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 4v5h5"/><path d="M12 7v5l3.5 2"/></svg>;
    case 'reports': return <svg {...common}><path d="M4 20V10"/><path d="M11 20V4"/><path d="M18 20v-7"/></svg>;
    case 'backup': return <svg {...common}><path d="M12 3v11"/><path d="m7.5 10 4.5 4.5L16.5 10"/><path d="M4 17.5V19a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1.5"/></svg>;
    case 'plus': return <svg {...common}><path d="M12 5v14M5 12h14"/></svg>;
    case 'search': return <svg {...common}><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>;
    case 'close': return <svg {...common}><path d="M18 6 6 18M6 6l12 12"/></svg>;
    default: return null;
  }
}
function EmptyState({title, message, actionLabel, onAction, icon}){
  return (
    <div className="empty-state">
      <div className="icon">{icon || '—'}</div>
      <h4>{title}</h4>
      <p>{message}</p>
      {actionLabel && <button className="btn btn-primary" onClick={onAction}><Icon name="plus" size={15}/>{actionLabel}</button>}
    </div>
  );
}
function Modal({title, onClose, children, wide}){
  return (
    <div className="modal-overlay" onClick={(e)=>{ if(e.target===e.currentTarget) onClose(); }}>
      <div className={"modal-panel" + (wide ? " wide" : "")}>
        <div className="modal-header">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" size={16}/></button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}
function StatusBadge({status}){
  const map = {
    Paid:'badge-green', Partial:'badge-amber', Credit:'badge-red',
    Active:'badge-green', Inactive:'badge-gray', ok:'badge-green', low:'badge-amber', out:'badge-red'
  };
  const label = {ok:'In stock', low:'Low stock', out:'Out of stock'}[status] || status;
  return <span className={"badge " + (map[status]||'badge-gray')}>{label}</span>;
}
function Toasts({toasts, remove}){
  return (
    <div className="toast-stack">
      {toasts.map(t => (
        <div key={t.id} className={"toast " + t.type} onClick={()=>remove(t.id)}>{t.message}</div>
      ))}
    </div>
  );
}

/* ============================== Dashboard ============================== */
function Dashboard({data, setView}){
  const d = useMemo(()=>computeDashboard(data), [data]);
  return (
    <div>
      <div className="grid-cards">
        <div className="stat-card"><div className="stat-label">Total Products</div><div className="stat-value blue">{d.totalProducts}</div></div>
        <div className="stat-card"><div className="stat-label">Total Stock Units</div><div className="stat-value blue">{d.totalStockUnits}</div></div>
        <div className="stat-card"><div className="stat-label">Today's Sales</div><div className="stat-value green">{formatPKR(d.todaysSalesTotal)}</div><div className="stat-sub">{d.todaysSalesCount} invoice(s)</div></div>
        <div className="stat-card"><div className="stat-label">Total Sales</div><div className="stat-value">{formatPKR(d.totalSales)}</div><div className="stat-sub">{d.totalSalesCount} invoice(s) all time</div></div>
        <div className="stat-card"><div className="stat-label">Total Received</div><div className="stat-value green">{formatPKR(d.totalReceived)}</div></div>
        <div className="stat-card"><div className="stat-label">Total Pending</div><div className="stat-value red">{formatPKR(d.totalPending)}</div></div>
        <div className="stat-card"><div className="stat-label">Low Stock Items</div><div className="stat-value amber">{d.lowStockCount}</div></div>
      </div>

      <div className="two-col">
        <div className="card card-pad">
          <div className="section-title">Recent Sales</div>
          {d.recentSales.length === 0 ? <EmptyState title="No sales yet" message="Record your first sale to see it here." actionLabel="New Sale" onAction={()=>setView('sale')}/> : (
            <div className="table-wrap"><table>
              <thead><tr><th>Invoice</th><th>Customer</th><th className="num">Total</th><th>Status</th><th>Date</th></tr></thead>
              <tbody>
                {d.recentSales.map(s=>(
                  <tr key={s.id}><td>{s.invoiceNumber}</td><td>{s.customerName}</td><td className="num">{formatPKR(s.totalBill)}</td>
                  <td><StatusBadge status={s.status}/></td><td>{formatDate(s.date)}</td></tr>
                ))}
              </tbody>
            </table></div>
          )}
        </div>
        <div className="card card-pad">
          <div className="section-title">Highest Pending Balances</div>
          {d.topPending.length === 0 ? <EmptyState title="All clear" message="No customers currently owe a balance."/> : (
            <div className="kv-list">
              {d.topPending.map(c=>(
                <div className="kv-row" key={c.id}><span className="k">{c.shopName}</span><span className="v" style={{color:'var(--red)'}}>{formatPKR(c.pendingBalance)}</span></div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="divider"></div>
      <div className="card card-pad">
        <div className="section-title">Low-Stock Products</div>
        {d.lowStockProducts.length === 0 ? <EmptyState title="Stock levels look healthy" message="No active products are at or below their low-stock limit."/> : (
          <div className="table-wrap"><table>
            <thead><tr><th>Product</th><th className="num">Current Stock</th><th className="num">Low-Stock Limit</th><th>Status</th></tr></thead>
            <tbody>
              {d.lowStockProducts.map(p=>(
                <tr key={p.id}><td>{p.name}</td><td className="num">{p.stock}</td><td className="num">{p.lowStockLimit}</td>
                <td><StatusBadge status={p.stock<=0?'out':'low'}/></td></tr>
              ))}
            </tbody>
          </table></div>
        )}
      </div>
    </div>
  );
}

/* ============================== Products ============================== */
function ProductFormFields({form, setForm, errors, editing}){
  return (
    <div>
      <div className="field">
        <label htmlFor="p-name">Product Name</label>
        <input id="p-name" type="text" value={form.name} onChange={e=>setForm({...form,name:e.target.value})} placeholder="e.g. Sunflower Cooking Oil 5L"/>
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor="p-price">Sale Price (PKR)</label>
          <input id="p-price" type="number" min="0" step="any" value={form.salePrice} onChange={e=>setForm({...form,salePrice:e.target.value})}/>
        </div>
        {!editing && (
          <div className="field">
            <label htmlFor="p-stock">Opening Stock</label>
            <input id="p-stock" type="number" min="0" step="any" value={form.stock} onChange={e=>setForm({...form,stock:e.target.value})}/>
          </div>
        )}
      </div>
      <div className="field">
        <label htmlFor="p-low">Low-Stock Limit</label>
        <input id="p-low" type="number" min="0" step="any" value={form.lowStockLimit} onChange={e=>setForm({...form,lowStockLimit:e.target.value})}/>
        <div className="hint">Product is flagged low-stock when current stock falls to or below this number.</div>
      </div>
    </div>
  );
}
function Products({data, commit, toast}){
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState(null); // 'add' | 'edit' | 'stock'
  const [activeProduct, setActiveProduct] = useState(null);
  const [form, setForm] = useState({name:'',salePrice:'',stock:'',lowStockLimit:''});
  const [stockForm, setStockForm] = useState({type:'add', qty:'', note:''});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const filtered = useMemo(()=>{
    const q = search.trim().toLowerCase();
    return data.products.filter(p => !q || p.name.toLowerCase().includes(q))
      .sort((a,b)=> new Date(b.createdAt)-new Date(a.createdAt));
  }, [data.products, search]);

  function openAdd(){ setForm({name:'',salePrice:'',stock:'0',lowStockLimit:'5'}); setFormError(''); setModal('add'); }
  function openEdit(p){ setForm({name:p.name, salePrice:String(p.salePrice), lowStockLimit:String(p.lowStockLimit)}); setActiveProduct(p); setFormError(''); setModal('edit'); }
  function openStock(p, type){ setStockForm({type, qty:'', note:''}); setActiveProduct(p); setFormError(''); setModal('stock'); }
  function close(){ setModal(null); setActiveProduct(null); setSubmitting(false); }

  function submitAdd(e){
    e.preventDefault();
    if(submitting) return;
    setSubmitting(true);
    try{ const nd = addProduct(data, form); commit(nd); toast('Product added.'); close(); }
    catch(err){ setFormError(err.message); setSubmitting(false); }
  }
  function submitEdit(e){
    e.preventDefault();
    if(submitting) return;
    setSubmitting(true);
    try{ const nd = editProduct(data, activeProduct.id, form); commit(nd); toast('Product updated.'); close(); }
    catch(err){ setFormError(err.message); setSubmitting(false); }
  }
  function submitStock(e){
    e.preventDefault();
    if(submitting) return;
    setSubmitting(true);
    try{ const nd = adjustStock(data, activeProduct.id, stockForm.type, stockForm.qty, stockForm.note);
      commit(nd); toast(stockForm.type==='add' ? 'Stock added.' : 'Stock reduced.'); close(); }
    catch(err){ setFormError(err.message); setSubmitting(false); }
  }
  function toggleActive(p){
    try{ const nd = toggleProductActive(data, p.id, !p.active); commit(nd); toast(p.active ? 'Product deactivated.' : 'Product activated.'); }
    catch(err){ toast(err.message, 'error'); }
  }

  return (
    <div>
      <div className="toolbar">
        <div className="grow">
          <input type="text" placeholder="Search products…" value={search} onChange={e=>setSearch(e.target.value)}
            style={{width:'100%',padding:'9px 12px',border:'1px solid var(--border-strong)',borderRadius:'7px'}}/>
        </div>
        <button className="btn btn-primary" onClick={openAdd}><Icon name="plus" size={15}/>Add Product</button>
      </div>

      {filtered.length === 0 ? (
        <div className="card"><EmptyState title="No products found" message={data.products.length===0 ? "Add your first product to start tracking inventory." : "Try a different search term."} actionLabel={data.products.length===0 ? "Add Product" : null} onAction={openAdd}/></div>
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Product</th><th className="num">Price</th><th className="num">Stock</th><th className="num">Low-Stock Limit</th><th>Status</th><th>Stock</th><th>Actions</th></tr></thead>
          <tbody>
            {filtered.map(p=>{
              const stat = p.stock<=0 ? 'out' : (p.stock<=p.lowStockLimit ? 'low' : 'ok');
              return (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td className="num">{formatPKR(p.salePrice)}</td>
                  <td className="num">{p.stock}</td>
                  <td className="num">{p.lowStockLimit}</td>
                  <td><StatusBadge status={p.active?'Active':'Inactive'}/></td>
                  <td><StatusBadge status={stat}/></td>
                  <td>
                    <div style={{display:'flex',gap:'6px',flexWrap:'wrap'}}>
                      <button className="btn btn-ghost btn-sm" onClick={()=>openEdit(p)}>Edit</button>
                      <button className="btn btn-ghost btn-sm" onClick={()=>openStock(p,'add')}>+Stock</button>
                      <button className="btn btn-ghost btn-sm" onClick={()=>openStock(p,'reduce')}>-Stock</button>
                      <button className={"btn btn-sm " + (p.active?'btn-danger':'btn-secondary')} onClick={()=>toggleActive(p)}>{p.active?'Deactivate':'Activate'}</button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      )}

      {modal==='add' && (
        <Modal title="Add Product" onClose={close}>
          <form onSubmit={submitAdd}>
            {formError && <div className="form-error-banner">{formError}</div>}
            <ProductFormFields form={form} setForm={setForm} editing={false}/>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={close}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={submitting}>Save Product</button>
            </div>
          </form>
        </Modal>
      )}
      {modal==='edit' && (
        <Modal title={"Edit " + activeProduct.name} onClose={close}>
          <form onSubmit={submitEdit}>
            {formError && <div className="form-error-banner">{formError}</div>}
            <ProductFormFields form={form} setForm={setForm} editing={true}/>
            <div className="hint" style={{marginBottom:'14px'}}>To change stock, close this and use +Stock / -Stock instead.</div>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={close}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={submitting}>Save Changes</button>
            </div>
          </form>
        </Modal>
      )}
      {modal==='stock' && (
        <Modal title={(stockForm.type==='add'?'Add Stock — ':'Reduce Stock — ') + activeProduct.name} onClose={close}>
          <form onSubmit={submitStock}>
            {formError && <div className="form-error-banner">{formError}</div>}
            <div className="form-info-banner">Current stock: {activeProduct.stock} units</div>
            <div className="field">
              <label htmlFor="s-qty">Quantity</label>
              <input id="s-qty" type="number" min="0" step="any" value={stockForm.qty} onChange={e=>setStockForm({...stockForm,qty:e.target.value})} autoFocus/>
            </div>
            <div className="field">
              <label htmlFor="s-note">Note (optional)</label>
              <textarea id="s-note" value={stockForm.note} onChange={e=>setStockForm({...stockForm,note:e.target.value})} placeholder="e.g. New shipment received"></textarea>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={close}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={submitting}>{stockForm.type==='add'?'Add Stock':'Reduce Stock'}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

/* ============================== Customers ============================== */
function CustomerFormFields({form, setForm}){
  return (
    <div>
      <div className="field-row">
        <div className="field">
          <label htmlFor="c-shop">Shop Name</label>
          <input id="c-shop" type="text" value={form.shopName} onChange={e=>setForm({...form,shopName:e.target.value})}/>
        </div>
        <div className="field">
          <label htmlFor="c-owner">Owner Name</label>
          <input id="c-owner" type="text" value={form.ownerName} onChange={e=>setForm({...form,ownerName:e.target.value})}/>
        </div>
      </div>
      <div className="field-row">
        <div className="field">
          <label htmlFor="c-mobile">Mobile Number</label>
          <input id="c-mobile" type="tel" value={form.mobile} onChange={e=>setForm({...form,mobile:e.target.value})} placeholder="03XX-XXXXXXX"/>
        </div>
        <div className="field">
          <label htmlFor="c-opening">Opening Pending Balance</label>
          <input id="c-opening" type="number" min="0" step="any" value={form.openingBalance} onChange={e=>setForm({...form,openingBalance:e.target.value})}/>
        </div>
      </div>
      <div className="field">
        <label htmlFor="c-address">Address</label>
        <textarea id="c-address" value={form.address} onChange={e=>setForm({...form,address:e.target.value})}></textarea>
      </div>
    </div>
  );
}
function Customers({data, commit, toast}){
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState(null); // add | edit | details
  const [active, setActive] = useState(null);
  const [form, setForm] = useState({shopName:'',ownerName:'',mobile:'',address:'',openingBalance:'0'});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [detailTab, setDetailTab] = useState('sales');

  const filtered = useMemo(()=>{
    const q = search.trim().toLowerCase();
    return data.customers.filter(c => !q || c.shopName.toLowerCase().includes(q) || (c.ownerName||'').toLowerCase().includes(q) || (c.mobile||'').includes(q))
      .sort((a,b)=> new Date(b.createdAt)-new Date(a.createdAt));
  }, [data.customers, search]);

  function openAdd(){ setForm({shopName:'',ownerName:'',mobile:'',address:'',openingBalance:'0'}); setFormError(''); setModal('add'); }
  function openEdit(c){ setForm({shopName:c.shopName, ownerName:c.ownerName, mobile:c.mobile, address:c.address, openingBalance:String(c.openingBalance)}); setActive(c); setFormError(''); setModal('edit'); }
  function openDetails(c){ setActive(c); setDetailTab('sales'); setModal('details'); }
  function close(){ setModal(null); setActive(null); setSubmitting(false); }

  function submitAdd(e){
    e.preventDefault(); if(submitting) return; setSubmitting(true);
    try{ const nd = addCustomer(data, form); commit(nd); toast('Customer added.'); close(); }
    catch(err){ setFormError(err.message); setSubmitting(false); }
  }
  function submitEdit(e){
    e.preventDefault(); if(submitting) return; setSubmitting(true);
    try{ const nd = editCustomer(data, active.id, form); commit(nd); toast('Customer updated.'); close(); }
    catch(err){ setFormError(err.message); setSubmitting(false); }
  }
  function toggleActive(c){
    try{ const nd = toggleCustomerActive(data, c.id, !c.active); commit(nd); toast(c.active?'Customer deactivated.':'Customer activated.'); }
    catch(err){ toast(err.message,'error'); }
  }

  const custSales = active ? data.sales.filter(s=>s.customerId===active.id).sort((a,b)=>new Date(b.date)-new Date(a.date)) : [];
  const custPayments = active ? data.payments.filter(p=>p.customerId===active.id).sort((a,b)=>new Date(b.date)-new Date(a.date)) : [];

  return (
    <div>
      <div className="toolbar">
        <div className="grow">
          <input type="text" placeholder="Search customers…" value={search} onChange={e=>setSearch(e.target.value)}
            style={{width:'100%',padding:'9px 12px',border:'1px solid var(--border-strong)',borderRadius:'7px'}}/>
        </div>
        <button className="btn btn-primary" onClick={openAdd}><Icon name="plus" size={15}/>Add Customer</button>
      </div>

      {filtered.length === 0 ? (
        <div className="card"><EmptyState title="No customers found" message={data.customers.length<=1 ? "Add your first registered customer." : "Try a different search term."} actionLabel="Add Customer" onAction={openAdd}/></div>
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Shop Name</th><th>Owner</th><th>Mobile</th><th className="num">Pending Balance</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {filtered.map(c=>(
              <tr key={c.id}>
                <td>{c.shopName}{c.isDefault && <span className="badge badge-blue" style={{marginLeft:'6px'}}>Default</span>}</td>
                <td>{c.ownerName || '—'}</td>
                <td>{c.mobile || '—'}</td>
                <td className="num" style={{color: c.pendingBalance>0 ? 'var(--red)' : 'inherit', fontWeight:600}}>{formatPKR(c.pendingBalance)}</td>
                <td><StatusBadge status={c.active?'Active':'Inactive'}/></td>
                <td>
                  <div style={{display:'flex',gap:'6px',flexWrap:'wrap'}}>
                    <button className="btn btn-ghost btn-sm" onClick={()=>openDetails(c)}>Details</button>
                    <button className="btn btn-ghost btn-sm" onClick={()=>openEdit(c)}>Edit</button>
                    {!c.isDefault && <button className={"btn btn-sm " + (c.active?'btn-danger':'btn-secondary')} onClick={()=>toggleActive(c)}>{c.active?'Deactivate':'Activate'}</button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}

      {modal==='add' && (
        <Modal title="Add Customer" onClose={close}>
          <form onSubmit={submitAdd}>
            {formError && <div className="form-error-banner">{formError}</div>}
            <CustomerFormFields form={form} setForm={setForm}/>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={close}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={submitting}>Save Customer</button>
            </div>
          </form>
        </Modal>
      )}
      {modal==='edit' && (
        <Modal title={"Edit " + active.shopName} onClose={close}>
          <form onSubmit={submitEdit}>
            {formError && <div className="form-error-banner">{formError}</div>}
            <CustomerFormFields form={form} setForm={setForm}/>
            <div className="hint" style={{marginBottom:'14px'}}>Changing the opening balance adjusts the current pending balance by the same difference.</div>
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={close}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={submitting}>Save Changes</button>
            </div>
          </form>
        </Modal>
      )}
      {modal==='details' && active && (
        <Modal title={active.shopName} onClose={close} wide>
          <div className="two-col" style={{marginBottom:'16px'}}>
            <div className="kv-list">
              <div className="kv-row"><span className="k">Owner</span><span className="v">{active.ownerName || '—'}</span></div>
              <div className="kv-row"><span className="k">Mobile</span><span className="v">{active.mobile || '—'}</span></div>
              <div className="kv-row"><span className="k">Address</span><span className="v">{active.address || '—'}</span></div>
            </div>
            <div className="kv-list">
              <div className="kv-row"><span className="k">Opening Balance</span><span className="v">{formatPKR(active.openingBalance)}</span></div>
              <div className="kv-row"><span className="k">Current Pending Balance</span><span className="v" style={{color:'var(--red)'}}>{formatPKR(active.pendingBalance)}</span></div>
              <div className="kv-row"><span className="k">Customer Since</span><span className="v">{formatDate(active.createdAt)}</span></div>
            </div>
          </div>
          <div className="tabs">
            <button className={"tab-btn"+(detailTab==='sales'?' active':'')} onClick={()=>setDetailTab('sales')}>Sales History ({custSales.length})</button>
            <button className={"tab-btn"+(detailTab==='payments'?' active':'')} onClick={()=>setDetailTab('payments')}>Payment History ({custPayments.length})</button>
          </div>
          {detailTab==='sales' && (
            custSales.length===0 ? <EmptyState title="No sales yet" message="This customer has no recorded sales."/> :
            <div className="table-wrap"><table>
              <thead><tr><th>Invoice</th><th>Date</th><th className="num">Total</th><th className="num">Paid</th><th className="num">Remaining</th><th>Status</th></tr></thead>
              <tbody>{custSales.map(s=>(
                <tr key={s.id}><td>{s.invoiceNumber}</td><td>{formatDate(s.date)}</td><td className="num">{formatPKR(s.totalBill)}</td>
                <td className="num">{formatPKR(s.paidAmount)}</td><td className="num">{formatPKR(s.remaining)}</td><td><StatusBadge status={s.status}/></td></tr>
              ))}</tbody>
            </table></div>
          )}
          {detailTab==='payments' && (
            custPayments.length===0 ? <EmptyState title="No payments yet" message="This customer has no recorded payments."/> :
            <div className="table-wrap"><table>
              <thead><tr><th>Receipt</th><th>Date</th><th className="num">Amount</th><th>Method</th><th>Note</th></tr></thead>
              <tbody>{custPayments.map(p=>(
                <tr key={p.id}><td>{p.receiptNumber}</td><td>{formatDate(p.date)}</td><td className="num">{formatPKR(p.amount)}</td><td>{p.method}</td><td>{p.note||'—'}</td></tr>
              ))}</tbody>
            </table></div>
          )}
        </Modal>
      )}
    </div>
  );
}

/* ============================== New Sale ============================== */
function NewSale({data, commit, toast, onPrint}){
  const activeCustomers = useMemo(()=>data.customers.filter(c=>c.active), [data.customers]);
  const activeProducts = useMemo(()=>data.products.filter(p=>p.active), [data.products]);
  const [customerId, setCustomerId] = useState(CASH_CUSTOMER_ID);
  const [rows, setRows] = useState([{key: uid('row'), productId:'', qty:'1', price:''}]);
  const [paidAmount, setPaidAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [lastInvoice, setLastInvoice] = useState(null);

  useEffect(()=>{ if(!activeCustomers.some(c=>c.id===customerId) && activeCustomers.length>0) setCustomerId(activeCustomers[0].id); }, [activeCustomers]);

  function updateRow(key, patch){
    setRows(rows.map(r=>{
      if(r.key!==key) return r;
      const next = {...r, ...patch};
      if(patch.productId){
        const product = data.products.find(p=>p.id===patch.productId);
        if(product) next.price = String(product.salePrice);
      }
      return next;
    }));
  }
  function addRow(){ setRows([...rows, {key: uid('row'), productId:'', qty:'1', price:''}]); }
  function removeRow(key){ setRows(rows.filter(r=>r.key!==key)); }

  const totalBill = round2(rows.reduce((s,r)=>{
    const qty = Number(r.qty)||0, price = Number(r.price)||0;
    return s + qty*price;
  }, 0));
  const paid = Number(paidAmount)||0;
  const remaining = round2(totalBill - paid);
  let status = 'Partial';
  if(rows.length>0 && totalBill>0){
    if(remaining<=0) status='Paid'; else if(paid<=0) status='Credit';
  }

  function resetForm(){
    setRows([{key: uid('row'), productId:'', qty:'1', price:''}]);
    setPaidAmount(''); setNote('');
  }

  function submit(e){
    e.preventDefault();
    if(submitting) return;
    setSubmitting(true); setError('');
    try{
      const items = rows.filter(r=>r.productId).map(r=>({productId:r.productId, qty:r.qty, price:r.price}));
      const result = createSale(data, {customerId, items, paidAmount: paidAmount===''?0:paidAmount, note});
      commit(result.data);
      toast('Sale saved — Invoice ' + result.sale.invoiceNumber);
      setLastInvoice(result.sale);
      resetForm();
    }catch(err){
      setError(err.message);
    }finally{
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit}>
      {error && <div className="form-error-banner">{error}</div>}
      {lastInvoice && (
        <div className="form-info-banner" style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:'10px',flexWrap:'wrap'}}>
          <span>Invoice {lastInvoice.invoiceNumber} saved successfully.</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={()=>onPrint(lastInvoice.id)}>Print Invoice</button>
        </div>
      )}
      <div className="sale-grid">
        <div className="card card-pad">
          <div className="field">
            <label htmlFor="sale-customer">Customer</label>
            <select id="sale-customer" value={customerId} onChange={e=>setCustomerId(e.target.value)}>
              {activeCustomers.map(c=> <option key={c.id} value={c.id}>{c.shopName}{c.pendingBalance>0 ? ' — Pending ' + formatPKR(c.pendingBalance) : ''}</option>)}
            </select>
          </div>

          <div className="divider"></div>
          <div className="row-between" style={{marginBottom:'6px'}}>
            <div className="section-title" style={{marginBottom:0}}>Products</div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={addRow}><Icon name="plus" size={13}/>Add Row</button>
          </div>

          {activeProducts.length===0 ? (
            <EmptyState title="No active products" message="Add products before creating a sale."/>
          ) : rows.map(r=>{
            const product = data.products.find(p=>p.id===r.productId);
            const lineTotal = round2((Number(r.qty)||0)*(Number(r.price)||0));
            return (
              <div className="line-item-row" key={r.key}>
                <div>
                  <label>Product</label>
                  <select value={r.productId} onChange={e=>updateRow(r.key,{productId:e.target.value})}>
                    <option value="">Select product…</option>
                    {activeProducts.map(p=> <option key={p.id} value={p.id}>{p.name} ({p.stock} in stock)</option>)}
                  </select>
                </div>
                <div>
                  <label>Qty {product ? '(avail. ' + product.stock + ')' : ''}</label>
                  <input type="number" min="0" step="any" value={r.qty} onChange={e=>updateRow(r.key,{qty:e.target.value})}/>
                </div>
                <div>
                  <label>Unit Price</label>
                  <input type="number" min="0" step="any" value={r.price} onChange={e=>updateRow(r.key,{price:e.target.value})}/>
                </div>
                <div>
                  <label>Line Total</label>
                  <div style={{padding:'9px 0',fontWeight:600}}>{formatPKR(lineTotal)}</div>
                </div>
                <button type="button" className="icon-btn" onClick={()=>removeRow(r.key)} aria-label="Remove row" style={{marginBottom:'9px'}}><Icon name="close" size={15}/></button>
              </div>
            );
          })}

          <div className="field" style={{marginTop:'16px'}}>
            <label htmlFor="sale-note">Note (optional)</label>
            <textarea id="sale-note" value={note} onChange={e=>setNote(e.target.value)}></textarea>
          </div>
        </div>

        <div className="summary-box card card-pad">
          <div className="section-title">Bill Summary</div>
          <div className="summary-row"><span>Total Bill</span><span>{formatPKR(totalBill)}</span></div>
          <div className="field" style={{marginTop:'8px'}}>
            <label htmlFor="sale-paid">Paid Amount</label>
            <input id="sale-paid" type="number" min="0" step="any" value={paidAmount} onChange={e=>setPaidAmount(e.target.value)} placeholder="0"/>
          </div>
          <div className="summary-row remaining"><span>Remaining</span><span>{formatPKR(remaining>0?remaining:0)}</span></div>
          <div className="summary-row total"><span>Status</span><span><StatusBadge status={status}/></span></div>
          <button type="submit" className="btn btn-primary btn-block" style={{marginTop:'16px'}} disabled={submitting}>Save Sale</button>
        </div>
      </div>
    </form>
  );
}

/* ============================== Payments ============================== */
function Payments({data, commit, toast}){
  const activeCustomers = useMemo(()=>data.customers.filter(c=>c.active), [data.customers]);
  const [customerId, setCustomerId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayInputValue());
  const [method, setMethod] = useState('Cash');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [search, setSearch] = useState('');

  useEffect(()=>{ if(!customerId && activeCustomers.length>0) setCustomerId(activeCustomers.find(c=>c.pendingBalance>0)?.id || activeCustomers[0].id); }, [activeCustomers]);

  const customer = data.customers.find(c=>c.id===customerId);

  function submit(e){
    e.preventDefault();
    if(submitting) return;
    setSubmitting(true); setError('');
    try{
      const result = createPayment(data, {customerId, amount, date, method, note});
      commit(result.data);
      toast('Payment recorded — Receipt ' + result.payment.receiptNumber);
      setAmount(''); setNote(''); setDate(todayInputValue());
    }catch(err){ setError(err.message); }
    finally{ setSubmitting(false); }
  }

  const recentPayments = useMemo(()=>{
    const q = search.trim().toLowerCase();
    return [...data.payments].filter(p=> !q || p.customerName.toLowerCase().includes(q) || p.receiptNumber.toLowerCase().includes(q))
      .sort((a,b)=>new Date(b.createdAt)-new Date(a.createdAt)).slice(0,50);
  }, [data.payments, search]);

  return (
    <div>
      <div className="two-col" style={{marginBottom:'22px'}}>
        <div className="card card-pad">
          <div className="section-title">Record a Payment</div>
          <form onSubmit={submit}>
            {error && <div className="form-error-banner">{error}</div>}
            <div className="field">
              <label htmlFor="pay-customer">Customer</label>
              <select id="pay-customer" value={customerId} onChange={e=>setCustomerId(e.target.value)}>
                {activeCustomers.map(c=> <option key={c.id} value={c.id}>{c.shopName}</option>)}
              </select>
            </div>
            {customer && customer.isDefault && customer.pendingBalance<=0 && (
              <div className="form-info-banner">Cash Customer normally carries no pending balance.</div>
            )}
            {customer && <div className="form-info-banner">Current pending balance: {formatPKR(customer.pendingBalance)}</div>}
            <div className="field-row">
              <div className="field">
                <label htmlFor="pay-amount">Payment Amount</label>
                <input id="pay-amount" type="number" min="0" step="any" value={amount} onChange={e=>setAmount(e.target.value)}/>
              </div>
              <div className="field">
                <label htmlFor="pay-date">Payment Date</label>
                <input id="pay-date" type="date" value={date} onChange={e=>setDate(e.target.value)}/>
              </div>
            </div>
            <div className="field">
              <label htmlFor="pay-method">Payment Method</label>
              <select id="pay-method" value={method} onChange={e=>setMethod(e.target.value)}>
                {PAYMENT_METHODS.map(m=> <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="pay-note">Note (optional)</label>
              <textarea id="pay-note" value={note} onChange={e=>setNote(e.target.value)}></textarea>
            </div>
            <button type="submit" className="btn btn-primary btn-block" disabled={submitting || !customer || customer.pendingBalance<=0}>Save Payment</button>
          </form>
        </div>

        <div className="card card-pad">
          <div className="section-title">Recent Payments</div>
          <input type="text" placeholder="Search by customer or receipt…" value={search} onChange={e=>setSearch(e.target.value)}
            style={{width:'100%',padding:'8px 11px',border:'1px solid var(--border-strong)',borderRadius:'7px',marginBottom:'12px'}}/>
          {recentPayments.length===0 ? <EmptyState title="No payments yet" message="Recorded payments will show up here."/> : (
            <div style={{maxHeight:'420px',overflowY:'auto'}}>
              <div className="kv-list">
                {recentPayments.map(p=>(
                  <div key={p.id} className="kv-row" style={{borderBottom:'1px solid var(--border)',paddingBottom:'9px'}}>
                    <span className="k">{p.customerName}<br/><span style={{fontSize:'11px',color:'var(--text-faint)'}}>{p.receiptNumber} · {formatDate(p.date)} · {p.method}</span></span>
                    <span className="v" style={{color:'var(--green)'}}>{formatPKR(p.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ============================== Sales History ============================== */
function SalesHistory({data, onPrint}){
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [status, setStatus] = useState('');
  const [detailSale, setDetailSale] = useState(null);

  const filtered = useMemo(()=>{
    return data.sales.filter(s=>{
      if(dateFrom && new Date(s.date) < new Date(dateFrom)) return false;
      if(dateTo && new Date(s.date) > new Date(dateTo + 'T23:59:59')) return false;
      if(customerId && s.customerId !== customerId) return false;
      if(status && s.status !== status) return false;
      return true;
    }).sort((a,b)=>new Date(b.date)-new Date(a.date));
  }, [data.sales, dateFrom, dateTo, customerId, status]);

  const detailItems = detailSale ? data.saleItems.filter(i=>i.saleId===detailSale.id) : [];
  const detailCustomer = detailSale ? data.customers.find(c=>c.id===detailSale.customerId) : null;

  return (
    <div>
      <div className="toolbar">
        <div className="field" style={{margin:0}}><label>From</label><input type="date" value={dateFrom} onChange={e=>setDateFrom(e.target.value)}/></div>
        <div className="field" style={{margin:0}}><label>To</label><input type="date" value={dateTo} onChange={e=>setDateTo(e.target.value)}/></div>
        <div className="field" style={{margin:0,minWidth:'180px'}}>
          <label>Customer</label>
          <select value={customerId} onChange={e=>setCustomerId(e.target.value)}>
            <option value="">All customers</option>
            {data.customers.map(c=> <option key={c.id} value={c.id}>{c.shopName}</option>)}
          </select>
        </div>
        <div className="field" style={{margin:0,minWidth:'150px'}}>
          <label>Status</label>
          <select value={status} onChange={e=>setStatus(e.target.value)}>
            <option value="">All statuses</option>
            <option>Paid</option><option>Partial</option><option>Credit</option>
          </select>
        </div>
      </div>

      {filtered.length===0 ? (
        <div className="card"><EmptyState title="No sales found" message="Adjust your filters or record a new sale."/></div>
      ) : (
        <div className="table-wrap"><table>
          <thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th className="num">Total</th><th className="num">Paid</th><th className="num">Remaining</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {filtered.map(s=>(
              <tr key={s.id}>
                <td>{s.invoiceNumber}</td><td>{formatDate(s.date)}</td><td>{s.customerName}</td>
                <td className="num">{formatPKR(s.totalBill)}</td><td className="num">{formatPKR(s.paidAmount)}</td>
                <td className="num">{formatPKR(s.remaining)}</td><td><StatusBadge status={s.status}/></td>
                <td><button className="btn btn-ghost btn-sm" onClick={()=>setDetailSale(s)}>View</button></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}

      {detailSale && (
        <Modal title={"Invoice " + detailSale.invoiceNumber} onClose={()=>setDetailSale(null)} wide>
          <div className="two-col" style={{marginBottom:'16px'}}>
            <div className="kv-list">
              <div className="kv-row"><span className="k">Invoice Number</span><span className="v">{detailSale.invoiceNumber}</span></div>
              <div className="kv-row"><span className="k">Date</span><span className="v">{formatDateTime(detailSale.date)}</span></div>
              <div className="kv-row"><span className="k">Status</span><span className="v"><StatusBadge status={detailSale.status}/></span></div>
            </div>
            <div className="kv-list">
              <div className="kv-row"><span className="k">Customer</span><span className="v">{detailSale.customerName}</span></div>
              <div className="kv-row"><span className="k">Mobile</span><span className="v">{detailCustomer ? (detailCustomer.mobile||'—') : '—'}</span></div>
              <div className="kv-row"><span className="k">Address</span><span className="v">{detailCustomer ? (detailCustomer.address||'—') : '—'}</span></div>
            </div>
          </div>
          <div className="table-wrap"><table>
            <thead><tr><th>Product</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Line Total</th></tr></thead>
            <tbody>{detailItems.map(it=>(
              <tr key={it.id}><td>{it.productName}</td><td className="num">{it.qty}</td><td className="num">{formatPKR(it.price)}</td><td className="num">{formatPKR(it.lineTotal)}</td></tr>
            ))}</tbody>
          </table></div>
          <div style={{marginTop:'14px'}} className="kv-list">
            <div className="kv-row"><span className="k">Total Bill</span><span className="v">{formatPKR(detailSale.totalBill)}</span></div>
            <div className="kv-row"><span className="k">Paid Amount</span><span className="v">{formatPKR(detailSale.paidAmount)}</span></div>
            <div className="kv-row"><span className="k">Pending Amount</span><span className="v" style={{color:'var(--red)'}}>{formatPKR(detailSale.remaining)}</span></div>
            {detailSale.note && <div className="kv-row"><span className="k">Note</span><span className="v">{detailSale.note}</span></div>}
          </div>
          <div className="modal-actions">
            <button className="btn btn-secondary" onClick={()=>setDetailSale(null)}>Close</button>
            <button className="btn btn-primary" onClick={()=>onPrint(detailSale.id)}>Print Invoice</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ============================== Reports ============================== */
function Reports({data}){
  const [tab, setTab] = useState('stock');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const stockRows = data.products;
  const lowStockRows = data.products.filter(p=>p.stock<=p.lowStockLimit);
  const pendingRows = data.customers.filter(c=>c.pendingBalance>0).sort((a,b)=>b.pendingBalance-a.pendingBalance);
  const paymentRows = [...data.payments].filter(p=>{
    if(dateFrom && new Date(p.date) < new Date(dateFrom)) return false;
    if(dateTo && new Date(p.date) > new Date(dateTo + 'T23:59:59')) return false;
    return true;
  }).sort((a,b)=>new Date(b.date)-new Date(a.date));

  const filteredSales = data.sales.filter(s=>{
    if(dateFrom && new Date(s.date) < new Date(dateFrom)) return false;
    if(dateTo && new Date(s.date) > new Date(dateTo + 'T23:59:59')) return false;
    return true;
  });
  const dailyMap = {};
  const monthlyMap = {};
  filteredSales.forEach(s=>{
    const d = new Date(s.date);
    const dayKey = d.toISOString().slice(0,10);
    const monthKey = d.toISOString().slice(0,7);
    dailyMap[dayKey] = (dailyMap[dayKey]||0) + s.totalBill;
    monthlyMap[monthKey] = (monthlyMap[monthKey]||0) + s.totalBill;
  });
  const dailyRows = Object.entries(dailyMap).sort((a,b)=> b[0]<a[0]?-1:1);
  const monthlyRows = Object.entries(monthlyMap).sort((a,b)=> b[0]<a[0]?-1:1);
  const summaryReceived = filteredSales.reduce((s,x)=>s+x.paidAmount,0) + paymentRows.reduce((s,x)=>s+x.amount,0);
  const summaryPending = data.customers.reduce((s,c)=>s+c.pendingBalance,0);

  return (
    <div>
      <div className="tabs">
        <button className={"tab-btn"+(tab==='stock'?' active':'')} onClick={()=>setTab('stock')}>Current Stock</button>
        <button className={"tab-btn"+(tab==='low'?' active':'')} onClick={()=>setTab('low')}>Low Stock</button>
        <button className={"tab-btn"+(tab==='pending'?' active':'')} onClick={()=>setTab('pending')}>Customer Pending</button>
        <button className={"tab-btn"+(tab==='payhist'?' active':'')} onClick={()=>setTab('payhist')}>Payment History</button>
        <button className={"tab-btn"+(tab==='summary'?' active':'')} onClick={()=>setTab('summary')}>Sales Summary</button>
      </div>

      {(tab==='payhist' || tab==='summary') && (
        <div className="toolbar">
          <div className="field" style={{margin:0}}><label>From</label><input type="date" value={dateFrom} onChange={e=>setDateFrom(e.target.value)}/></div>
          <div className="field" style={{margin:0}}><label>To</label><input type="date" value={dateTo} onChange={e=>setDateTo(e.target.value)}/></div>
        </div>
      )}

      {tab==='stock' && (
        stockRows.length===0 ? <EmptyState title="No products yet" message="Add products to see current stock levels."/> :
        <div className="table-wrap"><table>
          <thead><tr><th>Product</th><th className="num">Current Stock</th><th className="num">Sale Price</th><th className="num">Low-Stock Limit</th><th>Status</th></tr></thead>
          <tbody>{stockRows.map(p=>{
            const stat = p.stock<=0?'out':(p.stock<=p.lowStockLimit?'low':'ok');
            return <tr key={p.id}><td>{p.name}</td><td className="num">{p.stock}</td><td className="num">{formatPKR(p.salePrice)}</td><td className="num">{p.lowStockLimit}</td><td><StatusBadge status={stat}/></td></tr>;
          })}</tbody>
        </table></div>
      )}
      {tab==='low' && (
        lowStockRows.length===0 ? <EmptyState title="Nothing low on stock" message="All products are above their low-stock limit."/> :
        <div className="table-wrap"><table>
          <thead><tr><th>Product</th><th className="num">Current Stock</th><th className="num">Low-Stock Limit</th><th>Status</th></tr></thead>
          <tbody>{lowStockRows.map(p=>(
            <tr key={p.id}><td>{p.name}</td><td className="num">{p.stock}</td><td className="num">{p.lowStockLimit}</td><td><StatusBadge status={p.stock<=0?'out':'low'}/></td></tr>
          ))}</tbody>
        </table></div>
      )}
      {tab==='pending' && (
        pendingRows.length===0 ? <EmptyState title="No pending balances" message="Every customer is fully settled."/> :
        <div className="table-wrap"><table>
          <thead><tr><th>Customer</th><th>Shop Name</th><th>Mobile</th><th className="num">Total Pending</th></tr></thead>
          <tbody>{pendingRows.map(c=>(
            <tr key={c.id}><td>{c.shopName}</td><td>{c.shopName}</td><td>{c.mobile||'—'}</td><td className="num" style={{color:'var(--red)',fontWeight:600}}>{formatPKR(c.pendingBalance)}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {tab==='payhist' && (
        paymentRows.length===0 ? <EmptyState title="No payments in range" message="Try widening the date filters."/> :
        <div className="table-wrap"><table>
          <thead><tr><th>Receipt</th><th>Date</th><th>Customer</th><th className="num">Amount</th><th>Method</th><th>Note</th></tr></thead>
          <tbody>{paymentRows.map(p=>(
            <tr key={p.id}><td>{p.receiptNumber}</td><td>{formatDate(p.date)}</td><td>{p.customerName}</td><td className="num">{formatPKR(p.amount)}</td><td>{p.method}</td><td>{p.note||'—'}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {tab==='summary' && (
        <div>
          <div className="grid-cards">
            <div className="stat-card"><div className="stat-label">Total Received</div><div className="stat-value green">{formatPKR(summaryReceived)}</div></div>
            <div className="stat-card"><div className="stat-label">Total Pending (all-time)</div><div className="stat-value red">{formatPKR(summaryPending)}</div></div>
          </div>
          <div className="two-col">
            <div className="card card-pad">
              <div className="section-title">Daily Sales</div>
              {dailyRows.length===0 ? <EmptyState title="No sales in range" message="Try widening the date filters."/> :
              <div className="table-wrap"><table><thead><tr><th>Date</th><th className="num">Sales</th></tr></thead>
              <tbody>{dailyRows.map(([k,v])=>(<tr key={k}><td>{formatDate(k)}</td><td className="num">{formatPKR(v)}</td></tr>))}</tbody></table></div>}
            </div>
            <div className="card card-pad">
              <div className="section-title">Monthly Sales</div>
              {monthlyRows.length===0 ? <EmptyState title="No sales in range" message="Try widening the date filters."/> :
              <div className="table-wrap"><table><thead><tr><th>Month</th><th className="num">Sales</th></tr></thead>
              <tbody>{monthlyRows.map(([k,v])=>(<tr key={k}><td>{k}</td><td className="num">{formatPKR(v)}</td></tr>))}</tbody></table></div>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================== Backup / Export ============================== */
function BackupExport({data, commit, toast}){
  const fileInputRef = useRef(null);
  const [resetModal, setResetModal] = useState(false);
  const [resetText, setResetText] = useState('');
  const [demoModal, setDemoModal] = useState(false);
  const [restoreFile, setRestoreFile] = useState(null);
  const [restoreError, setRestoreError] = useState('');

  function handleFileChosen(e){
    const file = e.target.files[0];
    if(!file) return;
    const reader = new FileReader();
    reader.onload = () => { setRestoreFile({name:file.name, text: reader.result}); setRestoreError(''); };
    reader.onerror = () => { setRestoreError('Could not read the selected file.'); };
    reader.readAsText(file);
  }
  function confirmRestore(){
    try{
      const nd = restoreFromJSON(restoreFile.text);
      commit(nd);
      toast('Backup restored successfully.');
      setRestoreFile(null);
      if(fileInputRef.current) fileInputRef.current.value = '';
    }catch(err){ setRestoreError(err.message); }
  }
  function doReset(){
    if(resetText !== 'RESET') return;
    commit(createDefaultData());
    toast('All data has been reset.');
    setResetModal(false); setResetText('');
  }
  function doLoadDemo(){
    commit(loadDemoData());
    toast('Demo data loaded.');
    setDemoModal(false);
  }

  return (
    <div>
      <div className="section-title">Export Data (CSV)</div>
      <div className="action-grid" style={{marginBottom:'22px'}}>
        <div className="action-card"><h4>Products</h4><p>All products with pricing and stock levels.</p><button className="btn btn-secondary btn-block" onClick={()=>exportProductsCSV(data)}>Export CSV</button></div>
        <div className="action-card"><h4>Customers</h4><p>All customers with balances and contact details.</p><button className="btn btn-secondary btn-block" onClick={()=>exportCustomersCSV(data)}>Export CSV</button></div>
        <div className="action-card"><h4>Sales</h4><p>All invoices with totals and payment status.</p><button className="btn btn-secondary btn-block" onClick={()=>exportSalesCSV(data)}>Export CSV</button></div>
        <div className="action-card"><h4>Sale Items</h4><p>Line-item detail for every invoice.</p><button className="btn btn-secondary btn-block" onClick={()=>exportSaleItemsCSV(data)}>Export CSV</button></div>
        <div className="action-card"><h4>Payments</h4><p>All customer payment receipts.</p><button className="btn btn-secondary btn-block" onClick={()=>exportPaymentsCSV(data)}>Export CSV</button></div>
        <div className="action-card"><h4>Stock Movements</h4><p>Full audit trail of every stock change.</p><button className="btn btn-secondary btn-block" onClick={()=>exportStockMovementsCSV(data)}>Export CSV</button></div>
      </div>

      <div className="section-title">Export All Data (JSON)</div>
      <div className="card card-pad" style={{marginBottom:'22px'}}>
        <p style={{fontSize:'13px',color:'var(--text-muted)',marginBottom:'12px'}}>Includes products, customers, sales, sale items, payments, stock movements, settings, export date and data version.</p>
        <button className="btn btn-secondary" onClick={()=>exportJSONBackup(data)}>Export JSON</button>
      </div>

      <div className="section-title">Backup &amp; Restore</div>
      <div className="action-grid">
        <div className="action-card">
          <h4>Download Backup</h4>
          <p>Save a complete JSON backup of all StockLite data to your device.</p>
          <button className="btn btn-primary btn-block" onClick={()=>exportJSONBackup(data)}>Download Backup</button>
        </div>
        <div className="action-card">
          <h4>Restore Backup</h4>
          <p>Replace current data with a previously downloaded StockLite backup file.</p>
          <input ref={fileInputRef} type="file" accept="application/json" onChange={handleFileChosen} style={{display:'none'}} id="restore-input"/>
          <button className="btn btn-secondary btn-block" onClick={()=>fileInputRef.current.click()}>Choose Backup File</button>
        </div>
        <div className="action-card">
          <h4>Load Demo Data</h4>
          <p>Fill the app with sample products, customers and sales to explore StockLite.</p>
          <button className="btn btn-secondary btn-block" onClick={()=>setDemoModal(true)}>Load Demo Data</button>
        </div>
        <div className="action-card">
          <h4>Reset All Data</h4>
          <p>Permanently delete everything and start fresh. This cannot be undone.</p>
          <button className="btn btn-danger btn-block" onClick={()=>setResetModal(true)}>Reset All Data</button>
        </div>
      </div>

      {restoreFile && (
        <Modal title="Restore Backup" onClose={()=>{setRestoreFile(null); if(fileInputRef.current) fileInputRef.current.value='';}}>
          {restoreError && <div className="form-error-banner">{restoreError}</div>}
          <p style={{fontSize:'14px',marginBottom:'14px'}}>You're about to replace <strong>all current data</strong> with the contents of <strong>{restoreFile.name}</strong>. This cannot be undone.</p>
          <div className="modal-actions">
            <button className="btn btn-secondary" onClick={()=>{setRestoreFile(null); if(fileInputRef.current) fileInputRef.current.value='';}}>Cancel</button>
            <button className="btn btn-primary" onClick={confirmRestore}>Confirm Restore</button>
          </div>
        </Modal>
      )}

      {demoModal && (
        <Modal title="Load Demo Data" onClose={()=>setDemoModal(false)}>
          <p style={{fontSize:'14px',marginBottom:'14px'}}>This will replace all current data with sample demo data. This cannot be undone. Continue?</p>
          <div className="modal-actions">
            <button className="btn btn-secondary" onClick={()=>setDemoModal(false)}>Cancel</button>
            <button className="btn btn-primary" onClick={doLoadDemo}>Load Demo Data</button>
          </div>
        </Modal>
      )}

      {resetModal && (
        <Modal title="Reset All Data" onClose={()=>{setResetModal(false); setResetText('');}}>
          <div className="form-error-banner">This permanently deletes all products, customers, sales, payments and stock history. This cannot be undone.</div>
          <div className="field">
            <label htmlFor="reset-confirm">Type RESET to confirm</label>
            <input id="reset-confirm" type="text" value={resetText} onChange={e=>setResetText(e.target.value)} placeholder="RESET"/>
          </div>
          <div className="modal-actions">
            <button className="btn btn-secondary" onClick={()=>{setResetModal(false); setResetText('');}}>Cancel</button>
            <button className="btn btn-danger-solid" disabled={resetText!=='RESET'} onClick={doReset}>Delete Everything</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ============================== Print Area ============================== */
function PrintArea({data, saleId}){
  const sale = saleId ? data.sales.find(s=>s.id===saleId) : null;
  if(!sale) return <div id="print-area"></div>;
  const items = data.saleItems.filter(i=>i.saleId===saleId);
  const customer = data.customers.find(c=>c.id===sale.customerId);
  return (
    <div id="print-area">
      <div className="invoice-print">
        <h2 style={{marginBottom:'2px'}}>StockLite</h2>
        <p style={{margin:'2px 0'}}>Invoice: <strong>{sale.invoiceNumber}</strong> &nbsp;|&nbsp; Date: {formatDateTime(sale.date)}</p>
        <p style={{margin:'2px 0 14px 0'}}>Customer: <strong>{customer ? customer.shopName : sale.customerName}</strong>{customer && customer.mobile ? ' (' + customer.mobile + ')' : ''}</p>
        <table>
          <thead><tr><th>Product</th><th>Qty</th><th>Rate</th><th>Line Total</th></tr></thead>
          <tbody>{items.map(it=>(
            <tr key={it.id}><td>{it.productName}</td><td>{it.qty}</td><td>{formatPKR(it.price)}</td><td>{formatPKR(it.lineTotal)}</td></tr>
          ))}</tbody>
        </table>
        <p style={{marginTop:'14px'}}>Total Bill: <strong>{formatPKR(sale.totalBill)}</strong></p>
        <p>Paid Amount: <strong>{formatPKR(sale.paidAmount)}</strong></p>
        <p>Pending Amount: <strong>{formatPKR(sale.remaining)}</strong></p>
        {sale.note && <p>Note: {sale.note}</p>}
      </div>
    </div>
  );
}

/* ============================== App Shell ============================== */
const NAV_ITEMS = [
  {key:'dashboard', label:'Dashboard'},
  {key:'products', label:'Products'},
  {key:'customers', label:'Customers'},
  {key:'sale', label:'New Sale'},
  {key:'payments', label:'Payments'},
  {key:'history', label:'Sales History'},
  {key:'reports', label:'Reports'},
  {key:'backup', label:'Backup & Export'},
];

function App(){
  const [data, setData] = useState(() => loadData());
  const [view, setView] = useState('dashboard');
  const [toasts, setToasts] = useState([]);
  const [printSaleId, setPrintSaleId] = useState(null);

  function pushToast(message, type){
    const id = uid('toast');
    setToasts(t => [...t, {id, message, type: type || 'success'}]);
    setTimeout(()=> setToasts(t => t.filter(x=>x.id!==id)), 3800);
  }
  function removeToast(id){ setToasts(t=>t.filter(x=>x.id!==id)); }
  function commit(newData){ saveData(newData); setData(newData); }

  useEffect(()=>{
    if(!printSaleId) return;
    const t = setTimeout(()=>{ window.print(); }, 120);
    const handler = () => setPrintSaleId(null);
    window.addEventListener('afterprint', handler);
    return () => { clearTimeout(t); window.removeEventListener('afterprint', handler); };
  }, [printSaleId]);

  const currentNav = NAV_ITEMS.find(n=>n.key===view);

  let content;
  if(view==='dashboard') content = <Dashboard data={data} setView={setView}/>;
  else if(view==='products') content = <Products data={data} commit={commit} toast={pushToast}/>;
  else if(view==='customers') content = <Customers data={data} commit={commit} toast={pushToast}/>;
  else if(view==='sale') content = <NewSale data={data} commit={commit} toast={pushToast} onPrint={setPrintSaleId}/>;
  else if(view==='payments') content = <Payments data={data} commit={commit} toast={pushToast}/>;
  else if(view==='history') content = <SalesHistory data={data} onPrint={setPrintSaleId}/>;
  else if(view==='reports') content = <Reports data={data}/>;
  else if(view==='backup') content = <BackupExport data={data} commit={commit} toast={pushToast}/>;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">SL</div>
          <div>
            <div className="brand-name">StockLite</div>
            <div className="brand-sub">Inventory &amp; Sales</div>
          </div>
        </div>
        <nav>
          {NAV_ITEMS.map(it=>(
            <button key={it.key} className={"nav-item" + (view===it.key ? " active" : "")} onClick={()=>setView(it.key)}>
              <Icon name={it.key}/><span>{it.label}</span>
            </button>
          ))}
        </nav>
      </aside>

      <main>
        <div className="topbar">
          <h1>{currentNav ? currentNav.label : ''}</h1>
        </div>
        {content}
      </main>

      <nav className="mobile-nav">
        {NAV_ITEMS.map(it=>(
          <button key={it.key} className={"mobile-nav-item" + (view===it.key ? " active" : "")} onClick={()=>setView(it.key)}>
            <Icon name={it.key} size={18}/><span>{it.label.split(' ')[0]}</span>
          </button>
        ))}
      </nav>

      <Toasts toasts={toasts} remove={removeToast}/>
      <PrintArea data={data} saleId={printSaleId}/>
    </div>
  );
}


export default App;

