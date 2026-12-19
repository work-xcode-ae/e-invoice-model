// Calendar days as the user sees them. (toISOString gives the UTC day, which is yesterday in the UAE until 4 am.)
const two = (n) => String(n).padStart(2, '0');
const at = (d) => (d instanceof Date ? d : new Date(d));
export const dayOf = (x = new Date()) => { const d = at(x); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
export const monthOf = (d = new Date()) => dayOf(d).slice(0, 7);
