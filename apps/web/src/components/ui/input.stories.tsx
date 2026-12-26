import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { FormField } from '../patterns/form-field';
import { Input, Select, Textarea } from './input';
import { MoneyInput } from './money-input';

const meta = {
  title: 'UI/Input',
  component: Input,
  args: { placeholder: 'Барааны нэр' },
} satisfies Meta<typeof Input>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
export const Filled: Story = { args: { defaultValue: 'Цай 100г' } };
export const Disabled: Story = { args: { disabled: true, defaultValue: 'Засах боломжгүй' } };
export const Invalid: Story = { args: { 'aria-invalid': true, defaultValue: '—' } };

export const SelectBox: Story = {
  render: () => (
    <Select defaultValue="s01" className="w-72">
      <option value="s01">S01 · Төв</option>
      <option value="s02">S02 · Зүүн</option>
    </Select>
  ),
};

export const TextArea: Story = { render: () => <Textarea placeholder="Тайлбар" /> };

/** Мөнгөн дүн: бичих явцад «56,000» гэж таслална. */
export const Money: Story = {
  render: () => {
    const [v, setV] = useState('56000');
    return (
      <div className="flex w-72 flex-col gap-2">
        <MoneyInput className="num text-right" value={v} onValueChange={setV} aria-label="Дүн" />
        <p className="num text-sm text-muted">Утга: {v || '—'}</p>
      </div>
    );
  },
};

export const InFormField: Story = {
  render: () => (
    <div className="flex w-80 flex-col gap-4">
      <FormField id="f-hint" label="Эхний бэлэн мөнгө" hint="Ээлж эхлэхэд кассанд байгаа бэлэн мөнгө">
        <MoneyInput id="f-hint" className="num text-right" defaultValue="50000" />
      </FormField>
      <FormField id="f-opt" label="Утас" optionalLabel="(заавал биш)">
        <Input id="f-opt" inputMode="tel" />
      </FormField>
      <FormField id="f-err" label="SKU" error="Ийм SKU аль хэдийн байна">
        <Input id="f-err" aria-invalid aria-describedby="f-err-error" defaultValue="TEA-100" />
      </FormField>
    </div>
  ),
};
