import { describe, expect, it } from 'vitest';
import { flattenTree } from '@/features/catalog/lib/tree';

describe('flattenTree', () => {
  it('эцгийн дараа хүүхдүүд, монгол цагаан толгойн дараалал, зам', () => {
    const flat = flattenTree([
      { id: 'c', parent_id: 'a', name: 'Цамц' },
      { id: 'a', parent_id: null, name: 'Хувцас' },
      { id: 'b', parent_id: null, name: 'Үс арчилгаа' },
      { id: 'd', parent_id: 'a', name: 'Өмд' },
      { id: 'e', parent_id: null, name: 'Ус' },
    ]);
    expect(flat.map((n) => n.name)).toEqual(['Ус', 'Үс арчилгаа', 'Хувцас', 'Өмд', 'Цамц']);
    expect(flat.find((n) => n.id === 'c')).toMatchObject({ depth: 1, path: 'Хувцас › Цамц' });
  });

  it('эцэг нь алга эсвэл мөчлөгтэй бол унахгүй', () => {
    const flat = flattenTree([
      { id: 'x', parent_id: 'missing', name: 'Өнчин' },
      { id: 'p', parent_id: 'q', name: 'P' },
      { id: 'q', parent_id: 'p', name: 'Q' },
    ]);
    expect(flat.map((n) => n.id)).toEqual(['x']);
  });
});
