var mapView = { map: null, tiles: null, grid: null, pins: {}, truck: null, accuracy: null, tileErrors: 0, tileLoads: 0 };

function ensureMap() {
  var holder = document.getElementById('map');
  if (!holder || typeof L === 'undefined') return null;
  if (mapView.map) {
    mapView.map.invalidateSize();
    return mapView.map;
  }
  var map = L.map(holder, { zoomControl: false, attributionControl: true });
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  var grid = L.gridLayer();
  grid.createTile = function (coords) {
    var tile = document.createElement('canvas');
    var size = this.getTileSize();
    tile.width = size.x;
    tile.height = size.y;
    var ctx = tile.getContext('2d');
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.strokeRect(0.5, 0.5, size.x - 1, size.y - 1);
    return tile;
  };
  grid.addTo(map);
  var tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap'
  });
  tiles.on('tileload', function () { mapView.tileLoads += 1; setMapNote(false); });
  tiles.on('tileerror', function () {
    mapView.tileErrors += 1;
    if (mapView.tileLoads === 0) setMapNote(true);
  });
  tiles.addTo(map);
  map.on('dragstart', function () { S.driver.follow = false; });
  map.setView([40.82, -79.52], 11);
  mapView.map = map;
  mapView.tiles = tiles;
  mapView.grid = grid;
  return map;
}

function setMapNote(offline) {
  var note = document.getElementById('map-note');
  if (!note) return;
  note.hidden = !offline;
}

function pinColor(propertyId) {
  var visits = stormVisits().filter(function (visit) { return String(visit.propertyId) === String(propertyId); });
  if (visits.some(function (visit) { return visit.status === 'open'; })) return '#7eb6ff';
  if (visits.some(function (visit) { return visit.status === 'completed'; })) return '#3ecf8e';
  return '#f5b942';
}

function updatePins() {
  var map = ensureMap();
  if (!map) return;
  var seen = {};
  routeProperties().forEach(function (property) {
    if (!hasCoordinate(property.lat) || !hasCoordinate(property.lng)) return;
    seen[property.id] = true;
    var selected = String(property.id) === String(S.driver.selectedId);
    var html = '<span class="pin' + (selected ? ' selected' : '') + '" style="background:' + pinColor(property.id) + '"></span>';
    if (!mapView.pins[property.id]) {
      var marker = L.marker([Number(property.lat), Number(property.lng)], {
        icon: L.divIcon({ className: 'pin-wrap', html: html, iconSize: [28, 28], iconAnchor: [14, 14] })
      });
      marker.on('click', function () { selectStop(property.id, true); });
      marker.addTo(map);
      mapView.pins[property.id] = marker;
    } else {
      mapView.pins[property.id].setLatLng([Number(property.lat), Number(property.lng)]);
      mapView.pins[property.id].setIcon(L.divIcon({ className: 'pin-wrap', html: html, iconSize: [28, 28], iconAnchor: [14, 14] }));
    }
  });
  Object.keys(mapView.pins).forEach(function (id) {
    if (!seen[id]) {
      map.removeLayer(mapView.pins[id]);
      delete mapView.pins[id];
    }
  });
}

function updateTruck(fix) {
  var map = ensureMap();
  if (!map || !fix) return;
  var latlng = [fix.lat, fix.lng];
  if (!mapView.truck) {
    mapView.truck = L.marker(latlng, {
      icon: L.divIcon({ className: 'truck-wrap', html: '<span class="truck-dot"></span>', iconSize: [22, 22], iconAnchor: [11, 11] }),
      zIndexOffset: 500
    }).addTo(map);
    mapView.accuracy = L.circle(latlng, { radius: Math.max(fix.accuracy || 10, 8), color: '#f5b942', weight: 1, fillOpacity: 0.08 }).addTo(map);
    if (routeProperties().every(function (property) { return !hasCoordinate(property.lat); })) map.setView(latlng, 15);
  } else {
    mapView.truck.setLatLng(latlng);
    mapView.accuracy.setLatLng(latlng);
    mapView.accuracy.setRadius(Math.max(Number(fix.accuracy) || 10, 8));
  }
  if (S.driver.follow) map.panTo(latlng);
}

function panToProperty(property) {
  var map = ensureMap();
  if (!map || !property || !hasCoordinate(property.lat)) return;
  S.driver.follow = false;
  map.setView([Number(property.lat), Number(property.lng)], Math.max(map.getZoom(), 16));
}

function resizeMap() {
  if (mapView.map) mapView.map.invalidateSize();
}
