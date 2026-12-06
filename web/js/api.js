function normalizeApiUrl(value) {
  var url = String(value || '').trim();
  if (!url) throw new Error('Paste the web app address.');
  if (!/^https:\/\//i.test(url)) throw new Error('The address should start with https://');
  url = url.split('#')[0].split('?')[0];
  if (!/\/(exec|dev)$/.test(url)) throw new Error('Use the address that ends in /exec.');
  return url;
}

async function api(action, payload) {
  if (!S.apiUrl) throw new Error('Missing web app address.');
  var response;
  try {
    response = await fetch(S.apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: action, pin: S.pin, payload: payload || {} }),
      cache: 'no-store'
    });
  } catch (err) {
    throw new Error('No connection.');
  }
  var text = await response.text();
  var data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new Error('The web app did not answer. Check the address, and deploy access as Anyone.');
  }
  if (!data.ok) throw new Error(data.error || 'Request failed.');
  return data;
}
