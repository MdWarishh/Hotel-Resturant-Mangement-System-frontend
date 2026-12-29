import { API_BASE_URL } from '@/utils/constants';

// Opens the order invoice PDF in a new tab. A new tab cannot send the
// Authorization header, so the token goes in the URL.
export const openOrderInvoice = (orderId) => {
  const token = localStorage.getItem('token');
  window.open(
    `${API_BASE_URL}/pos/orders/${orderId}/invoice/pdf?token=${encodeURIComponent(token || '')}`,
    '_blank'
  );
};
