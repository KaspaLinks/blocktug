import { SOMPI_PER_KAS } from '../config';

/** Payment URI for the QR code, e.g. `kaspatest:qq…?amount=10`. Many wallets pick up the amount. */
export function paymentUri(address: string, sompi: bigint): string {
  const whole = sompi / SOMPI_PER_KAS;
  const frac = (sompi % SOMPI_PER_KAS).toString().padStart(8, '0').replace(/0+$/, '');
  return `${address}?amount=${whole}${frac ? `.${frac}` : ''}`;
}
