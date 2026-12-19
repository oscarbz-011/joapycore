/** "2026-12-11" (o una fecha ISO completa) como día calendario. */
export function dateOnly(value: string): Date {
  return new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
}

/** dd/mm/aa, el formato de fechas del sistema. */
export function formatDateOnly(date: Date): string {
  const iso = date.toISOString();
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
}
