/** Si el texto no entra en su caja y se ve recortado. */
export function isTruncated(
  element: Pick<HTMLElement, 'scrollWidth' | 'clientWidth'> | null,
): boolean {
  return !!element && element.scrollWidth > element.clientWidth;
}
