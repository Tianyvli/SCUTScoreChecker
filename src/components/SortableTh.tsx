import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import type { ScoreSortField, ScoreSortSpec } from '../utils/grades';

interface SortableThProps {
  label: string;
  field: ScoreSortField;
  sort: ScoreSortSpec;
  onToggle: (field: ScoreSortField) => void;
  align?: 'left' | 'right';
}

export function SortableTh({
  label,
  field,
  sort,
  onToggle,
  align = 'left'
}: SortableThProps) {
  const active = sort.field === field;
  const ariaSort = active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none';
  return (
    <th className={align === 'right' ? 'num' : undefined} aria-sort={ariaSort}>
      <button
        type="button"
        className={`th-sort-btn ${align === 'right' ? 'right' : ''} ${active ? 'active' : ''}`}
        onClick={() => onToggle(field)}
        title={`按${label}排序（点击切换升降序）`}
      >
        <span>{label}</span>
        {active ? (
          sort.dir === 'asc' ? (
            <ArrowUp size={12} />
          ) : (
            <ArrowDown size={12} />
          )
        ) : (
          <ArrowUpDown size={11.5} className="sort-idle-icon" />
        )}
      </button>
    </th>
  );
}
