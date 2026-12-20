'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('fs');
var path = require('path');
var {JSDOM} = require('jsdom');

var root = path.join(__dirname, '..');
var DISCLOSURE = 'Displayed prices are regular prices. Financing longer than 18 months cannot be combined with sale or outlet pricing.';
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
  var api = dom.window.vfQuoteApi;
  var err = dom.window.document.getElementById('nj-err');
  assert.ok(api, 'quote API did not load' + (err && err.textContent ? ': ' + err.textContent.slice(0, 300) : ''));
  return {dom: dom, api: api};
}
test.afterEach(function(){
  while(openPages.length){
    var dom = openPages.pop();
    try{ dom.window.__vfStop(); }catch(e){}
    try{ dom.window.close(); }catch(e){}
  }
});

test('the page source keeps cart preview hidden until pieces are added and does not ship new secrets', function(){
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var rules = fs.readFileSync(path.join(root, 'quote-rules.js'), 'utf8');
  assert.match(html, /store:'Bridgewater'/);
  assert.match(html, /store:'Cherry Hill'/);
  assert.match(html, /function cartPreviewReady\(\)\{return CART\.added\.length>0/);
  assert.match(html, /pv\.hidden=!cartPreviewReady\(\)/);
  assert.match(html, /data-cart="preview"'\+\(cartPreviewReady\(\)\?'':' hidden'\)/);
  assert.equal(rules.indexOf('NAEEM_REP_PIN'), -1);
  assert.equal(rules.indexOf('HANS_REP_PIN'), -1);
  assert.equal(rules.indexOf('LOG_TOKEN'), -1);
  assert.equal(html.indexOf('XW9222'), -1);
});

test('both real text and email include the disclosure, and longer than 18 months quotes the regular price', function(){
  var api = loadPage().api;
  api.load({
    name: 'Jamie',
    phone: '9085550100',
    email: 'jamie@example.com',
    zip: '08807',
    dl: '0',
    ext: false,
    notes: '',
    pn: '',
    items: [{v: 'Raymour & Flanigan', d: 'Lugano chair', sku: '218092233', p: '100.00', rg: '150.00', q: '1', fin: 'Gray'}]
  });
  var text = api.text();
  var email = api.email();
  assert.equal(text.indexOf(DISCLOSURE), -1);
  assert.equal(email.indexOf(DISCLOSURE), -1);
  assert.equal(text.indexOf('Displayed prices are regular prices.'), -1);
  assert.match(text, /\$100\.00/);
  assert.match(text, /Delivery to 08807: \$0\.00/);
  assert.match(text, /Sales tax \(NJ 6\.625%\)/);
  assert.match(text, /Estimated total:/);
  assert.match(email, /Estimated total:/);
  assert.match(text, /72 hours/);
  assert.match(text, /Reply YES \(Quote #/);
  assert.match(email, /reply YES to this email \(Quote #/i);
  assert.match(text, /Cell /);
  assert.match(text, /Bridgewater/);
  assert.equal(email.indexOf('Cell '), -1);
  assert.match(email, /Prepared by /);

  api.load({
    name: 'Jamie', phone: '9085550100', email: 'jamie@example.com', zip: '08807', dl: '0', ext: true, notes: '', pn: '',
    items: [{v: 'Raymour & Flanigan', d: 'Lugano chair', sku: '218092233', p: '100.00', rg: '150.00', q: '1'}]
  });
  text = api.text();
  email = api.email();
  assert.match(text, /Items: \$150\.00/);
  assert.match(email, /Regular price: \$150\.00/);
  assert.equal(text.indexOf('Displayed prices are regular prices.'), -1);
  assert.equal(email.indexOf('Displayed prices are regular prices.'), -1);
  assert.equal(text.split('Financing terms longer than 18 months cannot be combined with sale pricing. Regular prices apply.').length, 2);
  assert.equal(email.split('Financing terms longer than 18 months cannot be combined with sale pricing. Regular prices apply.').length, 2);
  assert.equal(text.indexOf('$100.00'), -1);
  assert.equal(email.indexOf('$100.00'), -1);
  assert.ok(api.valid('sms').length === 0, JSON.stringify(api.valid('sms')));
});

test('missing regular price blocks preview, blank delivery is not zero, and edits invalidate preview', function(){
  var page = loadPage();
  var api = page.api;
  var dom = page.dom;
  api.load({
    name: 'Jamie', phone: '9085550100', email: 'jamie@example.com', zip: '08002', dl: '', ext: false, notes: '', pn: '',
    items: [{v: 'Raymour & Flanigan', d: 'Sofa', p: '200.00', q: '1'}]
  });
  var blocked = api.preview('sms');
  assert.equal(blocked.sms, '');
  assert.equal(dom.window.document.getElementById('rpreview').hidden, true);
  assert.ok(api.valid('sms').some(function(row){return row[0] === 'rdel'}));
  assert.equal(api.text().indexOf('Delivery: $0.00'), -1);
  assert.match(api.text(), /Delivery: not entered|enter the delivery charge/);

  api.load({
    name: 'Jamie', phone: '9085550100', email: 'jamie@example.com', zip: '08002', dl: '0', ext: false, notes: '', pn: '',
    items: [{v: 'Raymour & Flanigan', d: 'Sofa', p: '200.00', q: '1'}]
  });
  var preview = api.preview('sms');
  assert.equal(preview.sms.indexOf(DISCLOSURE), -1);
  assert.match(preview.sms, /Delivery to 08002: \$0\.00/);
  assert.equal(preview.hidden, false);
  var emailPreview = api.preview('mail');
  assert.equal(emailPreview.mail.indexOf(DISCLOSURE), -1);

  var field = dom.window.document.getElementById('rdel');
  field.value = '25';
  field.dispatchEvent(new dom.window.Event('input', {bubbles: true}));
  assert.equal(dom.window.document.getElementById('rpreview').hidden, true);
  assert.notEqual(api.text(), preview.sms);
  var again = api.preview('sms');
  assert.match(again.sms, /Delivery to 08002: \$25\.00/);
  assert.equal(again.body.indexOf(DISCLOSURE), -1);

  api.load({
    name: 'Jamie', phone: '9085550100', email: 'jamie@example.com', zip: '08002', dl: '25', ext: true, notes: '', pn: '',
    items: [{v: 'Raymour & Flanigan', d: 'Sofa', p: '200.00', q: '1', tg: {t: 'sale'}}]
  });
  var missing = api.preview('mail');
  assert.equal(missing.mail, '');
  assert.ok(api.valid('mail').some(function(row){return /regular price/i.test(row[1])}));
});

test('applying website prices while financing is longer than 18 months does not put the sale price back', function(){
  var api = loadPage().api;
  var web = {ok: 1, t: Date.now(), p: 365.75, o: 385, st: 'Outlet', u: '/outlet/sofas-sectionals-clearance/lugano-microfiber-left-arm-facing-recliner-218092233', nm: 'Lugano Microfiber Left Arm Facing Recliner', color: '', colorState: 'unconfirmed', delState: 'unconfirmed', delText: '', delReason: 'No ZIP-based delivery estimate for 08807 is in the website search. Stock dates and lead times are not delivery promises.', sku: '218092233', zip: '08807', discounted: 1};
  api.load({
    name: 'Jamie', phone: '9085550100', email: 'jamie@example.com', zip: '08807', dl: '199', ext: true, notes: '', pn: '',
    items: [{v: 'Raymour & Flanigan', d: 'My note name', sku: '218092233', fin: 'Rep color', p: '10.00', rg: '', q: '1', e: 'Ask the warehouse', w: web}]
  });
  assert.equal(api.items()[0].d, 'My note name');
  assert.equal(api.items()[0].fin, 'Rep color');
  assert.equal(api.items()[0].e, 'Ask the warehouse');
  api.applyPrice(0);
  assert.equal(api.items()[0].p, '365.75');
  assert.equal(api.items()[0].rg, '385.00');
  assert.equal(api.items()[0].d, 'My note name');
  assert.equal(api.items()[0].e, 'Ask the warehouse');
  api.applyName(0);
  assert.equal(api.items()[0].d, 'Lugano Microfiber Left Arm Facing Recliner');
  var text = api.text();
  assert.match(text, /Items: \$385\.00/);
  assert.equal(text.indexOf('$365.75'), -1);
  assert.match(api.email(), /Regular price: \$385\.00/);
  assert.match(api.email(), /Ask the warehouse/);
});

test('added-items confirmation follows the quote item, not the stale import name', function(){
  var page = loadPage();
  var api = page.api;
  var cart = page.dom.window.vfCart;
  api.load({
    name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08002', dl:'0', ext:false, notes:'', pn:'',
    items:[
      {v:'Raymour & Flanigan', d:'Magdalena Server', sku:'750015022', q:'1', p:'714.97', rg:'714.97'},
      {v:'Raymour & Flanigan', d:'Magdalena 7pc Dining set', sku:'797015027', q:'2', p:'1099.00', rg:'1099.00'}
    ]
  });
  cart.seed([
    {sku:'750015022', name:'Magdalena Server', price:'714.97', reg:'714.97'},
    {sku:'797015027', name:'A', price:'10.00', reg:'10.00'}
  ]);
  var shown = cart.confirmText();
  assert.match(shown, /Magdalena 7pc Dining set/);
  assert.match(shown, /2 × \$1,099\.00/);
  assert.equal(shown.indexOf('\nA\n'), -1);
  assert.doesNotMatch(shown, /^A$/m);
  var preview = cart.previewText();
  assert.match(preview, /Magdalena 7pc Dining set/);
  assert.doesNotMatch(preview, /\n1\. A\n/);
  page.dom.window.document.getElementById('rq1').value = '1';
  page.dom.window.document.getElementById('rq1').dispatchEvent(new page.dom.window.Event('input', {bubbles:true}));
  assert.match(cart.confirmText(), /1 × \$1,099\.00/);
  page.dom.window.document.querySelector('[data-rrm="1"]').click();
  assert.equal(cart.confirmText().indexOf('797015027'), -1);
  assert.match(cart.confirmText(), /Magdalena Server/);
});

test('a one-letter name cannot be sent until the rep confirms it, and a short real name can', function(){
  var api = loadPage().api;
  api.load({
    name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08002', dl:'0', ext:false, notes:'', pn:'',
    items:[{v:'Raymour & Flanigan', d:'A', sku:'797015027', q:'1', p:'1099.00', rg:'1099.00'}]
  });
  assert.equal(api.preview('sms').sms, '');
  assert.ok(api.valid('sms').some(function(row){return /incomplete/i.test(row[1])}));
  api.load({
    name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08002', dl:'0', ext:false, notes:'', pn:'',
    items:[{v:'Raymour & Flanigan', d:'A', sku:'797015027', q:'1', p:'1099.00', rg:'1099.00', nameOk:true}]
  });
  assert.match(api.text(), /Here’s your quote for A\./);
  assert.match(api.email(), /\n1\. A\n/);
  api.load({
    name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08002', dl:'0', ext:false, notes:'', pn:'',
    items:[{v:'Raymour & Flanigan', d:'TV', sku:'797015027', q:'1', p:'1099.00', rg:'1099.00', e:'Get it in 3-5 Weeks'}]
  });
  var text = api.text();
  var email = api.email();
  assert.match(email, /Estimated delivery: Get it in 3-5 Weeks/);
  assert.equal(email.indexOf('Est. delivery (showroom ZIP 08807)'), -1);
  assert.match(email, /showroom ZIP 08807/);
  assert.match(text, /Delivery timing is an estimate based on showroom ZIP 08807\./);
  assert.match(text, /subject to confirmation and is not a guarantee/);
  assert.match(text, /Est\. delivery: Get it in 3-5 Weeks/);
  assert.equal(text.indexOf('November 9'), -1);
});

test('punctuation-only cart names are flagged before add and cannot be confirmed', function(){
  var page = loadPage();
  var cart = page.dom.window.vfCart;
  var doc = page.dom.window.document;
  cart.seedReview([
    {sku:'750015022', name:'Magdalena Server', price:'714.97', reg:'714.97', color:''},
    {sku:'797015027', name:'- -', price:'1099.00', reg:'1099.00', color:'Golden Brown Mango'}
  ]);
  var panel = doc.getElementById('rcartpanel').textContent;
  assert.match(panel, /Name not readable/);
  assert.match(panel, /- - is not a product name/);
  var lookup = doc.querySelector('[data-cart=skulookup]');
  assert.ok(lookup);
  assert.equal(lookup.disabled, false);
  var add = doc.querySelector('[data-cart=add]');
  assert.equal(add.disabled, true);
  assert.equal(add.textContent, 'Add checked pieces (2)');
  assert.equal(doc.querySelector('[data-cartfield=nameOk]'), null);
  var name = doc.querySelector('[data-cartrow="1"][data-cartfield=name]');
  name.value = 'Magdalena 7pc Dining set';
  name.dispatchEvent(new page.dom.window.Event('input', {bubbles:true}));
  assert.equal(doc.querySelector('[data-cart=add]').disabled, false);
  cart.seedReview([
    {sku:'797015027', name:'A', price:'1099.00', reg:'1099.00'}
  ]);
  assert.equal(doc.querySelector('[data-cart=add]').disabled, true);
  assert.ok(doc.querySelector('[data-cartfield=nameOk]'));
  cart.seedReview([
    {sku:'797015027', name:'A', price:'1099.00', reg:'1099.00', nameOk:true}
  ]);
  assert.equal(doc.querySelector('[data-cart=add]').disabled, false);
  ['- -','','A'].forEach(function(name){
    cart.seedReview([{sku:'797015027', name:name, price:'1099.00', reg:'1099.00'}]);
    var btn = doc.querySelector('[data-cart=skulookup]');
    assert.ok(btn, 'lookup missing for '+JSON.stringify(name));
    assert.equal(btn.disabled, false);
  });
});

test('a protector code fills list details without erasing a typed name and keeps the code on the quote', async function(){
  var page = loadPage();
  var api = page.api;
  var doc = page.dom.window.document;
  var win = page.dom.window;
  api.load({name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08002', dl:'0', notes:'', pn:'', items:[{v:'Raymour & Flanigan', d:'', sku:'', p:'', q:'1'}]});
  var sku = doc.getElementById('rsk0');
  sku.value = 'mat5verqu';
  sku.dispatchEvent(new win.Event('input', {bubbles:true}));
  sku.dispatchEvent(new win.Event('focusout', {bubbles:true}));
  var panel = doc.getElementById('rprot0');
  assert.match(panel.textContent, /Protector code MAT5VERQU: Ver-Tex Queen, \$279\.99\. Includes the 5-Year Platinum Mattress Plan\./);
  assert.equal(panel.textContent.indexOf('pet'), -1);
  assert.equal(doc.getElementById('rd0').value, '');
  doc.querySelector('[data-protuse="0"]').click();
  assert.equal(doc.getElementById('rd0').value, 'BEDGEAR Ver-Tex Performance® Mattress Protector, Queen');
  assert.equal(doc.getElementById('rp0').value, '279.99');
  assert.equal(doc.getElementById('rg0').value, '');
  assert.equal(doc.getElementById('rsk0').value, 'mat5verqu');
  assert.equal(doc.getElementById('rvn0').value, '');
  assert.equal(doc.querySelector('[data-protuse="0"]'), null);
  var seen = [];
  win.VFQ.matchResults = function(j, looked){ seen.push(looked); return {ok:1, p:279.99, st:'Retail', u:'/mattresses/protectors/ver-tex-498141440', nm:'BEDGEAR Ver-Tex Performance Mattress Protector', color:'', colorState:'unconfirmed', delState:'website', delText:'Get it in 3-5 Weeks', sku:'498141440', zip:'08002', discounted:0}; };
  win.fetch = function(){ return Promise.resolve({ok:true, json:function(){return Promise.resolve({})}}); };
  doc.querySelector('[data-wp="0"]').click();
  await new Promise(function(r){setTimeout(r, 40)});
  assert.deepEqual(seen, ['498141440']);
  assert.equal(doc.getElementById('rsk0').value, 'mat5verqu');
  assert.match(doc.getElementById('rw0').textContent, /Get it in 3-5 Weeks/);
  assert.match(api.email(), /SKU mat5verqu/);
  assert.equal(api.text().indexOf('SKU mat5verqu'), -1);
  assert.match(api.text(), /Here’s your quote for BEDGEAR Ver-Tex/);

  api.load({name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08002', dl:'0', notes:'', pn:'', items:[{v:'Raymour & Flanigan', d:'Queen protector I typed', sku:'MAT5ACTQU', p:'300.00', q:'1'}]});
  assert.equal(doc.getElementById('rd0').value, 'Queen protector I typed');
  assert.ok(doc.querySelector('[data-protuse="0"]'));
  assert.match(doc.getElementById('rprot0').textContent, /List price is \$329\.00/);
  doc.querySelector('[data-wp="0"]').click();
  assert.match(doc.getElementById('rw0').textContent, /This protector isn.t listed on the website, so confirm delivery in store\./);
  assert.equal(doc.getElementById('rw0').textContent.indexOf('9-digit'), -1);
  assert.equal(doc.getElementById('rd0').value, 'Queen protector I typed');
  assert.equal(doc.getElementById('rp0').value, '300.00');
  doc.querySelector('[data-protuse="0"]').click();
  assert.equal(doc.getElementById('rd0').value, 'Tempur Queen Mattress Protector');
  assert.equal(doc.getElementById('rp0').value, '300.00');

  api.load({name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08002', dl:'0', notes:'', pn:'', items:[{v:'Raymour & Flanigan', d:'', sku:'MAT5NOPE', p:'', q:'1'}]});
  doc.querySelector('[data-wp="0"]').click();
  assert.match(doc.getElementById('rw0').textContent, /This code isn.t in the protector list\. Enter the 9-digit website SKU to check the website\./);
  assert.equal(doc.getElementById('rprot0').textContent, '');
});

test('a garbled name does not block SKU 280019716, and one tap fills the website fields', async function(){
  var page = loadPage();
  var api = page.api;
  var doc = page.dom.window.document;
  var win = page.dom.window;
  var fixture = {response:{total_num_results:1, results:[{value:'Adrienne Power Recliner', variations:[{value:'Adrienne Power Recliner', data:{
    variation_id:'280019716',
    url:'/outlet/chairs-recliners-clearance/adrienne-power-recliner-280019716',
    Pricing:'{"price":499.99,"originalPrice":899.99,"priceStyle":"Outlet"}',
    facets:[{name:'Color', values:['Gray']}],
    zipDeliveryEstimate:'Get it in 2-4 weeks',
    zipDeliveryZip:'08807'
  }}]}]}};
  var terms = [];
  win.fetch = function(url){
    var s = String(url);
    if(s.indexOf('sku-index.json') >= 0 || s.indexOf('sku-details.json') >= 0) return Promise.resolve({ok:false, status:404, json:function(){return Promise.resolve({})}});
    if(s.indexOf('/search/') < 0) return Promise.resolve({ok:false, status:404, json:function(){return Promise.resolve({})}});
    var term = decodeURIComponent(s.split('/search/')[1].split('?')[0]);
    terms.push(term);
    var body = term.toLowerCase() === 'recliner' ? fixture : {response:{total_num_results:0, results:[]}};
    return Promise.resolve({ok:true, json:function(){return Promise.resolve(body)}});
  };
  api.load({name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08002', dl:'0', ext:false, notes:'', pn:'', items:[{v:'Raymour & Flanigan', d:'BR ~ Hie AR RE', sku:'280019716', q:'1', p:'10.00', fin:'', e:''}]});
  doc.querySelector('[data-wp="0"]').click();
  await new Promise(function(r){setTimeout(r, 80)});
  assert.equal(terms[0], 'sofa');
  assert.ok(terms.indexOf('recliner') >= 0);
  assert.equal(terms.indexOf('BR ~ Hie AR RE'), -1);
  assert.equal(doc.getElementById('rd0').value, 'BR ~ Hie AR RE');
  assert.match(doc.getElementById('rw0').textContent, /Adrienne Power Recliner/);
  assert.match(doc.getElementById('rw0').textContent, /Replace the unreadable name with the website name/);
  doc.querySelector('[data-wpall="0"]').click();
  assert.equal(doc.getElementById('rd0').value, 'Adrienne Power Recliner');
  assert.equal(doc.getElementById('rfn0').value, 'Gray');
  assert.equal(doc.getElementById('rp0').value, '499.99');
  assert.equal(doc.getElementById('rg0').value, '899.99');
  assert.equal(doc.getElementById('re0').value, 'Get it in 2-4 weeks');

  api.load({name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08002', dl:'0', ext:true, notes:'', pn:'', items:[{v:'Raymour & Flanigan', d:'BR ~ Hie AR RE', sku:'280019716', q:'1', p:'10.00', fin:'', e:'Ask the warehouse'}]});
  doc.querySelector('[data-wp="0"]').click();
  await new Promise(function(r){setTimeout(r, 80)});
  doc.querySelector('[data-wpall="0"]').click();
  assert.equal(doc.getElementById('rp0').value, '499.99');
  assert.equal(doc.getElementById('rg0').value, '899.99');
  assert.match(api.email(), /Regular price: \$899\.99/);
  assert.equal(doc.getElementById('rd0').value, 'Adrienne Power Recliner');
  assert.equal(doc.getElementById('re0').value, 'Get it in 2-4 weeks');
});

test('the SKU index names Ella Marie and Adrienne before any category search', async function(){
  var page = loadPage();
  var api = page.api;
  var doc = page.dom.window.document;
  var win = page.dom.window;
  var index = {
    '545060179': ['Ella Marie Triple Power Swivel Glider Recliner', '/nursery/rocking-chairs/ella-marie-triple-power-swivel-glider-recliner-545060179'],
    '280019716': ['Adrienne Power Recliner', '/outlet/chairs-recliners-clearance/adrienne-power-recliner-280019716']
  };
  function hit(name, sku, url, price){
    return {response:{total_num_results:1, results:[{value:name, variations:[{value:name, data:{
      variation_id:sku, url:url,
      Pricing:JSON.stringify({price:price, originalPrice:price + 100, priceStyle:'Outlet'}),
      facets:[{name:'Color', values:['Gray']}],
      zipDeliveryEstimate:'Get it by Thu',
      zipDeliveryZip:'08807'
    }}]}]}};
  }
  var searched = [];
  win.fetch = function(url){
    var s = String(url);
    if(s.indexOf('sku-index.json') >= 0) return Promise.resolve({ok:true, json:function(){return Promise.resolve(index)}});
    if(s.indexOf('sku-details.json') >= 0 || s.indexOf('/search/') < 0) return Promise.resolve({ok:false, status:404, json:function(){return Promise.resolve({})}});
    var term = decodeURIComponent(s.split('/search/')[1].split('?')[0]);
    searched.push(term);
    if(term === 'Ella Marie Triple Power Swivel Glider Recliner') return Promise.resolve({ok:true, json:function(){return Promise.resolve(hit(term, '545060179', index['545060179'][1], 799))}});
    if(term === 'Adrienne Power Recliner') return Promise.resolve({ok:true, json:function(){return Promise.resolve(hit(term, '280019716', index['280019716'][1], 499))}});
    return Promise.resolve({ok:true, json:function(){return Promise.resolve({response:{total_num_results:0, results:[]}})}});
  };
  api.load({name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08002', dl:'0', notes:'', pn:'', items:[{v:'Raymour & Flanigan', d:'BR ~ Hie AR RE', sku:'545060179', q:'1', p:''}]});
  doc.querySelector('[data-wp="0"]').click();
  await new Promise(function(r){setTimeout(r, 40)});
  assert.equal(searched[0], 'Ella Marie Triple Power Swivel Glider Recliner');
  assert.equal(doc.getElementById('rd0').value, 'BR ~ Hie AR RE');
  assert.match(doc.getElementById('rw0').textContent, /Ella Marie Triple Power Swivel Glider Recliner/);
  assert.match(doc.getElementById('rw0').textContent, /Get it by Thu/);
  doc.querySelector('[data-wpname="0"]').click();
  assert.equal(doc.getElementById('rd0').value, 'Ella Marie Triple Power Swivel Glider Recliner');

  searched = [];
  api.load({name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08002', dl:'0', notes:'', pn:'', items:[{v:'Raymour & Flanigan', d:'', sku:'280019716', q:'1', p:''}]});
  doc.querySelector('[data-wp="0"]').click();
  await new Promise(function(r){setTimeout(r, 40)});
  assert.equal(searched[0], 'Adrienne Power Recliner');
  assert.match(doc.getElementById('rw0').textContent, /Use website name/);

  searched = [];
  win.fetch = function(url){
    var s = String(url);
    if(s.indexOf('sku-index.json') >= 0) return Promise.resolve({ok:true, json:function(){return Promise.resolve(index)}});
    if(s.indexOf('sku-details.json') >= 0 || s.indexOf('/search/') < 0) return Promise.resolve({ok:false, status:404, json:function(){return Promise.resolve({})}});
    searched.push(decodeURIComponent(s.split('/search/')[1].split('?')[0]));
    return Promise.resolve({ok:true, json:function(){return Promise.resolve({response:{total_num_results:0, results:[]}})}});
  };
  api.load({name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08002', dl:'0', notes:'', pn:'', items:[{v:'Raymour & Flanigan', d:'BR ~ Hie AR RE', sku:'545060179', q:'1', p:''}]});
  doc.querySelector('[data-wp="0"]').click();
  await new Promise(function(r){setTimeout(r, 30)});
  assert.equal(doc.getElementById('rd0').value, 'BR ~ Hie AR RE');
  assert.match(doc.getElementById('rw0').textContent, /Ella Marie Triple Power Swivel Glider Recliner/);
  assert.match(doc.getElementById('rw0').textContent, /Use website name|Replace the unreadable name/);
  assert.match(doc.getElementById('rw0').innerHTML, /ella-marie-triple-power-swivel-glider-recliner-545060179/);
  assert.equal(doc.getElementById('rw0').textContent.indexOf('$'), -1);
});

test('SKU lookup starts for an unreadable name and does not replace a typed name', async function(){
  var page = loadPage();
  var doc = page.dom.window.document;
  var win = page.dom.window;
  var payload = {products:[{code:'797015027', displayName:'Magdalena 7-pc. Dining Set', url:'/dining-rooms/dining-sets/magdalena-7-pc-dining-set-797015027'}]};
  win.fetch = function(url){
    var s = String(url);
    if(String(s).indexOf('sku-index.json') >= 0) return Promise.resolve({ok:true, json:function(){return Promise.resolve({'797015027':['Magdalena 7-pc. Dining Set','/dining-rooms/dining-sets/magdalena-7-pc-dining-set-797015027']})}});
    return Promise.resolve({ok:false, status:404, json:function(){return Promise.resolve({})}});
  };
  page.dom.window.vfCart.seedReview([{sku:'797015027', name:'- -', price:'1099.00', reg:'1099.00'}]);
  doc.querySelector('[data-cart=skulookup]').click();
  await new Promise(function(r){setTimeout(r, 30)});
  assert.equal(doc.querySelector('[data-cartfield=name]').value, 'Magdalena 7-pc. Dining Set');
  page.dom.window.vfCart.seedReview([{sku:'797015027', name:'My edited name', price:'1099.00', reg:'1099.00'}]);
  doc.querySelector('[data-cartfield=name]').dispatchEvent(new win.Event('input', {bubbles:true}));
  doc.querySelector('[data-cart=skulookup]').click();
  await new Promise(function(r){setTimeout(r, 30)});
  assert.equal(doc.querySelector('[data-cartfield=name]').value, 'My edited name');
  assert.match(doc.getElementById('rcartpanel').textContent, /Magdalena 7-pc\. Dining Set/);
});

test('Platinum Protection adds the tier for eligible furniture and each option has its own tier', function(){
  var page = loadPage();
  var api = page.api;
  var doc = page.dom.window.document;
  api.load({
    name:'Barbara Cole', phone:'9085550100', email:'barbara@example.com', zip:'08807', dl:'199.99', plat:true,
    items:[{v:'Raymour & Flanigan', d:'Sofa', sku:'218092233', q:'1', p:'1849.95', rg:'1999.95'}]
  });
  assert.equal(doc.getElementById('rplat').checked, true);
  assert.equal(doc.getElementById('rplat').disabled, false);
  assert.equal(doc.getElementById('rplatprice').textContent, '$219.95 for $1,849.95 of furniture');
  var email = api.email();
  var text = api.text();
  [email, text].forEach(function(msg){
    assert.match(msg, /Items: \$1,849\.95/);
    assert.match(msg, /Delivery to 08807: \$199\.99/);
    assert.match(msg, /5-Year Platinum Protection: \$219\.95/);
    assert.match(msg, /Sales tax \(NJ 6\.625%\): \$150\.38/);
    assert.match(msg, /5-Year Platinum Protection is included in this quote\./);
    assert.match(msg, /Damage caused by pets is not covered\./);
    assert.equal(msg.indexOf('P1751200P'), -1);
    assert.equal(msg.indexOf('within three days'), -1);
    assert.equal(msg.indexOf('pet damage is covered'), -1);
  });
  assert.match(email, /https:\/\/www\.raymourflanigan\.com\/raymour-services\/platinum-protection/);
  assert.equal(text.indexOf('platinum-protection'), -1);
  assert.match(email, /Estimated total: \$2,420\.27/);
  assert.match(text, /Estimated total: \$2,420\.27/);
  assert.match(email, /Amount saved: \$150\.00/);
  var invest = email.slice(email.indexOf('Your Investment'), email.indexOf('This price is held'));
  assert.ok(invest.indexOf('Delivery to 08807: $199.99') < invest.indexOf('5-Year Platinum Protection: $219.95'));
  assert.ok(invest.indexOf('5-Year Platinum Protection: $219.95') < invest.indexOf('Sales tax (NJ 6.625%): $150.38'));
  assert.ok(invest.indexOf('Sales tax (NJ 6.625%): $150.38') < invest.indexOf('Estimated total: $2,420.27'));
  var logged = api.logFields();
  assert.equal(logged.estTotal, 2420.27);
  assert.equal(logged.tax, 150.38);
  assert.equal(logged.platinum, 'Yes $219.95');
  assert.ok(logged.keys.indexOf('token') < logged.keys.indexOf('platinum'));
  assert.equal(logged.keys.indexOf('estTotal'), logged.keys.indexOf('subtotal') - 1);

  api.load({
    name:'Barbara Cole', phone:'9085550100', email:'barbara@example.com', zip:'08807', dl:'199.99', plat:false,
    items:[{v:'Raymour & Flanigan', d:'Sofa', sku:'218092233', q:'1', p:'1849.95', rg:'1999.95'}]
  });
  assert.equal(doc.getElementById('rplat').checked, false);
  assert.match(api.email(), /Platinum Protection can be added within three days of delivery\./);
  assert.equal(api.email().indexOf('5-Year Platinum Protection: $'), -1);
  assert.equal(api.email().indexOf('is included in this quote'), -1);
  assert.match(api.email(), /5-Year Platinum Protection:/);
  assert.equal(api.logFields().platinum, 'No');
  assert.equal(api.logFields().estTotal, 2185.75);

  api.load({
    name:'Barbara Cole', phone:'9085550100', email:'barbara@example.com', zip:'08807', dl:'199.99', plat:true,
    items:[
      {v:'Raymour & Flanigan', d:'Sofa', q:'1', p:'1849.95', rg:'1999.95'},
      {v:'Raymour & Flanigan', d:'Floor sample chair', q:'1', p:'400.00', tg:{t:'floor', w:'800'}},
      {v:'Raymour & Flanigan', d:'Mattress protector', sku:'MAT5VERQU', q:'1', p:'279.99'}
    ]
  });
  assert.equal(doc.getElementById('rplatprice').textContent, '$219.95 for $1,849.95 of furniture');
  assert.match(api.email(), /5-Year Platinum Protection: \$219\.95/);
  assert.match(api.email(), /not available on floor sample items/);

  api.load({
    name:'Barbara Cole', phone:'9085550100', email:'barbara@example.com', zip:'08807', dl:'199.99', plat:true, ext:false,
    items:[
      {v:'Raymour & Flanigan', d:'Sofa', q:'1', p:'1849.95'},
      {v:'Raymour & Flanigan', d:'Chair option', q:'1', p:'600.00', opt:2}
    ]
  });
  var optBox = doc.querySelector('[data-platopt="2"]');
  assert.equal(optBox.checked, true);
  assert.match(optBox.parentNode.textContent, /\$69\.95 for \$600\.00 of furniture/);
  var both = api.email();
  assert.match(both, /5-Year Platinum Protection: \$219\.95/);
  assert.match(both, /5-Year Platinum Protection: \$69\.95/);
  optBox.checked = false;
  optBox.dispatchEvent(new page.dom.window.Event('change', {bubbles:true}));
  var mainOnly = api.email();
  assert.match(mainOnly, /5-Year Platinum Protection: \$219\.95/);
  assert.equal(mainOnly.indexOf('$69.95'), -1);
  assert.match(api.logFields().optionsSummary, /Option 2:/);
  assert.equal(api.logFields().optionsSummary.indexOf('Platinum $69.95'), -1);

  api.load({
    name:'Barbara Cole', phone:'9085550100', email:'barbara@example.com', zip:'08807', dl:'0', plat:true, ext:true,
    items:[{v:'Raymour & Flanigan', d:'Sale chair', q:'2', p:'400.00', rg:'500.00'}]
  });
  assert.equal(doc.getElementById('rplatprice').textContent, '$99.95 for $1,000.00 of furniture');
  api.load({
    name:'Barbara Cole', phone:'9085550100', email:'barbara@example.com', zip:'08807', dl:'0', plat:true, ext:false,
    items:[{v:'Raymour & Flanigan', d:'Sale chair', q:'2', p:'400.00', rg:'500.00'}]
  });
  assert.equal(doc.getElementById('rplatprice').textContent, '$99.95 for $800.00 of furniture');
  api.load({
    name:'Barbara Cole', phone:'9085550100', email:'barbara@example.com', zip:'08807', dl:'0', plat:true, ext:true,
    items:[{v:'Raymour & Flanigan', d:'Sale chair', q:'1', p:'700.00', rg:'800.00', tg:{t:'sale', w:'800'}}]
  });
  assert.equal(doc.getElementById('rplatprice').textContent, '$99.95 for $800.00 of furniture');

  api.load({
    name:'Barbara Cole', phone:'9085550100', email:'barbara@example.com', zip:'08807', dl:'0', plat:true,
    items:[{v:'Raymour & Flanigan', d:'Floor only', q:'1', p:'400.00', tg:{t:'floor'}}]
  });
  assert.equal(doc.getElementById('rplat').disabled, true);
  assert.match(doc.getElementById('rplatnote').textContent, /No eligible furniture/);
  assert.equal(api.email().indexOf('5-Year Platinum Protection:'), -1);

  api.load({
    name:'Barbara Cole', phone:'9085550100', email:'barbara@example.com', zip:'08807', dl:'0', plat:true,
    items:[{v:'Raymour & Flanigan', d:'Whole showroom', q:'1', p:'100000.00'}]
  });
  assert.equal(doc.getElementById('rplat').disabled, true);
  assert.match(doc.getElementById('rplatnote').textContent, /Confirm the Platinum price in store/);
  assert.equal(api.email().indexOf('is included in this quote'), -1);
  assert.equal(api.logFields().platinum, 'No');
});

test('the email is quieter by default, and a heads-up text is previewed before Messages opens', function(){
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var rules = fs.readFileSync(path.join(root, 'quote-rules.js'), 'utf8');
  html = html.replace('<script src="quote-rules.js"></script>', '');
  var dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'https://meeanw.github.io/vendor-finder/',
    pretendToBeVisual: true,
    beforeParse: function(window){
      window.eval(rules);
      window.localStorage.setItem('vf-rep-auth-v1', JSON.stringify({rep:'naeem', t:1}));
    }
  });
  var win = dom.window;
  var doc = win.document;
  var api = win.vfQuoteApi;
  var itemUrl = 'https://www.raymourflanigan.com/living-rooms/sofas/example-218092233';
  api.load({
    name:'Barbara Cole', phone:'9085550100', email:'barbara@example.com', zip:'08807', dl:'0', notes:'', pn:'The gray one is the one we sat on',
    items:[{v:'Raymour & Flanigan', d:'Example Sofa', sku:'218092233', q:'1', p:'1849.95', u:itemUrl}]
  });
  var email = api.email();
  var text = api.text();
  assert.equal(doc.getElementById('rlinks').checked, false);
  assert.equal(email.indexOf('View online:'), -1);
  assert.equal(email.indexOf(itemUrl), -1);
  assert.match(email, /SKU 218092233/);
  assert.equal(text.indexOf('View online:'), -1);
  assert.equal(text.indexOf(itemUrl), -1);
  assert.match(email, /Could you reply to let me know this arrived\? You don.t need to say YES until you.re ready to order\./);
  assert.equal(text.indexOf('Could you reply to let me know this arrived?'), -1);
  assert.ok(email.indexOf('The gray one is the one we sat on') < email.indexOf('Could you reply to let me know this arrived?'));
  assert.ok(email.indexOf('Could you reply to let me know this arrived?') < email.indexOf('What You Picked'));
  assert.match(email, /What You Picked/);
  assert.match(email, /Your Investment/);
  assert.match(email, /Make It Last/);
  assert.match(email, /Ready When You Are/);
  assert.match(email, /Estimated total:/);
  assert.equal(email.indexOf('WHAT YOU PICKED'), -1);
  assert.equal(email.indexOf('YOUR INVESTMENT'), -1);
  assert.equal(email.indexOf('ESTIMATED TOTAL'), -1);
  assert.equal(email.indexOf('MAKE IT LAST'), -1);
  assert.equal(email.indexOf('READY WHEN YOU ARE'), -1);
  assert.match(text, /OTHER OPTIONS|Estimated total:/);
  assert.match(email, /Damage caused by pets is not covered\./);
  assert.equal(email.indexOf(DISCLOSURE), -1);
  assert.match(email, /72 hours/);
  assert.match(email, /Quote #/);
  var urls = email.match(/https?:\/\/\S+/g);
  assert.deepEqual(urls, [
    'https://www.raymourflanigan.com/raymour-services/platinum-protection',
    'https://www.raymourflanigan.com/raymour-services/financing-options'
  ]);
  var shown = api.preview('mail');
  assert.match(shown.body, /^Subject: Barbara, the details from your Raymour & Flanigan visit — Example Sofa \(Quote #Q-/);
  var subjectLine = shown.body.slice(0, shown.body.indexOf('\n'));
  assert.equal(subjectLine.indexOf('ready'), -1);
  assert.equal(subjectLine.indexOf('$'), -1);
  assert.equal(subjectLine.indexOf('!'), -1);
  assert.match(email, /What You Picked/);
  doc.getElementById('rlinks').checked = true;
  doc.getElementById('rlinks').dispatchEvent(new win.Event('change', {bubbles:true}));
  email = api.email();
  assert.match(email, /View online:/);
  assert.match(email, new RegExp(itemUrl.replace(/[.]/g, '\\.')));
  assert.match(email, /SKU 218092233/);
  doc.getElementById('rlinks').checked = false;
  doc.getElementById('rlinks').dispatchEvent(new win.Event('change', {bubbles:true}));
  api.preview('mail');
  assert.equal(doc.getElementById('rheadsupbox').hidden, true);
  doc.getElementById('rmail').dispatchEvent(new win.MouseEvent('click', {bubbles:true, cancelable:true}));
  assert.equal(doc.getElementById('rheadsupbox').hidden, false);
  assert.match(doc.getElementById('rheadsup').textContent, /Text a heads-up to check email/);
  var heads = doc.getElementById('rheadsup');
  heads.dispatchEvent(new win.MouseEvent('click', {bubbles:true, cancelable:true}));
  assert.equal(heads.getAttribute('href'), '#');
  var preview = doc.getElementById('rpreviewbody').textContent;
  assert.match(preview, /Hi Barbara, it.s Na.eem from Raymour & Flanigan\. I just emailed your quote \(Quote #Q-/);
  assert.match(preview, /If you don.t see it, please check your Spam or Promotions folder and mark it Not spam\./);
  assert.match(preview, /Na.eem Ward · Raymour & Flanigan Bridgewater/);
  assert.match(preview, /Cell /);
  assert.equal(preview.indexOf('http'), -1);
  heads.dispatchEvent(new win.MouseEvent('click', {bubbles:true, cancelable:true}));
  assert.match(heads.getAttribute('href'), /^sms:\+19085550100\?&body=/);
  assert.match(decodeURIComponent(heads.getAttribute('href')), /Quote #Q-/);
  assert.match(decodeURIComponent(heads.getAttribute('href')), /Spam or Promotions/);
  api.load({name:'Barbara Cole', phone:'', email:'barbara@example.com', zip:'08807', dl:'0', items:[{v:'Raymour & Flanigan', d:'Example Sofa', q:'1', p:'100.00'}]});
  api.preview('mail');
  doc.getElementById('rmail').dispatchEvent(new win.MouseEvent('click', {bubbles:true, cancelable:true}));
  assert.equal(doc.getElementById('rheadsupbox').hidden, true);
});

test('main quote stays full and alternatives are separate options', function(){
  var page = loadPage();
  var api = page.api;
  var doc = page.dom.window.document;
  assert.equal(doc.getElementById('rsimple'), null);
  api.load({
    name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08002', dl:'199', ext:false, notes:'', pn:'The gray one is the one we sat on',
    items:[
      {v:'Raymour & Flanigan', d:'Example Sofa A', sku:'200000001', vn:'SECRET-VENDOR', q:'1', p:'1099.00', rg:'1499.00', tg:{t:'sale'}},
      {v:'Raymour & Flanigan', d:'Example Sofa B', sku:'200000002', q:'1', p:'899.00', rg:'1199.00', tg:{t:'sale'}, opt:2, adl:'149'},
      {v:'Raymour & Flanigan', d:'Example Sofa C', sku:'200000003', q:'1', p:'100.00', tg:{t:'floor', w:'250'}, opt:3},
      {v:'Raymour & Flanigan', d:'Example Sofa D', sku:'200000004', q:'1', p:'80.00', tg:{t:'outlet'}, opt:4}
    ]
  });
  var text = api.text();
  var email = api.email();
  [text, email].forEach(function(msg){
    assert.match(msg, /Example Sofa A/);
    assert.match(msg, /Damage caused by pets is not covered\./);
    assert.equal(msg.indexOf(DISCLOSURE), -1);
    assert.match(msg, msg === text ? /I also included 3 other options later in this text so you can compare\./ : /I also included 3 other options below so you can compare\./);
    assert.match(msg, /72 hours/);
    assert.match(msg, /Quote #/);
    assert.match(msg, /Amount saved: \$400\.00/);
    assert.match(msg, /Sales tax \(NJ 6\.625%\)/);
    assert.match(msg, /Delivery to 08002: \$199\.00/);
    assert.equal(msg.indexOf('SECRET-VENDOR'), -1);
  });
  // the email keeps the full quote: item blocks, full option blocks, links and the financing section
  assert.match(email, /platinum-protection/);
  assert.match(email, /financing-options/);
  assert.match(email, /This applies to the main quote and every option above\./);
  assert.equal(email.indexOf('every option below'), -1);
  assert.equal(email.indexOf('disclosure above'), -1);
  assert.ok(email.indexOf('72 hours') < email.indexOf('Other Options'));
  assert.ok(email.indexOf('Other Options') < email.indexOf('platinum-protection'));
  assert.ok(email.indexOf('Other Options') < email.indexOf('financing-options'));
  assert.match(email, /Option 2/);
  assert.match(email, /Example Sofa B, Sale/);
  assert.match(email, /\$899\.00/);
  assert.match(email, /Delivery to 08002: \$149\.00/);
  assert.match(email, /Option 3/);
  assert.match(email, /Floor sample/);
  assert.match(email, /Option 4/);
  assert.match(email, /Outlet/);
  // the text is the short companion: totals plus a one-line options summary that is not in the main total
  assert.match(text, /Other options: Option 2: Example Sofa B/);
  assert.match(text, /Option 3: Example Sofa C/);
  assert.match(text, /Option 4: Example Sofa D/);
  assert.match(text, /Other options are separate choices — not added to the main quote total\./);
  assert.equal(text.indexOf('platinum-protection'), -1);
  assert.equal(text.indexOf('financing-options'), -1);
  assert.equal(text.indexOf('Example Sofa B, Sale'), -1);
  assert.ok(text.indexOf('72 hours') < text.indexOf('Other options:'));
  assert.ok(text.indexOf('Other options:') < text.indexOf('Reply YES'));
  assert.ok(text.indexOf('I also included') < text.indexOf('\nItems:'));
  assert.ok(email.indexOf('I also included') < email.indexOf('What You Picked'));
  assert.ok(email.indexOf('Quote #') < email.indexOf('Other Options'));
  assert.ok(email.indexOf('Other Options') < email.indexOf('Make It Last'));
  assert.ok(email.indexOf('Other Options') < email.indexOf('Ready When You Are'));
  assert.ok(email.indexOf('\n1. Example Sofa A\n') < email.indexOf('Other Options'));
  assert.ok(email.indexOf('You’re saving') < email.indexOf('Other Options'));
  assert.match(text, /Reply YES \(Quote #/);
  assert.match(email, /Reply YES \(Quote #.+\) and I.ll check it.s still available and start the order/);
  assert.match(text, /Cell /);
  assert.equal(email.indexOf('Cell '), -1);
  assert.match(email, /The gray one is the one we sat on/);
  var preview = api.preview('mail');
  assert.match(preview.body || preview.mail, /Option 2/);
  assert.equal(doc.getElementById('rplace1').value, '2');
});

test('quote tax label follows a known ZIP and an unknown ZIP must be confirmed', function(){
  var page = loadPage();
  var api = page.api;
  var doc = page.dom.window.document;
  function loadZip(zip){
    api.load({name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:zip, dl:'0', ext:false, notes:'', pn:'', items:[{v:'Raymour & Flanigan', d:'Example Sofa', q:'1', p:'100.00'}]});
  }
  loadZip('19103');
  assert.match(api.text(), /Sales tax \(PA, Philadelphia 8%\)/);
  assert.equal(api.text().indexOf('other option'), -1);
  assert.equal(api.email().indexOf('OTHER OPTIONS'), -1);
  loadZip('15213');
  assert.match(api.email(), /Sales tax \(PA, Allegheny County 7%\)/);
  loadZip('10001');
  var blocked = api.preview('sms');
  assert.equal(blocked.sms, '');
  assert.match(doc.getElementById('rerr').textContent, /not applied yet|Confirm the sales tax/);
  assert.equal(doc.getElementById('rtaxbox').hidden, false);
  doc.getElementById('rtax').value = '8.875';
  doc.getElementById('rtax').dispatchEvent(new page.dom.window.Event('input', {bubbles:true}));
  doc.getElementById('rtaxok').checked = true;
  doc.getElementById('rtaxok').dispatchEvent(new page.dom.window.Event('change', {bubbles:true}));
  assert.match(api.text(), /Sales tax \(NY, New York City 8\.875%\)/);
  loadZip('90210');
  assert.equal(api.preview('mail').mail, '');
  assert.match(doc.getElementById('rerr').textContent, /not used|Confirm the sales tax/);
});

test('a saved quote regenerates the pet exclusion and a retired preview cannot be sent', function(){
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var rules = fs.readFileSync(path.join(root, 'quote-rules.js'), 'utf8');
  var sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  html = html.replace('<script src="quote-rules.js"></script>', '');
  var draft = {rep:'naeem', name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08002', dl:'0', op:'stop', ext:false, notes:'', pn:'', items:[{v:'Raymour & Flanigan', d:'Magdalena Server', sku:'750015022', q:'1', p:'714.97', rg:'714.97'}]};
  var dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'https://meeanw.github.io/vendor-finder/',
    pretendToBeVisual: true,
    beforeParse: function(window){
      window.eval(rules);
      window.localStorage.setItem('vf-rep-auth-v1', JSON.stringify({rep:'naeem', t:1}));
      window.localStorage.setItem('vf-rep-v1', JSON.stringify(draft));
    }
  });
  var win = dom.window;
  var doc = win.document;
  var api = win.vfQuoteApi;
  assert.ok(api);
  var email = api.email();
  var text = api.text();
  var mail = api.preview('mail');
  [email, text, mail.body || mail.mail].forEach(function(msg){
    assert.match(msg, /Jamie Cole|Jamie/);
    assert.match(msg, /Magdalena Server/);
    assert.match(msg, /Damage caused by pets is not covered\./);
    assert.equal(msg.indexOf('Spills and pets'), -1);
    assert.equal(msg.indexOf('pets happen'), -1);
  });
  assert.equal(JSON.parse(win.localStorage.getItem('vf-rep-v1')).name, 'Jamie Cole');
  assert.equal(win.localStorage.getItem('vf-rep-v1').indexOf('Spills and pets'), -1);
  win.VFQ.coverageProblem = function(){return 'retired-pet-coverage'};
  var link = doc.getElementById('rmail');
  link.dispatchEvent(new win.MouseEvent('click', {bubbles:true, cancelable:true}));
  assert.equal(link.getAttribute('href'), '#');
  assert.match(doc.getElementById('rerr').textContent, /cannot be sent/);
  assert.equal(JSON.parse(win.localStorage.getItem('vf-rep-v1')).name, 'Jamie Cole');
  assert.match(sw, /skipWaiting\(\)/);
  assert.match(sw, /then\(function\(\)\{return self\.skipWaiting\(\)\}\)/);
  var update = html.slice(html.indexOf('controllerchange'), html.indexOf('try{boot()'));
  assert.match(update, /location\.reload\(\)/);
  assert.equal(update.indexOf('bar.hidden'), -1);
  assert.match(html, /coverageProblem/);
});

test('a floor-sample quote still says pet damage is not covered', function(){
  var api = loadPage().api;
  api.load({
    name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08002', dl:'0', ext:false, notes:'', pn:'',
    items:[{v:'Raymour & Flanigan', d:'Floor sofa', sku:'111111111', q:'1', p:'100.00', rg:'100.00', tg:{t:'floor'}}]
  });
  [api.text(), api.email(), api.preview('mail').body || api.preview('mail').mail].forEach(function(msg){
    assert.match(msg, /Damage caused by pets is not covered\./);
    assert.equal(msg.indexOf('Spills and pets'), -1);
    assert.equal(msg.indexOf('has you covered'), -1);
    assert.equal(msg.indexOf('platinum-protection'), -1);
  });
});

test('customer text and email say pet damage is not covered', function(){
  var api = loadPage().api;
  api.load({
    name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08002', dl:'0', ext:false, notes:'', pn:'',
    items:[{v:'Raymour & Flanigan', d:'Magdalena Server', sku:'750015022', q:'1', p:'714.97', rg:'714.97'}]
  });
  [api.text(), api.email(), api.preview('sms').body || api.preview('sms').sms, api.preview('mail').mail].forEach(function(msg){
    assert.match(msg, /Damage caused by pets is not covered\./);
    assert.equal(msg.indexOf('Spills and pets'), -1);
    assert.equal(msg.indexOf('pets happen'), -1);
  });
});

test('mobile layout keeps preview actions in the quote sheet', function(){
  var dom = loadPage().dom;
  var doc = dom.window.document;
  var form = doc.getElementById('rform');
  form.hidden = false;
  doc.getElementById('rgate').hidden = true;
  doc.getElementById('rsheet').className = 'qsheet rsheet open repmode';
  var preview = doc.getElementById('rpreviewtext');
  var email = doc.getElementById('rpreviewmail');
  var sheet = doc.getElementById('rsheet');
  assert.ok(preview);
  assert.ok(email);
  assert.equal(preview.hidden, false);
  assert.ok(sheet.contains(preview));
  assert.equal(doc.getElementById('rpreview').hidden, true);
  assert.equal(doc.getElementById('rcartpreview'), null);
  var css = Array.prototype.map.call(doc.styleSheets, function(s){
    try{return Array.prototype.map.call(s.cssRules, function(r){return r.cssText}).join('\n')}catch(e){return ''}
  }).join('\n');
  assert.match(css, /max-width:\s*479px/);
  assert.match(css, /flex-direction:\s*column/);
});

test('cart parse keeps name words that contain digits and repairs OCR letter confusions in prices', function(){
  var cart = loadPage().dom.window.vfCart;
  function W(t,x0,y0,x1,y1){return {t:t,x0:x0,y0:y0,x1:x1,y1:y1}}
  function line(words,y,x){var out=[],cx=x||100;words.forEach(function(t){var wdt=t.length*13+6;out.push(W(t,cx,y,cx+wdt,y+28));cx+=wdt+10});return out}
  var ws=[];
  ws=ws.concat(line(['Magdalena','7pc','Dining','Set'],230));
  ws=ws.concat(line(['SKU:','797015027'],300));
  ws=ws.concat(line(['Color:','Espresso'],350));
  ws=ws.concat(line(['Quantity:','2'],395));
  ws=ws.concat(line(['$1,299.00','$1,O99.00'],440));
  var p = cart.parse(ws.map(function(w){return w.t}).join(' '), ws, 1000, 2200);
  assert.equal(p.rows.length, 1);
  assert.equal(p.rows[0].name, 'Magdalena 7pc Dining Set');
  assert.equal(p.rows[0].reg, '1299.00');
  assert.equal(p.rows[0].price, '1099.00');
});

test('typed prices are not letter-repaired; only OCR reads are', function(){
  var page = loadPage();
  var cart = page.dom.window.vfCart;
  cart.seedReview([{sku:'797015027', name:'Magdalena Dining Set', price:'1O99', reg:'1299.00'}]);
  assert.equal(cart.state().rows[0].price, '');
});

test('a crossed-out was-price is not read as a few dollars, and a lower regular price blocks the quote', function(){
  var page = loadPage();
  var cart = page.dom.window.vfCart;
  var api = page.api;
  var doc = page.dom.window.document;
  var html = require('fs').readFileSync(require('path').join(__dirname, '..', 'index.html'), 'utf8');
  assert.match(html, /0123456789\.,\$/);
  assert.equal(cart.money('$1,879.95', true), '1879.95');
  assert.equal(cart.money('$1.87995', true), '1879.95');
  assert.equal(cart.money('$1.879.95', true), '1879.95');
  assert.equal(cart.money('$1.879', true), '1879.00');
  assert.equal(cart.money('1885', true), '1885.00');
  assert.equal(cart.money('188', true), '188.00');
  assert.equal(cart.money('$1.8799', true), '');
  assert.equal(cart.money('$1,299.00', true), '1299.00');
  cart.merge({rows:[{sku:'100023629', name:'Rowan Bed', price:'1785.95', reg:'1.88'}]});
  assert.equal(cart.state().rows[0].reg, '');
  cart.merge({rows:[{sku:'100023629', name:'Rowan Bed', price:'1785.95', reg:'1879.95'}]});
  assert.equal(cart.state().rows[0].reg, '1879.95');
  cart.seedReview([{sku:'100023629', name:'Rowan Bed', price:'1785.95', reg:'1.88'}]);
  assert.match(doc.getElementById('rcartpanel').textContent, /Regular price is lower than the sale price\. Check both prices\./);
  assert.equal(doc.querySelector('[data-cart=add]').disabled, true);
  var reg = doc.querySelector('[data-cartfield=reg]');
  reg.value = '1785.95';
  reg.dispatchEvent(new page.dom.window.Event('input', {bubbles:true}));
  assert.equal(doc.querySelector('[data-cart=add]').disabled, false);
  api.load({
    name:'Jamie Cole', phone:'9085550100', email:'jamie@example.com', zip:'08807', dl:'0', ext:true,
    items:[{v:'Raymour & Flanigan', d:'Rowan Bed', sku:'100023629', q:'1', p:'1785.95', rg:'1.88'}]
  });
  assert.ok(api.valid('mail').some(function(row){return /Item 1: the regular price is lower than the sale price/.test(row[1])}));
  assert.equal(api.preview('mail').mail, '');
  assert.equal(api.email().indexOf('Regular price:'), -1);
  assert.match(api.email(), /\$1,785\.95/);
  assert.equal(api.email().indexOf('$1.88'), -1);
});

test('add is blocked while captured totals disagree with the cart, until the rep confirms the pieces', function(){
  var page = loadPage();
  var cart = page.dom.window.vfCart;
  var doc = page.dom.window.document;
  // a two-cent digit misread: 714.97 read as 714.99, so captured totals disagree with the cart subtotals
  cart.seedReview([
    {sku:'750015022', name:'Magdalena Server', price:'714.99', reg:'714.99', qty:'1'},
    {sku:'797015027', name:'Magdalena Dining Set', price:'1099.00', reg:'1299.00', qty:'2'}
  ], {original:'3312.97', current:'2912.97', count:3});
  var status = doc.getElementById('rcartstatus');
  assert.match(status.textContent, /do not match the cart subtotals/);
  var add = doc.querySelector('[data-cart=add]');
  assert.equal(add.disabled, true);
  var box = doc.querySelector('[data-cartfield="verified"]');
  assert.ok(box, 'confirm checkbox missing');
  box.checked = true;
  box.dispatchEvent(new page.dom.window.Event('change', {bubbles:true}));
  assert.equal(doc.querySelector('[data-cart=add]').disabled, false);
  // editing any field after confirming revokes the confirmation
  var color = doc.querySelector('[data-cartrow="0"][data-cartfield="color"]');
  color.value = 'Walnut';
  color.dispatchEvent(new page.dom.window.Event('input', {bubbles:true}));
  assert.equal(doc.querySelector('[data-cart=add]').disabled, true);
});
