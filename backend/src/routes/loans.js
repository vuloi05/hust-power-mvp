import { Router } from 'express';
import { withTransaction } from '../db.js';

const router = Router();

/**
 * Release all expired active 5-minute reservations and restore counter stock.
 */
export async function releaseExpiredReservations(client) {
  const { rows: expired } = await client.query(
    `
    SELECT id, counter_id, include_strip
    FROM reservations
    WHERE status = 'active' AND expires_at <= NOW()
    FOR UPDATE
    `,
  );

  for (const r of expired) {
    await client.query(`UPDATE reservations SET status = 'expired' WHERE id = $1`, [r.id]);
    await client.query(
      `
      UPDATE counters
      SET
        available_batteries = LEAST(total_batteries, available_batteries + 1),
        available_strips = CASE
          WHEN $2 THEN LEAST(total_strips, available_strips + 1)
          ELSE available_strips
        END
      WHERE id = $1
      `,
      [r.counter_id, r.include_strip],
    );
  }

  return expired.length;
}

/**
 * Mark active loans within 10 minutes of due_at as reminder_sent = true.
 */
export async function markDueSoonReminders(client) {
  const { rowCount } = await client.query(
    `
    UPDATE loans
    SET reminder_sent = TRUE
    WHERE status = 'active'
      AND reminder_sent = FALSE
      AND due_at <= NOW() + INTERVAL '10 minutes'
    `,
  );
  return rowCount;
}

function buildSuggestedCounter(counter, countersById) {
  if (counter.available_batteries > 0) {
    return null;
  }
  const nearby = Array.isArray(counter.nearby_counters) ? counter.nearby_counters : [];
  for (const item of nearby) {
    const candidate = countersById.get(item.id);
    if (candidate && candidate.available_batteries > 0) {
      return {
        id: candidate.id,
        name: candidate.name,
        building_id: candidate.building_id,
        available_batteries: candidate.available_batteries,
        total_batteries: candidate.total_batteries,
        available_strips: candidate.available_strips,
        walkMinutes: item.walkMinutes,
      };
    }
  }
  return null;
}

async function fetchCountersWithSuggestions(client) {
  const { rows: counters } = await client.query(
    `
    SELECT c.*, b.sort_order
    FROM counters c
    JOIN buildings b ON b.id = c.building_id
    ORDER BY b.sort_order ASC
    `,
  );
  const byId = new Map(counters.map((c) => [c.id, c]));
  return counters.map((c) => ({
    ...c,
    suggestedCounter: buildSuggestedCounter(c, byId),
  }));
}

function normalizeStudentId(raw) {
  return String(raw || '').trim().toUpperCase();
}

// GET /api/counters
router.get('/counters', async (_req, res, next) => {
  try {
    const counters = await withTransaction(async (client) => {
      await releaseExpiredReservations(client);
      return fetchCountersWithSuggestions(client);
    });
    res.json({ counters });
  } catch (err) {
    next(err);
  }
});

// GET /api/reservations/active?studentId=...
router.get('/reservations/active', async (req, res, next) => {
  try {
    const studentId = normalizeStudentId(req.query.studentId);
    if (!studentId) {
      return res.json({ reservation: null });
    }

    const reservation = await withTransaction(async (client) => {
      await releaseExpiredReservations(client);
      const { rows } = await client.query(
        `
        SELECT
          r.*,
          c.name AS counter_name,
          c.location_note,
          GREATEST(0, EXTRACT(EPOCH FROM (r.expires_at - NOW()))::INT) AS remaining_seconds
        FROM reservations r
        JOIN counters c ON c.id = r.counter_id
        WHERE r.student_id = $1 AND r.status = 'active'
        ORDER BY r.created_at DESC
        LIMIT 1
        `,
        [studentId],
      );
      return rows[0] || null;
    });

    res.json({ reservation });
  } catch (err) {
    next(err);
  }
});

// POST /api/reservations
router.post('/reservations', async (req, res, next) => {
  try {
    const counterId = String(req.body?.counterId || '').trim();
    const studentId = normalizeStudentId(req.body?.studentId);
    const includeStrip = Boolean(req.body?.includeStrip);
    const batteryPercent = Number.isFinite(Number(req.body?.batteryPercent))
      ? Number(req.body.batteryPercent)
      : 12;

    if (!counterId || !studentId) {
      return res.status(400).json({ error: 'Vui lòng nhập MSSV và chọn quầy pin' });
    }

    const result = await withTransaction(async (client) => {
      await releaseExpiredReservations(client);

      const { rows: existingLoans } = await client.query(
        `SELECT id FROM loans WHERE student_id = $1 AND status = 'active' LIMIT 1`,
        [studentId],
      );
      if (existingLoans.length > 0) {
        return {
          status: 409,
          body: { error: `MSSV ${studentId} đang mượn 1 pin, vui lòng trả trước khi giữ chỗ mới.` },
        };
      }

      const { rows: existingRes } = await client.query(
        `SELECT id FROM reservations WHERE student_id = $1 AND status = 'active' LIMIT 1`,
        [studentId],
      );
      if (existingRes.length > 0) {
        return {
          status: 409,
          body: { error: `MSSV ${studentId} đã có lượt giữ chỗ đang hoạt động.` },
        };
      }

      const { rows: counterRows } = await client.query(
        `SELECT * FROM counters WHERE id = $1 FOR UPDATE`,
        [counterId],
      );
      const counter = counterRows[0];
      if (!counter) {
        return { status: 404, body: { error: 'Không tìm thấy quầy pin' } };
      }

      if (counter.available_batteries < 1) {
        const all = await fetchCountersWithSuggestions(client);
        const enriched = all.find((c) => c.id === counterId);
        return {
          status: 409,
          body: {
            error: `${counter.name} đã hết pin 100W`,
            suggestedCounter: enriched?.suggestedCounter || null,
          },
        };
      }

      if (includeStrip && counter.available_strips < 1) {
        return {
          status: 409,
          body: { error: `${counter.name} hiện đã hết ổ nối dài đi kèm` },
        };
      }

      await client.query(
        `
        UPDATE counters
        SET
          available_batteries = available_batteries - 1,
          available_strips = CASE WHEN $2 THEN available_strips - 1 ELSE available_strips END
        WHERE id = $1
        `,
        [counterId, includeStrip],
      );

      const { rows: inserted } = await client.query(
        `
        INSERT INTO reservations (counter_id, student_id, include_strip, battery_percent, expires_at)
        VALUES ($1, $2, $3, $4, NOW() + INTERVAL '5 minutes')
        RETURNING *, GREATEST(0, EXTRACT(EPOCH FROM (expires_at - NOW()))::INT) AS remaining_seconds
        `,
        [counterId, studentId, includeStrip, batteryPercent],
      );

      return {
        status: 201,
        body: {
          reservation: {
            ...inserted[0],
            counter_name: counter.name,
            location_note: counter.location_note,
          },
        },
      };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/reservations/:id
router.delete('/reservations/:id', async (req, res, next) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ error: 'ID giữ chỗ không hợp lệ' });
    }

    const result = await withTransaction(async (client) => {
      await releaseExpiredReservations(client);
      const { rows } = await client.query(
        `SELECT * FROM reservations WHERE id = $1 AND status = 'active' FOR UPDATE`,
        [id],
      );
      if (rows.length === 0) {
        return { status: 404, body: { error: 'Lượt giữ chỗ không còn hiệu lực' } };
      }

      const r = rows[0];
      await client.query(`UPDATE reservations SET status = 'cancelled' WHERE id = $1`, [id]);
      await client.query(
        `
        UPDATE counters
        SET
          available_batteries = LEAST(total_batteries, available_batteries + 1),
          available_strips = CASE
            WHEN $2 THEN LEAST(total_strips, available_strips + 1)
            ELSE available_strips
          END
        WHERE id = $1
        `,
        [r.counter_id, r.include_strip],
      );
      return { status: 200, body: { message: 'Đã hủy giữ chỗ 5 phút' } };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// POST /api/loans/borrow
router.post('/loans/borrow', async (req, res, next) => {
  try {
    const counterId = String(req.body?.counterId || '').trim();
    const studentId = normalizeStudentId(req.body?.studentId);
    const requestedStrip = Boolean(req.body?.includeStrip);

    if (!counterId || !studentId) {
      return res.status(400).json({ error: 'Vui lòng nhập hoặc quét mã QR thẻ sinh viên (MSSV) và chọn quầy' });
    }

    const result = await withTransaction(async (client) => {
      await releaseExpiredReservations(client);

      const { rows: existingLoans } = await client.query(
        `SELECT id, battery_code, counter_id FROM loans WHERE student_id = $1 AND status = 'active' LIMIT 1`,
        [studentId],
      );
      if (existingLoans.length > 0) {
        return {
          status: 409,
          body: {
            error: `MSSV ${studentId} đang mượn pin (${existingLoans[0].battery_code}). Mỗi sinh viên chỉ được mượn 1 bộ tại một thời điểm.`,
          },
        };
      }

      const { rows: counterRows } = await client.query(
        `SELECT * FROM counters WHERE id = $1 FOR UPDATE`,
        [counterId],
      );
      const counter = counterRows[0];
      if (!counter) {
        return { status: 404, body: { error: 'Không tìm thấy quầy pin' } };
      }

      const { rows: activeResRows } = await client.query(
        `SELECT * FROM reservations WHERE student_id = $1 AND status = 'active' FOR UPDATE`,
        [studentId],
      );
      const activeRes = activeResRows[0] || null;
      let finalIncludeStrip = requestedStrip;

      if (activeRes && activeRes.counter_id === counterId) {
        // Convert existing 5-min reservation at the same counter without double-decrementing battery
        finalIncludeStrip = activeRes.include_strip || requestedStrip;
        if (!activeRes.include_strip && finalIncludeStrip) {
          if (counter.available_strips < 1) {
            return { status: 409, body: { error: `${counter.name} đã hết ổ nối dài đi kèm` } };
          }
          await client.query(
            `UPDATE counters SET available_strips = available_strips - 1 WHERE id = $1`,
            [counterId],
          );
        }
        await client.query(`UPDATE reservations SET status = 'converted' WHERE id = $1`, [activeRes.id]);
      } else {
        if (activeRes) {
          // Cancel reservation at another counter and restore its stock first
          await client.query(`UPDATE reservations SET status = 'cancelled' WHERE id = $1`, [activeRes.id]);
          await client.query(
            `
            UPDATE counters
            SET
              available_batteries = LEAST(total_batteries, available_batteries + 1),
              available_strips = CASE
                WHEN $2 THEN LEAST(total_strips, available_strips + 1)
                ELSE available_strips
              END
            WHERE id = $1
            `,
            [activeRes.counter_id, activeRes.include_strip],
          );
        }

        if (counter.available_batteries < 1) {
          const all = await fetchCountersWithSuggestions(client);
          const enriched = all.find((c) => c.id === counterId);
          return {
            status: 409,
            body: {
              error: `${counter.name} đã hết pin 100W`,
              suggestedCounter: enriched?.suggestedCounter || null,
            },
          };
        }
        if (finalIncludeStrip && counter.available_strips < 1) {
          return { status: 409, body: { error: `${counter.name} hiện hết ổ nối dài` } };
        }

        await client.query(
          `
          UPDATE counters
          SET
            available_batteries = available_batteries - 1,
            available_strips = CASE WHEN $2 THEN available_strips - 1 ELSE available_strips END
          WHERE id = $1
          `,
          [counterId, finalIncludeStrip],
        );
      }

      const suffix = String(Math.floor(10 + Math.random() * 89));
      const batteryCode = `PB100-${counter.building_id}-${suffix}`;

      const { rows: inserted } = await client.query(
        `
        INSERT INTO loans (counter_id, student_id, battery_code, include_strip, due_at)
        VALUES ($1, $2, $3, $4, NOW() + INTERVAL '2 hours')
        RETURNING *, GREATEST(0, EXTRACT(EPOCH FROM (due_at - NOW()))::INT) AS remaining_seconds
        `,
        [counterId, studentId, batteryCode, finalIncludeStrip],
      );

      return {
        status: 201,
        body: {
          message: `Đã quét QR & cho mượn pin ${batteryCode} thành công!`,
          loan: {
            ...inserted[0],
            counter_name: counter.name,
            cable_info: counter.cable_info,
            power_spec: counter.power_spec,
          },
        },
      };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// POST /api/loans/return
router.post('/loans/return', async (req, res, next) => {
  try {
    const studentId = normalizeStudentId(req.body?.studentId);
    const loanId = req.body?.loanId ? Number.parseInt(String(req.body.loanId), 10) : null;

    if (!studentId && !Number.isFinite(loanId)) {
      return res.status(400).json({ error: 'Vui lòng cung cấp MSSV hoặc mã lượt mượn để trả pin' });
    }

    const result = await withTransaction(async (client) => {
      const { rows } = Number.isFinite(loanId)
        ? await client.query(`SELECT * FROM loans WHERE id = $1 AND status = 'active' FOR UPDATE`, [loanId])
        : await client.query(
            `SELECT * FROM loans WHERE student_id = $1 AND status = 'active' ORDER BY borrowed_at DESC LIMIT 1 FOR UPDATE`,
            [studentId],
          );

      if (rows.length === 0) {
        return {
          status: 404,
          body: { error: `Không tìm thấy lượt mượn pin đang hoạt động cho ${studentId || 'ID này'}` },
        };
      }

      const loan = rows[0];
      const { rows: updated } = await client.query(
        `
        UPDATE loans
        SET status = 'returned', returned_at = NOW()
        WHERE id = $1
        RETURNING *
        `,
        [loan.id],
      );

      await client.query(
        `
        UPDATE counters
        SET
          available_batteries = LEAST(total_batteries, available_batteries + 1),
          available_strips = CASE
            WHEN $2 THEN LEAST(total_strips, available_strips + 1)
            ELSE available_strips
          END
        WHERE id = $1
        `,
        [loan.counter_id, loan.include_strip],
      );

      const { rows: counterRows } = await client.query(`SELECT name FROM counters WHERE id = $1`, [
        loan.counter_id,
      ]);

      return {
        status: 200,
        body: {
          message: `Đã trả pin ${loan.battery_code} thành công tại ${counterRows[0]?.name || loan.counter_id}!`,
          loan: {
            ...updated[0],
            counter_name: counterRows[0]?.name || loan.counter_id,
          },
        },
      };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// GET /api/loans/active?studentId=...
router.get('/loans/active', async (req, res, next) => {
  try {
    const studentId = normalizeStudentId(req.query.studentId);
    if (!studentId) {
      return res.json({ activeLoan: null, activeReservation: null, history: [] });
    }

    const data = await withTransaction(async (client) => {
      await releaseExpiredReservations(client);
      await markDueSoonReminders(client);

      const { rows: loanRows } = await client.query(
        `
        SELECT
          l.*,
          c.name AS counter_name,
          c.location_note,
          c.available_batteries AS counter_available_batteries,
          c.cable_info,
          c.power_spec,
          GREATEST(0, EXTRACT(EPOCH FROM (l.due_at - NOW()))::INT) AS remaining_seconds
        FROM loans l
        JOIN counters c ON c.id = l.counter_id
        WHERE l.student_id = $1 AND l.status = 'active'
        ORDER BY l.borrowed_at DESC
        LIMIT 1
        `,
        [studentId],
      );

      const activeLoan = loanRows[0]
        ? {
            ...loanRows[0],
            reminder_due: loanRows[0].remaining_seconds <= 600,
            max_extend_remaining: Math.max(0, 60 - loanRows[0].extended_minutes),
            can_extend:
              loanRows[0].counter_available_batteries >= 1 && loanRows[0].extended_minutes < 60,
          }
        : null;

      const { rows: resRows } = await client.query(
        `
        SELECT
          r.*,
          c.name AS counter_name,
          c.location_note,
          GREATEST(0, EXTRACT(EPOCH FROM (r.expires_at - NOW()))::INT) AS remaining_seconds
        FROM reservations r
        JOIN counters c ON c.id = r.counter_id
        WHERE r.student_id = $1 AND r.status = 'active'
        ORDER BY r.created_at DESC
        LIMIT 1
        `,
        [studentId],
      );

      const { rows: history } = await client.query(
        `
        SELECT l.*, c.name AS counter_name
        FROM loans l
        JOIN counters c ON c.id = l.counter_id
        WHERE l.student_id = $1 AND l.status = 'returned'
        ORDER BY l.returned_at DESC
        LIMIT 5
        `,
        [studentId],
      );

      return {
        activeLoan,
        activeReservation: resRows[0] || null,
        history,
      };
    });

    res.json(data);
  } catch (err) {
    next(err);
  }
});

// POST /api/loans/:id/extend
router.post('/loans/:id/extend', async (req, res, next) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    const minutes = Number.parseInt(String(req.body?.minutes || '30'), 10);

    if (!Number.isFinite(id) || ![30, 60].includes(minutes)) {
      return res.status(400).json({ error: 'Chỉ hỗ trợ gia hạn 30 hoặc 60 phút' });
    }

    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `SELECT * FROM loans WHERE id = $1 AND status = 'active' FOR UPDATE`,
        [id],
      );
      if (rows.length === 0) {
        return { status: 404, body: { error: 'Không tìm thấy lượt mượn đang hoạt động' } };
      }

      const loan = rows[0];
      if (loan.extended_minutes + minutes > 60) {
        return {
          status: 409,
          body: {
            error: `Tổng thời gian gia hạn tối đa là 60 phút (đã gia hạn ${loan.extended_minutes} phút)`,
          },
        };
      }

      const { rows: counterRows } = await client.query(
        `SELECT name, available_batteries FROM counters WHERE id = $1`,
        [loan.counter_id],
      );
      const counter = counterRows[0];
      if (!counter || counter.available_batteries < 1) {
        return {
          status: 409,
          body: {
            error: `${counter?.name || 'Quầy'} hiện không còn dư pin nên chưa thể duyệt gia hạn`,
          },
        };
      }

      const { rows: updated } = await client.query(
        `
        UPDATE loans
        SET
          due_at = due_at + ($2 || ' minutes')::INTERVAL,
          extended_minutes = extended_minutes + $2,
          reminder_sent = CASE
            WHEN (due_at + ($2 || ' minutes')::INTERVAL) > NOW() + INTERVAL '10 minutes' THEN FALSE
            ELSE reminder_sent
          END
        WHERE id = $1
        RETURNING *, GREATEST(0, EXTRACT(EPOCH FROM (due_at - NOW()))::INT) AS remaining_seconds
        `,
        [id, minutes],
      );

      return {
        status: 200,
        body: {
          message: `Đã gia hạn thêm ${minutes} phút thành công!`,
          loan: {
            ...updated[0],
            counter_name: counter.name,
            counter_available_batteries: counter.available_batteries,
            reminder_due: updated[0].remaining_seconds <= 600,
            max_extend_remaining: Math.max(0, 60 - updated[0].extended_minutes),
            can_extend: counter.available_batteries >= 1 && updated[0].extended_minutes < 60,
          },
        },
      };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

// POST /api/loans/:id/demo-fast-forward
router.post('/loans/:id/demo-fast-forward', async (req, res, next) => {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ error: 'ID lượt mượn không hợp lệ' });
    }

    const result = await withTransaction(async (client) => {
      const { rows } = await client.query(
        `
        UPDATE loans
        SET due_at = NOW() + INTERVAL '9 minutes 30 seconds', reminder_sent = TRUE
        WHERE id = $1 AND status = 'active'
        RETURNING *, GREATEST(0, EXTRACT(EPOCH FROM (due_at - NOW()))::INT) AS remaining_seconds
        `,
        [id],
      );
      if (rows.length === 0) {
        return { status: 404, body: { error: 'Không tìm thấy lượt mượn đang hoạt động' } };
      }
      return {
        status: 200,
        body: {
          message: 'Đã tua nhanh đến mốc còn 9 phút 30 giây để kiểm thử nhắc trả!',
          loan: rows[0],
        },
      };
    });

    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

export default router;
