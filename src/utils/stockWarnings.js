// Payment succeeds even when ingredient stock is short; the API then returns warnings
export const showStockWarnings = (data) => {
  if (data?.stockWarnings?.length) {
    alert(`Payment ho gaya, lekin stock check karein:\n\n${data.stockWarnings.join('\n')}`);
  }
};
