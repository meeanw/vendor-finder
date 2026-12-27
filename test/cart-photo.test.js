'use strict';
var test = require('node:test');
var assert = require('node:assert/strict');
var fs = require('fs');
var path = require('path');
var {execFileSync} = require('child_process');
var {JSDOM} = require('jsdom');

var root = path.join(__dirname, '..');
var fixture = path.join(__dirname, 'fixtures', 'pos-phone-cart.jpg');

function loadCart(){
  var html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  var rules = fs.readFileSync(path.join(root, 'quote-rules.js'), 'utf8');
  html = html.replace('<script src="quote-rules.js"></script>', '');
  var dom = new JSDOM(html, {
    runScripts: 'dangerously',
    url: 'https://meeanw.github.io/vendor-finder/',
    pretendToBeVisual: true,
    beforeParse: function(window){ window.eval(rules); }
  });
  return {dom: dom, cart: dom.window.vfCart};
}

test('a photographed-style POS cart photo still parses the Bennington line and totals', function(){
  assert.ok(fs.existsSync(fixture), 'missing photographed cart fixture');
  var ocr;
  try{
    ocr = execFileSync('tesseract', [fixture, 'stdout', '--psm', '3', '-l', 'eng'], {encoding:'utf8'});
  }catch(err){
    assert.fail('tesseract is required to read the photographed cart fixture: ' + err.message);
  }
  assert.match(ocr, /288051356/);
  assert.match(ocr, /Bennington Manual Living Room Set/);
  var page = loadCart();
  try{
    var p = page.cart.parse(ocr, [], 0, 0);
    assert.equal(p.layout, 'pos');
    assert.equal(p.rows.length, 1);
    assert.equal(p.rows[0].sku, '288051356');
    assert.equal(p.rows[0].name, 'Bennington Manual Living Room Set');
    assert.equal(p.rows[0].color, 'Savannah Brown');
    assert.equal(p.rows[0].qty, '1');
    assert.equal(p.rows[0].price, '1099.90');
    assert.equal(p.deliveryType, 'White Glove Delivery');
    assert.equal(p.deliveryFee, '169.99');
    assert.equal(p.zip, '08844');
    assert.equal(p.platinumOn, false);
    assert.equal(p.tax, '84.13');
    assert.equal(p.total, '1354.02');
    assert.equal(p.check.ok, true);
    var blob = JSON.stringify(p);
    assert.equal(blob.indexOf('Pat Example'), -1);
    assert.equal(blob.indexOf('data:image'), -1);
  }finally{
    page.dom.window.close();
  }
});
