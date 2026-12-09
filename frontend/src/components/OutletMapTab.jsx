import React, { useCallback, useEffect, useState } from 'react';
import { Filter, LogOut, QrCode, RefreshCw, RotateCcw, Search, Zap } from 'lucide-react';
import { api, formatRelativeTime } from '../api.js';

function getSeatVisualClass(seat) {
  if (seat.outlet_type === 'none' || seat.total_ports === 0) return 'seat-none';
  if (seat.free_ports >= 2) return 'seat-green';
  if (seat.free_ports === 1) return 'seat-amber';
  return 'seat-red';
}

function getOutletLabel(outletType) {
  if (outletType === 'wall') return 'Ổ tường';
  if (outletType === 'power_strip') return 'Ổ chia';
  return 'Không ổ';
}

export default function OutletMapTab({ meta, checkedInSeat, onCheckedInSeatChange, showToast }) {
  const [buildingId, setBuildingId] = useState('ALL');
  const [slot, setSlot] = useState('');
  const [minFreePorts, setMinFreePorts] = useState(0);
  const [onlyAvailable, setOnlyAvailable] = useState(false);

  const [rooms, setRooms] = useState([]);
  const [selectedRoomId, setSelectedRoomId] = useState('');
  const [roomDetail, setRoomDetail] = useState(null);
  const [seats, setSeats] = useState([]);
  const [selectedSeat, setSelectedSeat] = useState(null);
  const [qrInput, setQrInput] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!slot && meta.currentSlot) {
      setSlot(meta.currentSlot);
    }
  }, [meta.currentSlot, slot]);

  const effectiveSlot = slot || meta.currentSlot || 'KIP1';

  const loadRooms = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getRooms({
        buildingId,
        slot: effectiveSlot,
        minFreePorts,
        onlyAvailable,
      });
      setRooms(data.rooms || []);
      if (data.rooms?.length) {
        const stillExists = data.rooms.some((r) => r.id === selectedRoomId);
        if (!stillExists) {
          setSelectedRoomId(data.rooms[0].id);
        }
      } else {
        setSelectedRoomId('');
        setRoomDetail(null);
        setSeats([]);
        setSelectedSeat(null);
      }
    } catch (err) {
      showToast(err.message, 'err');
    } finally {
      setLoading(false);
    }
  }, [buildingId, effectiveSlot, minFreePorts, onlyAvailable, selectedRoomId, showToast]);

  const loadRoomSeats = useCallback(
    async (roomIdToLoad) => {
      if (!roomIdToLoad) return;
      try {
        const data = await api.getRoomSeats(roomIdToLoad, effectiveSlot);
        setRoomDetail(data.room);
        setSeats(data.seats || []);
        setSelectedSeat((prev) => {
          if (!prev) return null;
          return (data.seats || []).find((s) => s.id === prev.id) || null;
        });
      } catch (err) {
        showToast(err.message, 'err');
      }
    },
    [effectiveSlot, showToast],
  );

  useEffect(() => {
    loadRooms();
  }, [loadRooms]);

  useEffect(() => {
    if (selectedRoomId) {
      loadRoomSeats(selectedRoomId);
    }
  }, [selectedRoomId, loadRoomSeats]);

  async function handleSeatAction(actionFn, successMsg) {
    if (!selectedSeat) return;
    try {
      const res = await actionFn(selectedSeat.id, effectiveSlot);
      setSelectedSeat(res.seat);
      showToast(successMsg(res.seat));
      await Promise.all([loadRoomSeats(res.seat.room_id), loadRooms()]);
    } catch (err) {
      showToast(err.message, 'err');
    }
  }

  async function handleCheckin() {
    if (!selectedSeat) return;
    try {
      const res = await api.checkinSeat(selectedSeat.id, effectiveSlot);
      setSelectedSeat(res.seat);
      onCheckedInSeatChange({
        seatId: res.seat.id,
        code: res.seat.code,
        roomId: res.seat.room_id,
        slot: effectiveSlot,
      });
      showToast(`Đã nhận chỗ tại bàn ${res.seat.code} (còn ${res.seat.free_ports}/${res.seat.total_ports} lỗ)`);
      await Promise.all([loadRoomSeats(res.seat.room_id), loadRooms()]);
    } catch (err) {
      showToast(err.message, 'err');
    }
  }

  async function handleLeave() {
    if (!selectedSeat) return;
    try {
      const res = await api.leaveSeat(selectedSeat.id, effectiveSlot);
      setSelectedSeat(res.seat);
      if (checkedInSeat?.seatId === res.seat.id) {
        onCheckedInSeatChange(null);
      }
      showToast(`Đã báo rời chỗ bàn ${res.seat.code} — Ổ cắm đã trống (${res.seat.free_ports}/${res.seat.total_ports})`);
      await Promise.all([loadRoomSeats(res.seat.room_id), loadRooms()]);
    } catch (err) {
      showToast(err.message, 'err');
    }
  }

  async function handleQrLookup(e) {
    e.preventDefault();
    const code = qrInput.trim().toUpperCase();
    if (!code) return;
    try {
      const data = await api.getSeatByCode(code, effectiveSlot);
      setSelectedRoomId(data.seat.room_id);
      setSelectedSeat(data.seat);
      showToast(`Đã mở bàn ${data.seat.code} (${data.seat.room_name})`);
    } catch (err) {
      showToast(err.message, 'err');
    }
  }

  async function handleDemoSlotReset() {
    try {
      const res = await api.resetSlot(effectiveSlot);
      showToast(res.message);
      await Promise.all([loadRooms(), loadRoomSeats(selectedRoomId)]);
    } catch (err) {
      showToast(err.message, 'err');
    }
  }

  return (
    <>
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <Filter size={18} />
            Tìm bàn có ổ cắm trống theo tòa nhà &amp; ca học
          </h2>
          <form onSubmit={handleQrLookup} className="action-row">
            <input
              className="input"
              style={{ width: 155 }}
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
              placeholder="Mã bàn VD: D9-201-A1"
              aria-label="Nhập hoặc quét mã bàn"
            />
            <button type="submit" className="btn btn-outline btn-sm">
              <QrCode size={15} />
              Mở mã bàn
            </button>
          </form>
        </div>

        <div className="chip-row" role="group" aria-label="Chọn tòa nhà">
          <button
            type="button"
            className={`chip ${buildingId === 'ALL' ? 'active' : ''}`}
            onClick={() => setBuildingId('ALL')}
          >
            Tất cả tòa
          </button>
          {meta.buildings.map((b) => (
            <button
              key={b.id}
              type="button"
              className={`chip ${buildingId === b.id ? 'active' : ''}`}
              onClick={() => setBuildingId(b.id)}
            >
              {b.name}
            </button>
          ))}
        </div>

        <div className="filter-grid">
          <div className="field">
            <label htmlFor="slot-select">Ca học (tự động nhận diện ca hiện tại)</label>
            <select
              id="slot-select"
              className="select"
              value={effectiveSlot}
              onChange={(e) => setSlot(e.target.value)}
            >
              {meta.slots.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.label} {s.code === meta.currentSlot ? '• (Ca hiện tại)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="ports-select">Số lỗ cắm trống tối thiểu</label>
            <select
              id="ports-select"
              className="select"
              value={minFreePorts}
              onChange={(e) => setMinFreePorts(Number(e.target.value))}
            >
              <option value={0}>Tất cả bàn</option>
              <option value={1}>≥ 1 lỗ trống (Cá nhân)</option>
              <option value={2}>≥ 2 lỗ trống (Học nhóm 2–3 người)</option>
              <option value={3}>≥ 3 lỗ trống (Nhóm đông)</option>
            </select>
          </div>

          <div className="action-row">
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={onlyAvailable}
                onChange={(e) => setOnlyAvailable(e.target.checked)}
              />
              Chỉ hiện phòng còn trống
            </label>
            <button type="button" className="btn btn-outline btn-sm" onClick={handleDemoSlotReset}>
              <RotateCcw size={14} />
              Reset cuối ca (Demo)
            </button>
          </div>
        </div>
      </section>

      <div className="map-layout">
        <aside className="card">
          <div className="card-header">
            <h3 className="card-title">
              <Search size={16} />
              Danh sách phòng ({rooms.length})
            </h3>
            <button type="button" className="btn btn-outline btn-sm" onClick={loadRooms} disabled={loading}>
              <RefreshCw size={14} />
            </button>
          </div>

          <div className="room-list">
            {rooms.length === 0 && (
              <p className="muted">Không có phòng nào phù hợp bộ lọc hiện tại.</p>
            )}
            {rooms.map((room) => {
              const badgeClass =
                room.free_ports >= 8 ? 'badge-green' : room.free_ports > 0 ? 'badge-amber' : 'badge-red';
              return (
                <button
                  key={room.id}
                  type="button"
                  className={`room-card ${selectedRoomId === room.id ? 'selected' : ''}`}
                  onClick={() => {
                    setSelectedRoomId(room.id);
                    setSelectedSeat(null);
                  }}
                >
                  <div className="room-card-top">
                    <span className="room-name">{room.name}</span>
                    <span className={`badge ${badgeClass}`}>
                      {room.free_ports}/{room.total_ports} lỗ trống
                    </span>
                  </div>
                  <div className="muted">
                    {room.building_name} • Tầng {room.floor} • {room.matching_seats_count} bàn đạt điều kiện
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        <section className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">
                <Zap size={18} />
                {roomDetail ? `Sơ đồ bàn: ${roomDetail.name}` : 'Chọn một phòng học'}
              </h3>
              {roomDetail && (
                <span className="muted">
                  Chạm vào một bàn bất kỳ để nhận chỗ, báo rời chỗ hoặc cập nhật trạng thái thực tế
                </span>
              )}
            </div>
          </div>

          <div className="legend-box">
            <div className="legend-title">Chú thích màu sắc &amp; loại ổ cắm (dễ hiểu cho người mới)</div>
            <div className="legend-items">
              <span className="legend-item">
                <i className="dot dot-green" /> Xanh lá: ≥ 2 lỗ trống (Học nhóm)
              </span>
              <span className="legend-item">
                <i className="dot dot-amber" /> Vàng cam: Còn 1 lỗ trống (Cá nhân)
              </span>
              <span className="legend-item">
                <i className="dot dot-red" /> Đỏ: 0 lỗ trống (Đã kín)
              </span>
              <span className="legend-item">
                <i className="dot dot-gray" /> Xám: Bàn không có ổ cắm
              </span>
            </div>
          </div>

          {roomDetail && (
            <>
              <div className="classroom-front">
                <span>BẢNG / BỤC GIẢNG (PHÍA TRƯỚC)</span>
                <span>CỬA VÀO →</span>
              </div>

              <div className="seat-grid">
                {seats.map((seat) => {
                  const isHighlighted = minFreePorts > 0 && seat.free_ports >= minFreePorts;
                  const isChecked = checkedInSeat?.seatId === seat.id;
                  return (
                    <button
                      key={seat.id}
                      type="button"
                      className={`seat-cell ${getSeatVisualClass(seat)} ${
                        selectedSeat?.id === seat.id || isChecked ? 'active-seat' : ''
                      }`}
                      style={
                        minFreePorts > 0 && !isHighlighted && seat.total_ports > 0
                          ? { opacity: 0.48 }
                          : undefined
                      }
                      onClick={() => setSelectedSeat(seat)}
                    >
                      <div className="seat-label-row">
                        <span>Bàn {seat.label}</span>
                        {isChecked && <span className="badge badge-green">Bạn</span>}
                      </div>
                      <span className="seat-type-tag">{getOutletLabel(seat.outlet_type)}</span>
                      <span className="seat-ports">
                        {seat.total_ports === 0
                          ? '0 ổ cắm'
                          : `${seat.free_ports}/${seat.total_ports} lỗ trống`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {selectedSeat && (
            <div className="seat-detail-panel">
              <div className="room-card-top">
                <div>
                  <strong>Bàn {selectedSeat.code}</strong> ({getOutletLabel(selectedSeat.outlet_type)})
                  <div className="muted">
                    Hiện còn <strong>{selectedSeat.free_ports}/{selectedSeat.total_ports}</strong> lỗ trống • Cập
                    nhật {formatRelativeTime(selectedSeat.last_verified_at)}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setSelectedSeat(null)}
                >
                  Đóng
                </button>
              </div>

              {selectedSeat.total_ports === 0 ? (
                <p className="muted" style={{ margin: 0 }}>
                  Bàn này không có ổ cắm cố định. Nếu phòng đã kín bàn có ổ cắm, hãy chuyển sang tab{' '}
                  <strong>Quầy pin 100W</strong> để mượn pin dự phòng miễn phí bằng thẻ sinh viên.
                </p>
              ) : (
                <>
                  <div className="action-row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={selectedSeat.free_ports <= 0}
                      onClick={handleCheckin}
                    >
                      Ngồi &amp; Cắm sạc tại bàn này (-1 lỗ)
                    </button>
                    <button
                      type="button"
                      className="btn btn-success"
                      disabled={selectedSeat.free_ports >= selectedSeat.total_ports}
                      onClick={handleLeave}
                    >
                      <LogOut size={15} />
                      1 chạm Rời chỗ — Ổ cắm đã trống (+1 lỗ)
                    </button>
                  </div>

                  <div>
                    <div className="muted" style={{ marginBottom: 6 }}>
                      Chống giữ chỗ ảo — Sinh viên tại phòng báo cáo trạng thái thực tế:
                    </div>
                    <div className="action-row">
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() =>
                          handleSeatAction(
                            (id, s) => api.reportSeat(id, s, 'empty'),
                            (seat) => `Đã báo cáo bàn ${seat.code} trống hoàn toàn (${seat.free_ports} lỗ)`,
                          )
                        }
                      >
                        Thực tế: Trống hết ({selectedSeat.total_ports} lỗ)
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() =>
                          handleSeatAction(
                            (id, s) => api.reportSeat(id, s, 'one'),
                            (seat) => `Đã báo cáo bàn ${seat.code} còn 1 lỗ trống`,
                          )
                        }
                      >
                        Thực tế: Còn 1 lỗ
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger-outline btn-sm"
                        onClick={() =>
                          handleSeatAction(
                            (id, s) => api.reportSeat(id, s, 'full'),
                            (seat) => `Đã báo cáo bàn ${seat.code} đã kín ổ cắm (0 lỗ)`,
                          )
                        }
                      >
                        Thực tế: Đã kín (0 lỗ)
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
