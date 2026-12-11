/** Sin espacios alrededor; vacío equivale a no tener código. */
export const barcodeValue = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? value.trim() || null : value;
