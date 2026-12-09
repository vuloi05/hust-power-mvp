import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BatteryCharging,
  Clock,
  MapPin,
  PlugZap,
  QrCode,
  UserCheck,
} from 'lucide-react';
import { api, formatCountdown } from './api.js';
import OutletMapTab from './components/OutletMapTab.jsx';
import CountersTab from './components/CountersTab.jsx';
import QrLoanTab from './components/QrLoanTab.jsx';

const TABS = [
  { id: 'map', label: 'Bản đồ ổ cắm', icon: MapPin },
  { id: 'counters', label: 'Quầy pin 100W', icon: BatteryCharging },
  { id: 'qr', label: 'QR Mượn / Đang mượn', icon: QrCode },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('map');
  const [meta, setMeta] = useState({ buildings: [], slots: [], currentSlot: 'KIP1' });
  const [studentId, setStudentId] = useState(() => localStorage.getItem('hust_student_id') || '20225678');
  const [checkedInSeat, setCheckedInSeat] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('hust_checked_seat') || 'null');
    } catch {
      return null;
    }
  });
  const [counters, setCounters] = useState([]);
  const [loanState, setLoanState] = useState({
    activeLoan: null,
    activeReservation: null,
    history: [],
  });
  const [nowTick, setNowTick] = useState(Date.now());
  const [toast, setToast] = useState(null);

  const showToast = useCallback((message, type = 'ok') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    localStorage.setItem('hust_student_id', studentId);
  }, [studentId]);

  useEffect(() => {
    if (checkedInSeat) {
      localStorage.setItem('hust_checked_seat', JSON.stringify(checkedInSeat));
    } else {
      localStorage.removeItem('hust_checked_seat');
    }
  }, [checkedInSeat]);

  const refreshMeta = useCallback(async () => {
    try {
      const data = await api.getMeta();
      setMeta(data);
    } catch (err) {
      showToast(err.message, 'err');
    }
  }, [showToast]);

  const refreshCounters = useCallback(async () => {
    try {
      const data = await api.getCounters();
      setCounters(data.counters || []);
    } catch (err) {
      showToast(err.message, 'err');
    }
  }, [showToast]);

  const refreshLoanState = useCallback(async () => {
    const cleanId = studentId.trim();
    if (!cleanId) {
      setLoanState({ activeLoan: null, activeReservation: null, history: [] });
      return;
    }
    try {
      const data = await api.getActiveLoanState(cleanId);
      setLoanState(data);
    } catch (err) {
      showToast(err.message, 'err');
    }
  }, [studentId, showToast]);

  useEffect(() => {
    refreshMeta();
    refreshCounters();
  }, [refreshMeta, refreshCounters]);

  useEffect(() => {
    refreshLoanState();
  }, [refreshLoanState]);

  // 1-second ticker for live countdowns + 15-second sync with backend
  useEffect(() => {
    const secTimer = setInterval(() => setNowTick(Date.now()), 1000);
    const syncTimer = setInterval(() => {
      refreshCounters();
      refreshLoanState();
    }, 15_000);
    return () => {
      clearInterval(secTimer);
      clearInterval(syncTimer);
    };
  }, [refreshCounters, refreshLoanState]);

  const currentSlotObj = meta.slots.find((s) => s.code === meta.currentSlot);

  const holdRemainingSec = loanState.activeReservation
    ? Math.max(0, Math.floor((new Date(loanState.activeReservation.expires_at).getTime() - nowTick) / 1000))
    : 0;

  const loanRemainingSec = loanState.activeLoan
    ? Math.max(0, Math.floor((new Date(loanState.activeLoan.due_at).getTime() - nowTick) / 1000))
    : 0;

  const isReminderUrgent = Boolean(loanState.activeLoan && loanRemainingSec <= 600);

  async function handleQuickLeaveSeat() {
    if (!checkedInSeat) return;
    try {
      await api.leaveSeat(checkedInSeat.seatId, checkedInSeat.slot);
      showToast(`Đã báo rời chỗ bàn ${checkedInSeat.code} — Ổ cắm đã trống!`);
      setCheckedInSeat(null);
    } catch (err) {
      showToast(err.message, 'err');
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-icon">
              <PlugZap size={20} />
            </div>
            <div>
              <h1>HUST Power</h1>
              <p>Ổ cắm trống (D9, TC, D4, Thư viện) &amp; Pin 100W</p>
            </div>
          </div>

          <div className="topbar-controls">
            <span className="slot-pill">
              <Clock size={14} />
              {currentSlotObj ? currentSlotObj.label : meta.currentSlot}
            </span>
            <label className="student-box" title="Mã số sinh viên dùng để giữ chỗ và quét QR mượn pin">
              <UserCheck size={14} />
              <span>MSSV:</span>
              <input
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                placeholder="20225678"
                aria-label="Mã số sinh viên"
              />
            </label>
          </div>
        </div>
      </header>

      <nav className="desktop-nav" aria-label="Điều hướng chính">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              className={`nav-tab ${activeTab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              <Icon size={16} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      <main className="main-container">
        {(checkedInSeat || loanState.activeReservation || loanState.activeLoan) && (
          <section className="status-banners" aria-label="Trạng thái hiện tại">
            {checkedInSeat && (
              <div className="banner banner-seat">
                <div className="banner-left">
                  <MapPin size={18} />
                  <span>
                    Đang ngồi bàn <strong>{checkedInSeat.code}</strong> ({checkedInSeat.slot})
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-success btn-sm"
                  onClick={handleQuickLeaveSeat}
                >
                  1 chạm Rời chỗ (Báo ổ cắm trống)
                </button>
              </div>
            )}

            {loanState.activeReservation && (
              <div className="banner banner-hold">
                <div className="banner-left">
                  <Clock size={18} />
                  <span>
                    Đang giữ chỗ 5 phút tại <strong>{loanState.activeReservation.counter_name}</strong> — Còn{' '}
                    <strong>{formatCountdown(holdRemainingSec)}</strong>
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-amber btn-sm"
                  onClick={() => setActiveTab('qr')}
                >
                  Mở QR để nhận pin
                </button>
              </div>
            )}

            {loanState.activeLoan && (
              <div className={`banner ${isReminderUrgent ? 'banner-urgent' : 'banner-loan'}`}>
                <div className="banner-left">
                  {isReminderUrgent ? <AlertTriangle size={18} /> : <BatteryCharging size={18} />}
                  <span>
                    Đang mượn <strong>{loanState.activeLoan.battery_code}</strong> ({loanState.activeLoan.counter_name}) — Còn{' '}
                    <strong>{formatCountdown(loanRemainingSec)}</strong>
                    {isReminderUrgent && ' • Sắp hết hạn trả pin (dưới 10 phút)!'}
                  </span>
                </div>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setActiveTab('qr')}
                >
                  Xem đồng hồ / Gia hạn
                </button>
              </div>
            )}
          </section>
        )}

        {activeTab === 'map' && (
          <OutletMapTab
            meta={meta}
            checkedInSeat={checkedInSeat}
            onCheckedInSeatChange={setCheckedInSeat}
            showToast={showToast}
          />
        )}

        {activeTab === 'counters' && (
          <CountersTab
            counters={counters}
            studentId={studentId}
            activeReservation={loanState.activeReservation}
            holdRemainingSec={holdRemainingSec}
            onRefreshAll={() => {
              refreshCounters();
              refreshLoanState();
            }}
            onGoToQr={() => setActiveTab('qr')}
            showToast={showToast}
          />
        )}

        {activeTab === 'qr' && (
          <QrLoanTab
            counters={counters}
            studentId={studentId}
            onChangeStudentId={setStudentId}
            loanState={loanState}
            loanRemainingSec={loanRemainingSec}
            holdRemainingSec={holdRemainingSec}
            onRefreshAll={() => {
              refreshCounters();
              refreshLoanState();
            }}
            showToast={showToast}
          />
        )}
      </main>

      <nav className="mobile-nav" aria-label="Điều hướng di động">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              className={`mobile-nav-btn ${activeTab === tab.id ? 'active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              <Icon size={18} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {toast && (
        <div className={`toast ${toast.type === 'err' ? 'toast-err' : 'toast-ok'}`} role="status">
          {toast.message}
        </div>
      )}
    </div>
  );
}
