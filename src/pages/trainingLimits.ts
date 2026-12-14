import type { TrainingFeeConfig } from '@/types';

export function maxAffordableHands(cash: number, price: number, fees?: TrainingFeeConfig) {
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(cash) || cash <= 0) return 0;
  const lotPrice = price * 100;
  let low = 0;
  let high = Math.min(2_147_483_647, Math.floor(cash / lotPrice) + 1);
  while (low < high) {
    const hands = Math.ceil((low + high) / 2);
    const amount = price * (hands * 100);
    const commission = amount * (fees?.buy_commission_rate ?? 0);
    const fee = (commission > 0 ? Math.max(commission, fees?.min_commission ?? 0) : 0)
      + amount * (fees?.transfer_fee_rate ?? 0);
    if (amount + fee <= cash) low = hands;
    else high = hands - 1;
  }
  return low;
}
