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
    pub date: NaiveDate,
}

#[cfg(test)]
impl MockClock {
    pub fn new(date: NaiveDate) -> Self {
        Self { date }
    }
}

#[cfg(test)]
impl Clock for MockClock {
    fn today(&self) -> NaiveDate {
        self.date
    }
    fn now(&self) -> DateTime<Local> {
        self.date
            .and_hms_opt(0, 0, 0)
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
        assert!(got == before || got == after, "today() drifted: {got} not in [{before}, {after}]");
    }

    #[test]
    fn mock_clock_returns_fixed_date() {
        let d = NaiveDate::from_ymd_opt(2026, 4, 23).unwrap();
        let clock = MockClock::new(d);
        assert_eq!(clock.today(), d);
        assert_eq!(clock.now().date_naive(), d);
    }
}
