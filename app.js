import { FIELDS, average, tone, filterSort, parseBackup, upgrade } from './lib.js';
import * as store from './store.js';

const $ = (s, root = document) => root.querySelector(s);
const sheet = $('#sheet');
const maplibregl = window.maplibregl;

/** Güvenli DOM kurucu: metinler her zaman düz metin olarak eklenir. */
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k in n ? (n[k] = v) : n.setAttribute(k, v);
  n.append(...kids.filter(k => k != null && k !== ''));
  return n;
}

let toastTimer;
function toast(msg) {
  $('#toast').textContent = msg;
  $('#toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 4000);
}

const today = () => {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
};
const niceDate = (s) => new Date(s + 'T12:00').toLocaleDateString('tr', { day: 'numeric', month: 'long', year: 'numeric' });
const score = (avg) => avg == null ? '–' : avg.toLocaleString('tr', { maximumFractionDigits: 1 });
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

/* ---------- Harita ---------- */

async function mapStyle() {
  const style = await (await fetch('https://tiles.openfreemap.org/styles/positron')).json();
  for (const l of style.layers) {
    const f = l.layout?.['text-field'];
    // Yer adlarında önce Türkçe karşılık.
    if (f && JSON.stringify(f).includes('name_en')) l.layout['text-field'] = ['coalesce', ['get', 'name:tr'], ['get', 'name:latin'], ['get', 'name']];
    if (l.id === 'building') l.paint = { 'fill-color': '#ddd7df', 'fill-outline-color': '#b9b0bd' };
    if (l.id.startsWith('label_city')) l.maxzoom = 15; // sokak ölçeğinde il adı haritayı kapatmasın
    if (l.id === 'water') l.paint = { ...l.paint, 'fill-color': '#c3d6de' };
    if (l.id === 'park') l.paint = { ...l.paint, 'fill-color': '#dbe6d5' };
  }
  style.sources.uydu = {
    type: 'raster', tileSize: 256, maxzoom: 19,
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    attribution: 'Uydu: Esri, Maxar, Earthstar Geographics',
  };
  const firstLabel = style.layers.findIndex(l => l.type === 'symbol');
  style.layers.splice(firstLabel, 0, { id: 'uydu', type: 'raster', source: 'uydu', layout: { visibility: 'none' } });
  return style;
}

let map, places = [], draft = null, me = null, position = null, watching = null, dirty = false;
const pins = new Map();

function drawPins() {
  pins.forEach(m => m.remove());
  pins.clear();
  for (const p of places) {
    const avg = average(p.ratings);
    const b = el('button', { className: `plate pin ${tone(avg)}`, ariaLabel: `${p.name}, puan ${score(avg)}` }, score(avg));
    b.addEventListener('click', (e) => { e.stopPropagation(); if (canLeave()) showPlace(p); });
    pins.set(p.id, new maplibregl.Marker({ element: b }).setLngLat([p.lng, p.lat]).addTo(map));
  }
  $('#count').textContent = places.length || '';
}

/** Noktayı, alttaki kartın üstünde kalan alanın ortasına getirir. */
const focus = (lng, lat, zoom = Math.max(map.getZoom(), 16)) =>
  map.easeTo({ center: [lng, lat], zoom, offset: [0, -innerHeight * 0.3], duration: 600 });

function setDraft(at) {
  draft?.remove();
  draft = null;
  if (at) draft = new maplibregl.Marker({ element: el('div', { className: 'plate draft' }), draggable: true }).setLngLat(at).addTo(map);
}

function locate() {
  return new Promise((ok, no) => {
    if (!navigator.geolocation) return no({ code: 2 });
    if (position && watching != null) return ok(position);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      seen(coords);
      watching ??= navigator.geolocation.watchPosition(r => seen(r.coords), () => {}, { enableHighAccuracy: true });
      ok(position);
    }, no, { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 });
  });
}
function seen({ longitude, latitude }) {
  position = [longitude, latitude];
  me ??= new maplibregl.Marker({ element: el('div', { className: 'me', role: 'img', ariaLabel: 'Konumun' }) }).setLngLat(position).addTo(map);
  me.setLngLat(position);
}
const locationError = (e) => e.code === 1
  ? 'Konum izni kapalı. Tarayıcı ayarlarından bu site için konuma izin ver.'
  : 'Konum bulunamadı. Telefonunun konum özelliğini kontrol et.';

/** Basılı tutma: 550 ms boyunca parmak kıpırdamazsa kayıt açılır. */
function longPress() {
  let timer, start;
  const cancel = () => clearTimeout(timer);
  const begin = (e) => {
    cancel();
    if (e.originalEvent.target.closest('.plate') || e.originalEvent.touches?.length > 1 || e.originalEvent.button) return;
    start = e.point;
    timer = setTimeout(() => addAt(e.lngLat), 550);
  };
  const move = (e) => { if (start && e.point.dist(start) > 8) cancel(); };
  for (const t of ['touchstart', 'mousedown']) map.on(t, begin);
  for (const t of ['touchmove', 'mousemove']) map.on(t, move);
  for (const t of ['touchend', 'touchcancel', 'mouseup', 'zoomstart']) map.on(t, cancel);
  map.on('contextmenu', (e) => { if (!draft) addAt(e.lngLat); });
}

/* ---------- Alt kart ---------- */

function open(label, tall, ...content) {
  sheet.replaceChildren(...content.filter(Boolean));
  sheet.setAttribute('aria-label', label);
  sheet.classList.toggle('tall', tall);
  sheet.hidden = false;
  sheet.scrollTop = 0;
  sheet.focus({ preventScroll: true });
}
function close() {
  sheet.hidden = true;
  setDraft(null);
  dirty = false;
}
const canLeave = () => {
  if (dirty && !confirm('Kaydetmediğin değişiklikler silinsin mi?')) return false;
  close();
  return true;
};
const head = (title, ...before) => el('div', { className: 'head' }, ...before, el('h2', {}, title), closeButton());
function closeButton() {
  const b = el('button', { className: 'close', type: 'button', ariaLabel: 'Kapat', onclick: canLeave });
  b.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  return b;
}
const plate = (avg) => el('div', { className: `plate ${tone(avg)}`, role: 'img', ariaLabel: `Puan ${score(avg)}` }, score(avg));

function addAt(at) {
  if (!canLeave()) return;
  showForm({ id: newId(), name: '', date: today(), dish: '', note: '', photo: '', scale: 10, lat: at.lat, lng: at.lng,
    ratings: Object.fromEntries(FIELDS.map(([k]) => [k, 0])) }, true);
}

function showPlace(p) {
  const avg = average(p.ratings);
  const scores = FIELDS.filter(([k]) => p.ratings[k]).flatMap(([k, t]) => [el('dt', {}, t), el('dd', {}, `${score(p.ratings[k])} / 10`)]);
  open(p.name, false,
    head(p.name, plate(avg)),
    el('p', { className: 'meta' }, niceDate(p.date), p.dish && `, ${p.dish}`),
    p.photo && el('img', { className: 'photo', src: p.photo, alt: `${p.name} fotoğrafı` }),
    p.note && el('p', { className: 'note' }, p.note),
    scores.length ? el('dl', { className: 'scores' }, ...scores) : null,
    el('div', { className: 'actions' },
      el('button', { className: 'btn primary', onclick: () => showForm(p, false) }, 'Düzenle'),
      el('button', { className: 'btn danger', onclick: () => removePlace(p) }, 'Sil')));
  focus(p.lng, p.lat);
}

async function removePlace(p) {
  if (!confirm(`“${p.name}” kaydı silinsin mi? Bu geri alınamaz.`)) return;
  try {
    await store.remove(p.id);
    await refresh();
    close();
    toast('Kayıt silindi');
  } catch { toast('Kayıt silinemedi. Yeniden dene.'); }
}

/** 0-10 arası, yarım adımlı puan. 0 = puan verilmedi. */
function rateRow(key, title, ratings) {
  const value = el('output', {});
  const range = el('input', { type: 'range', min: 0, max: 10, step: 0.5, value: ratings[key], ariaLabel: title, oninput: () => {
    ratings[key] = Number(range.value);
    paint();
  } });
  const paint = () => {
    const n = ratings[key];
    value.textContent = n ? score(n) : '–';
    range.style.setProperty('--v', n * 10 + '%');
    range.setAttribute('aria-valuetext', n ? `${score(n)} / 10` : 'Puan verilmedi');
  };
  paint();
  return el('div', { className: 'rate' }, el('span', {}, title), value, range);
}

async function shrink(file) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, 1280 / Math.max(img.width, img.height));
  const c = el('canvas', { width: Math.round(img.width * k), height: Math.round(img.height * k) });
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.8);
}

function showForm(place, isNew) {
  const p = { ...place, ratings: { ...place.ratings } };
  const field = (label, props, tag = 'input') => {
    const input = el(tag, props);
    return [el('label', {}, label, input), input];
  };
  const [nameL, name] = field('Mekân adı', { value: p.name, required: true, maxLength: 120, autocomplete: 'off' });
  const [dishL, dish] = field('Ne yedin?', { value: p.dish, maxLength: 200, autocomplete: 'off' });
  const [noteL, note] = field('Açıklama', { value: p.note, maxLength: 4000 }, 'textarea');
  const [dateL, date] = field('Tarih', { type: 'date', value: p.date, required: true });

  const photoBox = el('div');
  const drawPhoto = () => {
    const file = el('input', { type: 'file', accept: 'image/*', className: 'visually', onchange: async () => {
      if (!file.files[0]) return;
      try { p.photo = await shrink(file.files[0]); dirty = true; drawPhoto(); }
      catch { toast('Bu fotoğraf açılamadı. Başka bir fotoğraf seç.'); }
    } });
    photoBox.replaceChildren(
      ...(p.photo ? [el('img', { className: 'photo', src: p.photo, alt: 'Eklenen fotoğraf' })] : []),
      el('div', { className: 'photo-row' },
        el('label', { className: 'btn' }, p.photo ? 'Fotoğrafı değiştir' : 'Fotoğraf ekle', file),
        ...(p.photo ? [el('button', { type: 'button', className: 'btn', onclick: () => { p.photo = ''; dirty = true; drawPhoto(); } }, 'Kaldır')] : [])));
  };
  drawPhoto();

  const save = el('button', { className: 'btn primary' }, 'Kaydet');
  const form = el('form', { oninput: () => { dirty = true; }, onsubmit: async (e) => {
    e.preventDefault();
    if (!name.value.trim()) { name.value = ''; name.reportValidity(); return; }
    const { lng, lat } = draft.getLngLat().wrap();
    save.disabled = true;
    const done = { ...p, lng, lat, name: name.value.trim(), dish: dish.value.trim(), note: note.value.trim(), date: date.value };
    try {
      await store.put(done);
      await refresh();
      close();
      toast('Kaydedildi');
      navigator.storage?.persist?.();
    } catch {
      save.disabled = false;
      toast('Kaydedilemedi. Telefonunda yer olduğundan emin olup yeniden dene.');
    }
  } }, nameL, dishL, ...FIELDS.map(([k, t]) => rateRow(k, t, p.ratings)), noteL, dateL, photoBox,
  el('div', { className: 'actions' }, save));

  const title = isNew ? 'Yeni kayıt' : 'Kaydı düzenle';
  open(title, false, head(title), el('p', { className: 'hint' }, 'Yeri düzeltmek için haritadaki mor işareti sürükle.'), form);
  dirty = false;
  setDraft([p.lng, p.lat]);
  draft.on('dragend', () => { dirty = true; });
  focus(p.lng, p.lat);
}

/* ---------- Liste ve yedek ---------- */

let sortBy = 'tarih';
function showList() {
  const search = el('input', { type: 'search', placeholder: 'Mekân ya da yemek ara', ariaLabel: 'Kayıtlarda ara', oninput: () => draw() });
  const items = el('ul', { className: 'items' });
  const sorts = el('div', { className: 'sort' }, ...[['tarih', 'En yeni'], ['puan', 'En yüksek puan']].map(([k, t]) =>
    el('button', { value: k, onclick: () => { sortBy = k; draw(); } }, t)));
  const draw = () => {
    for (const b of sorts.children) b.setAttribute('aria-pressed', b.value === sortBy);
    const found = filterSort(places, search.value, sortBy);
    items.replaceChildren(...found.map(p => el('li', {}, el('button', { onclick: () => showPlace(p) },
      plate(average(p.ratings)),
      el('span', {}, el('b', {}, p.name), el('small', {}, niceDate(p.date), p.dish && `, ${p.dish}`))))));
    if (!found.length) items.append(el('li', { className: 'empty' }, places.length
      ? 'Bu aramayla eşleşen kayıt yok.'
      : 'Henüz kayıt yok. Haritada bir yere basılı tut ya da “Buraya ekle”ye dokun.'));
  };
  draw();
  open('Kayıtlar', true, head('Kayıtlar'), search, el('div', { style: 'height:10px' }), sorts, items,
    el('div', { className: 'actions' },
      places.length ? el('button', { className: 'btn', onclick: backup }, 'Yedek al') : null,
      el('button', { className: 'btn', onclick: () => $('#restore').click() }, 'Yedeği geri yükle')));
}

function backup() {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ places })], { type: 'application/json' }));
  el('a', { href: url, download: `yemek-haritasi-${today()}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

$('#restore').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let list;
  try { list = parseBackup(await file.text()); }
  catch { return toast('Bu dosya bir Yemek Haritası yedeği değil. Kayıtların değişmedi.'); }
  if (!confirm(`${list.length} kayıt geri yüklensin mi? Aynı kayıtların üzerine yazılır.`)) return;
  try { await store.putMany(list); await refresh(); showList(); toast('Yedek geri yüklendi'); }
  catch { toast('Yedek geri yüklenemedi. Yeniden dene.'); }
});

async function refresh() {
  places = (await store.all()).map(upgrade);
  drawPins();
}

/* ---------- Başlangıç ---------- */

async function start() {
  const last = JSON.parse(localStorage.getItem('gorunum') || 'null');
  map = new maplibregl.Map({
    container: 'map', style: await mapStyle(), center: last?.center ?? [35, 39], zoom: last?.zoom ?? 4.5,
    attributionControl: false, dragRotate: false, pitchWithRotate: false, maxZoom: 20,
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-left');
  map.on('moveend', () => localStorage.setItem('gorunum', JSON.stringify({ center: map.getCenter().toArray(), zoom: map.getZoom() })));
  longPress();

  $('#locate').onclick = async () => {
    try { map.easeTo({ center: await locate(), zoom: Math.max(map.getZoom(), 16) }); } catch (e) { toast(locationError(e)); }
  };
  $('#satellite').onclick = (e) => {
    const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
    e.currentTarget.setAttribute('aria-pressed', on);
    map.setLayoutProperty('uydu', 'visibility', on ? 'visible' : 'none');
  };
  $('#add').onclick = async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try { const [lng, lat] = await locate(); addAt({ lng, lat }); }
    catch { addAt(map.getCenter()); toast('Konum alınamadı. İşaret haritanın ortasında; doğru yere sürükle.'); }
    b.disabled = false;
  };
  $('#open-list').onclick = () => { if (canLeave()) showList(); };
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) canLeave(); });

  try { await refresh(); } catch { toast('Kayıtlar açılamadı. Gizli sekmedeysen normal sekmede aç.'); }

  // Bulunduğun yerde aç; bu arada haritayı kendin gezdirmeye başladıysan yerinde bırak.
  let touched = false;
  map.once('dragstart', () => { touched = true; });
  locate().then(at => { if (!touched && sheet.hidden) map.jumpTo({ center: at, zoom: 16 }); }, e => toast(locationError(e)));
}

start().catch((e) => { console.error(e); toast('Harita yüklenemedi. İnternet bağlantını kontrol edip sayfayı yenile.'); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
