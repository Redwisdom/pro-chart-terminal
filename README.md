# ProChart Terminal

트레이딩뷰(TradingView) 스타일의 멀티 마켓 전문 차트 웹 애플리케이션입니다. GitHub Pages로 무료 상시 호스팅할 수 있으며, 가상화폐(Binance, 업비트, 빗썸)와 미국·한국 주식(Cloudflare Workers Yahoo Finance 프록시)을 모두 지원합니다.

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

`BTCUSDT`는 Binance WebSocket, `BTCKRW` 또는 `KRW-BTC`는 업비트, `BITHUMB:BTCKRW`는 빗썸 시세입니다. 기존 원화 종목은 업비트로 연결됩니다.
원화 차트는 응답 후 12초, 주식 차트는 30초 후 다시 조회합니다. 관심종목은 30초마다 조회합니다. Yahoo 시세는 지연될 수 있습니다. 한국 주식은 6자리 입력 시 .KS로 처리하므로 코스닥은 .KQ를 붙이세요.

로컬에서는 `npm run dev` 또는 `npm run preview`가 API를 함께 제공합니다. GitHub Pages에서는 주식용 Worker가 필요합니다. 기존 Worker도 다시 배포하면 원화 요청을 중계해 업비트의 브라우저 호출 제한을 줄일 수 있습니다.
### 사이트 운영자용 최초 연결

[Cloudflare에서 공개 차트의 Worker 배포](https://deploy.workers.cloudflare.com/?url=https://github.com/Redwisdom/pro-chart-terminal)

Cloudflare에서 로그인 후 Worker를 배포합니다. Worker의 공개 주소 끝에 `/health`를 붙여 응답을 확인하세요.
사이트를 빌드할 때 `VITE_MARKET_PROXY_URL`에 해당 공개 주소를 지정합니다. GitHub Pages 자동 빌드는 차트 프로젝트 루트의 `.env.production`에 다음 한 줄을 추가해 배포할 수 있습니다.

```text
VITE_MARKET_PROXY_URL=https://prochart-stock-proxy.<계정 하위 도메인>.workers.dev
```

이 값은 방문자에게 공개됩니다. 인증 토큰이나 비밀번호는 넣지 마세요.
방문자는 별도 설정 없이 기본 서버를 사용합니다. 직접 지정한 서버가 있으면 해당 주소가 우선하며, 설정을 비워 저장하면 기본 서버를 사용합니다.

---

## 로컬 개발

```bash
npm install
npm run dev
```

## 미국·한국 주식 과거 차트

차트를 왼쪽으로 이동하거나 축소하면 과거 봉을 추가합니다. S4를 켜면 조회 가능한 과거 구간을 자동으로 불러옵니다. 과거 요청 결과는 메모리에 최대 24개 구간, 15분 동안 보관합니다. 최근 시세 갱신 시 이전 구간은 유지합니다.

- 1분봉은 약 30일을 최대 8일씩, 5·15·30분봉은 약 60일, 1·4·12시간봉은 약 730일까지 조회합니다.
- 일봉은 Yahoo가 제공하는 가장 오래된 기록까지 조회하고 주·월·연봉은 일봉을 합산합니다. 4·12시간봉은 정규장 거래일별로 1시간봉을 묶습니다. 실제 개수는 휴장일, 상장일과 데이터 제공 범위에 따라 달라집니다.
- S4는 676봉에서 K, 694봉에서 D3, 713봉에서 D2, 831봉에서 D1, 1,175봉에서 D4가 시작됩니다. 부족한 기간은 비워두고 모든 선이 계산된 뒤부터 신호를 산출합니다.

배포 시 기간 지정 조회를 지원하는 Worker를 먼저 배포하세요. 로컬 테스트 명령은 `node --test tests/market.test.mjs`입니다.
