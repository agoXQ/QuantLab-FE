import { useQuery } from '@tanstack/react-query';
import dayjs, { type Dayjs } from 'dayjs';
import { useState } from 'react';
import { marketApi } from '@/api/market';

const shanghai = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' });
const format = 'YYYY-MM-DD';

export function useScreenDate(imported: string | null) {
  const today = shanghai.format(new Date());
  // Cache all available months together so switching panels cannot race a selection.
  const calendar = useQuery({
    queryKey: ['screen-calendar', today],
    queryFn: async () => {
      const rows = await marketApi.getCalendar({ start_date: '', end_date: today });
      const open = new Set<string>();
      let latest = '';
      for (const row of rows) {
        const day = row.trade_date ?? row.tradeDate;
        if (!day || !(row.is_open ?? row.isOpen) || day > today ||
            !/^\d{4}-\d{2}-\d{2}$/.test(day) || dayjs(day).format(format) !== day) continue;
        open.add(day);
        if (day > latest) latest = day;
      }
      if (!latest) throw new Error('无法确认交易日');
      return { open, latest };
    },
    staleTime: 300_000,
    retry: false,
  });
  // undefined means untouched. Clearing the field must never reapply the default.
  const [choice, setChoice] = useState<string>();
  const [invalidText, setInvalidText] = useState(false);
  const selected = choice ?? imported ?? calendar.data?.latest;
  const allowed = (key: string) => !!calendar.data?.open.has(key);
  const value = selected && allowed(selected) ? dayjs(selected) : null;
  const valid = !!value && !invalidText && !calendar.isError;
  function change(date: Dayjs | null) {
    setInvalidText(false);
    setChoice(date?.format(format) ?? '');
  }
  function reject(day: string) {
    setChoice(current => (current ?? imported ?? calendar.data?.latest) === day ? '' : current);
    void calendar.refetch();
  }
  return {
    value, valid, change, reject, calendar,
    disabledDate: (date: Dayjs) => !allowed(date.format(format)),
    edit: (text: string) => setInvalidText(!allowed(text) || text !== selected),
  };
}
