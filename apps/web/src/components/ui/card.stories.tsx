import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PageSkeleton } from '../patterns/page-skeleton';
import { Button } from './button';
import { Card } from './card';

const meta = { title: 'UI/Card', component: Card } satisfies Meta<typeof Card>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <Card className="flex max-w-md flex-col gap-3 p-6">
      <h2 className="text-lg font-semibold">Ээлж нээх</h2>
      <p className="text-sm text-muted">Касс сонгоод эхний бэлэн мөнгөө оруулна.</p>
      <Button className="w-fit">Ээлж нээх</Button>
    </Card>
  ),
};

/** Хоосон төлөв: «Өгөгдөл ирээгүй» нь 0₮ биш (CLAUDE.md §8). */
export const Empty: Story = {
  render: () => (
    <Card className="flex max-w-md flex-col gap-1 p-6">
      <p className="text-base font-medium">Касс бүртгэгдээгүй байна</p>
      <p className="text-sm text-muted">Салбарын тохиргооноос касс нэмсний дараа борлуулалт хийнэ.</p>
    </Card>
  ),
};

export const Loading: Story = { render: () => <PageSkeleton label="Ачаалж байна" /> };
