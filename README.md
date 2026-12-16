# ProChart Terminal

트레이딩뷰(TradingView) 스타일의 멀티 마켓 전문 차트 웹 애플리케이션입니다. GitHub Pages로 무료 상시 호스팅할 수 있으며, 가상화폐(Binance 실시간)와 미국·한국 주식(Cloudflare Workers Yahoo Finance 프록시)을 모두 지원합니다.

## 주요 기능

- **11개 타임프레임**: `1분, 5분, 15분, 30분, 1시간, 4시간, 12시간, 1일, 1주, 1달, 1년`
- **캔들 타입 전환**: 일반 캔들(OHLC), 하이킨 아시(Heikin-Ashi), 라인(Line), 영역(Area)
- **다중 패널 차트 (`lightweight-charts` v5)**:
  - **오버랩 지표 (메인 차트)**: MA (다중 추가 가능), EMA, 볼린저 밴드(BB), VWAP, 거래량(Volume)
  - **전문 지표 영역 (독립 하단 패널)**: RSI (70/30 기준선 포함), MACD (히스토그램/시그널 포함)
  - **사용자 커스텀 수식 지표**: 안전한 내장 수식 파서로 직접 지표 생성
    - 지원 변수: `open`, `high`, `low`, `close`, `volume`, `hl2`, `hlc3`, `ohlc4`
    - 지원 함수: `sma(x, n)`, `ema(x, n)`, `rsi(x, n)`, `stdev(x, n)`, `highest(x, n)`, `lowest(x, n)`, `abs(x)`, `max(a, b)`, `min(a, b)`, `shift(x, n)`
    - 예시: `(close - sma(close, 20)) / sma(close, 20) * 100`
- **멀티 차트 레이아웃**: 1분할, 2분할(좌우/상하), 4분할 (각 차트별 독립 종목/타임프레임/지표)
- **드로잉 툴**: 추세선(Trendline), 수평선(Horizontal Line), 피보나치 되돌림(Fibonacci Retracement) — 줌/팬 시 좌표 자동 동기화
- **관심종목(Watchlist) 사이드바**: 가상화폐 / 미국 주식 / 한국 주식 필터링 및 실시간 시세 갱신
- **자동 저장 & 백업**: `localStorage` 자동 저장 + JSON 내보내기/불러오기 (Google Drive 등에 백업 가능)

---

## 미국·한국 주식 실데이터 연동 (무료 Cloudflare Workers 1분 배포)

가상화폐(`BTCUSDT`, `ETHUSDT` 등)는 별도 설정 없이 Binance Public REST + WebSocket으로 즉시 실시간 연동됩니다.
미국 주식(`AAPL`, `NVDA`)과 한국 주식(`005930.KS`, `000660.KS`)의 실데이터를 불러오려면 브라우저 CORS 우회를 위해 포함된 무료 Cloudflare Worker를 배포하세요:

```bash
cd cloudflare-worker
npx wrangler login
npx wrangler deploy
```

배포 후 출력되는 URL(예: `https://prochart-stock-proxy.<your-subdomain>.workers.dev`)을 웹 앱 우측 상단 **설정(⚙) → 프록시 URL**에 입력하고 **저장**하면 즉시 실데이터가 연동됩니다.

---

## 로컬 개발

```bash
npm install
npm run dev
```
