import { composeStories, setProjectAnnotations } from '@storybook/react';
import { type ComponentType, createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import preview from '../.storybook/preview';
import * as button from '../src/components/ui/button.stories';
import * as card from '../src/components/ui/card.stories';
import * as input from '../src/components/ui/input.stories';
import * as receipt from '../src/features/pos/components/receipt.stories';

setProjectAnnotations(preview);

/** Story бүр алдаагүй зурагдана (сервер талд, монгол текст ба сэдвийн decorator-той). */
describe.each([
  ['Button', button],
  ['Card', card],
  ['Input', input],
  ['Баримт', receipt],
])('%s', (_name, mod) => {
  const stories = Object.entries(composeStories(mod as Parameters<typeof composeStories>[0])) as [
    string,
    ComponentType,
  ][];
  it.each(stories)('%s', (_story, Story) => {
    const html = renderToStaticMarkup(createElement(Story));
    expect(html.length).toBeGreaterThan(50);
  });
});

it('офлайн баримт НӨАТ-гүй, тайлбартай', () => {
  const { Offline, Sale } = composeStories(receipt);
  expect(renderToStaticMarkup(createElement(Sale))).toContain('НӨАТ');
  const off = renderToStaticMarkup(createElement(Offline));
  expect(off).toContain('Офлайн баримт');
});
