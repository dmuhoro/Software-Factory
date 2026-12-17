function calculateSettlementFee(amountCents, discount) {
  // BUG: discount may be undefined
  const rate = discount.rate;
  const discounted = Math.round(amountCents * (1 - rate));
  return Math.max(0, discounted);
}

module.exports = { calculateSettlementFee };
