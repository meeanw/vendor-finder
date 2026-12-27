'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('fs');
var path = require('path');
var {JSDOM} = require('jsdom');

var root = path.join(__dirname, '..');
var openPages = [];

function trackTimers(window){
  var ids = [];
  var st = window.setTimeout.bind(window);
  var si = window.setInterval.bind(window);
  window.setTimeout = function(){ var id = st.apply(window, arguments); ids.push(id); return id; };
  window.setInterval = function(){ var id = si.apply(window, arguments); ids.push(id); return id; };
  window.__vfStop = function(){ ids.splice(0).forEach(function(id){ window.clearTimeout(id); window.clearInterval(id); }); };
}
function loadPage(){
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var rules = fs.readFileSync(path.join(root, 'quote-rules.js'), 'utf8');
  html = html.replace('<script src="quote-rules.js"></script>', '');
  var dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'https://meeanw.github.io/vendor-finder/',
    pretendToBeVisual: true,
    beforeParse: function(window){ trackTimers(window); window.eval(rules); }
  });
  openPages.push(dom);
  return {dom: dom, api: dom.window.vfQuoteApi, cart: dom.window.vfCart, win: dom.window};
}
test.afterEach(function(){
  while(openPages.length){
    var dom = openPages.pop();
    try{ dom.window.__vfStop(); }catch(e){}
    try{ dom.window.close(); }catch(e){}
  }
});

var CUSTOMER = [
  'Pat Example',
  'ID Verified',
  '123 Maple Street',
  'Whitehouse Station, NJ 08889',
  '(908) 555-0142',
  'Credit Approved'
].join('\n');

function sampleCart(){
  return [
    "Pat Example's Cart",
    '',
    'Stanfield Dual Power Layflat Loveseat',
    'Everest · SKU 204251691',
    '- 1 +',
    '$1,669.95 $1,502.95',
    'Or as low as $47/mo for 36 mos at $1,669.95',
    'White Glove Delivery',
    'Platinum Protection+$179.95',
    '',
    '+ Custom Special Order',
    '',
    CUSTOMER,
    '',
    'Platinum Protected for Entire Purchase',
    'Cover this entire purchase for only $179.95 or $2.99/mo',
    '',
    'Subtotal $1,669.95',
    'Savings -$167.00',
    'White Glove Delivery $199.99',
    'Estimated tax $112.82',
    'ZIP 08889 (billing address) · Change',
    'Total $1,815.76',
    '',
    'FINANCING',
    'Show Financing Options',
    'Checkout'
  ].join('\n');
}

function parse(cart, text){
  return cart.parse(text, [], 0, 0);
}

function assertNoCustomer(blob){
  var s = typeof blob === 'string' ? blob : JSON.stringify(blob);
  assert.equal(s.indexOf('Pat Example'), -1);
  assert.equal(s.indexOf('Maple'), -1);
  assert.equal(s.indexOf('555-0142'), -1);
  assert.equal(s.indexOf('5550142'), -1);
  assert.equal(s.indexOf('ID Verified'), -1);
  assert.equal(s.indexOf('Credit Approved'), -1);
  assert.equal(s.indexOf('Whitehouse'), -1);
}

test('new POS cart text parses the sample item and checks the printed tax', function(){
  var page = loadPage();
  var p = parse(page.cart, sampleCart());
  assert.equal(p.layout, 'pos');
  assert.equal(p.rows.length, 1);
  assert.equal(p.rows[0].sku, '204251691');
  assert.equal(p.rows[0].name, 'Stanfield Dual Power Layflat Loveseat');
  assert.equal(p.rows[0].color, 'Everest');
  assert.equal(p.rows[0].vendor, '');
  assert.equal(p.rows[0].qty, '1');
  assert.equal(p.rows[0].reg, '1669.95');
  assert.equal(p.rows[0].price, '1502.95');
  assert.equal(p.rows[0].platinum, '179.95');
  assert.equal(p.deliveryType, 'White Glove Delivery');
  assert.equal(p.deliveryFee, '199.99');
  assert.equal(p.zip, '08889');
  assert.equal(p.platinum, '179.95');
  assert.equal(p.platinumOn, false);
  assert.equal(p.original, '1669.95');
  assert.equal(p.savings, '167.00');
  assert.equal(p.tax, '112.82');
  assert.equal(p.total, '1815.76');
  assert.equal(p.check.ok, true);
  assert.equal(p.check.formula, '(1669.95 − 167.00 + 199.99) × 6.625% = 112.82');
  assertNoCustomer(p);
});

test('OCR noise and a missing vendor dot still read the sale price', function(){
  var page = loadPage();
  var text = sampleCart()
    .replace('Everest · SKU 204251691', 'Everest SKU 204251691')
    .replace('$1,502.95', '$1,5O2.95');
  var p = parse(page.cart, text);
  assert.equal(p.rows.length, 1);
  assert.equal(p.rows[0].color, 'Everest');
  assert.equal(p.rows[0].vendor, '');
  assert.equal(p.rows[0].price, '1502.95');
  assert.equal(p.rows[0].reg, '1669.95');
  assert.equal(p.check.ok, true);
});

test('a multi-item cart reads a non-sale line and a quantity above 1', function(){
  var page = loadPage();
  var text = [
    "Pat Example's Cart",
    'Stanfield Dual Power Layflat Loveseat',
    'Everest · SKU 204251691',
    '- 1 +',
    '$1,669.95 $1,502.95',
    'Or as low as $47/mo for 36 mos at $1,669.95',
    'White Glove Delivery',
    'Platinum Protection+$179.95',
    'Rowan Panel Bed',
    'Ashley · SKU 100023629',
    '- 2 +',
    '$499.00',
    'Or as low as $17/mo for 36 mos at $499.00',
    'White Glove Delivery',
    'Platinum Protection+$99.95',
    '+ Custom Special Order',
    CUSTOMER,
    'Subtotal $2,667.95',
    'Savings -$167.00',
    'White Glove Delivery $199.99',
    'Estimated tax $178.94',
    'ZIP 08889 (billing address) · Change',
    'Total $2,879.88'
  ].join('\n');
  var p = parse(page.cart, text);
  assert.equal(p.rows.length, 2);
  assert.equal(p.rows[1].sku, '100023629');
  assert.equal(p.rows[1].name, 'Rowan Panel Bed');
  assert.equal(p.rows[1].color, 'Ashley');
  assert.equal(p.rows[1].vendor, '');
  assert.equal(p.rows[1].qty, '2');
  assert.equal(p.rows[1].reg, '499.00');
  assert.equal(p.rows[1].price, '499.00');
  assert.equal(p.rows[0].qty, '1');
  assert.equal(p.rows[0].price, '1502.95');
  assert.equal(p.check.ok, true);
  assert.equal(p.check.formula, '(2667.95 − 167.00 + 199.99) × 6.625% = 178.94');
  assertNoCustomer(p);
});

test('Platinum toggled on the whole purchase is included in the tax check', function(){
  var page = loadPage();
  var text = sampleCart()
    .replace('Estimated tax $112.82', 'Platinum Protection $179.95\nEstimated tax $124.74')
    .replace('Total $1,815.76', 'Total $2,007.63');
  var p = parse(page.cart, text);
  assert.equal(p.platinumOn, true);
  assert.equal(p.platinum, '179.95');
  assert.equal(p.rows[0].platinum, '179.95');
  assert.equal(p.check.ok, true);
  assert.equal(p.check.formula, '(1669.95 − 167.00 + 199.99 + 179.95) × 6.625% = 124.74');
});

test('a tax that does not match the ZIP rate warns and blocks add until the rep confirms', function(){
  var page = loadPage();
  var text = sampleCart().replace('Estimated tax $112.82', 'Estimated tax $110.00').replace('Total $1,815.76', 'Total $1,812.94');
  var p = parse(page.cart, text);
  assert.equal(p.check.ok, false);
  assert.match(p.check.warnings.join(' '), /\(1669\.95 − 167\.00 \+ 199\.99\) × 6\.625% = 112\.82/);
  assert.match(p.check.warnings.join(' '), /does not match/);
  page.cart.seedReview(p.rows, p);
  var doc = page.win.document;
  var status = doc.getElementById('rcartstatus');
  assert.match(status.textContent, /112\.82/);
  assert.match(status.textContent, /does not match/);
  assert.equal(doc.querySelector('[data-cart=add]').disabled, true);
  var box = doc.querySelector('[data-cartfield="verified"]');
  assert.ok(box);
  box.checked = true;
  box.dispatchEvent(new page.win.Event('change', {bubbles:true}));
  assert.equal(doc.querySelector('[data-cart=add]').disabled, false);
});

test('delivery stays blank until the cart fee is used, and the customer card is not stored', function(){
  var page = loadPage();
  var p = parse(page.cart, sampleCart());
  page.win.fetch = function(){return Promise.resolve({ok:true, json:function(){return Promise.resolve({})}})};
  page.api.load({
    name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'', dl:'', ext:false, notes:'', pn:'',
    items:[]
  });
  page.cart.seedReview(p.rows, p);
  var doc = page.win.document;
  assert.equal(doc.getElementById('rdel').value, '');
  var use = doc.querySelector('[data-cart=usedelivery]');
  assert.ok(use);
  assert.match(use.textContent, /\$199\.99/);
  use.click();
  assert.equal(doc.getElementById('rdel').value, '199.99');
  doc.getElementById('rdel').value = '';
  doc.getElementById('rdel').dispatchEvent(new page.win.Event('input', {bubbles:true}));
  page.cart.seedReview(p.rows, p);
  assert.equal(doc.querySelector('[data-cart=add]').disabled, false);
  page.cart.commit();
  assert.equal(doc.getElementById('rdel').value, '');
  assert.equal(doc.getElementById('rzip').value, '08889');
  var saved = page.win.localStorage.getItem('vf-rep-v1') || '';
  assertNoCustomer(saved);
  assert.match(saved, /Jamie Cole/);
  assert.match(saved, /204251691/);
  assert.equal(saved.indexOf('data:image'), -1);
  var state = page.cart.state();
  assert.equal(state.image, undefined);
  assert.equal(JSON.stringify(state).indexOf('Pat Example'), -1);
  return new Promise(function(res){ setTimeout(res, 0); });
});

test('the previous cart layout is still read when the new POS markers are absent', function(){
  var cart = loadPage().cart;
  function W(t,x0,y0,x1,y1){return {t:t,x0:x0,y0:y0,x1:x1,y1:y1}}
  function line(words,y,x){var out=[],cx=x||100;words.forEach(function(t){var wdt=t.length*13+6;out.push(W(t,cx,y,cx+wdt,y+28));cx+=wdt+10});return out}
  var ws = [];
  ws = ws.concat(line(['Magdalena','7pc','Dining','Set'],230));
  ws = ws.concat(line(['SKU:','797015027'],300));
  ws = ws.concat(line(['Color:','Espresso'],350));
  ws = ws.concat(line(['Quantity:','2'],395));
  ws = ws.concat(line(['$1,299.00','$1,O99.00'],440));
  var text = ws.map(function(w){return w.t}).join(' ');
  var p = cart.parse(text, ws, 1000, 2200);
  assert.notEqual(p.layout, 'pos');
  assert.equal(p.rows.length, 1);
  assert.equal(p.rows[0].name, 'Magdalena 7pc Dining Set');
  assert.equal(p.rows[0].sku, '797015027');
  assert.equal(p.rows[0].qty, '2');
  assert.equal(p.rows[0].price, '1099.00');
});

test('Stanfield 204251691 keeps the website color, size, and showroom delivery', function(){
  var saved = require('../sku-details.json')['204251691'];
  var index = require('../sku-index.json')['204251691'];
  assert.deepEqual(index, ['Stanfield Dual Power Layflat Loveseat', '/living-rooms/loveseats/stanfield-dual-power-layflat-loveseat-204251691']);
  assert.equal(saved.color, 'Everest');
  assert.equal(saved.w, 66.5);
  assert.equal(saved.d, 38);
  assert.equal(saved.h, 41);
  assert.match(saved.delivery, /^Get it by /);
  assert.match(saved.checked, /^\d{4}-\d{2}-\d{2}$/);
  var page = loadPage();
  var searches = 0;
  page.win.fetch = function(url){
    var s = String(url);
    if(/\/search\//.test(s)) searches++;
    if(/sku-index\.json/.test(s)) return Promise.resolve({ok:true, json:function(){return Promise.resolve({'204251691':index})}});
    if(/sku-details\.json/.test(s)) return Promise.resolve({ok:true, json:function(){return Promise.resolve({'204251691':saved})}});
    return Promise.resolve({ok:true, json:function(){return Promise.resolve({})}});
  };
  page.cart.seedReview([{sku:'204251691', name:'Stanfield Dual Power Layflat Loveseat', vendor:'Everest', price:'1502.95', reg:'1669.95', qty:'1'}], {layout:'pos'});
  return page.cart.enrich().then(function(rows){
    assert.equal(searches, 0);
    assert.equal(rows[0].color, 'Everest');
    assert.equal(rows[0].size, '66.5" W x 38" D x 41" H');
    assert.match(rows[0].del, /^Get it by /);
    assert.equal(page.win.document.getElementById('rcartpanel').textContent.indexOf('Size not found, type it in'), -1);
  });
});

test('a cart SKU missing from the index is still searched, and a missing size can be typed', function(){
  var page = loadPage();
  var searches = 0;
  page.win.fetch = function(url){
    var s = String(url);
    if(/sku-index\.json/.test(s)) return Promise.resolve({ok:true, json:function(){return Promise.resolve({})}});
    if(/sku-details\.json/.test(s)) return Promise.resolve({ok:true, json:function(){return Promise.resolve({})}});
    if(/\/search\//.test(s)){
      searches++;
      return Promise.resolve({ok:true, json:function(){return Promise.resolve({response:{total_num_results:1, results:[{value:'New Sofa', variations:[{value:'New Sofa', data:{
        variation_id:'999000111',
        url:'/living-rooms/sofas/new-sofa-999000111',
        facets:[{name:'color', values:['Sage']}],
        Pricing:JSON.stringify({price:800, originalPrice:800, priceStyle:'Retail'})
      }}]}]}})}});
    }
    return Promise.resolve({ok:true, json:function(){return Promise.resolve({})}});
  };
  page.cart.seedReview([{sku:'999000111', name:'New Sofa', price:'800.00', reg:'800.00', qty:'1'}], {layout:'pos'});
  return page.cart.enrich().then(function(rows){
    assert.ok(searches > 0);
    assert.equal(rows[0].color, 'Sage');
    assert.equal(rows[0].size, '');
    assert.match(page.win.document.getElementById('rcartpanel').textContent, /Size not found, type it in/);
    var size = page.win.document.getElementById('cart0size');
    assert.ok(size);
    size.value = '80" W x 36" D x 34" H';
    size.dispatchEvent(new page.win.Event('input', {bubbles:true}));
    page.win.vfQuoteApi.load({name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08807', dl:'0', ext:false, notes:'', pn:'', items:[]});
    page.cart.commit();
    var mail = page.api.email();
    assert.match(mail, /Size: 80" W x 36" D x 34" H/);
    assert.equal(mail.indexOf('Collection:'), -1);
    return new Promise(function(res){ setTimeout(res, 20); });
  });
});

test('a new POS color is quoted as the color, not as a collection', function(){
  var page = loadPage();
  var p = parse(page.cart, benningtonCart());
  assert.equal(p.rows[0].color, 'Savannah Brown');
  assert.equal(p.rows[0].vendor, '');
  page.win.fetch = function(){ return Promise.resolve({ok:true, json:function(){ return Promise.resolve({}); }}); };
  page.api.load({name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08844', dl:'169.99', ext:false, notes:'', pn:'', items:[]});
  page.cart.seedReview(p.rows, p);
  page.cart.commit();
  var text = page.api.text();
  var mail = page.api.email();
  assert.match(text, /Bennington Manual Living Room Set, Savannah Brown/);
  assert.match(mail, /Bennington Manual Living Room Set, Savannah Brown/);
  assert.equal(text.indexOf('Collection:'), -1);
  assert.equal(mail.indexOf('Collection:'), -1);
  assert.equal(mail.indexOf('Collection: Savannah Brown'), -1);
  return new Promise(function(res){ setTimeout(res, 20); });
});

test('SKU details fill color, size and delivery time frame on the review row', function(){
  var page = loadPage();
  var calls = [];
  page.win.fetch = function(url){
    calls.push(String(url));
    var u = String(url);
    if(/sku-index\.json/.test(u)) return Promise.resolve({ok:true, json:function(){return Promise.resolve({'100003157':['Diem Vanity Mirror','/bedrooms/vanities/diem-vanity-mirror-100003157']})}});
    if(/sku-details\.json/.test(u)) return Promise.resolve({ok:true, json:function(){return Promise.resolve({'100003157':{color:'White', delivery:'Get it by Wednesday, December 9', checked:'2026-12-06', w:35, d:3, h:29}})}});
    return Promise.resolve({ok:true, json:function(){return Promise.resolve({response:{results:[], total_num_results:0}})}});
  };
  page.cart.merge({layout:'pos', rows:[{sku:'100003157', name:'Diem Vanity Mirror', price:'249.00', reg:'249.00', qty:'1'}]});
  return page.cart.enrich().then(function(rows){
    assert.ok(calls.some(function(u){return /sku-details\.json/.test(u)}));
    assert.equal(rows[0].color, 'White');
    assert.equal(rows[0].size, '35" W x 3" D x 29" H');
    assert.match(rows[0].del, /^Get it by /);
    var expectDel = page.win.VFQ.formatCustomerDateNote('Get it by Wednesday, December 9 (checked '+page.win.VFQ.checkedLabel('2026-12-06')+')');
    assert.equal(rows[0].del, expectDel);
  });
});

function benningtonCart(skuLine){
  return [
    'Bennington Manual Living Room Set',
    skuLine || 'Savannah Brown ·SKU 288051356',
    '1',
    '$1,099.90',
    'Or as low as $31/mo for 36 mos at $1,099.90',
    'White Glove Delivery',
    'Platinum Protection+$129.95',
    '+ Custom Special Order',
    'Platinum Protected for Entire Purchase',
    'Cover this entire purchase for only $129.95 or $2.16/mo',
    'Subtotal $1,099.90',
    'White Glove Delivery $169.99',
    'Estimated tax $84.13',
    'ZIP 08844 (billing address) · Change',
    'Total $1,354.02'
  ].join('\n');
}

function assertBennington(p){
  assert.equal(p.layout, 'pos');
  assert.equal(p.rows.length, 1);
  assert.equal(p.rows[0].sku, '288051356');
  assert.equal(p.rows[0].name, 'Bennington Manual Living Room Set');
  assert.equal(p.rows[0].color, 'Savannah Brown');
  assert.equal(p.rows[0].qty, '1');
  assert.equal(p.rows[0].price, '1099.90');
  assert.equal(p.rows[0].reg, '1099.90');
  assert.equal(p.deliveryType, 'White Glove Delivery');
  assert.equal(p.deliveryFee, '169.99');
  assert.equal(p.zip, '08844');
  assert.equal(p.platinumOn, false);
  assert.equal(p.original, '1099.90');
  assert.equal(p.tax, '84.13');
  assert.equal(p.total, '1354.02');
  assert.equal(p.check.ok, true);
  assert.equal(p.check.formula, '(1099.90 − 0.00 + 169.99) × 6.625% = 84.13');
}

test('a POS line with no space after the color separator still reads the SKU and color', function(){
  var page = loadPage();
  ['Savannah Brown ·SKU 288051356', 'Savannah Brown -SKU 288051356', 'Savannah Brown-SKU 288051356', 'Savannah Brown.SKU 288051356', 'Savannah Brown SKU288051356'].forEach(function(line){
    assertBennington(parse(page.cart, benningtonCart(line)));
  });
});

test('whole-purchase Platinum stays off when the cart only shows the offer price', function(){
  var page = loadPage();
  var p = parse(page.cart, benningtonCart());
  assert.equal(p.platinum, '129.95');
  assert.equal(p.platinumOn, false);
  assert.equal(p.check.ok, true);
  assert.equal(p.check.formula, '(1099.90 − 0.00 + 169.99) × 6.625% = 84.13');
  page.cart.merge({layout:'pos', rows:[{sku:'204251691', name:'Stanfield Dual Power Layflat Loveseat', price:'1502.95', reg:'1669.95', qty:'1'}], platinum:'179.95', platinumOn:true});
  assert.equal(page.cart.state().platinumOn, true);
  page.cart.merge(p);
  assert.equal(page.cart.state().platinumOn, false);
  assert.equal(p.check.ok, true);
});

test('a piece already in the quote can still be checked and added again', function(){
  var page = loadPage();
  page.api.load({name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08844', dl:'169.99', ext:false, notes:'', pn:'', items:[
    {n:'Raymour & Flanigan', d:'Bennington Manual Living Room Set', sku:'288051356', fin:'Savannah Brown', q:'1', p:'1099.90', rg:'1099.90'}
  ]});
  var p = parse(page.cart, benningtonCart());
  page.cart.merge(p);
  page.cart.seedReview(page.cart.state().rows, p);
  var doc = page.win.document;
  var box = doc.querySelector('[data-cartfield="on"]');
  assert.ok(box);
  assert.equal(box.disabled, false);
  assert.equal(box.checked, false);
  assert.match(doc.getElementById('rcartpanel').textContent, /Already in quote as item 1/);
  box.checked = true;
  box.dispatchEvent(new page.win.Event('change', {bubbles:true}));
  var add = doc.querySelector('[data-cart="add"]');
  assert.equal(add.disabled, false);
  assert.match(add.textContent, /Add checked pieces \(1\)/);
  page.cart.commit();
  var skus = JSON.parse(page.win.localStorage.getItem('vf-rep-v1') || '{}').items.map(function(x){ return x.sku; });
  assert.deepEqual(skus, ['288051356', '288051356']);
});

test('phone OCR of the Bennington cart keeps the SKU when the separator becomes a hyphen and the total has a split dollar amount', function(){
  var page = loadPage();
  var text = [
    'Bennington Manual Living Room Set',
    'Savannah Brown -SKU 288051356',
    '$1,099.90',
    '1 Or as low as $31/mo for 36 mos at',
    "$1,099.90'",
    'Platinum Protection+%$129.95',
    'White Glove Delivery',
    '+ Custom Special Order Platinum Protected for Entire Purchase',
    'Cover this entire purchase for only',
    '$129.95 or $2.16/mo',
    'Subtotal $1,099.90',
    'White Glove Delivery $169.99',
    'Estimated tax $84.13',
    'ZIP 08844 (billing address) - Change',
    'Total $1 ,354.02'
  ].join('\n');
  var p = parse(page.cart, text);
  assertBennington(p);
  assert.equal(JSON.stringify(p).indexOf('Pat Example'), -1);
});
