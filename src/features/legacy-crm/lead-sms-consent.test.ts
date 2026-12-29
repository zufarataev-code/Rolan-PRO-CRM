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

  for (const serviceSmsConsent of [null, { phone: '+18055550100' }]) {
    assert.equal(context.leadSmsConsent({ signedWebsiteRequest: true, source: 'website', serviceSmsConsent, notes: 'SMS consent: yes' }), false);
  }
  assert.equal(context.leadSmsConsent({ source: 'facebook_messenger' }), true);
  assert.equal(context.leadSmsConsent({ source: 'meta_lead_ads' }), true);
  assert.equal(context.leadSmsConsent({ source: 'website' }), false, 'a website form without a ticked box stays no');
  assert.equal(context.leadSmsConsent({ source: 'website', notes: 'SMS consent: yes\nSMS consent captured at: x' }), true);
  assert.equal(context.leadSmsConsent({ source: 'facebook_messenger', notes: 'SMS consent: no' }), false, 'an explicit no wins');
});

test('a project made from a lead carries the lead consent to the client', () => {
  const convert = fn(html, 'convertLeadOnce');
  assert.match(convert, /smsConsent: leadSmsConsent\(l\),/);
  // Codex review on #714: a lead matched by email with another number never turns texts on for the old number.
  assert.match(convert, /else if \(client\.smsConsent !== true && client\.phone && leadSmsConsent\(l\)\s*&& String\(l\.phone \|\| ''\)\.replace\(\/\\D\/g, ''\)\.slice\(-10\) === String\(client\.phone\)\.replace\(\/\\D\/g, ''\)\.slice\(-10\)\) \{(?:\s*\/\/[^\n]*\n)+\s*client\.smsConsent = true;/);
});

test('an automatic notice that reached nobody tells the team instead of «Автосвязь»', () => {
  const dispatch = fn(html, 'dispatchClientCommunication');
  assert.match(dispatch, /let reachedClient = false;/);
  assert.equal((dispatch.match(/reachedClient = true;/g) || []).length, 3, 'SMS, Gmail and EmailJS successes count');
  assert.match(dispatch, /title: 'Клиенту ничего не ушло'/);
  assert.match(dispatch, /const silent = !reachedClient && opts\.manual !== true;/);
  assert.ok(dispatch.indexOf("title: 'Клиенту ничего не ушло'") > dispatch.indexOf("communicationChannelEnabled('email')"), 'the notice is written after the channels ran');
});

test('the address from a Messenger lead becomes the project address', () => {
  const context: any = vm.createContext({});
  vm.runInContext(fn(html, 'leadSiteAddress'), context);
  assert.equal(context.leadSiteAddress({ notes: 'Facebook Messenger inquiry\nCity / Area: Encino\nAddress: 123 Main St, Encino, CA 91316' }), '123 Main St, Encino, CA 91316');
  assert.equal(context.leadSiteAddress({ notes: 'Address: old\n\nAddress: 5 New Rd, Tarzana' }), '5 New Rd, Tarzana', 'the newest message wins');
  assert.equal(context.leadSiteAddress({ consultation: { location_address: '9 Oak Ave' }, notes: 'Address: x' }), '9 Oak Ave');
  assert.equal(context.leadSiteAddress({ notes: 'City / Area: Encino' }), '', 'a city alone is not an address for a visit');
  // The lead card from the owner's screenshot (Gary, 2026-12-09).
  assert.equal(context.leadSiteAddress({ source: 'facebook_messenger', notes: 'Facebook Messenger inquiry\nService: Decorative Film\nProperty: home\nCity / Area: Chatsworth\nAddress: 19600 Kingsbury St, Chatsworth, CA 91311\nMessage: privacy\nApproximate windows: 10' }), '19600 Kingsbury St, Chatsworth, CA 91311');

  // Owner, 2026-12-22: a Meta instant form keeps its answers as «key: value» lines in the notes.
  const meta = 'Meta instant form quote request\nstreet_address: 100 Sample Canyon Rd\ncity: Calabasas\nstate: CA\nzip_code: 91302\nCampaign: Smart';
  assert.equal(context.leadSiteAddress({ source: 'meta_lead_ads', notes: meta }), '100 Sample Canyon Rd, Calabasas, CA 91302');
  assert.equal(context.leadSiteAddress({ source: 'meta_lead_ads', notes: 'Meta instant form quote request\nzip_code: 90210\nCampaign: Smart' }), '', 'a ZIP alone stays in the notes, the card keeps its mark');
  assert.equal(context.leadSiteAddress({ address: '1 Card St, Encino', notes: meta }), '1 Card St, Encino', 'the lead card address wins');

  const convert = fn(html, 'convertLeadOnce');
  assert.match(convert, /address: leadSiteAddress\(l\),/);
  assert.match(convert, /const leadAddress = leadSiteAddress\(l\);[\s\S]*ensureClientAddress\(client, \{ label: 'Объект из заявки', address: leadAddress \}, createdClient\);[\s\S]*stampOrderAddress\(o, addr\);[\s\S]*db\.orders\.push\(o\);/);
});

test('a measurement is not booked without the project address', () => {
  const prompt = fn(html, 'scheduleMeasurementPrompt');
  assert.match(prompt, /orderAddress\(o\) \? '' : `<div[^`]*data-measure-address-required/);
  assert.match(prompt, /id="msch-address"/);

  const confirm = fn(html, 'confirmScheduleMeasurement');
  assert.ok(confirm.indexOf('measurementAddressReady(o)') < confirm.indexOf('o.measurementAt = at'), 'the address is checked before the visit is booked');

  const order: any = { id: 'o1', clientId: 'c1' };
  const client: any = { id: 'c1' };
  let alerted = '';
  let typed = '';
  const context: any = vm.createContext({
    orderAddress: (o: any) => o.address || '',
    getClient: () => client,
    ensureClientAddress: (_c: any, data: any) => ({ id: 'a1', address: data.address }),
    stampOrderAddress: (o: any, addr: any) => { o.address = addr.address; o.addressId = addr.id; },
    alert: (text: string) => { alerted = text; },
    document: { getElementById: () => ({ value: typed, focus() {} }) },
  });
  vm.runInContext(fn(html, 'measurementAddressReady'), context);
  assert.equal(context.measurementAddressReady(order), false);
  assert.match(alerted, /без адреса замер не назначить/);
  typed = '77 Ventura Blvd, Encino, CA 91436';
  assert.equal(context.measurementAddressReady(order), true);
  assert.equal(order.address, '77 Ventura Blvd, Encino, CA 91436');
});

test('a project without an address offers to add it in its header', () => {
  const header = fn(html, 'renderProjectCommandHeader');
  assert.match(header, /data-project-add-address onclick="openProjectAddressPrompt\('\$\{o\.id\}'\)"/);
  assert.match(fn(html, 'openProjectAddressPrompt'), /measurementAddressReady\(getOrder/);
});
