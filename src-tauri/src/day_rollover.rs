//! Day-rollover detection. Pure logic (no tokio, no Tauri) so it can be
//! exercised under cargo test with a MockClock.
//!
//! INVARIANT: emit at most once per calendar day. After a long sleep that
//! crosses multiple days, emit only once for the new "current" day.

use chrono::NaiveDate;
use std::sync::Mutex;

use crate::clock::Clock;

/// Inspect the clock; if `today > *last_rolled`, update `last_rolled` and
/// return `Some(new_date)` so the caller can emit `day:rolled`. Otherwise
/// return `None`.
///
/// `last_rolled` is held behind a Mutex because the rollover task is the
/// only writer but other code may read it (e.g. for diagnostics).
pub fn check_rollover(
    clock: &dyn Clock,
    last_rolled: &Mutex<NaiveDate>,
) -> Option<NaiveDate> {
    let today = clock.today();
    let mut guard = match last_rolled.lock() {
        Ok(g) => g,
        Err(e) => {
            eprintln!("[day_rollover] last_rolled mutex poisoned: {e}");
            return None;
        }
    };
    if today > *guard {
        *guard = today;
        Some(today)
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::clock::MockClock;
    use std::sync::Mutex;

    fn d(y: i32, m: u32, day: u32) -> NaiveDate {
        NaiveDate::from_ymd_opt(y, m, day).unwrap()
    }

    #[test]
    fn returns_none_when_date_unchanged() {
        let clock = MockClock::new(d(2026, 4, 24));
        let last = Mutex::new(d(2026, 4, 24));
        assert_eq!(check_rollover(&clock, &last), None);
    }

    #[test]
    fn returns_new_date_on_first_rollover() {
        let clock = MockClock::new(d(2026, 4, 25));
        let last = Mutex::new(d(2026, 4, 24));
        assert_eq!(check_rollover(&clock, &last), Some(d(2026, 4, 25)));
        assert_eq!(*last.lock().unwrap(), d(2026, 4, 25));
    }

    #[test]
    fn second_call_same_day_returns_none() {
        let clock = MockClock::new(d(2026, 4, 25));
        let last = Mutex::new(d(2026, 4, 24));
        assert_eq!(check_rollover(&clock, &last), Some(d(2026, 4, 25)));
        assert_eq!(check_rollover(&clock, &last), None);
    }

    #[test]
    fn long_sleep_emits_only_once_for_target_day() {
        // Sim: last_rolled = D-3, wake up on D-0 → emit only D-0, not 3 days.
        let clock = MockClock::new(d(2026, 4, 27));
        let last = Mutex::new(d(2026, 4, 24));
        assert_eq!(check_rollover(&clock, &last), Some(d(2026, 4, 27)));
        // Subsequent ticks same day → no further emits.
        assert_eq!(check_rollover(&clock, &last), None);
        assert_eq!(check_rollover(&clock, &last), None);
    }

    #[test]
    fn advancing_clock_after_emit_triggers_again() {
        let clock = MockClock::new(d(2026, 4, 25));
        let last = Mutex::new(d(2026, 4, 24));
        assert_eq!(check_rollover(&clock, &last), Some(d(2026, 4, 25)));
        clock.set(d(2026, 4, 26));
        assert_eq!(check_rollover(&clock, &last), Some(d(2026, 4, 26)));
    }

    #[test]
    fn clock_going_backwards_returns_none() {
        // Edge: if the clock somehow reports an earlier date than last_rolled
        // (e.g. user manually adjusts system time backward), do not re-emit.
        let clock = MockClock::new(d(2026, 4, 24));
        let last = Mutex::new(d(2026, 4, 25));
        assert_eq!(check_rollover(&clock, &last), None);
        // last_rolled stays unchanged
        assert_eq!(*last.lock().unwrap(), d(2026, 4, 25));
    }
}
