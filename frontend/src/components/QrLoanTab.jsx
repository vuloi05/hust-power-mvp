import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BatteryCharging,
  CheckCircle2,
  Clock,
  FastForward,
  PlusCircle,
  QrCode,
  RotateCcw,
} from 'lucide-react';
import { api, formatCountdown } from '../api.js';

const PRESET_STUDENTS = ['20225678', '20231234', '20214567'];

export default function QrLoanTab({
  counters,
  studentId,
  onChangeStudentId,
  loanState,
  loanRemainingSec,
  holdRemainingSec,
  onRefreshAll,
  showToast,
}) {
  const [selectedCounterId, setSelectedCounterId] = useState('COUNTER-D9');
  const [includeStrip, setIncludeStrip] = useState(false);
  const [lastReceipt, setLastReceipt] = useState(null);
  const [busy, setBusy] = useState(false);

  const { activeLoan, activeReservation, history } = loanState;

  useEffect(() => {
    if (activeReservation?.counter_id) {
      setSelectedCounterId(activeReservation.counter_id);
      setIncludeStrip(Boolean(activeReservation.include_strip));
    } else if (counters.length > 0 && !counters.some((c) => c.id === selectedCounterId)) {
      setSelectedCounterId(counters[0].id);
    }
  }, [activeReservation, counters, selectedCounterId]);

  const totalBaseSec = 7200 + (activeLoan?.extended_minutes || 0) * 60;
  const progressPct = activeLoan
    ? Math.min(100, Math.max(0, Math.round((loanRemainingSec / totalBaseSec) * 100)))
    : 0;
  const isUrgent = Boolean(activeLoan && loanRemainingSec <= 600);

  async function handleBorrow() {
    const cleanId = studentId.trim();
    if (!cleanId) {
      showToast('Vui lòng nhập hoặc quét mã QR thẻ sinh viên', 'err');
      return;
    }
    setBusy(true);
    try {
      const res = await api.borrowBattery({
        counterId: selectedCounterId,
        studentId: cleanId,
        includeStrip,
      });
      setLastReceipt({ type: 'borrow', ...res });
      showToast(res.message);
      await onRefreshAll();
    } catch (err) {
      if (err.data?.suggestedCounter) {
        showToast(
          `${err.message}. Gợi ý sang ${err.data.suggestedCounter.name} (~${err.data.suggestedCounter.walkMinutes} phút đi bộ)`,
          'err',
        );
      } else {
        showToast(err.message, 'err');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleReturn() {
    const cleanId = studentId.trim();
    if (!cleanId && !activeLoan) {
      showToast('Vui lòng nhập MSSV để trả pin', 'err');
      return;
    }
    setBusy(true);
    try {
      const res = await api.returnBattery(
        activeLoan ? { loanId: activeLoan.id } : { studentId: cleanId },
      );
      setLastReceipt({ type: 'return', ...res });
      showToast(res.message);
      await onRefreshAll();
    } catch (err) {
      showToast(err.message, 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleExtend(minutes) {
    if (!activeLoan) return;
    setBusy(true);
    try {
      const res = await api.extendLoan(activeLoan.id, minutes);
      showToast(res.message);
      await onRefreshAll();
    } catch (err) {
      showToast(err.message, 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleDemoFastForward() {
    if (!activeLoan) return;
    setBusy(true);
    try {
      const res = await api.demoFastForwardLoan(activeLoan.id);
      showToast(res.message);
      await onRefreshAll();
    } catch (err) {
      showToast(err.message, 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="qr-grid">
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <QrCode size={19} />
            Quét QR Thẻ Sinh Viên — Mượn / Trả trong 10 giây
          </h2>
        </div>

        <p className="muted" style={{ marginTop: 0 }}>
          Không cần đăng nhập hay giấy tờ. Quét mã QR trên thẻ sinh viên (hoặc nhập MSSV) tại quầy để hoàn tất ngay.
        </p>

        <div className="field" style={{ marginBottom: 10 }}>
          <label htmlFor="qr-mssv">Mã số sinh viên (QR Thẻ SV)</label>
          <input
            id="qr-mssv"
            className="input"
            value={studentId}
            onChange={(e) => onChangeStudentId(e.target.value.toUpperCase())}
            placeholder="Nhập MSSV, VD: 20225678"
          />
        </div>

        <div className="chip-row" style={{ marginBottom: 12 }}>
          {PRESET_STUDENTS.map((code) => (
            <button
              key={code}
              type="button"
              className={`chip ${studentId.trim().toUpperCase() === code ? 'active' : ''}`}
              onClick={() => onChangeStudentId(code)}
            >
              Mô phỏng quét QR: {code}
            </button>
          ))}
        </div>

        <div className="field" style={{ marginBottom: 10 }}>
          <label htmlFor="qr-counter">Chọn quầy trực nhận / trả pin</label>
          <select
            id="qr-counter"
            className="select"
            value={selectedCounterId}
            onChange={(e) => setSelectedCounterId(e.target.value)}
          >
            {counters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} (Còn {c.available_batteries}/{c.total_batteries} pin)
              </option>
            ))}
          </select>
        </div>

        {activeReservation && (
          <div className="banner banner-hold" style={{ marginBottom: 10 }}>
            <span>
              Đang có giữ chỗ 5 phút tại <strong>{activeReservation.counter_name}</strong> (còn{' '}
              <strong>{formatCountdown(holdRemainingSec)}</strong>) — Sẽ tự động chuyển thành lượt mượn!
            </span>
          </div>
        )}

        <label className="checkbox-inline" style={{ marginBottom: 14 }}>
          <input
            type="checkbox"
            checked={includeStrip}
            onChange={(e) => setIncludeStrip(e.target.checked)}
          />
          Mượn kèm ổ điện nối dài
        </label>

        <div className="action-row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || Boolean(activeLoan)}
            onClick={handleBorrow}
          >
            <BatteryCharging size={16} />
            Xác nhận Mượn Pin (10s)
          </button>
          <button
            type="button"
            className="btn btn-success"
            disabled={busy || !activeLoan}
            onClick={handleReturn}
          >
            <RotateCcw size={16} />
            Xác nhận Trả Pin (10s)
          </button>
        </div>

        {lastReceipt && (
          <div className="seat-detail-panel" style={{ marginTop: 14 }}>
            <div className="banner-left">
              <CheckCircle2 size={18} color="var(--green)" />
              <strong>{lastReceipt.message}</strong>
            </div>
            <div className="muted">
              Mã pin: <strong>{lastReceipt.loan?.battery_code}</strong> • Quầy:{' '}
              <strong>{lastReceipt.loan?.counter_name}</strong>
              {lastReceipt.loan?.include_strip ? ' • Có kèm ổ nối dài' : ''}
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <Clock size={19} />
            Đồng hồ mượn pin (2 giờ) &amp; Gia hạn
          </h2>
          {activeLoan && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={busy}
              onClick={handleDemoFastForward}
            >
              <FastForward size={14} />
              Demo: Tua còn 9p30
            </button>
          )}
        </div>

        {!activeLoan ? (
          <p className="muted">
            MSSV <strong>{studentId || '...'}</strong> hiện chưa có lượt mượn pin 100W nào đang hoạt động.
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {isUrgent && (
              <div className="banner banner-urgent">
                <div className="banner-left">
                  <AlertTriangle size={18} />
                  <span>
                    <strong>Nhắc trả pin tự động (trước 10 phút):</strong> Vui lòng mang pin{' '}
                    <strong>{activeLoan.battery_code}</strong> về {activeLoan.counter_name} hoặc bấm gia hạn nếu ca học còn dài.
                  </span>
                </div>
              </div>
            )}

            <div className="stock-box">
              <div className="stock-label">
                Pin đang mượn: <strong>{activeLoan.battery_code}</strong> • {activeLoan.counter_name}
              </div>
              <div
                className="countdown-display"
                style={{ color: isUrgent ? 'var(--red)' : 'var(--blue)' }}
              >
                {formatCountdown(loanRemainingSec)}
              </div>
              <div className="progress-track" style={{ marginTop: 6 }}>
                <div
                  className={`progress-fill ${isUrgent ? 'urgent' : ''}`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="muted" style={{ marginTop: 6 }}>
                Hạn trả: {new Date(activeLoan.due_at).toLocaleTimeString('vi-VN')} • Đã gia hạn:{' '}
                {activeLoan.extended_minutes}/60 phút
              </div>
            </div>

            <div>
              <div className="muted" style={{ marginBottom: 6 }}>
                Gia hạn 1 chạm cho ca học 3–4 tiếng (chỉ bật khi quầy còn dư pin &amp; tối đa +60 phút):
              </div>
              <div className="action-row">
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={
                    busy ||
                    activeLoan.counter_available_batteries < 1 ||
                    activeLoan.extended_minutes + 30 > 60
                  }
                  onClick={() => handleExtend(30)}
                >
                  <PlusCircle size={15} />
                  Gia hạn +30 phút
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  disabled={
                    busy ||
                    activeLoan.counter_available_batteries < 1 ||
                    activeLoan.extended_minutes + 60 > 60
                  }
                  onClick={() => handleExtend(60)}
                >
                  <PlusCircle size={15} />
                  Gia hạn +60 phút
                </button>
              </div>
              {activeLoan.counter_available_batteries < 1 && (
                <div className="muted" style={{ color: 'var(--red)', marginTop: 4 }}>
                  Quầy hiện hết pin dự trữ nên tạm khóa chức năng gia hạn.
                </div>
              )}
            </div>

            <button type="button" className="btn btn-success" disabled={busy} onClick={handleReturn}>
              <RotateCcw size={16} />
              Trả pin ngay tại quầy
            </button>
          </div>
        )}

        {history?.length > 0 && (
          <div style={{ marginTop: 18 }}>
            <h3 className="card-title" style={{ fontSize: '0.92rem', marginBottom: 8 }}>
              Lịch sử mượn gần đây ({studentId})
            </h3>
            <div className="room-list">
              {history.map((item) => (
                <div key={item.id} className="stock-box" style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <div>
                    <strong>{item.battery_code}</strong> • {item.counter_name}
                  </div>
                  <span className="badge badge-gray">
                    Đã trả {new Date(item.returned_at).toLocaleTimeString('vi-VN')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
