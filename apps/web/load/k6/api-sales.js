// Гадны POS → POST /api/v1/sales (апп + DB). Тогтмол урсгал: RATE хүсэлт/сек.
//   k6 run -e RATE=20 -e DURATION=60s apps/web/load/k6/api-sales.js   (апп: pnpm --filter @retail/web start -p 3100)
import { check } from 'k6';
import http from 'k6/http';
import { fx, uuid } from './lib.js';

export const options = {
  scenarios: {
    pos: {
      executor: 'constant-arrival-rate',
      rate: Number(__ENV.RATE || 20),
      timeUnit: '1s',
      duration: __ENV.DURATION || '60s',
      preAllocatedVUs: 20,
      maxVUs: 100,
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<800'],
  },
};

export default function () {
  const body = JSON.stringify({
    external_id: uuid(),
    branch_code: 'S01',
    items: [{ barcode: '8650000000123', qty: '1', unit_price: '10000' }],
  });
  const res = http.post(`${fx.site}/api/v1/sales`, body, {
    headers: { authorization: `Bearer ${fx.apiKey}`, 'content-type': 'application/json' },
  });
  check(res, { 'борлуулалт 201': (r) => r.status === 201 });
}
