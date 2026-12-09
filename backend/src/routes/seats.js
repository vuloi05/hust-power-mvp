import { Router } from 'express';
import { query, withTransaction } from '../db.js';
import { HUST_SLOTS, getCurrentSlotCode, normalizeSlotCode } from '../slots.js';

const router = Router();

const SEAT_SELECT_SQL = `
  SELECT
    s.id,
    s.room_id,
    s.code,
    s.label,
    s.row_idx,
    s.col_idx,
    s.outlet_type,
    s.total_ports,
    COALESCE(st.free_ports, s.total_ports) AS free_ports,
    COALESCE(st.last_verified_at, NOW()) AS last_verified_at,
    COALESCE(st.last_updated_by, 'system') AS last_updated_by
  FROM seats s
  LEFT JOIN seat_slot_states st
    ON st.seat_id = s.id AND st.slot_code = $2
`;

/**
 * Reset all seats for a given slot back to their full outlet capacity.
 */
export async function resetSlotStates(slotCode, updatedBy = 'auto_reset') {
  const normalized = normalizeSlotCode(slotCode);
  return withTransaction(async (client) => {
    const res = await client.query(
      `
      INSERT INTO seat_slot_states (seat_id, slot_code, free_ports, last_verified_at, last_updated_by)
      SELECT id, $1, total_ports, NOW(), $2
      FROM seats
      ON CONFLICT (seat_id, slot_code)
      DO UPDATE SET
        free_ports = EXCLUDED.free_ports,
        last_verified_at = NOW(),
        last_updated_by = EXCLUDED.last_updated_by
      `,
      [normalized, updatedBy],
    );

    await client.query(
      `
      INSERT INTO seat_reports (seat_id, slot_code, action_type, reported_free_ports)
      SELECT id, $1, $2, total_ports
      FROM seats
      WHERE total_ports > 0
      LIMIT 1
      `,
      [normalized, updatedBy],
    );

    return { slot: normalized, updatedCount: res.rowCount };
  });
}

// GET /api/meta
router.get('/meta', async (_req, res, next) => {
  try {
    const { rows: buildings } = await query(
      'SELECT id, name, short_desc, sort_order FROM buildings ORDER BY sort_order ASC',
    );
    res.json({
      buildings,
      slots: HUST_SLOTS,
      currentSlot: getCurrentSlotCode(),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/rooms
router.get('/rooms', async (req, res, next) => {
  try {
    const buildingId = req.query.buildingId ? String(req.query.buildingId).trim() : '';
    const slot = normalizeSlotCode(req.query.slot ? String(req.query.slot) : '');
    const minFreePorts = Math.max(0, Number.parseInt(String(req.query.minFreePorts || '0'), 10) || 0);
    const onlyAvailable = String(req.query.onlyAvailable || 'false') === 'true';
    const effectiveMin = onlyAvailable ? Math.max(1, minFreePorts) : minFreePorts;

    const params = [slot, effectiveMin];
    let buildingFilter = '';
    if (buildingId && buildingId !== 'ALL') {
      params.push(buildingId);
      buildingFilter = `WHERE r.building_id = $${params.length}`;
    }

    const { rows } = await query(
      `
      SELECT
        r.id,
        r.building_id,
        b.name AS building_name,
        r.name,
        r.floor,
        r.rows_count,
        r.cols_count,
        COUNT(s.id)::INT AS total_seats,
        COALESCE(SUM(s.total_ports), 0)::INT AS total_ports,
        COALESCE(SUM(COALESCE(st.free_ports, s.total_ports)), 0)::INT AS free_ports,
        COUNT(*) FILTER (WHERE COALESCE(st.free_ports, s.total_ports) >= GREATEST($2, 1))::INT AS matching_seats_count,
        COUNT(*) FILTER (WHERE COALESCE(st.free_ports, s.total_ports) >= 1)::INT AS available_seats_count
      FROM rooms r
      JOIN buildings b ON b.id = r.building_id
      LEFT JOIN seats s ON s.room_id = r.id
      LEFT JOIN seat_slot_states st ON st.seat_id = s.id AND st.slot_code = $1
      ${buildingFilter}
      GROUP BY r.id, b.name, b.sort_order
      ORDER BY matching_seats_count DESC, free_ports DESC, b.sort_order ASC, r.floor ASC, r.id ASC
      `,
      params,
    );

    const filtered = onlyAvailable
      ? rows.filter((room) => room.matching_seats_count > 0)
      : rows;

    res.json({
      slot,
      minFreePorts: effectiveMin,
      rooms: filtered,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/rooms/:roomId/seats
router.get('/rooms/:roomId/seats', async (req, res, next) => {
  try {
    const { roomId } = req.params;
    const slot = normalizeSlotCode(req.query.slot ? String(req.query.slot) : '');

    const { rows: roomRows } = await query(
      `
      SELECT r.id, r.building_id, b.name AS building_name, r.name, r.floor, r.rows_count, r.cols_count
      FROM rooms r
      JOIN buildings b ON b.id = r.building_id
      WHERE r.id = $1
      `,
      [roomId],
    );

    if (roomRows.length === 0) {
      return res.status(404).json({ error: 'Không tìm thấy phòng học' });
    }

    const { rows: seats } = await query(
      `
      ${SEAT_SELECT_SQL}
      WHERE s.room_id = $1
      ORDER BY s.row_idx ASC, s.col_idx ASC
      `,
      [roomId, slot],
    );

    res.json({
      slot,
      room: roomRows[0],
      seats,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/seats/by-code/:code
router.get('/seats/by-code/:code', async (req, res, next) => {
  try {
    const code = String(req.params.code || '').trim().toUpperCase();
    const slot = normalizeSlotCode(req.query.slot ? String(req.query.slot) : '');

    const { rows } = await query(
      `
      SELECT
        s.id,
        s.room_id,
        r.name AS room_name,
        r.building_id,
        s.code,
        s.label,
        s.row_idx,
        s.col_idx,
        s.outlet_type,
        s.total_ports,
        COALESCE(st.free_ports, s.total_ports) AS free_ports,
        COALESCE(st.last_verified_at, NOW()) AS last_verified_at,
        COALESCE(st.last_updated_by, 'system') AS last_updated_by
      FROM seats s
      JOIN rooms r ON r.id = s.room_id
      LEFT JOIN seat_slot_states st ON st.seat_id = s.id AND st.slot_code = $2
      WHERE UPPER(s.code) = $1
      `,
      [code, slot],
    );

    if (rows.length === 0) {
      return res.status(404).json({ error: `Không tìm thấy mã bàn "${code}"` });
    }

    res.json({ slot, seat: rows[0] });
  } catch (err) {
    next(err);
  }
});

async function fetchSeatStateForUpdate(client, seatId, slot) {
  const { rows } = await client.query(
    `
    SELECT s.id, s.room_id, s.code, s.label, s.row_idx, s.col_idx, s.outlet_type, s.total_ports,
           COALESCE(st.free_ports, s.total_ports) AS free_ports
    FROM seats s
    LEFT JOIN seat_slot_states st ON st.seat_id = s.id AND st.slot_code = $2
    WHERE s.id = $1
    FOR UPDATE OF s
    `,
    [seatId, slot],
  );
  return rows[0] || null;
}

async function upsertSeatState(client, seatId, slot, nextFreePorts, updatedBy, actionType) {
  await client.query(
    `
    INSERT INTO seat_slot_states (seat_id, slot_code, free_ports, last_verified_at, last_updated_by)
    VALUES ($1, $2, $3, NOW(), $4)
    ON CONFLICT (seat_id, slot_code)
    DO UPDATE SET
      free_ports = EXCLUDED.free_ports,
      last_verified_at = NOW(),
      last_updated_by = EXCLUDED.last_updated_by
    `,
    [seatId, slot, nextFreePorts, updatedBy],
  );

  await client.query(
    `
    INSERT INTO seat_reports (seat_id, slot_code, action_type, reported_free_ports)
    VALUES ($1, $2, $3, $4)
    `,
    [seatId, slot, actionType, nextFreePorts],
  );

  const { rows } = await client.query(
    `
    ${SEAT_SELECT_SQL}
    WHERE s.id = $1
    `,
    [seatId, slot],
  );
  return rows[0];
}

// POST /api/seats/:seatId/checkin
router.post('/seats/:seatId/checkin', async (req, res, next) => {
  try {
    const seatId = Number.parseInt(req.params.seatId, 10);
    const slot = normalizeSlotCode(req.body?.slot);
    if (!Number.isFinite(seatId)) {
      return res.status(400).json({ error: 'ID bàn không hợp lệ' });
    }

    const result = await withTransaction(async (client) => {
      const seat = await fetchSeatStateForUpdate(client, seatId, slot);
      if (!seat) {
        return { status: 404, body: { error: 'Không tìm thấy bàn' } };
      }
      if (seat.total_ports === 0 || seat.free_ports <= 0) {
        return {
          status: 409,
          body: { error: 'Bàn này hiện không còn lỗ cắm trống' },
        };
      }

      const nextFree = seat.free_ports - 1;
      const updated = await upsertSeatState(client, seatId, slot, nextFree, 'student_checkin', 'checkin');
      return { status: 200, body: { slot, seat: updated } };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// POST /api/seats/:seatId/leave
router.post('/seats/:seatId/leave', async (req, res, next) => {
  try {
    const seatId = Number.parseInt(req.params.seatId, 10);
    const slot = normalizeSlotCode(req.body?.slot);
    if (!Number.isFinite(seatId)) {
      return res.status(400).json({ error: 'ID bàn không hợp lệ' });
    }

    const result = await withTransaction(async (client) => {
      const seat = await fetchSeatStateForUpdate(client, seatId, slot);
      if (!seat) {
        return { status: 404, body: { error: 'Không tìm thấy bàn' } };
      }
      const nextFree = Math.min(seat.total_ports, seat.free_ports + 1);
      const updated = await upsertSeatState(client, seatId, slot, nextFree, 'student_leave', 'leave');
      return { status: 200, body: { slot, seat: updated } };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// POST /api/seats/:seatId/report
router.post('/seats/:seatId/report', async (req, res, next) => {
  try {
    const seatId = Number.parseInt(req.params.seatId, 10);
    const slot = normalizeSlotCode(req.body?.slot);
    const mode = String(req.body?.mode || '');
    if (!Number.isFinite(seatId) || !['empty', 'one', 'full'].includes(mode)) {
      return res.status(400).json({ error: 'Tham số báo cáo không hợp lệ' });
    }

    const result = await withTransaction(async (client) => {
      const seat = await fetchSeatStateForUpdate(client, seatId, slot);
      if (!seat) {
        return { status: 404, body: { error: 'Không tìm thấy bàn' } };
      }

      let nextFree = 0;
      if (mode === 'empty') nextFree = seat.total_ports;
      if (mode === 'one') nextFree = Math.min(1, seat.total_ports);
      if (mode === 'full') nextFree = 0;

      const updated = await upsertSeatState(
        client,
        seatId,
        slot,
        nextFree,
        'student_report',
        `report_${mode}`,
      );
      return { status: 200, body: { slot, seat: updated } };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// POST /api/slots/reset
router.post('/slots/reset', async (req, res, next) => {
  try {
    const slot = normalizeSlotCode(req.body?.slot);
    const result = await resetSlotStates(slot, 'manual_reset');
    res.json({
      message: `Đã làm mới trạng thái ổ cắm cho ${slot}`,
      ...result,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
