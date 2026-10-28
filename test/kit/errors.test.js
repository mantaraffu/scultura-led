import { test } from 'node:test';
import assert from 'node:assert/strict';
import { translateError, suggest } from '../../kit/errors.js';

const err = (message, line) => Object.assign(new Error(message), { line });

test('errori: nome p5 sbagliato con suggerimento', () => {
  const r = translateError(err('fil is not defined', 3));
  assert.match(r.text, /Forse volevi fill/);
  assert.equal(r.suggestion, 'fill');
  assert.equal(r.line, 3);
});

test('errori: p5 non ha la funzione', () => {
  const r = translateError(err('p.fil is not a function', 5));
  assert.match(r.text, /Forse volevi fill/);
  assert.equal(r.line, 5);
});

test('errori: dato nullo, parentesi mancante, const cambiata, ciclo infinito', () => {
  assert.match(translateError(err("Cannot read properties of null (reading 'norm')")).text, /Il dato non c'è/);
  assert.match(translateError(err('Unexpected end of input')).text, /parentesi/);
  assert.match(translateError(err('Assignment to constant variable.')).text, /usa let/);
  assert.match(translateError(err('ciclo infinito')).text, /più di 2 second/);
});

test('errori: import ed eval spiegati in italiano', () => {
  assert.match(translateError(err('Le scene non possono importare altri file.')).text, /non possono importare/);
  assert.match(translateError(err('Le scene non possono usare eval.')).text, /eval/);
});

test('errori: riga da stack blob: se manca err.line', () => {
  const e = new Error('boom');
  e.stack = 'Error: boom\n  at blob:http://localhost/x:12:7';
  const r = translateError(e);
  assert.equal(r.line, 12);
  assert.equal(r.column, 7);
  assert.match(r.text, /Errore: boom/);
});

test('errori: messaggio sconosciuto non resta vuoto', () => {
  const r = translateError(new Error(''));
  assert.ok(r.text.length > 0);
  assert.match(r.text, /Errore/);
});

test('errori: suggest non suggerisce nomi lontani', () => {
  assert.equal(suggest('fill', ['fill', 'rect']), 'fill');
  assert.equal(suggest('zzzzzzzz', ['fill', 'rect']), null);
});

test('errori: niente suggerimenti sui nomi corti (x, i, d)', () => {
  // Le variabili di un ciclo sono corte: "forse volevi p?" confonde e basta.
  assert.equal(suggest('x', ['p', 'fill']), null);
  assert.equal(suggest('i', ['if', 'fill']), null);
  for (const nome of ['x', 'i', 'd']) {
    const r = translateError(err(`${nome} is not defined`, 4));
    assert.match(r.text, new RegExp(`^${nome} non esiste`));
    assert.doesNotMatch(r.text, /Forse volevi/);
    assert.equal(r.suggestion, null);
  }
});

test('errori: ciclo che dura troppo, non "infinito"', () => {
  const r = translateError(err('un ciclo gira da troppo tempo', 8));
  assert.match(r.text, /più di 2 second/);
  assert.match(r.text, /for|while/);
  assert.equal(r.line, 8);
});
