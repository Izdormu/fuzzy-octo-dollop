import type {
  BybitInterval,
  Candle,
  ConnectionStatus,
  MarketType,
  TickerSnapshot,
  TimeframeId,
  TimeframeOption,
} from '../types/market';
import { detectPricePrecision } from '../utils/formatters';

const REST_BASE_URL = 'https://api.bybit.com/v5/market';
const WS_ENDPOINTS: Record<MarketType, string> = {
  linear: 'wss://stream.bybit.com/v5/public/linear',
  spot: 'wss://stream.bybit.com/v5/public/spot',
};

const HEARTBEAT_INTERVAL_MS = 20_000;
const RECONNECT_DELAYS_MS = [1_500, 3_000, 5_000];

export const QUICK_SYMBOLS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'DOGEUSDT'] as const;

export const TIMEFRAMES: TimeframeOption[] = [
  { id: '1m', label: '1m', bybitInterval: '1' },
  { id: '5m', label: '5m', bybitInterval: '5' },
  { id: '15m', label: '15m', bybitInterval: '15' },
  { id: '1h', label: '1h', bybitInterval: '60' },
  { id: '4h', label: '4h', bybitInterval: '240' },
  { id: '1d', label: '1d', bybitInterval: 'D' },
];

export function getTimeframeOption(id: TimeframeId): TimeframeOption {
  return TIMEFRAMES.find((tf) => tf.id === id) ?? TIMEFRAMES[2];
}

export function getStreamTopic(interval: BybitInterval, symbol: string): string {
  return `kline.${interval}.${symbol}`;
}

export function getMarketLabel(marketType: MarketType): string {
  return marketType === 'linear' ? 'Futures' : 'Spot';
}

export type BybitApiErrorKind = 'network' | 'http' | 'invalid_symbol' | 'api';

export class BybitApiError extends Error {
  readonly code?: number;
  readonly isInvalidSymbol: boolean;
  readonly errorKind: BybitApiErrorKind;
  readonly httpStatus?: number;
  readonly symbol?: string;
  readonly category?: MarketType;
  readonly apiMessage?: string;

  constructor(
    message: string,
    options?: {
      code?: number;
      isInvalidSymbol?: boolean;
      errorKind?: BybitApiErrorKind;
      httpStatus?: number;
      symbol?: string;
      category?: MarketType;
      apiMessage?: string;
    },
  ) {
    super(message);
    this.name = 'BybitApiError';
    this.code = options?.code;
    this.isInvalidSymbol = options?.isInvalidSymbol ?? false;
    this.errorKind = options?.errorKind ?? (this.isInvalidSymbol ? 'invalid_symbol' : 'api');
    this.httpStatus = options?.httpStatus;
    this.symbol = options?.symbol;
    this.category = options?.category;
    this.apiMessage = options?.apiMessage;
  }
}

interface BybitResponse<T> {
  retCode: number;
  retMsg: string;
  result: T;
}

interface BybitKlineResult {
  category: string;
  symbol: string;
  list: string[][];
}

interface BybitTickerItem {
  symbol: string;
  lastPrice: string;
  prevPrice24h: string;
  price24hPcnt: string;
  fundingRate?: string;
}

interface BybitTickerResult {
  category: string;
  list: BybitTickerItem[];
}

interface BybitOpenInterestItem {
  openInterest: string;
  timestamp: string;
}

interface BybitOpenInterestResult {
  category: string;
  symbol: string;
  list: BybitOpenInterestItem[];
}

interface BybitWsKlineEntry {
  start: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
}

interface BybitWsMessage {
  topic?: string;
  data?: BybitWsKlineEntry[];
}

export interface FetchKlinesParams {
  category: MarketType;
  symbol: string;
  interval: BybitInterval;
  limit?: number;
  signal?: AbortSignal;
}

export interface FetchKlinesResponse {
  candles: Candle[];
  precision: number;
}

export async function fetchKlines({
  category,
  symbol,
  interval,
  limit = 500,
  signal,
}: FetchKlinesParams): Promise<FetchKlinesResponse> {
  const normalizedSymbol = symbol.trim().toUpperCase();
  const url = `${REST_BASE_URL}/kline?category=${category}&symbol=${encodeURIComponent(
    normalizedSymbol,
  )}&interval=${interval}&limit=${limit}`;

  let response: Response;
  try {
    response = await fetch(url, { signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw new BybitApiError('Failed to connect to Bybit API. Please check your network.', {
      errorKind: 'network',
    });
  }

  if (!response.ok) {
    throw new BybitApiError(`Bybit server error (HTTP ${response.status}).`, {
      errorKind: 'http',
      httpStatus: response.status,
    });
  }

  const payload = (await response.json()) as BybitResponse<BybitKlineResult>;

  if (payload.retCode !== 0) {
    const invalid =
      payload.retCode === 10001 || payload.retMsg.toLowerCase().includes('symbol');
    throw new BybitApiError(
      invalid
        ? `Ticker "${normalizedSymbol}" was not found on Bybit ${getMarketLabel(category)}.`
        : `Bybit API error: ${payload.retMsg}`,
      {
        code: payload.retCode,
        isInvalidSymbol: invalid,
        errorKind: invalid ? 'invalid_symbol' : 'api',
        symbol: normalizedSymbol,
        category,
        apiMessage: payload.retMsg,
      },
    );
  }

  const rows = payload.result?.list ?? [];
  if (rows.length === 0) {
    throw new BybitApiError(
      `Ticker "${normalizedSymbol}" was not found on Bybit ${getMarketLabel(category)}.`,
      {
        isInvalidSymbol: true,
        errorKind: 'invalid_symbol',
        symbol: normalizedSymbol,
        category,
      },
    );
  }

  // Bybit returns newest candles first; sort ascending and convert ms -> Unix seconds.
  const rawPrices: string[] = [];
  const parsed: Candle[] = rows
    .map((row) => {
      rawPrices.push(row[1], row[2], row[3], row[4]);
      return {
        time: Math.floor(Number(row[0]) / 1000),
        open: Number(row[1]),
        high: Number(row[2]),
        low: Number(row[3]),
        close: Number(row[4]),
        volume: Number(row[5]),
      };
    })
    .filter(
      (c) =>
        Number.isFinite(c.time) &&
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close) &&
        Number.isFinite(c.volume),
    )
    .sort((a, b) => a.time - b.time);

  // Deduplicate identical timestamps to satisfy lightweight-charts strict ordering.
  const candles: Candle[] = [];
  for (let i = 0; i < parsed.length; i += 1) {
    const item = parsed[i];
    if (candles.length > 0 && candles[candles.length - 1].time === item.time) {
      candles[candles.length - 1] = item;
    } else {
      candles.push(item);
    }
  }

  const samplePrice = candles[candles.length - 1]?.close ?? 0;
  const precision = detectPricePrecision(rawPrices.slice(0, 120), samplePrice);

  return { candles, precision };
}

export interface FetchTickerParams {
  category: MarketType;
  symbol: string;
  signal?: AbortSignal;
}

export async function fetchTicker({
  category,
  symbol,
  signal,
}: FetchTickerParams): Promise<TickerSnapshot | null> {
  const normalizedSymbol = symbol.trim().toUpperCase();
  const url = `${REST_BASE_URL}/tickers?category=${category}&symbol=${encodeURIComponent(
    normalizedSymbol,
  )}`;

  try {
    const response = await fetch(url, { signal });
    if (!response.ok) {
      return null;
    }
    const payload = (await response.json()) as BybitResponse<BybitTickerResult>;
    if (payload.retCode !== 0 || !payload.result?.list?.length) {
      return null;
    }
    const item = payload.result.list[0];
    const lastPrice = Number(item.lastPrice);
    const prevPrice24h = Number(item.prevPrice24h);
    const price24hPcnt = Number(item.price24hPcnt) * 100;

    if (!Number.isFinite(lastPrice) || !Number.isFinite(prevPrice24h)) {
      return null;
    }

    return {
      symbol: item.symbol,
      lastPrice,
      prevPrice24h,
      price24hPcnt: Number.isFinite(price24hPcnt) ? price24hPcnt : 0,
    };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    return null;
  }
}

const SCANNER_CACHE_TTL_MS = 60_000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const htfKlineCache = new Map<string, CacheEntry<Candle[]>>();
const futuresMetricsCache = new Map<string, CacheEntry<FuturesPositioningMetrics>>();

const HTF_MAP: Record<TimeframeId, TimeframeId> = {
  '1m': '15m',
  '5m': '1h',
  '15m': '4h',
  '1h': '4h',
  '4h': '1d',
  '1d': '1d',
};

export function getHigherTimeframe(tf: TimeframeId): TimeframeId {
  return HTF_MAP[tf];
}

export interface FetchHtfKlinesParams {
  category: MarketType;
  symbol: string;
  timeframe: TimeframeId;
  signal?: AbortSignal;
}

export interface FetchHtfKlinesResponse {
  htf: TimeframeId;
  candles: Candle[];
}

export async function fetchHtfKlines({
  category,
  symbol,
  timeframe,
  signal,
}: FetchHtfKlinesParams): Promise<FetchHtfKlinesResponse> {
  const htf = getHigherTimeframe(timeframe);
  const normalizedSymbol = symbol.trim().toUpperCase();
  const cacheKey = `${category}:${normalizedSymbol}:${htf}`;
  const now = Date.now();
  const cached = htfKlineCache.get(cacheKey);
  if (cached && now < cached.expiresAt) {
    return { htf, candles: cached.value };
  }

  try {
    const res = await fetchKlines({
      category,
      symbol: normalizedSymbol,
      interval: getTimeframeOption(htf).bybitInterval,
      limit: 250,
      signal,
    });
    htfKlineCache.set(cacheKey, {
      value: res.candles,
      expiresAt: Date.now() + SCANNER_CACHE_TTL_MS,
    });
    return { htf, candles: res.candles };
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    return { htf, candles: [] };
  }
}

export interface OpenInterestPoint {
  timestamp: number;
  openInterest: number;
}

export interface FuturesPositioningMetrics {
  /** Funding rate expressed as percentage (e.g. 0.01 means 0.01%). */
  fundingRatePct: number | null;
  latestOpenInterest: number | null;
  /** 12-hour OI change (%) from oldest to newest point. */
  oiChangePct: number | null;
  /** 4-hour OI change (%) over the most recent 5 hourly samples. */
  oiShortChangePct: number | null;
  points: OpenInterestPoint[];
}

export async function fetchFuturesPositioning({
  symbol,
  signal,
}: {
  symbol: string;
  signal?: AbortSignal;
}): Promise<FuturesPositioningMetrics | null> {
  const normalizedSymbol = symbol.trim().toUpperCase();
  const cacheKey = `linear:${normalizedSymbol}`;
  const now = Date.now();
  const cached = futuresMetricsCache.get(cacheKey);
  if (cached && now < cached.expiresAt) {
    return cached.value;
  }

  const tickerUrl = `${REST_BASE_URL}/tickers?category=linear&symbol=${encodeURIComponent(
    normalizedSymbol,
  )}`;
  const oiUrl = `${REST_BASE_URL}/open-interest?category=linear&symbol=${encodeURIComponent(
    normalizedSymbol,
  )}&intervalTime=1h&limit=12`;

  try {
    const [tickerResp, oiResp] = await Promise.all([
      fetch(tickerUrl, { signal }),
      fetch(oiUrl, { signal }),
    ]);

    let fundingRatePct: number | null = null;
    if (tickerResp.ok) {
      const payload = (await tickerResp.json()) as BybitResponse<BybitTickerResult>;
      const rawFunding = payload.retCode === 0 ? payload.result?.list?.[0]?.fundingRate : undefined;
      if (rawFunding !== undefined && rawFunding !== '') {
        const parsed = Number(rawFunding);
        if (Number.isFinite(parsed)) {
          fundingRatePct = parsed * 100;
        }
      }
    }

    let points: OpenInterestPoint[] = [];
    if (oiResp.ok) {
      const payload = (await oiResp.json()) as BybitResponse<BybitOpenInterestResult>;
      if (payload.retCode === 0 && Array.isArray(payload.result?.list)) {
        // Bybit returns newest points first; sort ascending by timestamp.
        points = payload.result.list
          .map((item) => ({
            timestamp: Number(item.timestamp),
            openInterest: Number(item.openInterest),
          }))
          .filter((p) => Number.isFinite(p.timestamp) && Number.isFinite(p.openInterest))
          .sort((a, b) => a.timestamp - b.timestamp);
      }
    }

    if (fundingRatePct === null && points.length === 0) {
      return null;
    }

    const latestOpenInterest = points.length > 0 ? points[points.length - 1].openInterest : null;
    let oiChangePct: number | null = null;
    if (points.length >= 2 && points[0].openInterest > 0 && latestOpenInterest !== null) {
      oiChangePct = ((latestOpenInterest - points[0].openInterest) / points[0].openInterest) * 100;
    }

    let oiShortChangePct: number | null = null;
    if (points.length >= 2 && latestOpenInterest !== null) {
      const refIdx = Math.max(0, points.length - 5);
      const refOi = points[refIdx].openInterest;
      if (refOi > 0) {
        oiShortChangePct = ((latestOpenInterest - refOi) / refOi) * 100;
      }
    }

    const metrics: FuturesPositioningMetrics = {
      fundingRatePct,
      latestOpenInterest,
      oiChangePct,
      oiShortChangePct,
      points,
    };

    futuresMetricsCache.set(cacheKey, {
      value: metrics,
      expiresAt: Date.now() + SCANNER_CACHE_TTL_MS,
    });
    return metrics;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    return null;
  }
}

export interface SubscribeKlineParams {
  category: MarketType;
  symbol: string;
  interval: BybitInterval;
  onCandle: (candle: Candle) => void;
  onStatusChange: (status: ConnectionStatus) => void;
}

export function subscribeToKline({
  category,
  symbol,
  interval,
  onCandle,
  onStatusChange,
}: SubscribeKlineParams): () => void {
  const normalizedSymbol = symbol.trim().toUpperCase();
  const topic = getStreamTopic(interval, normalizedSymbol);
  const endpoint = WS_ENDPOINTS[category];

  let socket: WebSocket | null = null;
  let heartbeatTimer: number | null = null;
  let reconnectTimer: number | null = null;
  let reconnectAttempt = 0;
  let isDisposed = false;

  const clearTimers = () => {
    if (heartbeatTimer !== null) {
      window.clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const connect = () => {
    if (isDisposed) {
      return;
    }

    onStatusChange(reconnectAttempt === 0 ? 'connecting' : 'reconnecting');

    try {
      socket = new WebSocket(endpoint);
    } catch {
      scheduleReconnect();
      return;
    }

    const currentSocket = socket;

    currentSocket.addEventListener('open', () => {
      if (isDisposed || socket !== currentSocket) {
        currentSocket.close();
        return;
      }

      reconnectAttempt = 0;
      onStatusChange('connected');
      currentSocket.send(JSON.stringify({ op: 'subscribe', args: [topic] }));

      heartbeatTimer = window.setInterval(() => {
        if (currentSocket.readyState === WebSocket.OPEN) {
          currentSocket.send(JSON.stringify({ op: 'ping' }));
        }
      }, HEARTBEAT_INTERVAL_MS);
    });

    currentSocket.addEventListener('message', (event) => {
      if (isDisposed || typeof event.data !== 'string') {
        return;
      }

      let message: BybitWsMessage;
      try {
        message = JSON.parse(event.data) as BybitWsMessage;
      } catch {
        return;
      }

      if (message.topic !== topic || !Array.isArray(message.data)) {
        return;
      }

      for (let i = 0; i < message.data.length; i += 1) {
        const entry = message.data[i];
        const candle: Candle = {
          time: Math.floor(Number(entry.start) / 1000),
          open: Number(entry.open),
          high: Number(entry.high),
          low: Number(entry.low),
          close: Number(entry.close),
          volume: Number(entry.volume),
        };
        if (
          Number.isFinite(candle.time) &&
          Number.isFinite(candle.open) &&
          Number.isFinite(candle.high) &&
          Number.isFinite(candle.low) &&
          Number.isFinite(candle.close) &&
          Number.isFinite(candle.volume)
        ) {
          onCandle(candle);
        }
      }
    });

    currentSocket.addEventListener('error', () => {
      if (currentSocket.readyState === WebSocket.OPEN) {
        currentSocket.close();
      }
    });

    currentSocket.addEventListener('close', () => {
      if (heartbeatTimer !== null) {
        window.clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
      if (!isDisposed && socket === currentSocket) {
        socket = null;
        scheduleReconnect();
      }
    });
  };

  const scheduleReconnect = () => {
    if (isDisposed || reconnectTimer !== null) {
      return;
    }
    const delay =
      RECONNECT_DELAYS_MS[Math.min(reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)];
    reconnectAttempt += 1;
    onStatusChange('reconnecting');
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  };

  connect();

  return () => {
    isDisposed = true;
    clearTimers();
    if (socket) {
      const closingSocket = socket;
      socket = null;
      try {
        if (closingSocket.readyState === WebSocket.OPEN) {
          closingSocket.send(JSON.stringify({ op: 'unsubscribe', args: [topic] }));
        }
      } catch {
        // Ignore teardown send errors when socket is already closing.
      }
      closingSocket.close();
    }
    onStatusChange('disconnected');
  };
}
