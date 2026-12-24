import { test } from 'node:test';
import assert from 'node:assert/strict';
import { average, tone, filterSort, parseBackup, upgrade } from './lib.js';

const p = (o) => ({ id: 'a', name: 'Yer', date: '2026-01-01', dish: '', note: '', lat: 41, lng: 33, photo: '', scale: 10, ratings: { lezzet: 0, servis: 0, ortam: 0, fiyat: 0 }, ...o });

test('ortalama puansız alanları saymaz', () => {
  assert.equal(average({ lezzet: 5, servis: 4, ortam: 0, fiyat: 0 }), 4.5);
  assert.equal(average({ lezzet: 0, servis: 0, ortam: 0, fiyat: 0 }), null);
});
test('renk tonu puana göre', () => {
  assert.deepEqual([8, 6, 5.9, null].map(tone), ['iyi', 'orta', 'kotu', 'yok']);
});
test('arama Türkçe harfleri eşler, yemek adına da bakar', () => {
  const l = [p({ id: '1', name: 'İSKENDER ISPARTA' }), p({ id: '2', dish: 'Mantı' })];
  assert.deepEqual(filterSort(l, 'iskender ıs', 'tarih').map(x => x.id), ['1']);
  assert.deepEqual(filterSort(l, 'MANTI', 'tarih').map(x => x.id), ['2']);
});
test('sıralama: tarih yeniden eskiye, puan yüksekten düşüğe, puansız sonda', () => {
  const l = [p({ id: 'x' }), p({ id: 'y', date: '2026-03-01', ratings: { lezzet: 2 } }), p({ id: 'z', date: '2026-02-01', ratings: { lezzet: 5 } })];
  assert.deepEqual(filterSort(l, '', 'tarih').map(x => x.id), ['y', 'z', 'x']);
  assert.deepEqual(filterSort(l, '', 'puan').map(x => x.id), ['z', 'y', 'x']);
});
test('5 üzerinden eski kayıt 10 üzerine çevrilir, yenisi değişmez', () => {
  const { scale, ...old } = p({ ratings: { lezzet: 4, servis: 5, ortam: 0, fiyat: 1 } });
  const now = upgrade(old);
  assert.deepEqual(now.ratings, { lezzet: 8, servis: 10, ortam: 0, fiyat: 2 });
  assert.deepEqual(upgrade(now), now);
  assert.equal(parseBackup(JSON.stringify({ places: [old] }))[0].ratings.lezzet, 8);
});
test('yedekte buçuklu puan korunur, geçersiz puan silinir', () => {
  const r = parseBackup(JSON.stringify({ places: [p({ ratings: { lezzet: 8.5, servis: 7.3, ortam: 11, fiyat: 10 } })] }))[0].ratings;
  assert.deepEqual(r, { lezzet: 8.5, servis: 0, ortam: 0, fiyat: 10 });
});
test('yedek gidiş dönüş ve bozuk dosya', () => {
  const l = [p({ photo: 'data:image/jpeg;base64,AA==' })];
  assert.deepEqual(parseBackup(JSON.stringify({ places: l })), l);
  assert.throws(() => parseBackup('bozuk'));
  assert.throws(() => parseBackup('{}'));
  assert.throws(() => parseBackup(JSON.stringify({ places: [p({ lat: 999 })] })));
  assert.equal(parseBackup(JSON.stringify({ places: [p({ photo: 'https://kotu.example/x' })] }))[0].photo, '');
});
