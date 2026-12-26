import type { StorybookConfig } from '@storybook/nextjs-vite';

/** Компонентын каталог (docs/02, docs/04 §11): `ui/`, `patterns/`, гол feature-ийн дэлгэцийн хэсэг. */
const config: StorybookConfig = {
  framework: { name: '@storybook/nextjs-vite', options: {} },
  stories: ['../src/**/*.stories.tsx'],
  core: { disableTelemetry: true },
};

export default config;
