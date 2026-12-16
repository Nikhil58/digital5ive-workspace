// Date helpers. All dates are LOCAL calendar dates in YYYY-MM-DD form.
// (toISOString() returns UTC and shows the wrong day for users east/west of UTC.)

export const toLocalISO = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const getTodayISO = () => toLocalISO(new Date());

export const getOffsetDateISO = (offsetDays) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return toLocalISO(d);
};

export const getMonthISO = (d = new Date()) => toLocalISO(d).slice(0, 7);

// Whole-day difference between two ISO dates (b - a), DST safe.
export const diffDays = (aISO, bISO) => {
  const [ay, am, ad] = aISO.split('-').map(Number);
  const [by, bm, bd] = bISO.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
};
