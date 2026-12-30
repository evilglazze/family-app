'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { aufbau, MAMA, LENA } = require('./hilfe.js');
const { einkaufRouten } = require('../server/listen.js');
const { todoRouten } = require('../server/todos.js');

const status = (n) => (f) => f.status === n;
function bereite(t) {
  const a = aufbau(t); // heute ist Montag, der 4. Januar 2027
  const gemeldet = [];
  const live = { melde(b) { gemeldet.push(b); } };
  const r = { ...einkaufRouten({ db: a.db, live }), ...todoRouten({ db: a.db, live }) };
  const ruf = (name, wer, daten = {}, id = null) => r[name].lauf({ daten, id, sitzung: { member: a.person(wer) } });
  return { ...a, ruf, gemeldet,
    liste: (name) => ruf('POST /api/shopping/lists', MAMA, { name }).id,
    namen: () => ruf('GET /api/shopping', MAMA).lists.map((l) => l.name),
    an: (id) => ruf('GET /api/todos', LENA).todos.filter((x) => x.id === id).map((x) => x.lists) };
}

test('Einkaufslisten an Aufgaben: mehrere je Aufgabe, eine an mehreren, Loeschen laesst die andere Seite stehen', (t) => {
  const a = bereite(t);
  const [l1, l2] = [a.liste('Markt'), a.liste('Drogerie')];
  const { id: t1 } = a.ruf('POST /api/todos', MAMA, { title: 'Einkaufen', lists: { add: [l1, l2] } });
  const { id: t2 } = a.ruf('POST /api/todos', LENA, { title: 'Getraenke holen' });
  a.ruf('PUT /api/todos/:id/lists', LENA, { add: [l1, l1] }, t2);
  assert.deepEqual([a.an(t1), a.an(t2)], [[[l1, l2]], [[l1]]]);
  a.ruf('PUT /api/todos/:id', MAMA, { title: 'Umbenannt' }, t1); // aeltere App ohne "lists"
  assert.deepEqual(a.an(t1), [[l1, l2]]);
  a.ruf('PUT /api/todos/:id', MAMA, { title: 'Umbenannt', lists: { remove: [l2] } }, t1);
  assert.deepEqual(a.an(t1), [[l1]]);
  a.ruf('DELETE /api/todos/:id', MAMA, {}, t1);
  assert.ok(a.namen().includes('Markt'));
  a.ruf('DELETE /api/shopping/lists/:id', MAMA, {}, l1);
  assert.deepEqual(a.an(t2), [[]]);
  assert.equal(a.db.prepare('SELECT count(*) AS n FROM todo_lists').get().n, 0);
});

test('Einkaufslisten an Aufgaben: neue Liste zusammen mit der Aufgabe, ganz oder gar nicht, nie doppelt', (t) => {
  const a = bereite(t);
  const vorher = a.namen().length;
  assert.throws(() => a.ruf('POST /api/todos', MAMA, { title: 'X', lists: { add: [9999], create: ['X'] } }), status(404));
  assert.throws(() => a.ruf('POST /api/todos', MAMA, { title: 'X', lists: { create: [' '] } }), status(400));
  assert.throws(() => a.ruf('POST /api/todos', MAMA, { title: 'X', lists: { add: 'x' } }), status(400));
  assert.throws(() => a.ruf('POST /api/todos', MAMA, { title: 'X', lists: { create: Array(21).fill('X') } }), status(400));
  assert.throws(() => a.ruf('PUT /api/todos/:id/lists', MAMA, { add: [] }, 9999), status(404));
  assert.deepEqual([a.namen().length, a.ruf('GET /api/todos', MAMA).todos.length], [vorher, 0]);
  a.gemeldet.length = 0;
  const { id } = a.ruf('POST /api/todos', MAMA, { title: 'Wocheneinkauf', lists: { create: ['Wocheneinkauf'] } });
  assert.deepEqual(a.gemeldet, ['shopping', 'todos']);
  a.ruf('PUT /api/todos/:id', MAMA, { title: 'Wocheneinkauf', lists: { create: ['Wocheneinkauf'] } }, id);
  assert.equal(a.namen().filter((n) => n === 'Wocheneinkauf').length, 1);
});

test('Einkaufslisten an Aufgaben: Serie behaelt die Liste, abgehakt wird getrennt', (t) => {
  const a = bereite(t);
  const l = a.liste('Markt');
  a.ruf('POST /api/shopping/lists/:id/items', MAMA, { text: 'Milch', amount: '' }, l);
  const { id } = a.ruf('POST /api/todos', MAMA, { title: 'Einkaufen', due: '2027-01-04', repeat: { unit: 'week', every: 1, days: [1], until: null }, lists: { add: [l] } });
  a.ruf('PUT /api/todos/:id/done', MAMA, { done: true, date: '2027-01-04' }, id);
  assert.deepEqual(a.ruf('GET /api/todos', MAMA).todos.map((x) => [x.due, x.done, x.lists]), [['2027-01-11', false, [l]], ['2027-01-04', true, [l]]]);
  const artikel = () => a.ruf('GET /api/shopping', MAMA).lists.find((x) => x.id === l).items;
  assert.equal(artikel()[0].done, false);
  a.ruf('PUT /api/shopping/items/:id/done', MAMA, { done: true }, artikel()[0].id);
  assert.equal(a.ruf('GET /api/todos', MAMA).todos[0].done, false);
});
