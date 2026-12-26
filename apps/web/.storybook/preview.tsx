import type { Decorator, Preview } from '@storybook/nextjs-vite';
import { NextIntlClientProvider } from 'next-intl';
import { useEffect } from 'react';
import messages from '../src/i18n/messages/mn.json';
import '../src/styles/globals.css';

/** Сэдэв (light/dark) апп шиг <html data-theme>-ээр; текст нь монгол messages-ээс. */
const withProviders: Decorator = (Story, ctx) => {
  const theme = ctx.globals.theme === 'dark' ? 'dark' : 'light';
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  return (
    <NextIntlClientProvider locale="mn" timeZone="Asia/Ulaanbaatar" messages={messages}>
      <div className="bg-bg p-6 font-sans text-base text-text antialiased">
        <Story />
      </div>
    </NextIntlClientProvider>
  );
};

const preview: Preview = {
  decorators: [withProviders],
  globalTypes: {
    theme: {
      description: 'Сэдэв',
      toolbar: {
        title: 'Сэдэв',
        icon: 'mirror',
        items: [
          { value: 'light', title: 'Цайвар' },
          { value: 'dark', title: 'Бараан' },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: 'light' },
  parameters: { layout: 'fullscreen', controls: { expanded: true } },
};

export default preview;
