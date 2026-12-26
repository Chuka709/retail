// Хянах самбар: менежерүүд самбарыг нээлттэй байлгана (4 сек тутам dashboard_version, өөрчлөгдвөл dashboard).
//   k6 run -e VUS=50 -e DURATION=60s apps/web/load/k6/dashboard.js
import { check, sleep } from 'k6';
import http from 'k6/http';
import { fx, rpcParams } from './lib.js';

export const options = {
  scenarios: {
    managers: { executor: 'constant-vus', vus: Number(__ENV.VUS || 50), duration: __ENV.DURATION || '60s' },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{name:dashboard_version}': ['p(95)<150'],
    'http_req_duration{name:dashboard}': ['p(95)<1000'],
  },
};

export default function () {
  const v = http.post(
    `${fx.url}/rest/v1/rpc/dashboard_version`,
    JSON.stringify({ p_org: fx.orgId }),
    rpcParams('dashboard_version'),
  );
  check(v, { 'хувилбар 200': (r) => r.status === 200 });
  // Ойролцоогоор 4 дахь шалгалт бүрт өгөгдөл өөрчлөгдсөн гэж үзэж бүтэн самбарыг татна
  if (Math.random() < 0.25) {
    const d = http.post(
      `${fx.url}/rest/v1/rpc/dashboard`,
      JSON.stringify({ p_org: fx.orgId, p: {} }),
      rpcParams('dashboard'),
    );
    check(d, { 'самбар 200': (r) => r.status === 200 });
  }
  sleep(4);
}
