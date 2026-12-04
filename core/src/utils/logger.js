'use strict';
const subs = [];
const emit = (level, msg) => { for (const f of subs) { try { f(level, msg); } catch (_) {} } };
const mk = (l) => (m) => emit(l, String(m));
module.exports = { debug() {}, info: mk('info'), scan: mk('info'), signal() {}, noTrade() {}, risk() {}, paper() {}, live() {},
  alert: mk('info'), warn: mk('warn'), error: mk('error'), subscribe: (f) => subs.push(f) };
