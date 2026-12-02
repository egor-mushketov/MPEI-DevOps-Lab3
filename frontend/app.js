const STATUS_LABELS = {
  published: 'Опубликовано',
  draft: 'Черновик',
  cancelled: 'Отменено',
  archived: 'В архиве'
};

const DATASET_LABELS = {
  sample: 'Демо-набор',
  student_created: 'Пользовательский',
  imported: 'Импортированный'
};

const MAX_RADIUS = 10000;
const MAP_PAGE_SIZE = 100;
const MAX_MAP_PAGES = 10; // максимум 1000 событий на карте

const state = {
  controlPoint: { latitude: 55.760236, longitude: 37.618498, radius_m: 3000 },
  genresMap: {},
  districtsMap: {},
  page: 1,
  pageSize: 6,
  total: 0,
  venueMarkers: {},
  listController: null,
  mapController: null,
};

// Элементы DOM
const form = document.getElementById('search-form');
const latInput = document.getElementById('latitude');
const lonInput = document.getElementById('longitude');
const radiusInput = document.getElementById('radius_m');
const radiusSlider = document.getElementById('radius-slider');
const radiusLabel = document.getElementById('radius-label');
const genreSelect = document.getElementById('genre_code');
const districtSelect = document.getElementById('district_code');
const statusSelect = document.getElementById('status');
const ageSelect = document.getElementById('age_max');
const ticketsInput = document.getElementById('tickets_min');
const priceMinInput = document.getElementById('price_min');
const priceMaxInput = document.getElementById('price_max');
const qInput = document.getElementById('q');
const eventsList = document.getElementById('events-list');
const totalCount = document.getElementById('total-count');
const pageInfo = document.getElementById('page-info');
const pageSizeSelect = document.getElementById('page-size');
const prevBtn = document.getElementById('prev-page');
const nextBtn = document.getElementById('next-page');
const errorBox = document.getElementById('error-box');
const metaInfo = document.getElementById('meta-info');
const resultsSection = document.getElementById('results-section');
const mapStats = document.getElementById('map-stats');

// Инициализация карты Leaflet
const map = L.map('map').setView([state.controlPoint.latitude, state.controlPoint.longitude], 12);
L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; OpenStreetMap contributors'
}).addTo(map);

const originIcon = L.divIcon({
  className: 'custom-origin-icon',
  html: '<div class="origin-target"></div>',
  iconSize: [34, 34],
  iconAnchor: [17, 17]
});
function createVenueIcon(count) {
  return L.divIcon({
    className: 'custom-venue-icon',
    html: `<div class="venue-marker-badge">${count}</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12]
  });
}

let originMarker = L.marker([state.controlPoint.latitude, state.controlPoint.longitude], {
  icon: originIcon,
  interactive: false,
  zIndexOffset: 100
}).addTo(map);

let radiusCircle = L.circle([state.controlPoint.latitude, state.controlPoint.longitude], {
  radius: state.controlPoint.radius_m,
  color: '#dc2626',
  fillColor: '#ef4444',
  fillOpacity: 0.12,
  weight: 2
}).addTo(map);

const eventMarkersLayer = L.layerGroup().addTo(map);

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function clampRadius(val) {
  const num = parseInt(val, 10);
  if (!Number.isFinite(num) || num < 1) return 1;
  if (num > MAX_RADIUS) return MAX_RADIUS;
  return num;
}

function formatDistance(meters) {
  if (meters === null || meters === undefined) return '—';
  return `${Math.round(meters).toLocaleString('ru-RU')} м`;
}

function formatDate(isoString) {
  return new Date(isoString).toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function updateMapGeometry() {
  const lat = parseFloat(latInput.value);
  const lon = parseFloat(lonInput.value);
  const rad = parseInt(radiusInput.value, 10);
  if (Number.isFinite(lat) && Number.isFinite(lon) && Number.isFinite(rad) && rad >= 1 && rad <= MAX_RADIUS) {
    originMarker.setLatLng([lat, lon]);
    radiusCircle.setLatLng([lat, lon]);
    radiusCircle.setRadius(rad);
    radiusLabel.textContent = `${rad.toLocaleString('ru-RU')} м`;
  }
}

function clearResultsOnError(message) {
  errorBox.textContent = message;
  errorBox.classList.remove('hidden');
  eventsList.innerHTML = '';
  eventMarkersLayer.clearLayers();
  state.venueMarkers = {};
  state.total = 0;
  totalCount.textContent = '0';
  pageInfo.textContent = 'Стр. 1 из 1';
  prevBtn.disabled = true;
  nextBtn.disabled = true;
  if (mapStats) mapStats.textContent = '';
}

function buildBaseParams() {
  errorBox.classList.add('hidden');

  const lat = parseFloat(latInput.value);
  const lon = parseFloat(lonInput.value);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lon) || lon < -180 || lon > 180) {
    clearResultsOnError('Ошибка координат: широта должна быть от -90 до 90, долгота от -180 до 180.');
    return null;
  }

  const minPrice = priceMinInput.value !== '' ? Number(priceMinInput.value) : null;
  const maxPrice = priceMaxInput.value !== '' ? Number(priceMaxInput.value) : null;
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    clearResultsOnError('Ошибка фильтрации: минимальная цена не может превышать максимальную.');
    return null;
  }

  const rad = clampRadius(radiusInput.value);
  radiusInput.value = String(rad);
  radiusSlider.value = String(rad);
  updateMapGeometry();

  const params = new URLSearchParams();
  params.set('latitude', String(lat));
  params.set('longitude', String(lon));
  params.set('radius_m', String(rad));

  if (genreSelect.value) params.set('genre_code', genreSelect.value);
  if (districtSelect.value) params.set('district_code', districtSelect.value);
  if (statusSelect.value) params.set('status', statusSelect.value);
  if (ageSelect.value !== '') params.set('age_max', ageSelect.value);
  if (ticketsInput.value !== '') params.set('tickets_min', ticketsInput.value);
  if (priceMinInput.value !== '') params.set('price_min', priceMinInput.value);
  if (priceMaxInput.value !== '') params.set('price_max', priceMaxInput.value);
  if (qInput.value.trim() !== '') params.set('q', qInput.value.trim());

  return params;
}

// Загрузка текущей страницы списка (серверная пагинация)
async function fetchListPage(baseParams = null) {
  const params = baseParams ? new URLSearchParams(baseParams) : buildBaseParams();
  if (!params) return;

  if (state.listController) state.listController.abort();
  const controller = new AbortController();
  state.listController = controller;

  params.set('include', 'artist');
  params.set('page', String(state.page));
  params.set('page_size', String(state.pageSize));

  try {
    const response = await fetch(`/api/v1/events/nearby?${params.toString()}`, {
      signal: controller.signal
    });
    const payload = await response.json();

    if (!response.ok) {
      const msg = payload?.error?.message || 'Некорректные параметры запроса';
      throw new Error(msg);
    }

    renderList(payload.data, payload.meta);
  } catch (err) {
    if (err.name === 'AbortError') return;
    clearResultsOnError(`Не удалось выполнить поиск: ${err.message}`);
  }
}

// Загрузка ВСЕХ событий в радиусе для карты (независимо от пагинации списка)
async function fetchAllMapEvents(baseParams = null) {
  const params = baseParams ? new URLSearchParams(baseParams) : buildBaseParams();
  if (!params) return;

  if (state.mapController) state.mapController.abort();
  const controller = new AbortController();
  state.mapController = controller;

  const pageParams = (pageNum) => {
    const p = new URLSearchParams(params);
    p.set('page', String(pageNum));
    p.set('page_size', String(MAP_PAGE_SIZE));
    return p.toString();
  };

  try {
    const firstRes = await fetch(`/api/v1/events/nearby?${pageParams(1)}`, {
      signal: controller.signal
    });
    const firstPayload = await firstRes.json();
    if (!firstRes.ok) return;

    const total = firstPayload.meta.total;
    let allEvents = [...firstPayload.data];

    if (total > MAP_PAGE_SIZE) {
      const totalPages = Math.min(Math.ceil(total / MAP_PAGE_SIZE), MAX_MAP_PAGES);
      const restPromises = [];
      for (let p = 2; p <= totalPages; p += 1) {
        restPromises.push(
          fetch(`/api/v1/events/nearby?${pageParams(p)}`, { signal: controller.signal })
            .then((r) => (r.ok ? r.json() : { data: [] }))
        );
      }
      const restPayloads = await Promise.all(restPromises);
      restPayloads.forEach((pl) => {
        if (Array.isArray(pl.data)) allEvents = allEvents.concat(pl.data);
      });
    }

    renderMapMarkers(allEvents, total);
  } catch (err) {
    if (err.name === 'AbortError') return;
  }
}

// Полный поиск: обновляем и список (с 1-й страницы), и все точки на карте
async function runSearch() {
  state.page = 1;
  const baseParams = buildBaseParams();
  if (!baseParams) return;
  await Promise.all([fetchListPage(baseParams), fetchAllMapEvents(baseParams)]);
}

function renderList(events, meta) {
  state.total = meta.total;
  totalCount.textContent = meta.total;
  const maxPage = Math.max(1, Math.ceil(meta.total / meta.page_size));
  pageInfo.textContent = `Стр. ${meta.page} из ${maxPage}`;
  prevBtn.disabled = meta.page <= 1;
  nextBtn.disabled = meta.page >= maxPage;

  eventsList.innerHTML = '';

  if (!events.length) {
    eventsList.innerHTML = '<div class="panel">В заданном радиусе событий не найдено. Попробуйте увеличить радиус поиска или изменить фильтры.</div>';
    return;
  }

  events.forEach((ev) => {
    const genreName = state.genresMap[ev.genre_code] || ev.genre_code;
    const statusLabel = STATUS_LABELS[ev.status] || ev.status;
    const startDate = formatDate(ev.starts_at);
    const venueName = ev.venue ? ev.venue.name : 'Площадка не указана';
    const venueAddr = ev.venue ? ev.venue.formatted_address : '';
    const artistName = ev.artist ? ev.artist.name : '';

    const card = document.createElement('article');
    card.className = 'event-card';
    card.innerHTML = `
      <div class="event-card__top">
        <h3 class="event-card__title">${escapeHtml(ev.title)}</h3>
        <span class="distance-badge">${formatDistance(ev.distance_m)}</span>
      </div>
      <div class="event-card__meta">
        <span>🎭 ${escapeHtml(genreName)}</span>
        <span>🔞 ${ev.age_rating}+</span>
        <span>📅 ${escapeHtml(startDate)}</span>
        ${artistName ? `<span>🎤 ${escapeHtml(artistName)}</span>` : ''}
      </div>
      <div class="event-card__venue">
        📍 <strong>${escapeHtml(venueName)}</strong> — ${escapeHtml(venueAddr)}
      </div>
      <div class="event-card__footer">
        <span>Доступно билетов: <b>${ev.available_tickets}</b> из ${ev.ticket_quota} · ${escapeHtml(statusLabel)}</span>
        <span class="price-tag">${ev.price_rub === 0 ? 'Бесплатно' : `${ev.price_rub.toLocaleString('ru-RU')} ₽`}</span>
      </div>
    `;

    if (ev.venue && ev.venue.latitude !== null && ev.venue.longitude !== null) {
      card.addEventListener('click', () => {
        map.panTo([ev.venue.latitude, ev.venue.longitude]);
        const vm = state.venueMarkers[ev.venue.id];
        if (vm && vm.marker) {
          vm.marker.openPopup();
        }
      });
    }

    eventsList.appendChild(card);
  });
}

function renderMapMarkers(allEvents, total) {
  eventMarkersLayer.clearLayers();
  state.venueMarkers = {};

  allEvents.forEach((ev) => {
    if (!ev.venue || ev.venue.latitude === null || ev.venue.longitude === null) return;
    const vKey = ev.venue.id;
    if (!state.venueMarkers[vKey]) {
      state.venueMarkers[vKey] = {
        lat: ev.venue.latitude,
        lon: ev.venue.longitude,
        venueName: ev.venue.name,
        venueAddr: ev.venue.formatted_address,
        distance: formatDistance(ev.distance_m),
        items: []
      };
    }
    const priceText = ev.price_rub === 0 ? 'Бесплатно' : `${ev.price_rub.toLocaleString('ru-RU')} ₽`;
    state.venueMarkers[vKey].items.push(
      `• <b>${escapeHtml(ev.title)}</b> (${escapeHtml(formatDate(ev.starts_at))}) — ${priceText}`
    );
  });

  const venuesList = Object.values(state.venueMarkers);
  venuesList.forEach((vm) => {
    const marker = L.marker([vm.lat, vm.lon], { icon: createVenueIcon(vm.items.length), zIndexOffset: 500 })
      .bindPopup(`
        <b>📍 ${escapeHtml(vm.venueName)}</b><br>
        <span style="color:#64748b;font-size:12px;">${escapeHtml(vm.venueAddr)} · Удалённость: <b>${vm.distance}</b> · Событий: <b>${vm.items.length}</b></span>
        <hr style="border:none;border-top:1px solid #e2e8f0;margin:6px 0;">
        <div class="venue-popup-list">${vm.items.join('<br>')}</div>
      `);
    vm.marker = marker;
    eventMarkersLayer.addLayer(marker);
  });

  if (mapStats) {
    if (allEvents.length < total) {
      mapStats.textContent = `Площадок на карте: ${venuesList.length} · Показано ${allEvents.length} из ${total}`;
    } else {
      mapStats.textContent = `Площадок на карте: ${venuesList.length} · Событий: ${allEvents.length}`;
    }
  }
}

// Загрузка метаданных и справочников
async function initCatalogs() {
  try {
    const [metaRes, genresRes, districtsRes] = await Promise.all([
      fetch('/api/v1/meta'),
      fetch('/api/v1/meta/genres'),
      fetch('/api/v1/meta/districts')
    ]);

    if (metaRes.ok) {
      const meta = await metaRes.json();
      if (meta.control_point) {
        state.controlPoint = {
          latitude: meta.control_point.latitude,
          longitude: meta.control_point.longitude,
          radius_m: clampRadius(meta.control_point.radius_m || 3000)
        };
        latInput.value = String(state.controlPoint.latitude);
        lonInput.value = String(state.controlPoint.longitude);
        radiusInput.value = String(state.controlPoint.radius_m);
        radiusSlider.value = String(state.controlPoint.radius_m);
        updateMapGeometry();
        map.setView([state.controlPoint.latitude, state.controlPoint.longitude], 12);
      }
      const datasetLabel = DATASET_LABELS[meta.dataset?.dataset_kind] || meta.dataset?.dataset_kind || 'Демо-набор';
      metaInfo.textContent = `База: ${datasetLabel} · API v${meta.backend_version}`;
    }

    if (genresRes.ok) {
      const genres = await genresRes.json();
      genres.data.forEach((g) => {
        state.genresMap[g.code] = g.name;
        const opt = document.createElement('option');
        opt.value = g.code;
        opt.textContent = g.name;
        genreSelect.appendChild(opt);
      });
    }

    if (districtsRes.ok) {
      const districts = await districtsRes.json();
      districts.data.forEach((d) => {
        state.districtsMap[d.code] = d.name;
        const opt = document.createElement('option');
        opt.value = d.code;
        opt.textContent = d.name;
        districtSelect.appendChild(opt);
      });
    }
  } catch (err) {
    metaInfo.textContent = 'Ошибка связи с API';
  }
}

// Обработчики карты и формы
map.on('click', (e) => {
  latInput.value = e.latlng.lat.toFixed(6);
  lonInput.value = e.latlng.lng.toFixed(6);
  runSearch();
});

radiusSlider.addEventListener('input', () => {
  radiusInput.value = radiusSlider.value;
  updateMapGeometry();
});

radiusSlider.addEventListener('change', () => {
  runSearch();
});

radiusInput.addEventListener('input', () => {
  const num = parseInt(radiusInput.value, 10);
  if (Number.isFinite(num)) {
    radiusSlider.value = String(Math.min(MAX_RADIUS, Math.max(1, num)));
    updateMapGeometry();
  }
});

radiusInput.addEventListener('change', () => {
  runSearch();
});

latInput.addEventListener('change', () => runSearch());
lonInput.addEventListener('change', () => runSearch());

[genreSelect, districtSelect, statusSelect, ageSelect].forEach((el) => {
  el.addEventListener('change', () => runSearch());
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  runSearch();
});

pageSizeSelect.addEventListener('change', () => {
  state.pageSize = parseInt(pageSizeSelect.value, 10) || 6;
  state.page = 1;
  fetchListPage();
});

document.getElementById('btn-control-point').addEventListener('click', () => {
  latInput.value = state.controlPoint.latitude;
  lonInput.value = state.controlPoint.longitude;
  radiusInput.value = state.controlPoint.radius_m;
  radiusSlider.value = state.controlPoint.radius_m;
  updateMapGeometry();
  map.fitBounds(radiusCircle.getBounds(), { padding: [20, 20] });
  runSearch();
});

document.querySelectorAll('.btn-chip[data-lat]').forEach((btn) => {
  btn.addEventListener('click', () => {
    latInput.value = btn.dataset.lat;
    lonInput.value = btn.dataset.lon;
    radiusInput.value = btn.dataset.rad;
    radiusSlider.value = btn.dataset.rad;
    updateMapGeometry();
    map.fitBounds(radiusCircle.getBounds(), { padding: [20, 20] });
    runSearch();
  });
});

document.getElementById('btn-reset').addEventListener('click', () => {
  form.reset();
  latInput.value = state.controlPoint.latitude;
  lonInput.value = state.controlPoint.longitude;
  radiusInput.value = state.controlPoint.radius_m;
  radiusSlider.value = state.controlPoint.radius_m;
  pageSizeSelect.value = '6';
  state.pageSize = 6;
  updateMapGeometry();
  map.fitBounds(radiusCircle.getBounds(), { padding: [20, 20] });
  runSearch();
});

prevBtn.addEventListener('click', () => {
  if (state.page > 1) {
    state.page -= 1;
    fetchListPage();
    resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
});

nextBtn.addEventListener('click', () => {
  state.page += 1;
  fetchListPage();
  resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// Старт приложения
(async function bootstrap() {
  await initCatalogs();
  await runSearch();
})();