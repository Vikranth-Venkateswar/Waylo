import { useState } from 'react';
import { addDays, day, plural, todayIst, weekday } from '../format';
import type { ScheduleDay } from '../types';
import { Button, Field } from '../ui';

export const MAX_DATES = 366;
export const MAX_TIMES = 12;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const WEEKDAYS: [number, string][] = [
  [1, 'Mon'],
  [2, 'Tue'],
  [3, 'Wed'],
  [4, 'Thu'],
  [5, 'Fri'],
  [6, 'Sat'],
  [0, 'Sun'],
];

/** Adds slots to a schedule; keeps dates sorted and times unique and sorted. */
export function mergeSlots(schedule: ScheduleDay[], add: ScheduleDay[]): ScheduleDay[] {
  const map = new Map(schedule.map((d) => [d.date, new Set(d.times)]));
  for (const d of add) {
    const set = map.get(d.date) ?? new Set<string>();
    for (const t of d.times) set.add(t);
    map.set(d.date, set);
  }
  return [...map.entries()]
    .filter(([, t]) => t.size > 0)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, t]) => ({ date, times: [...t].sort() }));
}

export function scheduleProblem(schedule: ScheduleDay[]): string | null {
  if (schedule.length > MAX_DATES) return `Up to ${MAX_DATES} dates can be scheduled. Remove some (past dates first).`;
  const crowded = schedule.find((d) => d.times.length > MAX_TIMES);
  if (crowded) return `${day(crowded.date)} has ${crowded.times.length} time slots; the limit is ${MAX_TIMES} per date.`;
  return null;
}

function TimesInput({ times, onChange, label }: { times: string[]; onChange: (t: string[]) => void; label: string }) {
  const [draft, setDraft] = useState('09:00');
  const add = () => {
    if (TIME_RE.test(draft) && !times.includes(draft) && times.length < MAX_TIMES) onChange([...times, draft].sort());
  };
  return (
    <div className="times-input">
      <div className="row nowrap">
        <input type="time" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label={label} />
        <Button small onClick={add} disabled={!TIME_RE.test(draft) || times.includes(draft) || times.length >= MAX_TIMES}>
          Add time
        </Button>
      </div>
      {times.length > 0 && (
        <ul className="chips">
          {times.map((t) => (
            <li key={t} className="chip">
              <span>{t}</span>
              <button type="button" aria-label={`Remove ${t}`} onClick={() => onChange(times.filter((x) => x !== t))}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Repeats chosen times on chosen weekdays for a number of weeks. */
function RepeatHelper({ onAdd }: { onAdd: (days: ScheduleDay[]) => void }) {
  const today = todayIst();
  const [from, setFrom] = useState(today);
  const [weeks, setWeeks] = useState('4');
  const [days, setDays] = useState<number[]>([6, 0]);
  const [times, setTimes] = useState<string[]>(['09:00']);
  const n = Number.parseInt(weeks, 10);
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(from) && Number.isInteger(n) && n >= 1 && n <= 52 && days.length > 0 && times.length > 0;

  const dates = (): string[] => {
    if (!valid) return [];
    const start = from < today ? today : from;
    const out: string[] = [];
    for (let i = 0; i < n * 7; i++) {
      const d = addDays(start, i);
      if (days.includes(weekday(d))) out.push(d);
    }
    return out;
  };
  const preview = dates();

  return (
    <div className="repeat">
      <h3>Repeat weekly</h3>
      <div className="form-grid">
        <Field label="Starting from">
          <input type="date" value={from} min={today} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="For how many weeks" hint="1 to 52">
          <input inputMode="numeric" value={weeks} onChange={(e) => setWeeks(e.target.value.replace(/\D/g, ''))} maxLength={2} />
        </Field>
      </div>
      <fieldset className="weekdays">
        <legend className="field-label">On these days</legend>
        {WEEKDAYS.map(([d, label]) => (
          <label key={d} className={days.includes(d) ? 'weekday on' : 'weekday'}>
            <input type="checkbox" checked={days.includes(d)} onChange={(e) => setDays((list) => (e.target.checked ? [...list, d] : list.filter((x) => x !== d)))} />
            {label}
          </label>
        ))}
      </fieldset>
      <div className="field">
        <span className="field-label">At these times</span>
        <TimesInput times={times} onChange={setTimes} label="Time to repeat" />
      </div>
      <div className="row between">
        <span className="muted small">{valid ? `Adds ${plural(times.length * preview.length, 'slot')} on ${plural(preview.length, 'date')}.` : 'Choose at least one day and one time.'}</span>
        <Button small kind="primary" disabled={!valid || preview.length === 0} onClick={() => onAdd(preview.map((date) => ({ date, times })))}>
          Add to schedule
        </Button>
      </div>
    </div>
  );
}

export function ScheduleEditor({ value, onChange }: { value: ScheduleDay[]; onChange: (s: ScheduleDay[]) => void }) {
  const today = todayIst();
  const [date, setDate] = useState('');
  const [time, setTime] = useState('09:00');
  const [showPast, setShowPast] = useState(false);
  const [showRepeat, setShowRepeat] = useState(false);
  const past = value.filter((d) => d.date < today);
  const upcoming = value.filter((d) => d.date >= today);
  const shown = showPast ? value : upcoming;
  const slotCount = upcoming.reduce((n, d) => n + d.times.length, 0);
  const problem = scheduleProblem(value);

  const setTimes = (d: string, times: string[]) => onChange(times.length ? value.map((x) => (x.date === d ? { ...x, times } : x)) : value.filter((x) => x.date !== d));
  const canAddOne = /^\d{4}-\d{2}-\d{2}$/.test(date) && TIME_RE.test(time);

  return (
    <div className="schedule">
      <div className="row between">
        <div>
          <span className="field-label">Schedule</span>
          <div className="muted small">{upcoming.length ? `${plural(upcoming.length, 'upcoming date')}, ${plural(slotCount, 'time slot')}.` : 'No upcoming dates. Guests can only book the dates and times you add here.'}</div>
        </div>
        <Button small onClick={() => setShowRepeat((s) => !s)}>
          {showRepeat ? 'Hide weekly helper' : 'Repeat weekly…'}
        </Button>
      </div>

      {showRepeat && (
        <RepeatHelper
          onAdd={(days) => {
            onChange(mergeSlots(value, days));
            setShowRepeat(false);
          }}
        />
      )}

      <div className="add-slot">
        <Field label="Date">
          <input type="date" value={date} min={today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Time">
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
        <Button
          disabled={!canAddOne}
          onClick={() => {
            onChange(mergeSlots(value, [{ date, times: [time] }]));
          }}
        >
          Add slot
        </Button>
      </div>

      {past.length > 0 && (
        <div className="row between past-bar">
          <span className="muted small">{plural(past.length, 'past date')} in this schedule.</span>
          <span className="row">
            <Button small kind="ghost" onClick={() => setShowPast((s) => !s)}>
              {showPast ? 'Hide past dates' : 'Show past dates'}
            </Button>
            <Button small onClick={() => onChange(value.filter((d) => d.date >= today))}>
              Remove past dates
            </Button>
          </span>
        </div>
      )}

      {shown.length > 0 && (
        <ul className="schedule-days">
          {shown.map((d) => (
            <li key={d.date} className={d.date < today ? 'schedule-day past' : 'schedule-day'}>
              <div className="schedule-date">
                <strong>{day(d.date, true)}</strong>
                {d.date < today && <span className="muted small"> (past)</span>}
              </div>
              <ul className="chips">
                {d.times.map((t) => (
                  <li key={t} className="chip">
                    <span>{t}</span>
                    <button type="button" aria-label={`Remove ${t} on ${d.date}`} onClick={() => setTimes(d.date, d.times.filter((x) => x !== t))}>
                      ×
                    </button>
                  </li>
                ))}
              </ul>
              <Button small kind="ghost" onClick={() => onChange(value.filter((x) => x.date !== d.date))}>
                Remove date
              </Button>
            </li>
          ))}
        </ul>
      )}
      {problem && <p className="field-error">{problem}</p>}
      <p className="field-hint">Times are Indian time. Removing a slot does not cancel bookings already made for it.</p>
    </div>
  );
}
