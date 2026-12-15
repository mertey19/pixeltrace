use crate::{
    cpu::{Delta, Machine, RAM},
    elf::PIXELS,
};
use serde::Serialize;
use std::mem::size_of;

pub const PERIOD: usize = 4096;
pub const LIMIT: usize = 250_000;
pub const OFF: u32 = u32::MAX;

#[derive(Default, Debug, Eq, PartialEq, Serialize)]
pub struct Stats {
    pub writes: usize,
    pub unique: usize,
    pub overlaps: usize,
    pub untouched: usize,
}

pub struct Trace {
    pub machine: Machine,
    pub screen: u32,
    // A cursor counts applied events. ID k names events[k-1].
    cursor: usize,
    events: Vec<Delta>,
    checkpoints: Vec<Machine>,
    pixels: Vec<Vec<u32>>,
}

impl Trace {
    pub fn new(machine: Machine, screen: u32) -> Self {
        Self {
            checkpoints: vec![machine.clone()],
            machine,
            screen,
            cursor: 0,
            events: vec![],
            pixels: vec![vec![]; PIXELS],
        }
    }
    pub fn time(&self) -> usize {
        self.cursor
    }
    pub fn end(&self) -> usize {
        self.events.len()
    }
    pub fn events(&self) -> &[Delta] {
        &self.events[..self.cursor]
    }
    pub fn recorded(&self) -> &[Delta] {
        &self.events
    }
    pub fn frame(&self) -> &[u8] {
        &self.machine.ram[self.screen as usize..][..PIXELS]
    }
    pub fn history(&self, offset: usize) -> &[u32] {
        let Some(ids) = self.pixels.get(offset) else {
            return &[];
        };
        &ids[..ids.partition_point(|&id| id as usize <= self.cursor)]
    }
    pub fn stats(&self) -> Stats {
        let mut s = Stats::default();
        for i in 0..PIXELS {
            let n = self.history(i).len();
            s.writes += n;
            if n == 0 {
                s.untouched += 1
            } else {
                s.unique += 1
            }
            if n > 1 {
                s.overlaps += 1
            }
        }
        s
    }
    pub fn first_read(&self, addr: u32) -> Option<usize> {
        self.events
            .iter()
            .position(|d| d.access.is_some_and(|a| !a.write && a.contains(addr)))
            .map(|k| k + 1)
    }
    fn append(&mut self, d: Delta) {
        debug_assert_eq!(self.cursor, self.events.len());
        self.cursor += 1;
        if let Some(m) = d.access.filter(|a| a.write && !d.patch) {
            for i in 0..m.width {
                let off = (m.addr + i as u32).wrapping_sub(self.screen) as usize;
                if let Some(ids) = self.pixels.get_mut(off) {
                    ids.push(self.cursor as u32);
                }
            }
        }
        self.events.push(d);
        if self.cursor.is_multiple_of(PERIOD) {
            self.checkpoints.push(self.machine.clone())
        }
    }
    // Replay consumes the immutable future and never appends to its indexes.
    fn replay(&mut self) {
        let event = self.events[self.cursor];
        let actual = if event.patch {
            let a = event.access.unwrap();
            self.machine.patch(a.addr, a.width, a.value).unwrap()
        } else {
            self.machine.step().unwrap()
        };
        debug_assert_eq!(actual, event);
        self.cursor += 1;
    }
    pub fn step(&mut self) -> bool {
        if self.cursor < self.end() {
            self.replay();
            return true;
        }
        if self.cursor >= LIMIT {
            return false;
        }
        let Some(d) = self.machine.step() else {
            return false;
        };
        self.append(d);
        true
    }
    pub fn back(&mut self) {
        if self.cursor > 0 {
            self.cursor -= 1;
            self.machine.undo(&self.events[self.cursor]);
        }
    }
    pub fn seek(&mut self, position: usize) {
        let target = position.min(self.end());
        let cp = target / PERIOD;
        if target < self.cursor && self.cursor - target <= 64 {
            while self.cursor > target {
                self.back()
            }
            return;
        }
        if target < self.cursor || cp * PERIOD > self.cursor {
            self.machine.clone_from(&self.checkpoints[cp]);
            self.cursor = cp * PERIOD;
        }
        while self.cursor < target {
            self.replay()
        }
    }
    pub fn fork(&self, addr: u32, width: u8, value: u32) -> Result<Self, String> {
        if self.cursor >= LIMIT {
            return Err("Trace limit reached".into());
        }
        if !matches!(width, 1 | 2 | 4) || value > (u32::MAX >> (32 - width * 8)) {
            return Err("Value does not fit the selected width".into());
        }
        let mut branch = Self {
            machine: self.machine.clone(),
            screen: self.screen,
            cursor: self.cursor,
            events: self.events().to_vec(),
            checkpoints: self.checkpoints[..=self.cursor / PERIOD].to_vec(),
            pixels: (0..PIXELS).map(|i| self.history(i).to_vec()).collect(),
        };
        let patch = branch
            .machine
            .patch(addr, width, value)
            .map_err(|e| e.to_string())?;
        branch.append(patch);
        Ok(branch)
    }
    fn next_is_patch(&self) -> bool {
        self.events.get(self.cursor).is_some_and(|d| d.patch)
    }
    // A halted machine may still have debugger events to play. Only the
    // end of the recorded branch is a terminal result for the worker.
    pub fn reason(&self) -> Option<String> {
        if self.cursor >= LIMIT {
            Some("Trace limit reached".into())
        } else if self.next_is_patch() {
            None
        } else {
            self.machine.stop.map(|s| s.to_string())
        }
    }
    pub fn run(&mut self, count: usize, brk: u32, watch: u32, skip_first: bool) -> Option<String> {
        for n in 0..count {
            // A user can edit RAM at a halt. Replay the edit even though
            // the CPU cannot retire any more instructions on this branch.
            let next_is_patch = self.next_is_patch();
            if (self.machine.stop.is_some() && !next_is_patch) || self.cursor == LIMIT {
                break;
            }
            if !next_is_patch && self.machine.pc == brk && !(skip_first && n == 0) {
                return Some("Breakpoint".into());
            }
            if !self.step() {
                break;
            }
            let d = self.events[self.cursor - 1];
            if !d.patch && d.access.is_some_and(|a| a.write && a.contains(watch)) {
                return Some("Watchpoint".into());
            }
        }
        self.reason()
    }
    // Count the live buffers as well as spare Vec capacity. Shared ELF
    // metadata, allocator bookkeeping and the JS view are outside this total.
    pub fn allocated_bytes(&self) -> usize {
        size_of::<Self>()
            + self.machine.ram.capacity()
            + self.events.capacity() * size_of::<Delta>()
            + self.checkpoints.capacity() * size_of::<Machine>()
            + self
                .checkpoints
                .iter()
                .map(|m| m.ram.capacity())
                .sum::<usize>()
            + self.pixels.capacity() * size_of::<Vec<u32>>()
            + self
                .pixels
                .iter()
                .map(|p| p.capacity() * size_of::<u32>())
                .sum::<usize>()
    }
    // Logical, initialized storage. Excludes Vec spare capacity, allocator and live machine.
    pub fn trace_bytes(&self) -> usize {
        self.end() * size_of::<Delta>()
            + self.checkpoints.len() * (size_of::<Machine>() + RAM)
            + self.pixels.len() * size_of::<Vec<u32>>()
            + self
                .pixels
                .iter()
                .map(|v| v.len() * size_of::<u32>())
                .sum::<usize>()
    }
}
