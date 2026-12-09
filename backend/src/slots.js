export const HUST_SLOTS = [
  {
    code: 'KIP1',
    label: 'Kíp 1 (06:45–09:15)',
    startMinutes: 6 * 60 + 45,
    endMinutes: 9 * 60 + 15,
  },
  {
    code: 'KIP2',
    label: 'Kíp 2 (09:25–11:55)',
    startMinutes: 9 * 60 + 25,
    endMinutes: 11 * 60 + 55,
  },
  {
    code: 'KIP3',
    label: 'Kíp 3 (12:30–15:00)',
    startMinutes: 12 * 60 + 30,
    endMinutes: 15 * 60,
  },
  {
    code: 'KIP4',
    label: 'Kíp 4 (15:10–17:40)',
    startMinutes: 15 * 60 + 10,
    endMinutes: 17 * 60 + 40,
  },
  {
    code: 'EVENING',
    label: 'Tự học tối (17:45–21:30)',
    startMinutes: 17 * 60 + 45,
    endMinutes: 21 * 60 + 30,
  },
];

const VALID_SLOT_CODES = new Set(HUST_SLOTS.map((s) => s.code));
const lastResetDateBySlot = new Map();

/**
 * Extract date string (YYYY-MM-DD) and minutes since midnight in Asia/Ho_Chi_Minh.
 */
export function getHoChiMinhTimeParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hour = Number(map.hour) % 24;
  const minute = Number(map.minute);
  const dateKey = `${map.year}-${map.month}-${map.day}`;

  return {
    dateKey,
    minutesSinceMidnight: hour * 60 + minute,
  };
}

/**
 * Determine the active or nearest upcoming HUST class slot in Asia/Ho_Chi_Minh.
 */
export function getCurrentSlotCode(date = new Date()) {
  const { minutesSinceMidnight } = getHoChiMinhTimeParts(date);

  for (const slot of HUST_SLOTS) {
    if (minutesSinceMidnight >= slot.startMinutes && minutesSinceMidnight <= slot.endMinutes) {
      return slot.code;
    }
  }

  for (const slot of HUST_SLOTS) {
    if (minutesSinceMidnight < slot.startMinutes) {
      return slot.code;
    }
  }

  return 'EVENING';
}

export function normalizeSlotCode(rawSlot) {
  if (rawSlot && VALID_SLOT_CODES.has(rawSlot)) {
    return rawSlot;
  }
  return getCurrentSlotCode();
}

/**
 * Return a slot code that has just ended today (within 5 minutes past endMinutes)
 * and has not been auto-reset yet today, or null.
 */
export function getEndedSlotCodeIfBoundary(date = new Date()) {
  const { dateKey, minutesSinceMidnight } = getHoChiMinhTimeParts(date);

  for (const slot of HUST_SLOTS) {
    const minutesPastEnd = minutesSinceMidnight - slot.endMinutes;
    if (minutesPastEnd >= 0 && minutesPastEnd <= 5) {
      if (lastResetDateBySlot.get(slot.code) !== dateKey) {
        lastResetDateBySlot.set(slot.code, dateKey);
        return slot.code;
      }
    }
  }
  return null;
}
