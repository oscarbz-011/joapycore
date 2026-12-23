'use client';

import { useState } from 'react';
import { isListedBank, PARAGUAY_BANKS } from '@/lib/treasury';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchableSelect } from '@/components/ui/searchable-select';

const OTHER = 'other';

const GROUPS = [
  { label: 'Bancos del país', options: PARAGUAY_BANKS.map((bank) => ({ value: bank, label: bank })) },
  { label: 'Otro', options: [{ value: OTHER, label: 'Otro banco (por ejemplo, del exterior)' }] },
];

interface BankFieldProps {
  value: string;
  onChange: (value: string) => void;
}

export function BankField({ value, onChange }: Readonly<BankFieldProps>) {
  const [other, setOther] = useState(() => value.trim() !== '' && !isListedBank(value));
  const listed = PARAGUAY_BANKS.find((bank) => bank.toLowerCase() === value.trim().toLowerCase());

  return (
    <div className="space-y-1.5">
      <Label>Banco *</Label>
      <SearchableSelect
        aria-label="Banco"
        groups={GROUPS}
        value={other ? OTHER : (listed ?? '')}
        onValueChange={(next) => {
          const isOther = next === OTHER;
          setOther(isOther);
          onChange(isOther ? '' : next);
        }}
        placeholder="Elegí el banco"
        searchPlaceholder="Buscar banco"
        emptyText="Ningún banco coincide con la búsqueda."
      />
      {other && (
        <Input
          aria-label="Nombre del banco"
          placeholder="Nombre del banco"
          value={value}
          maxLength={120}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}
