/** Ангиллын модыг жагсаалт болгох: эцэг бүрийн дараа хүүхдүүд нь, гүнийн хамт. Мөчлөгт тэсвэртэй. */
export type TreeNode = { id: string; parent_id: string | null; name: string; sort_order?: number };
export type FlatNode<T extends TreeNode> = T & { depth: number; path: string };

const collator = new Intl.Collator('mn');

export function flattenTree<T extends TreeNode>(nodes: T[]): FlatNode<T>[] {
  const ids = new Set(nodes.map((n) => n.id));
  const children = new Map<string | null, T[]>();
  for (const n of nodes) {
    const parent = n.parent_id && ids.has(n.parent_id) ? n.parent_id : null;
    const list = children.get(parent) ?? [];
    list.push(n);
    children.set(parent, list);
  }
  for (const list of children.values())
    list.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || collator.compare(a.name, b.name));

  const out: FlatNode<T>[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number, prefix: string) => {
    for (const n of children.get(parent) ?? []) {
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      const path = prefix ? `${prefix} › ${n.name}` : n.name;
      out.push({ ...n, depth, path });
      walk(n.id, depth + 1, path);
    }
  };
  walk(null, 0, '');
  return out;
}
