import type { ReactNode, MouseEvent } from 'react';

interface TableProps {
  headers?: ReactNode[];
  children: ReactNode;
  className?: string;
}

export default function Table({ headers = [], children, className = '' }: TableProps) {
  return (
    <div className={`w-full overflow-x-auto ${className}`}>
      <table className="w-full table-fixed border-separate border-spacing-0 text-left">
        <thead className="md:text-md text-text-secondary text-sm">
          <tr>
            {headers.map((header, index) => {
              const isEmptyHeader = typeof header === 'string' && header === '';
              return (
                <th
                  key={index}
                  className={`border-border-color border-b bg-white py-5 font-normal whitespace-nowrap ${isEmptyHeader ? 'px-1' : 'px-2'} ${index === 0 ? 'w-10' : ''} ${index === headers.length - 1 ? 'w-24 text-right' : ''} ${index === 0 ? 'rounded-tl-[2px]' : ''} ${index === headers.length - 1 ? 'rounded-tr-[2px]' : ''}`}
                >
                  {header}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-border-color divide-y bg-white">{children}</tbody>
      </table>
    </div>
  );
}

interface TableRowProps {
  children: ReactNode;
  className?: string;
  onClick?: (e: MouseEvent<HTMLTableRowElement>) => void;
}

export function TableRow({ children, className = '', onClick }: TableRowProps) {
  return (
    <tr
      className={`transition-colors hover:bg-gray-50 ${onClick ? 'cursor-pointer' : ''} ${className}`}
      onClick={onClick}
    >
      {children}
    </tr>
  );
}

interface TableCellProps {
  children?: ReactNode;
  className?: string;
  isLast?: boolean;
  compact?: boolean;
  colSpan?: number;
}

export function TableCell({
  children,
  className = '',
  isLast = false,
  compact = false,
  colSpan,
}: TableCellProps) {
  return (
    <td
      colSpan={colSpan}
      className={`${compact ? 'pl-3' : 'px-2'} ${isLast ? 'pr-2' : ''} py-3 whitespace-nowrap ${isLast ? 'text-right' : ''} ${className}`}
    >
      {children}
    </td>
  );
}
