// k6 скриптүүдийн нийтлэг хэсэг. Өгөгдөл: load/.fixture.json (seed.mjs).
export const fx = JSON.parse(open('../.fixture.json'));

/** UUID v4 (борлуулалтын id-г касс өөрөө үүсгэдэг шиг). */
export function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** Хөтөч дээрх supabase-js шиг PostgREST RPC (хэрэглэгчийн JWT). */
export function rpcParams(name) {
  return {
    headers: {
      apikey: fx.publishable,
      authorization: `Bearer ${fx.token}`,
      'content-type': 'application/json',
    },
    tags: { name },
  };
}
