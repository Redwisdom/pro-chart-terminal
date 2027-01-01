// A temporary provider outage should be visible without blocking Pages updates.
import {loadEnv} from 'vite';
const root = loadEnv('production', process.cwd()).VITE_MARKET_PROXY_URL;
const origin = 'https://redwisdom.github.io';
if (process.env.GITHUB_ACTIONS && root) {
  await Promise.all(['AAPL', '005930.KS'].map(async symbol => {
    try {
      const url = new URL('/api/yahoo/chart', root);
      const period2 = Date.UTC(2015,0,1)/1000;
      url.search = new URLSearchParams({symbol, interval:'1d', period1:String(Date.UTC(2014,0,1)/1000), period2:String(period2)});
      const res = await fetch(url, {headers:{Origin:origin}, signal:AbortSignal.timeout(12000)});
      if (!res.ok) throw Error('HTTP ' + res.status);
      if (![origin,'*'].includes(res.headers.get('access-control-allow-origin'))) throw Error('CORS');
      const row = (await res.json()).chart.result[0];
      if (row.meta.symbol !== symbol || !Number.isFinite(row.meta.regularMarketPrice) ||
          row.timestamp.length < 200 || row.timestamp.at(-1) >= period2 || !row.indicators.quote[0].close.some(Number.isFinite)) throw Error('Invalid quote');
      console.log('::notice::Worker verified ' + symbol + ' 2014 daily candles ' + row.timestamp.length);
    } catch (err) {
      console.warn('::warning::Worker check failed for ' + symbol + ' (' + err.message + ')');
    }
  }));
}
