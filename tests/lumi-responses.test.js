import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const widgetSource = readFileSync(
  new URL('../public/assets/lumi/lumi-widget.js', import.meta.url),
  'utf8'
);

function extractSection(startMarker, endMarker) {
  const start = widgetSource.indexOf(startMarker);
  const end = widgetSource.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `Could not find source section: ${startMarker}`);
  return widgetSource.slice(start, end);
}

const responseSource = extractSection(
  '  function generateBotResponse(query) {',
  '\n  function escapeHtml(str) {'
);

function getResponse(query, language = 'th') {
  const context = { currentLang: language };
  runInNewContext(
    `${responseSource}\nglobalThis.generateBotResponse = generateBotResponse;`,
    context
  );
  return context.generateBotResponse(query);
}

function assertAction(response, expectedAction) {
  if (Array.isArray(expectedAction)) {
    assert.deepEqual(Array.from(response.action), expectedAction);
  } else {
    assert.equal(response.action, expectedAction);
  }
}

test('contact questions in Thai and English provide the contact action', () => {
  for (const [query, language] of [
    ['ติดต่อเจ้าหน้าที่', 'th'],
    ['ขอเบอร์โทรศัพท์', 'th'],
    ['contact staff', 'en'],
    ['phone number', 'en']
  ]) {
    const response = getResponse(query, language);
    assertAction(response, 'contact');
    assert.match(response.text, language === 'th' ? /ปุ่มด้านล่าง/ : /button below/i);
  }
});

test('cancellation and rescheduling questions route to contact staff', () => {
  for (const [query, language] of [
    ['ยกเลิกการจอง', 'th'],
    ['cancel my reservation', 'en'],
    ['เลื่อนเวลาจอง', 'th'],
    ['reschedule my booking', 'en']
  ]) {
    assertAction(getResponse(query, language), 'contact');
  }
});

test('booking confirmation questions offer both Dashboard and contact actions', () => {
  for (const [query, language] of [
    ['ไม่เห็นรายการจอง', 'th'],
    ['booking confirmation', 'en']
  ]) {
    assertAction(getResponse(query, language), ['dashboard', 'contact']);
  }
});

test('duration answers preserve the two-hour-per-booking policy', () => {
  const thai = getResponse('จองห้องได้นานกี่ชั่วโมง', 'th').text;
  const english = getResponse('How long can I book?', 'en').text;
  assert.match(thai, /2 ชั่วโมง/);
  assert.match(thai, /สมาชิกคนอื่นในกลุ่ม/);
  assert.match(english, /2 hours/);
  assert.match(english, /another group member/);
});

test('attendee answers describe room counts as recommendations, not booking limits', () => {
  const thai = getResponse('ห้อง Multi-Purpose จองได้กี่คน', 'th').text;
  const english = getResponse('How many people fit in the Multi-Purpose Room?', 'en').text;
  for (const text of [thai, english]) {
    assert.match(text, /2-10/);
    assert.match(text, /3-6/);
    assert.match(text, /2-9/);
    assert.match(text, /not booking limits|ไม่ใช่ข้อจำกัดการจอง/i);
    assert.match(text, /contact staff|เจ้าหน้าที่/i);
  }
  assert.match(thai, /จำนวนผู้เข้าใช้/);
  assert.match(english, /attendee count/i);
});

test('operating-hours answers distinguish online booking from room access', () => {
  for (const [query, language, onlineHours] of [
    ['เวลาทำการของห้องประชุม', 'th', /24 ชั่วโมง/],
    ['operating hours', 'en', /24 hours a day/i]
  ]) {
    const response = getResponse(query, language);
    assertAction(response, 'dashboard');
    assert.match(response.text, onlineHours);
    assert.match(response.text, /10:00-19:00/);
    assert.match(response.text, /08:00-17:00/);
  }
});

test('late-arrival answers retain the 15-minute cancellation rule', () => {
  assert.match(getResponse('ถ้ามาช้าเกิน 15 นาที', 'th').text, /15 นาที/);
  assert.match(getResponse("What if I'm 15 minutes late?", 'en').text, /15 minutes/);
});

test('availability color questions explain the legend and offer Dashboard', () => {
  for (const [query, language] of [
    ['สีเขียวหมายถึงอะไร', 'th'],
    ['What does gray mean?', 'en']
  ]) {
    const response = getResponse(query, language);
    assertAction(response, 'dashboard');
    assert.match(response.text, /green|เขียว/i);
    assert.match(response.text, /red|แดง/i);
    assert.match(response.text, /gray|grey|เทา/i);
  }
});

test('eligibility questions receive eligibility guidance rather than generic contact details', () => {
  for (const [query, language] of [
    ['ใครสามารถจองห้องประชุมได้บ้าง', 'th'],
    ['Who is eligible to book?', 'en'],
    ['Can staff book meeting rooms?', 'en']
  ]) {
    const response = getResponse(query, language);
    assertAction(response, 'contact');
    assert.match(response.text, /นักศึกษา|student/i);
    assert.match(response.text, /บุคลากร|staff/i);
  }
});

test('unsupported questions still offer a contact action', () => {
  for (const language of ['th', 'en']) {
    const response = getResponse('unrelated question about music', language);
    assertAction(response, 'contact');
    assert.match(response.text, language === 'th' ? /ปุ่มด้านล่าง/ : /button below/i);
  }
});

test('contact-related FAQs expose contact actions', () => {
  const faqStart = widgetSource.indexOf('const FAQS = [');
  const faqEndMarker = '\n  ];';
  const faqEnd = widgetSource.indexOf(faqEndMarker, faqStart);
  assert.ok(faqStart >= 0 && faqEnd > faqStart, 'Could not find FAQ data');
  const faqSource = widgetSource.slice(faqStart, faqEnd + faqEndMarker.length);
  const context = {};
  runInNewContext(`${faqSource}\nglobalThis.faqs = FAQS;`, context);

  for (const faqId of [5, 10, 12]) {
    assert.equal(context.faqs.find((faq) => faq.id === faqId)?.action, 'contact');
  }
  assert.match(context.faqs.find((faq) => faq.id === 1)?.aTh ?? '', /จำนวนแนะนำ/);
  assert.match(context.faqs.find((faq) => faq.id === 9)?.aEn ?? '', /not booking limits/i);
  assert.deepEqual(
    Array.from(context.faqs.find((faq) => faq.id === 7)?.action ?? []),
    ['dashboard', 'contact']
  );
});

test('contact action button opens Lumi’s contact tab in both languages', () => {
  assert.match(
    widgetSource,
    /currentLang === 'th' \? 'ติดต่อเจ้าหน้าที่' : 'Contact staff'/
  );
  assert.match(widgetSource, /onclick="window\.LumiWidget\.openContact\(\)"/);
  assert.match(
    widgetSource,
    /openContact:\s*\(\)\s*=>\s*\{\s*openWidget\(\);\s*switchView\('librarian'\);\s*\}/
  );
});
