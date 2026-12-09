const BASE_URL = '/api';

async function request(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Yêu cầu thất bại (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const api = {
  getMeta: () => request('/meta'),
  getRooms: ({ buildingId, slot, minFreePorts, onlyAvailable }) => {
    const params = new URLSearchParams();
    if (buildingId && buildingId !== 'ALL') params.set('buildingId', buildingId);
    if (slot) params.set('slot', slot);
    if (minFreePorts) params.set('minFreePorts', String(minFreePorts));
    if (onlyAvailable) params.set('onlyAvailable', 'true');
    return request(`/rooms?${params.toString()}`);
  },
  getRoomSeats: (roomId, slot) => {
    const params = new URLSearchParams();
    if (slot) params.set('slot', slot);
    return request(`/rooms/${encodeURIComponent(roomId)}/seats?${params.toString()}`);
  },
  getSeatByCode: (code, slot) => {
    const params = new URLSearchParams();
    if (slot) params.set('slot', slot);
    return request(`/seats/by-code/${encodeURIComponent(code)}?${params.toString()}`);
  },
  checkinSeat: (seatId, slot) =>
    request(`/seats/${seatId}/checkin`, { method: 'POST', body: JSON.stringify({ slot }) }),
  leaveSeat: (seatId, slot) =>
    request(`/seats/${seatId}/leave`, { method: 'POST', body: JSON.stringify({ slot }) }),
  reportSeat: (seatId, slot, mode) =>
    request(`/seats/${seatId}/report`, { method: 'POST', body: JSON.stringify({ slot, mode }) }),
  resetSlot: (slot) =>
    request('/slots/reset', { method: 'POST', body: JSON.stringify({ slot }) }),

  getCounters: () => request('/counters'),
  getActiveLoanState: (studentId) =>
    request(`/loans/active?studentId=${encodeURIComponent(studentId || '')}`),
  createReservation: (payload) =>
    request('/reservations', { method: 'POST', body: JSON.stringify(payload) }),
  cancelReservation: (id) =>
    request(`/reservations/${id}`, { method: 'DELETE' }),
  borrowBattery: (payload) =>
    request('/loans/borrow', { method: 'POST', body: JSON.stringify(payload) }),
  returnBattery: (payload) =>
    request('/loans/return', { method: 'POST', body: JSON.stringify(payload) }),
  extendLoan: (id, minutes) =>
    request(`/loans/${id}/extend`, { method: 'POST', body: JSON.stringify({ minutes }) }),
  demoFastForwardLoan: (id) =>
    request(`/loans/${id}/demo-fast-forward`, { method: 'POST' }),
};

export function formatCountdown(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatRelativeTime(iso) {
  if (!iso) return 'vừa xong';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'vừa xong';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} phút trước`;
  const hours = Math.floor(mins / 60);
  return `${hours} giờ trước`;
}
