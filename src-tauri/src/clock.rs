use chrono::{DateTime, Local, NaiveDate};

pub trait Clock: Send + Sync {
    fn today(&self) -> NaiveDate;
    fn now(&self) -> DateTime<Local>;
}

pub struct SystemClock;

impl Clock for SystemClock {
    fn today(&self) -> NaiveDate {
        Local::now().date_naive()
    }
    fn now(&self) -> DateTime<Local> {
        Local::now()
    }
}

#[cfg(test)]
pub struct MockClock {
    date: std::sync::Mutex<NaiveDate>,
}

#[cfg(test)]
impl MockClock {
    pub fn new(date: NaiveDate) -> Self {
        Self {
            date: std::sync::Mutex::new(date),
        }
    }
    pub fn set(&self, date: NaiveDate) {
        *self.date.lock().unwrap() = date;
    }
}

#[cfg(test)]
impl Clock for MockClock {
    fn today(&self) -> NaiveDate {
        *self.date.lock().unwrap()
    }
    fn now(&self) -> DateTime<Local> {
        let d = *self.date.lock().unwrap();
        d.and_hms_opt(0, 0, 0)
            .unwrap()
            .and_local_timezone(Local)
            .unwrap()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn system_clock_today_matches_local() {
        let before = Local::now().date_naive();
        let got = SystemClock.today();
        let after = Local::now().date_naive();
        assert!(
            got == before || got == after,
            "today() drifted: {got} not in [{before}, {after}]"
        );
    }

    #[test]
    fn mock_clock_returns_fixed_date() {
        let d = NaiveDate::from_ymd_opt(2026, 4, 23).unwrap();
        let clock = MockClock::new(d);
        assert_eq!(clock.today(), d);
        assert_eq!(clock.now().date_naive(), d);
    }
}
