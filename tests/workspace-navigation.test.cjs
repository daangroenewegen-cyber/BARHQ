'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const start = html.indexOf('<script>') + '<script>'.length;
const script = html.slice(start, html.indexOf('</script>', start)).replace('boot();', '');

function workspace(language = 'en') {
  const classes = new Set();
  const pageClasses = new Set();
  const classList = set => ({
    contains: key => set.has(key),
    remove: key => set.delete(key),
    toggle: (key, enabled) => enabled ? set.add(key) : set.delete(key)
  });
  const main = { inert: false };
  const dock = { inert: false };
  const app = { dataset: {} };
  const scrim = { hidden: true };
  let handleKey;
  const document = {
    activeElement: null,
    documentElement: { classList: classList(pageClasses) },
    getElementById: key => elements[key],
    addEventListener: (type, handle) => { if (type === 'keydown') handleKey = handle; },
    querySelector: () => null,
    querySelectorAll: selector => selector === '#app .main, #app .mobilebar' ? [main, dock] : []
  };
  const focusable = () => ({ focus() { document.activeElement = this; } });
  const toggle = { ...focusable(), setAttribute(name, value) { this[name] = value; } };
  const first = focusable();
  const selected = focusable();
  const last = focusable();
  const heading = focusable();
  const sidebar = {
    classList: classList(classes),
    querySelector: selector => selector === '[aria-current="page"]' ? selected : first,
    querySelectorAll: selector => selector === 'button:not(:disabled)' ? [first, selected, last] : []
  };
  const elements = { app, sidebar, mobileMenuScrim: scrim, mobileMenuButton: toggle, workspaceHeading: heading };
  const screen = new Function('document', 'window', 'language', `${script}
    db=fresh(); db.profile.language=language; mode='demo'; account={plan:'professional'};
    return {render, navigateWorkspace, toggleMobileMenu, setMobileMenu};
  `)(document, { scrollTo() {} }, language);
  const key = (key, shiftKey = false) => {
    let prevented = false;
    handleKey({ key, shiftKey, preventDefault() { prevented = true; } });
    return prevented;
  };
  return { ...screen, key, document, app, toggle, first, selected, last, heading, scrim, main, dock };
}

test('workspace menus share localized navigation landmarks and focus the destination heading', () => {
  const screen = workspace('nl');
  screen.render();
  assert.match(screen.app.innerHTML, /<nav class="nav" aria-label="Hoofdnavigatie">/);
  assert.match(screen.app.innerHTML, /<nav class="mobilebar" aria-label="Hoofdnavigatie">/);
  assert.equal((screen.app.innerHTML.match(/onclick="navigateWorkspace\('events'\)"/g) || []).length, 2);
  screen.navigateWorkspace('clients');
  assert.match(screen.app.innerHTML, /<h1 id="workspaceHeading" tabindex="-1">Klanten<\/h1>/);
  assert.equal(screen.document.activeElement, screen.heading);
});

test('mobile menu keeps Tab in the open menu and restores focus when dismissed', () => {
  const { toggleMobileMenu, setMobileMenu, key, document, toggle, selected, last, scrim, main, dock } = workspace();
  toggle.focus();
  toggleMobileMenu();
  assert.equal(document.activeElement, selected);
  assert.equal(toggle['aria-expanded'], 'true');
  assert.equal(toggle['aria-label'], 'Close menu');
  assert.equal(main.inert, true);
  assert.equal(dock.inert, true);
  assert.equal(key('Tab'), false);

  last.focus();
  assert.equal(key('Tab'), true);
  assert.equal(document.activeElement, toggle);
  assert.equal(key('Tab', true), true);
  assert.equal(document.activeElement, last);
  assert.equal(key('Escape'), true);
  assert.equal(document.activeElement, toggle);
  assert.equal(toggle['aria-expanded'], 'false');
  assert.equal(scrim.hidden, true);
  assert.equal(main.inert, false);
  assert.equal(dock.inert, false);
  assert.equal(key('Tab', true), false);

  toggleMobileMenu();
  toggleMobileMenu();
  assert.equal(document.activeElement, toggle);
  toggleMobileMenu();
  setMobileMenu(false, true);
  assert.equal(document.activeElement, toggle);
});
