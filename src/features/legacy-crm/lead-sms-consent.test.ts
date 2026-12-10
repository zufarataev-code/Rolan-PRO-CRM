import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const fn = (source: string, name: string) => {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf('\n}\n', start) + 3);
};

// Gary (R-261209-453): a Messenger lead got the welcome SMS, but the project made from the
// lead had no SMS consent, so the visit notice was skipped without a word.
test('lead SMS consent follows the server first-touch rule', () => {
  const context: any = vm.createContext({});
  vm.runInContext(fn(html, 'leadSmsConsent'), context);

  assert.equal(context.leadSmsConsent({ source: 'facebook_messenger' }), true);
  assert.equal(context.leadSmsConsent({ source: 'meta_lead_ads' }), true);
  assert.equal(context.leadSmsConsent({ source: 'website' }), false, 'a website form without a ticked box stays no');
  assert.equal(context.leadSmsConsent({ source: 'website', notes: 'SMS consent: yes\nSMS consent captured at: x' }), true);
  assert.equal(context.leadSmsConsent({ source: 'facebook_messenger', notes: 'SMS consent: no' }), false, 'an explicit no wins');
});

test('a project made from a lead carries the lead consent to the client', () => {
  const convert = fn(html, 'convertLeadOnce');
  assert.match(convert, /smsConsent: leadSmsConsent\(l\),/);
  assert.match(convert, /else if \(client\.smsConsent !== true && client\.phone && leadSmsConsent\(l\)\) \{\s*\/\/[^\n]*\n\s*client\.smsConsent = true;/);
});

test('an automatic notice that reached nobody tells the team instead of «Автосвязь»', () => {
  const dispatch = fn(html, 'dispatchClientCommunication');
  assert.match(dispatch, /let reachedClient = false;/);
  assert.equal((dispatch.match(/reachedClient = true;/g) || []).length, 3, 'SMS, Gmail and EmailJS successes count');
  assert.match(dispatch, /title: 'Клиенту ничего не ушло'/);
  assert.match(dispatch, /const silent = !reachedClient && opts\.manual !== true;/);
  assert.ok(dispatch.indexOf("title: 'Клиенту ничего не ушло'") > dispatch.indexOf("communicationChannelEnabled('email')"), 'the notice is written after the channels ran');
});
