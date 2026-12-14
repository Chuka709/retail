import { getRequestConfig } from 'next-intl/server';

// Одоогоор зөвхөн монгол. Англи (en) нь profiles.locale-оор 2-р шатанд.
export default getRequestConfig(async () => {
  const locale = 'mn';
  return {
    locale,
    timeZone: 'Asia/Ulaanbaatar',
    messages: (await import(`./messages/${locale}.json`)).default,
  };
});
