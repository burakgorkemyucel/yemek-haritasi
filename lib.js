export const FIELDS = [['lezzet', 'Lezzet'], ['servis', 'Servis'], ['ortam', 'Ortam'], ['fiyat', 'Fiyat / performans']];

export function average(ratings) {
  const v = FIELDS.map(([k]) => ratings[k]).filter(n => n > 0);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

export const tone = (avg) => avg == null ? 'yok' : avg >= 8 ? 'iyi' : avg >= 6 ? 'orta' : 'kotu';

/** İlk sürümün 5 üzerinden puanlarını 10 üzerine çevirir. */
export const upgrade = (p) => p.scale === 10 ? p : {
  ...p, scale: 10, ratings: Object.fromEntries(FIELDS.map(([k]) => [k, (p.ratings?.[k] || 0) * 2])),
};

const low = (s) => s.toLocaleLowerCase('tr');

export function filterSort(places, query, by) {
  const q = low(query.trim());
  const newest = (a, b) => b.date.localeCompare(a.date);
  return places
    .filter(p => low(p.name + ' ' + p.dish).includes(q))
    .sort(by === 'puan' ? (a, b) => (average(b.ratings) ?? 0) - (average(a.ratings) ?? 0) || newest(a, b) : newest);
}

const text = (v) => typeof v === 'string' ? v : '';

export function parseBackup(raw) {
  const { places } = JSON.parse(raw);
  if (!Array.isArray(places)) throw new Error('Yedek dosyası değil');
  return places.map(raw => {
    const p = raw && upgrade(raw);
    if (!text(p?.id) || !text(p.name) || !/^\d{4}-\d\d-\d\d$/.test(p.date)
      || !(Math.abs(p.lat) <= 90) || !(Math.abs(p.lng) <= 180)) throw new Error('Geçersiz kayıt');
    return {
      id: p.id, name: p.name, date: p.date, dish: text(p.dish), note: text(p.note),
      lat: Number(p.lat), lng: Number(p.lng),
      photo: /^data:image\/(jpeg|png|webp);base64,/.test(p.photo) ? p.photo : '',
      scale: 10,
      ratings: Object.fromEntries(FIELDS.map(([k]) => {
        const n = p.ratings?.[k];
        return [k, Number.isInteger(n * 2) && n >= 0 && n <= 10 ? n : 0];
      })),
    };
  });
}
