function geocoder_() {
  var settings = readSettings_();
  var geocoder = Maps.newGeocoder().setRegion('us');
  var south = Number(settings.geocodeSouth);
  var west = Number(settings.geocodeWest);
  var north = Number(settings.geocodeNorth);
  var east = Number(settings.geocodeEast);
  if ([south, west, north, east].every(function (n) { return isFinite(n); })) {
    geocoder.setBounds(south, west, north, east);
  }
  return { geocoder: geocoder, bias: settings.geocodeBias || 'Armstrong County, PA' };
}

function geocodeAddress_(address) {
  var query = String(address || '').trim();
  if (!query || /^GPS\s+-?\d/.test(query)) return null;
  try {
    var setup = geocoder_();
    var hinted = query;
    if (!/pennsylvania|\bpa\b|armstrong/i.test(query)) hinted = query + ', ' + setup.bias;
    var res = setup.geocoder.geocode(hinted);
    if (!res || res.status !== 'OK' || !res.results || !res.results.length) return null;
    var loc = res.results[0].geometry.location;
    if (!loc || !isFinite(Number(loc.lat)) || !isFinite(Number(loc.lng))) return null;
    return {
      lat: Number(loc.lat),
      lng: Number(loc.lng),
      formatted: res.results[0].formatted_address || query
    };
  } catch (err) {
    return null;
  }
}

function reverseGeocode_(lat, lng) {
  if (!isFinite(Number(lat)) || !isFinite(Number(lng))) return null;
  try {
    var res = geocoder_().geocoder.reverseGeocode(Number(lat), Number(lng));
    if (!res || res.status !== 'OK' || !res.results || !res.results.length) return null;
    var formatted = res.results[0].formatted_address || '';
    if (!formatted) return null;
    return { formatted: formatted };
  } catch (err) {
    return null;
  }
}
