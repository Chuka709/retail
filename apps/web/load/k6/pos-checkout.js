// Касс: 20 касс зэрэг нэг барааг зарна (03 §10). Дараа нь `node load/verify.mjs` үлдэгдлийг шалгана.
//   k6 run -e DURATION=60s apps/web/load/k6/pos-checkout.js
import { check } from 'k6';
import http from 'k6/http';
import { fx, rpcParams, uuid } from './lib.js';

export const options = {
  scenarios: {
    cashiers: { executor: 'constant-vus', vus: fx.shifts.length, duration: __ENV.DURATION || '60s' },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:pos_checkout}': ['p(95)<500'],
  },
};

export default function () {
  const shift = fx.shifts[(__VU - 1) % fx.shifts.length];
  const body = JSON.stringify({
    p: {
      id: uuid(),
      shift_id: shift,
      items: [{ variant_id: fx.variantId, qty: '1', unit_price: '10000.00', discount_amount: '0.00' }],
      payments: [{ method: 'cash', amount: '10000.00' }],
    },
  });
  const res = http.post(`${fx.url}/rest/v1/rpc/pos_checkout`, body, rpcParams('pos_checkout'));
  check(res, { 'борлуулалт 200': (r) => r.status === 200 });
}
