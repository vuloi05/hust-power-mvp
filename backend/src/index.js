import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { query, withTransaction } from './db.js';
import { getCurrentSlotCode, getEndedSlotCodeIfBoundary } from './slots.js';
import seatsRouter, { resetSlotStates } from './routes/seats.js';
import loansRouter, { markDueSoonReminders, releaseExpiredReservations } from './routes/loans.js';

const app = express();
const PORT = Number(process.env.PORT || 4000);

app.use(cors());
app.use(express.json());

app.get('/api/health', async (_req, res) => {
  try {
    await query('SELECT 1');
    res.json({
      status: 'ok',
      db: 'connected',
      currentSlot: getCurrentSlotCode(),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({
      status: 'error',
      db: 'disconnected',
      message: err.message,
    });
  }
});

app.use('/api', seatsRouter);
app.use('/api', loansRouter);

app.use((err, _req, res, _next) => {
  console.error('[API Error]', err);
  res.status(500).json({ error: 'Lỗi máy chủ nội bộ', detail: err.message });
});

// Background scheduler: release expired 5-min holds & mark 10-min return reminders
setInterval(async () => {
  try {
    await withTransaction(async (client) => {
      const expired = await releaseExpiredReservations(client);
      const reminded = await markDueSoonReminders(client);
      if (expired > 0 || reminded > 0) {
        console.log(`[Scheduler] Expired holds released: ${expired}, reminders flagged: ${reminded}`);
      }
    });
  } catch (err) {
    console.error('[Scheduler] Hold/reminder error:', err.message);
  }
}, 15_000);

// Background scheduler: auto-reset desk outlet states when a HUST class slot ends
setInterval(async () => {
  try {
    const endedSlot = getEndedSlotCodeIfBoundary();
    if (endedSlot) {
      const result = await resetSlotStates(endedSlot, 'auto_reset');
      console.log(`[Scheduler] Auto-reset slot ${endedSlot}: ${result.updatedCount} seats`);
    }
  } catch (err) {
    console.error('[Scheduler] Slot reset error:', err.message);
  }
}, 60_000);

app.listen(PORT, () => {
  console.log(`HUST Power API listening on port ${PORT}`);
});
