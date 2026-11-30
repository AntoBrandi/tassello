// A role chosen among Tassello's: "Operator", or "Operators and up" for who
// reaches something (andUp)

import type { SelectHTMLAttributes } from 'react';

import { ROLE_LABELS, ROLES, type Role } from '../../shared/auth.ts';

type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'>;

export function RoleSelect({
  value,
  onChange,
  andUp = false,
  ...rest
}: { value: Role; onChange: (role: Role) => void; andUp?: boolean } & SelectProps) {
  return (
    <select {...rest} value={value} onChange={(e) => onChange(e.target.value as Role)}>
      {ROLES.map((role) => (
        <option key={role} value={role}>
          {andUp ? `${ROLE_LABELS[role]}s and up` : ROLE_LABELS[role]}
        </option>
      ))}
    </select>
  );
}
