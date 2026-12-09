import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const indexSource = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const start = indexSource.indexOf('const rooms = {');
const endMarker = '\n        function getRoomOrder(';
const end = indexSource.indexOf(endMarker, start);
assert.ok(start >= 0 && end > start, 'Could not find room attendee policy helpers');

const policySource = indexSource.slice(start, end);
const policyContext = {};
runInNewContext(
  `${policySource}\nglobalThis.attendeePolicy = { rooms, isValidAttendeeCount, getAttendeeCountHint };`,
  policyContext
);
const { rooms, isValidAttendeeCount, getAttendeeCountHint } = policyContext.attendeePolicy;
const optionsStart = indexSource.indexOf('        function buildOptionsHtml(');
const optionsEndMarker = '\n        function buildEditTimeOptions(';
const optionsEnd = indexSource.indexOf(optionsEndMarker, optionsStart);
assert.ok(optionsStart >= 0 && optionsEnd > optionsStart, 'Could not find room option builder');
const optionsContext = { escapeHtml: String };
runInNewContext(
  `${indexSource.slice(optionsStart, optionsEnd)}\nglobalThis.buildOptionsHtml = buildOptionsHtml;`,
  optionsContext
);

test('attendee count is required and not restricted by room capacity', () => {
  for (const buildingRooms of Object.values(rooms)) {
    for (const room of buildingRooms) {
      assert.equal(isValidAttendeeCount(''), false, room.value);
      assert.equal(isValidAttendeeCount('0'), false, room.value);
      assert.equal(isValidAttendeeCount('2'), true, room.value);
      assert.equal(isValidAttendeeCount('50'), true, room.value);
      assert.equal(isValidAttendeeCount('2.5'), false, room.value);
      assert.equal(isValidAttendeeCount('many'), false, room.value);
      assert.equal('minAttendees' in room, false, room.value);
      assert.equal('maxAttendees' in room, false, room.value);
    }
  }
});

test('Saint Louis room options omit attendee guidance while Saint Benedict shows recommendations', () => {
  for (const room of rooms['Saint Louis']) {
    assert.doesNotMatch(room.label, /\d+\s*-\s*\d+/);
  }

  const expectedRecommendations = ['3-6', '2-10', '2-9'];
  for (const [index, room] of rooms['Saint Benedict'].entries()) {
    assert.match(room.label, new RegExp(`แนะนำ ${expectedRecommendations[index]} คน`), room.value);
  }

  assert.match(getAttendeeCountHint('Saint Benedict', 'Conference Room 1'), /ไม่ใช่ข้อจำกัดการจอง/);
  assert.match(getAttendeeCountHint('Saint Benedict', 'Conference Room 1'), /เจ้าหน้าที่/);
});

test('admin room options show recommendations while preserving room values', () => {
  const html = optionsContext.buildOptionsHtml(
    rooms['Saint Benedict'],
    'Conference Room 2',
    '-- เลือกห้อง --'
  );
  assert.match(html, /value="Conference Room 2" selected>Conference Room 2 \(แนะนำ 2-10 คน\)/);
});

test('public and admin booking forms require a positive count without a maximum', () => {
  assert.match(indexSource, /id="attendees"[^>]*min="1"[^>]*required/);
  assert.match(indexSource, /attendeesInput\.required = true/);
  assert.match(indexSource, /attendeesInput\.removeAttribute\("max"\)/);
  assert.match(indexSource, /id="editAttendees" min="1"[^>]*required/);
  assert.match(indexSource, /attendeesEl\.removeAttribute\('max'\)/);
  assert.doesNotMatch(indexSource, /attendeeLimits\.max|attendeeLimits\.min/);
  assert.match(indexSource, /จำนวนผู้เข้าใช้ต้องเป็นจำนวนเต็มตั้งแต่ 1 คนขึ้นไป/);
});
