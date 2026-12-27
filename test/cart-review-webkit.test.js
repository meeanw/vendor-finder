'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var http = require('http');
var fs = require('fs');
var path = require('path');

var root = path.join(__dirname, '..');
var photo = path.join(__dirname, 'fixtures', 'pos-phone-cart.jpg');

function loadPlaywright(){
  try { return require('playwright'); }
  catch (e) {
    try { return require('/tmp/pw/node_modules/playwright'); }
    catch (e2) { return null; }
  }
}

function serve(){
  var mime = {'.html':'text/html', '.js':'text/javascript', '.json':'application/json', '.jpg':'image/jpeg', '.png':'image/png', '.gz':'application/gzip', '.wasm':'application/wasm', '.ico':'image/x-icon'};
  var server = http.createServer(function(req, res){
    var url = decodeURIComponent((req.url || '/').split('?')[0]);
    var file = path.join(root, url === '/' ? 'index.html' : url);
    fs.readFile(file, function(err, data){
      if(err){ res.writeHead(404); res.end('missing'); return; }
      res.writeHead(200, {'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Cache-Control':'no-store'});
      res.end(data);
    });
  });
  return new Promise(function(resolve){ server.listen(0, '127.0.0.1', function(){ resolve(server); }); });
}

async function openRep(page, port){
  await page.goto('http://127.0.0.1:' + port + '/index.html#rep', {waitUntil:'domcontentloaded'});
  await page.waitForTimeout(500);
  await page.evaluate(function(){ var bar = document.getElementById('updbar'); if(bar) bar.hidden = true; });
  if(!(await page.locator('[data-add="cart"]').isVisible().catch(function(){ return false; }))){
    await page.locator('#qfab').tap();
    await page.waitForTimeout(250);
  }
}

async function readPhoto(page){
  await page.locator('[data-add="cart"]').tap();
  var chooserPromise = page.waitForEvent('filechooser', {timeout:10000});
  await page.locator('#rcartpanel [data-cart="gallery"]').first().tap();
  var chooser = await chooserPromise;
  await chooser.setFiles(photo);
  await page.waitForFunction(function(){
    return !!document.querySelector('#rcartpanel [data-cartfield="on"]');
  }, {timeout:180000});
}

test('iPhone WebKit can select a cart piece, including one already in the quote', {timeout:240000}, async function(t){
  var pw = loadPlaywright();
  if(!pw) t.skip('Playwright WebKit is required for the mobile cart review test');
  var server = await serve();
  var port = server.address().port;
  var browser = await pw.webkit.launch({headless:true});
  var context = await browser.newContext(Object.assign({}, pw.devices['iPhone 13'], {hasTouch:true, isMobile:true}));
  var page = await context.newPage();
  await page.addInitScript(function(){
    localStorage.setItem('vf-rep-auth-v1', JSON.stringify({rep:'naeem', t:Date.now()}));
  });
  try{
    await openRep(page, port);
    await readPhoto(page);
    var first = await page.evaluate(function(){
      var box = document.querySelector('#rcartpanel [data-cartfield="on"]');
      var plat = document.querySelector('[data-cartfield="platinumOn"]');
      return {checked:box.checked, disabled:box.disabled, plat:plat && plat.checked, on:window.vfCart.state().platinumOn, status:document.getElementById('rcartstatus').textContent};
    });
    assert.equal(first.disabled, false);
    assert.equal(first.checked, true);
    assert.equal(first.plat, false);
    assert.equal(first.on, false);
    assert.match(first.status, /Cart math matches/);
    await page.locator('#rcartpanel [data-cartfield="on"]').tap();
    assert.equal(await page.locator('#rcartpanel [data-cartfield="on"]').isChecked(), false);
    await page.locator('#rcartpanel [data-cartfield="on"]').tap();
    assert.equal(await page.locator('#rcartpanel [data-cartfield="on"]').isChecked(), true);
    await page.locator('[data-cart="add"]').tap();
    await page.waitForTimeout(500);
    assert.match(await page.locator('#rcartresult').innerText(), /288051356/);

    await page.reload({waitUntil:'domcontentloaded'});
    await openRep(page, port);
    await readPhoto(page);
    var again = page.locator('#rcartpanel [data-cartfield="on"]');
    assert.equal(await again.isDisabled(), false);
    assert.equal(await again.isChecked(), false);
    assert.match(await page.locator('#rcartpanel').innerText(), /Already in quote as item 1/);
    await again.tap();
    assert.equal(await again.isChecked(), true);
    await page.locator('[data-cart="add"]').tap();
    await page.waitForTimeout(500);
    var skus = await page.evaluate(function(){
      return JSON.parse(localStorage.getItem('vf-rep-v1') || '{}').items.map(function(x){ return x.sku; });
    });
    assert.deepEqual(skus, ['288051356', '288051356']);

    await page.evaluate(function(){
      window.vfCart.seedReview([
        {sku:'797015027', name:'Magdalena 7pc Dining Set', color:'Espresso', qty:'2', reg:'1299.00', price:'1099.00', on:true},
        {sku:'100023629', name:'Rowan Panel Bed', color:'Ashley', qty:'1', reg:'499.00', price:'499.00', on:true}
      ], {layout:''});
    });
    var boxes = page.locator('#rcartpanel [data-cartfield="on"]');
    assert.equal(await boxes.count(), 2);
    await boxes.nth(0).tap();
    await boxes.nth(1).tap();
    assert.equal(await boxes.nth(0).isChecked(), false);
    assert.equal(await boxes.nth(1).isChecked(), false);
    await boxes.nth(0).tap();
    await boxes.nth(1).tap();
    assert.equal(await boxes.nth(0).isChecked(), true);
    assert.equal(await boxes.nth(1).isChecked(), true);
    assert.match(await page.locator('[data-cart="add"]').innerText(), /Add checked pieces \(2\)/);
  } finally {
    await browser.close();
    server.close();
  }
});
