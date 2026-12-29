'use client';

import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { OrderProvider, useOrder } from '@/context/OrderContext';
import MenuSection from './MenuSection';
import CartSection from './CartSection';
import SubmitOrder from './SubmitOrder';
import PaymentModal from '@/components/cashier/PaymentModal';
import { apiRequest } from '@/services/api';
import { openOrderInvoice } from '@/utils/invoice';
import { connectPOSSocket, disconnectPOSSocket } from '@/services/posSocket';
import { UtensilsCrossed, Users, DoorOpen, AlertCircle, Loader2, Printer, ShoppingCart, Lock } from 'lucide-react';

function NewOrderContent({ onOrderSuccess, requirePayment = true }) {
  const { order, startOrder, resetOrder } = useOrder();
  const router = useRouter();
  const searchParams = useSearchParams();

  // Query param se aaya hua "Add Items" mode (orders list se)
  const queryAddToOrderId = searchParams.get('addToOrder');

  // ✅ NEW: existing-order mode ab dono jagah se trigger ho sakta hai — query param se, ya occupied table click se
  const [addToOrderId, setAddToOrderId] = useState(queryAddToOrderId);
  const [existingOrderLoading, setExistingOrderLoading] = useState(!!queryAddToOrderId);
  const [existingOrderMeta, setExistingOrderMeta] = useState(null);

  const [orderType, setOrderType] = useState(null);
  const [tableNumber, setTableNumber] = useState('');
  const [roomNumber, setRoomNumber] = useState('');
  const [selectedRoomId, setSelectedRoomId] = useState('');
  const [errors, setErrors] = useState({});
  const [showPayment, setShowPayment] = useState(false);
  const [createdOrder, setCreatedOrder] = useState(null);
  const [loading, setLoading] = useState(false);
  const [availableTables, setAvailableTables] = useState([]); // ab isme SAB tables (available + occupied) rahenge
  const [loadingTables, setLoadingTables] = useState(false);
  const [availableRooms, setAvailableRooms] = useState([]);
  const [loadingRooms, setLoadingRooms] = useState(false);

  // ✅ NEW: occupied table ki active unpaid order dhoondhne ke liye loading state
  const [checkingTableOrder, setCheckingTableOrder] = useState(false);


  // Socket connect
  useEffect(() => {
    connectPOSSocket();
    return () => disconnectPOSSocket();
  }, []);

  // Existing order fetch karke seedha cart screen pe le jao (order-type step skip)
  const loadExistingOrder = async (orderId) => {
    setExistingOrderLoading(true);
    try {
      const res = await apiRequest(`/pos/orders/${orderId}`);
      const existing = res.data.order;
      setExistingOrderMeta(existing);

      startOrder({
        orderType: existing.orderType,
        tableNumber: existing.orderType === 'dine-in' ? existing.tableNumber : undefined,
        room: existing.orderType === 'room-service' ? (existing.room?._id || existing.room) : undefined,
      });
    } catch (err) {
      setErrors({ general: 'Failed to load order for adding items' });
    } finally {
      setExistingOrderLoading(false);
    }
  };

  useEffect(() => {
    if (!queryAddToOrderId) return;
    loadExistingOrder(queryAddToOrderId);
  }, [queryAddToOrderId]);


  // ✅ FIXED: Fetch ALL tables (available + occupied) jab Dine-In select ho
  useEffect(() => {
    if (orderType === 'dine-in') {
      const fetchAllTables = async () => {
        setLoadingTables(true);
        try {
          const res = await apiRequest('/tables');
          const tables = res.data?.tables || res.data || [];
          // ✅ Ab available + occupied dono rakho, sirf 'reserved'/'inactive' jaisi states filter karo agar hain
          setAvailableTables(tables.filter(t => ['available', 'occupied'].includes(t.status)));
        } catch (err) {
          setErrors(prev => ({ ...prev, general: 'Failed to load tables' }));
        } finally {
          setLoadingTables(false);
        }
      };
      fetchAllTables();
    }
  }, [orderType]);

  useEffect(() => {
    if (orderType === 'room-service') {
      const fetchAvailableRooms = async () => {
        setLoadingRooms(true);
        try {
          const res = await apiRequest('/rooms');
          const rooms = res.data?.rooms || res.data || [];
          setAvailableRooms(rooms.filter(r => r.status === 'occupied'));
        } catch (err) {
          setErrors(prev => ({ ...prev, general: 'Failed to load rooms' }));
        } finally {
          setLoadingRooms(false);
        }
      };
      fetchAvailableRooms();
    }
  }, [orderType]);

  // ✅ NEW: Occupied table pe click hua — uski active/unpaid order dhoondho aur seedha "Add Items" mode mein le jao
  const handleOccupiedTableClick = async (table) => {
    setErrors({});
    setCheckingTableOrder(true);
    try {
      // Table ke exact number se unpaid/active orders dhoondho
      const res = await apiRequest(`/pos/orders?search=${encodeURIComponent(table.tableNumber)}&status=pending,preparing,ready,served`);
      const ordersData = Array.isArray(res?.data?.orders) ? res.data.orders : res.data || [];

      const activeOrder = ordersData.find(
        (o) =>
          o.tableNumber === table.tableNumber &&
          o.payment?.status !== 'PAID' &&
          o.status !== 'cancelled'
      );

      if (!activeOrder) {
        setErrors({
          general: `Table ${table.tableNumber} is occupied but no active running order found. Please free the table first or contact admin.`,
        });
        return;
      }

      // ✅ Seedha existing-order (Add Items) mode mein switch — jaisa orders-list se "Add Items" click karne pe hota hai
      setAddToOrderId(activeOrder._id);
      await loadExistingOrder(activeOrder._id);
    } catch (err) {
      setErrors({ general: 'Failed to check table order. Please try again.' });
    } finally {
      setCheckingTableOrder(false);
    }
  };

  const validateStart = () => {
    const newErrors = {};
    if (!orderType) newErrors.orderType = 'Order type is required';
    if (orderType === 'dine-in' && !tableNumber.trim()) newErrors.tableNumber = 'Table number required';
    if (orderType === 'room-service' && !roomNumber.trim()) newErrors.roomNumber = 'Room number required';
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleStartOrder = async () => {
    if (!validateStart()) return;

    // Dine-in hai to table ko occupied mark karo (sirf tab jab pehle se available thi)
    if (orderType === 'dine-in') {
      const selectedTable = availableTables.find(t => t.tableNumber === tableNumber);
      if (selectedTable && selectedTable.status === 'available') {
        try {
          await apiRequest(`/tables/${selectedTable._id}/status`, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'occupied' }),
          });
        } catch (err) {
          setErrors({ general: 'Failed to reserve table. Please try again.' });
          return;
        }
      }
    }

    startOrder({
      orderType,
      tableNumber: orderType === 'dine-in' ? tableNumber : undefined,
      room: orderType === 'room-service' ? selectedRoomId : undefined,
    });
  };

  const handleOrderSubmit = async () => {
    setLoading(true);
    setErrors({});

    try {
      const payload = {
        orderType: order.orderType,
        tableNumber: order.tableNumber,
        room: order.room,
        items: order.items.map(item => ({
          menuItem: item.menuItemId,
          variant: item.variant,
          quantity: item.quantity,
        })),
        specialInstructions: order.specialInstructions,
      };

      const res = await apiRequest('/pos/orders', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const newOrder = res.data.order;
      setCreatedOrder(newOrder);

      if (requirePayment) {
        setShowPayment(true);
      } else {
        handlePaymentSuccess(newOrder);
      }
    } catch (err) {
      setErrors({ general: err.message || 'Failed to place order' });
    } finally {
      setLoading(false);
    }
  };

  const handlePaymentSuccess = (orderData) => {
    resetOrder();
    setShowPayment(false);
    if (onOrderSuccess) onOrderSuccess(orderData);
    openOrderInvoice((orderData?.order || orderData)._id);
    alert('Order placed successfully! Invoice opening...');
  };

  const handlePaymentCancel = () => {
    setShowPayment(false);
  };

  // Existing order fetch ho raha ho to loader dikhao (order-type screen na dikhe)
  if (!order && (existingOrderLoading || checkingTableOrder)) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-white dark:bg-gray-800 p-8">
        <Loader2 className="h-10 w-10 animate-spin text-[rgb(0,173,181)] mb-4" />
        <p className="text-gray-600 dark:text-gray-400">Loading order...</p>
      </div>
    );
  }

  // Step 1: Order Type Selection
  if (!order) {
    return (
      <div className="flex h-full flex-col items-center justify-center bg-white dark:bg-gray-800 p-8 rounded-xl shadow-lg">
        <h2 className="text-2xl font-bold mb-6 text-gray-900 dark:text-white">Start New Order</h2>

        {errors.general && (
          <div className="mb-4 p-4 bg-red-100 text-red-700 rounded-lg w-full max-w-md">
            {errors.general}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 w-full max-w-4xl">
          <button
            onClick={() => setOrderType('dine-in')}
            className="flex flex-col items-center gap-4 p-8 border-2 border-gray-300 rounded-xl hover:border-[rgb(0,173,181)] hover:shadow-xl transition-all"
          >
            <UtensilsCrossed className="h-12 w-12 text-[rgb(0,173,181)]" />
            <h3 className="text-xl font-semibold">Dine-In</h3>
            <p className="text-sm text-gray-600 dark:text-gray-400">Table service</p>
          </button>

          <button
            onClick={() => setOrderType('room-service')}
            className="flex flex-col items-center gap-4 p-8 border-2 border-gray-300 rounded-xl hover:border-[rgb(0,173,181)] hover:shadow-xl transition-all"
          >
            <DoorOpen className="h-12 w-12 text-[rgb(0,173,181)]" />
            <h3 className="text-xl font-semibold">Room Service</h3>
            <p className="text-sm text-gray-600 dark:text-gray-400">Deliver to room</p>
          </button>

          <button
            onClick={() => setOrderType('takeaway')}
            className="flex flex-col items-center gap-4 p-8 border-2 border-gray-300 rounded-xl hover:border-[rgb(0,173,181)] hover:shadow-xl transition-all"
          >
            <ShoppingCart className="h-12 w-12 text-[rgb(0,173,181)]" />
            <h3 className="text-xl font-semibold">Takeaway</h3>
            <p className="text-sm text-gray-600 dark:text-gray-400">Quick pickup</p>
          </button>
        </div>

        {orderType && (
          <div className="mt-8 w-full max-w-md">
            {orderType === 'dine-in' && (
              <div className="mb-4">
                <label className="block text-sm font-medium mb-2">Select Table *</label>
                {loadingTables ? (
                  <div className="flex items-center gap-2 text-gray-500"><Loader2 className="animate-spin h-4 w-4" /> Loading tables...</div>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-3">
                      {availableTables.map((table) => {
                        const isOccupied = table.status === 'occupied';
                        return (
                          <button
                            key={table._id}
                            onClick={() =>
                              isOccupied
                                ? handleOccupiedTableClick(table)
                                : setTableNumber(table.tableNumber)
                            }
                            className={`relative p-3 border rounded-lg text-center transition-all ${
                              isOccupied
                                ? 'border-amber-400 bg-amber-50 text-amber-800 hover:border-amber-500'
                                : tableNumber === table.tableNumber
                                ? 'border-[rgb(0,173,181)] bg-[rgb(0,173,181)]/10 text-[rgb(0,173,181)]'
                                : 'border-gray-200 hover:border-gray-400'
                            }`}
                          >
                            {isOccupied && (
                              <Lock className="h-3 w-3 absolute top-1.5 right-1.5 text-amber-500" />
                            )}
                            <span className="font-bold">{table.tableNumber}</span>
                            <div className="text-[10px] mt-0.5">
                              {isOccupied ? 'Occupied — Add Items' : `Cap: ${table.capacity}`}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-xs text-gray-500 mt-2">
                      🔒 Amber tables are occupied with a running order — click to add more items to that order.
                    </p>
                  </>
                )}
                {errors.tableNumber && <p className="text-red-600 text-sm mt-1">{errors.tableNumber}</p>}
              </div>
            )}

            {orderType === 'room-service' && (
              <div className="mb-4">
                <label className="block text-sm font-medium mb-2">Select Occupied Room *</label>
                {loadingRooms ? (
                  <div className="flex items-center gap-2 text-gray-500">
                    <Loader2 className="animate-spin h-4 w-4" /> Loading rooms...
                  </div>
                ) : availableRooms.length === 0 ? (
                  <div className="p-4 border border-yellow-200 bg-yellow-50 text-yellow-700 rounded-lg flex items-center gap-2">
                    <AlertCircle className="h-4 w-4" /> No occupied rooms found for service.
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-3 max-h-60 overflow-y-auto p-1">
                    {availableRooms.map((room) => (
                      <button
                        key={room._id}
                        onClick={() => {
                          setRoomNumber(room.roomNumber);
                          setSelectedRoomId(room._id);
                        }}
                        className={`p-3 border rounded-lg text-center transition-all ${
                          roomNumber === room.roomNumber
                            ? 'border-[rgb(0,173,181)] bg-[rgb(0,173,181)]/10 text-[rgb(0,173,181)]'
                            : 'border-gray-200 hover:border-gray-400'
                        }`}
                      >
                        <span className="font-bold text-lg">{room.roomNumber}</span>
                        <div className="text-[10px] uppercase text-gray-500">{room.type || 'Room'}</div>
                      </button>
                    ))}
                  </div>
                )}
                {errors.roomNumber && <p className="text-red-600 text-sm mt-1">{errors.roomNumber}</p>}
              </div>
            )}

            <button
              onClick={handleStartOrder}
              className="w-full py-3 bg-[rgb(0,173,181)] text-white rounded-lg font-medium hover:bg-[rgb(0,173,181)]/90 transition"
            >
              Start Order
            </button>
          </div>
        )}
      </div>
    );
  }

  // Step 2: Active order screen (Menu + Cart)
  return (
    <div className="flex h-full w-full overflow-hidden">
      {/* Menu */}
      <div className="flex-1 overflow-auto">
        <MenuSection />
      </div>

      {/* Cart */}
      <div className="w-full md:w-96 border-l border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-auto">
        <CartSection
          onOrderSuccess={(createdOrder) => {
            setCreatedOrder(createdOrder);
            if (!requirePayment) {
              handlePaymentSuccess(createdOrder);
            } else {
              setShowPayment(true);
            }
          }}
          requirePayment={requirePayment}
          existingOrderId={addToOrderId}
          existingOrderMeta={existingOrderMeta}
        />
      </div>

      {/* Payment Modal — sirf normal new-order flow ke liye, add-items mode mein nahi chalega */}
      {!addToOrderId && showPayment && createdOrder && (
        <PaymentModal
          order={createdOrder}
          onClose={handlePaymentCancel}
          onSuccess={() => handlePaymentSuccess(createdOrder)}
        />
      )}
    </div>
  );
}

export default function NewOrderPage({ onOrderSuccess, requirePayment = true }) {
  return (
    <OrderProvider>
      <NewOrderContent onOrderSuccess={onOrderSuccess} requirePayment={requirePayment} />
    </OrderProvider>
  );
}