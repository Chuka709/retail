import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { LoaderCircle, Plus } from 'lucide-react';
import { Button } from './button';

const meta = {
  title: 'UI/Button',
  component: Button,
  args: { children: 'Хадгалах' },
  argTypes: {
    variant: { control: 'inline-radio', options: ['primary', 'secondary', 'ghost', 'danger'] },
    size: { control: 'inline-radio', options: ['md', 'sm'] },
  },
} satisfies Meta<typeof Button>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Primary: Story = {};
export const Secondary: Story = { args: { variant: 'secondary', children: 'Цуцлах' } };
export const Ghost: Story = { args: { variant: 'ghost', children: 'Дэлгэрэнгүй' } };
export const Danger: Story = { args: { variant: 'danger', children: 'Ээлж хаах' } };
export const Small: Story = { args: { size: 'sm' } };
export const Disabled: Story = { args: { disabled: true } };
export const Loading: Story = {
  args: {
    disabled: true,
    children: (
      <>
        <LoaderCircle aria-hidden size={16} className="animate-spin motion-reduce:animate-none" />
        Хадгалж байна
      </>
    ),
  },
};
export const WithIcon: Story = {
  args: {
    children: (
      <>
        <Plus aria-hidden size={16} />
        Бараа нэмэх
      </>
    ),
  },
};

/** Бүх хэлбэр × төлөв нэг дор (light/dark-ыг toolbar-аас). */
export const Matrix: Story = {
  render: () => (
    <div className="flex flex-col gap-3">
      {(['primary', 'secondary', 'ghost', 'danger'] as const).map((v) => (
        <div key={v} className="flex flex-wrap items-center gap-3">
          <Button variant={v}>{v}</Button>
          <Button variant={v} size="sm">
            {v} sm
          </Button>
          <Button variant={v} disabled>
            {v} идэвхгүй
          </Button>
        </div>
      ))}
    </div>
  ),
};
