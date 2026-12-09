import React, { useState } from 'react';
import { AlertCircle, ArrowRight, BatteryCharging, Cable, Clock, Zap } from 'lucide-react';
import { api, formatCountdown } from '../api.js';

export default function CountersTab({
  counters,
  studentId,
  activeReservation,
  holdRemainingSec,
  onRefreshAll,
  onGoToQr,
  showToast,
}) {
  const [stripByCounter, setStripByCounter] = useState({});
  const [busyId, setBusyId] = useState('');

  async function handleReserve(counterId) {
    const cleanId = studentId.trim();
    if (!cleanId) {
      showToast('Vui lòng nhập MSSV ở thanh trên cùng trước khi giữ chỗ', 'err');
      return;
    }

    setBusyId(counterId);
    try {
      const includeStrip = Boolean(stripByCounter[counterId]);
      const res = await api.createReservation({
        counterId,
        studentId: cleanId,
        includeStrip,
        batteryPercent: 12,
      });
      showToast(`Đã giữ chỗ 5 phút tại ${res.reservation.counter_name}!`);
      await onRefreshAll();
    } catch (err) {
      showToast(err.message, 'err');
    } finally {
      setBusyId('');
    }
  }

  async function handleCancelHold() {
    if (!activeReservation) return;
    try {
      await api.cancelReservation(activeReservation.id);
      showToast('Đã hủy lượt giữ chỗ 5 phút');
      await onRefreshAll();
    } catch (err) {
      showToast(err.message, 'err');
    }
  }

  return (
    <>
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <BatteryCharging size={19} />
              Tồn kho Pin dự phòng Laptop 100W &amp; Giữ chỗ nhanh 5 phút
            </h2>
            <p className="muted" style={{ margin: '4px 0 0' }}>
              Khi pin laptop xuống dưới 15% và phòng hết ổ cắm, giữ chỗ trước 5 phút rồi xuống quầy quét thẻ SV nhận pin trong 10 giây.
            </p>
          </div>
          {activeReservation && (
            <div className="action-row">
              <span className="badge badge-amber">
                <Clock size={13} /> Đang giữ: {formatCountdown(holdRemainingSec)}
              </span>
              <button type="button" className="btn btn-primary btn-sm" onClick={onGoToQr}>
                Mở QR nhận pin
              </button>
              <button type="button" className="btn btn-outline btn-sm" onClick={handleCancelHold}>
                Hủy giữ chỗ
              </button>
            </div>
          )}
        </div>
      </section>

      <div className="counters-grid">
        {counters.map((counter) => {
          const isOut = counter.available_batteries <= 0;
          const isHeldHere = activeReservation?.counter_id === counter.id;
          const includeStrip = Boolean(stripByCounter[counter.id]);

          return (
            <article key={counter.id} className="card counter-card">
              <div className="room-card-top">
                <div>
                  <h3 className="card-title">{counter.name}</h3>
                  <div className="muted">{counter.location_note}</div>
                </div>
                <span className={`badge ${isOut ? 'badge-red' : 'badge-green'}`}>
                  {isOut ? 'Hết pin' : 'Sẵn sàng'}
                </span>
              </div>

              <div className="stock-row">
                <div className="stock-box">
                  <div className="stock-label">Pin Laptop 100W</div>
                  <div className="stock-val" style={{ color: isOut ? 'var(--red)' : 'var(--green)' }}>
                    {counter.available_batteries}/{counter.total_batteries} bộ
                  </div>
                </div>
                <div className="stock-box">
                  <div className="stock-label">Ổ điện nối dài kèm theo</div>
                  <div className="stock-val">
                    {counter.available_strips}/{counter.total_strips} ổ
                  </div>
                </div>
              </div>

              <div className="spec-box">
                <div>
                  <Cable size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                  <strong>Cáp đi kèm:</strong> {counter.cable_info}
                </div>
                <div>
                  <Zap size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                  <strong>Công suất:</strong> {counter.power_spec}
                </div>
              </div>

              {isOut && counter.suggestedCounter && (
                <div className="suggestion-callout">
                  <div>
                    <AlertCircle size={15} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                    <strong>Quầy hiện hết pin (0/{counter.total_batteries})</strong> — Gợi ý quầy gần nhất còn hàng:{' '}
                    <strong>{counter.suggestedCounter.name}</strong> (~{counter.suggestedCounter.walkMinutes} phút đi bộ,
                    còn <strong>{counter.suggestedCounter.available_batteries}</strong> pin).
                  </div>
                  <button
                    type="button"
                    className="btn btn-amber btn-sm"
                    disabled={Boolean(activeReservation) || busyId === counter.suggestedCounter.id}
                    onClick={() => handleReserve(counter.suggestedCounter.id)}
                  >
                    Giữ chỗ 5 phút tại {counter.suggestedCounter.name}
                    <ArrowRight size={14} />
                  </button>
                </div>
              )}

              <div className="room-card-top">
                <label className="checkbox-inline">
                  <input
                    type="checkbox"
                    checked={includeStrip}
                    disabled={isOut || counter.available_strips <= 0 || Boolean(activeReservation)}
                    onChange={(e) =>
                      setStripByCounter((prev) => ({ ...prev, [counter.id]: e.target.checked }))
                    }
                  />
                  Mượn kèm ổ nối dài
                </label>

                {isHeldHere ? (
                  <button type="button" className="btn btn-primary btn-sm" onClick={onGoToQr}>
                    Đang giữ ({formatCountdown(holdRemainingSec)}) → Nhận pin
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={isOut || Boolean(activeReservation) || busyId === counter.id}
                    onClick={() => handleReserve(counter.id)}
                  >
                    Giữ chỗ nhanh 5 phút (Pin &lt; 15%)
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}
