use crate::{
    cpu::{Machine, Stop},
    elf::{load, PIXELS},
    isa::{decode, Op},
    trace::*,
};
const BIN: &[u8] = include_bytes!("../programs/harbor.elf");
const RAW: &[u8] = include_bytes!("../programs/harbor.bin");
const PALETTE: &[u8] = include_bytes!("../programs/palette.bin");
const MAP: &str = include_str!("../programs/harbor.json");
const TARGET: usize = 64 * 128 + 63;

fn harbor() -> (Trace, u32) {
    let (m, meta) = load(BIN, MAP).unwrap();
    (Trace::new(m, meta.screen), meta.stride.unwrap())
}
fn finish(t: &mut Trace) {
    t.run(LIMIT, OFF, OFF, false);
    assert_eq!(t.machine.stop, Some(Stop::Ebreak));
}
#[test]
fn actual_overlap_and_byte_sources() {
    let (mut t, stride) = harbor();
    finish(&mut t);
    let m = load(BIN, MAP).unwrap().1;
    let source = m.source_data.unwrap();
    let reads: Vec<_> = t
        .events()
        .iter()
        .filter_map(|d| d.access.filter(|a| !a.write && a.addr != stride))
        .collect();
    assert_eq!(reads.len(), PIXELS);
    for (i, a) in reads.iter().enumerate() {
        assert_eq!(
            (a.addr, a.width, a.value),
            (source + i as u32, 1, RAW[i] as u32)
        );
    }
    assert_eq!(
        t.stats(),
        Stats {
            writes: 12288,
            unique: 12193,
            overlaps: 95,
            untouched: 95
        }
    );
    assert_eq!((0..PIXELS).filter(|&i| t.history(i).len() == 2).count(), 95);
    assert!(t.history(PIXELS - 1).is_empty());
    let ids = t.history(TARGET).to_vec();
    assert_eq!(ids.len(), 2);
    let a = t.events()[ids[0] as usize - 1];
    let b = t.events()[ids[1] as usize - 1];
    assert_ne!(ids[0], ids[1]);
    assert_eq!(a.pc, b.pc);
    assert_eq!(decode(a.word).unwrap().op, Op::Sb);
    assert!(m.line(a.pc).is_some());
    let first = RAW[64 * 128 + 127];
    let second = RAW[65 * 128];
    let color = |i: u8| &PALETTE[3 * i as usize..][..3];
    assert_eq!((first, second), (243, 241));
    assert_ne!(color(first), color(second));
    assert_ne!(color(first), color(RAW[TARGET]));
    assert_ne!(color(second), color(RAW[TARGET]));
    assert_eq!(a.access.unwrap().value, first as u32);
    assert_eq!(b.access.unwrap().old, first as u32);
    assert_eq!(b.access.unwrap().value, second as u32);
    t.seek(ids[0] as usize);
    assert_eq!(t.frame()[TARGET], first);
    assert_eq!(t.history(TARGET), &ids[..1]);
    t.back();
    assert!(t.history(TARGET).is_empty());
    finish(&mut t);
    assert_eq!(t.history(TARGET), ids);
}

#[test]
fn only_before_load_fixes_the_frame() {
    let (mut t, stride) = harbor();
    finish(&mut t);
    let old = t.machine.clone();
    let read = t.first_read(stride).unwrap();
    let lw = t.events()[read - 1];
    assert_eq!(decode(lw.word).unwrap().op, Op::Lw);
    t.seek(read);
    let mut late = t.fork(stride, 4, 128).unwrap();
    finish(&mut late);
    assert_eq!(late.frame(), &old.ram[t.screen as usize..][..PIXELS]);
    assert_eq!(late.machine.read(stride, 4), Ok(128));
    t.back();
    assert_eq!(t.machine.pc, lw.pc);
    let mut early = t.fork(stride, 4, 128).unwrap();
    assert!(early.events().last().unwrap().patch);
    early.back();
    assert_eq!(early.machine, t.machine);
    finish(&mut early);
    assert_eq!(
        early.stats(),
        Stats {
            writes: PIXELS,
            unique: PIXELS,
            overlaps: 0,
            untouched: 0
        }
    );
    assert_eq!(early.frame(), RAW);
    assert_eq!(
        early
            .frame()
            .iter()
            .zip(late.frame())
            .filter(|(a, b)| a != b)
            .count(),
        9210
    );
    assert_eq!(early.history(TARGET).len(), 1);
    let result = early.machine.clone();
    early.seek(0);
    finish(&mut early);
    assert_eq!(early.machine, result);
    for bad in [0, 129, u32::MAX] {
        let mut rejected = t.fork(stride, 4, bad).unwrap();
        finish(&mut rejected);
        assert_eq!(rejected.stats().writes, 0);
    }
    t.seek(t.end());
    assert_eq!(old, t.machine);
}

#[test]
fn post_halt_edit_is_replayable_and_has_no_cpu_write() {
    let (mut t, _) = harbor();
    finish(&mut t);
    let mut fork = t.fork(t.screen, 1, 255).unwrap();
    assert_eq!(fork.stats(), t.stats());
    assert_eq!(fork.frame()[0], 255);
    fork.back();
    assert_eq!(fork.machine, t.machine);
    fork.seek(0);
    finish(&mut fork);
    assert_eq!(fork.time(), t.time() + 1);
    assert_eq!(fork.frame()[0], 255);
}

#[test]
fn reverse_all_and_replay() {
    let (mut t, _) = harbor();
    let start = t.machine.clone();
    finish(&mut t);
    let end = t.machine.clone();
    let events = t.events().to_vec();
    for _ in 0..events.len() {
        t.back()
    }
    assert_eq!(t.machine, start);
    assert_eq!(t.events(), []);
    assert_eq!(t.stats().untouched, PIXELS);
    finish(&mut t);
    assert_eq!(t.machine, end);
    assert_eq!(t.events(), events);
    assert_eq!(t.end(), events.len());
}

#[test]
fn random_seeks_match_straight_execution() {
    let (mut t, _) = harbor();
    finish(&mut t);
    let mut seed = 7919u32;
    for _ in 0..24 {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        let k = (seed as usize) % t.end();
        let (mut flat, _) = harbor();
        flat.run(k, OFF, OFF, false);
        t.seek(k);
        assert_eq!(t.machine, flat.machine);
        assert_eq!(t.events(), flat.events());
        assert!((0..PIXELS).all(|px| t.history(px) == flat.history(px)));
    }
}

#[test]
fn same_value_and_wide_writes() {
    let (m, meta) = load(include_bytes!("../programs/repeat.elf"), "").unwrap();
    let mut repeat = Trace::new(m, meta.screen);
    finish(&mut repeat);
    let ids = repeat.history(17 * 128 + 42);
    assert_eq!(ids.len(), 2);
    let last = repeat.events()[ids[1] as usize - 1].access.unwrap();
    assert_eq!((last.old, last.value), (255, 255));
    let mut m = Machine::new(0);
    m.patch(0, 4, 0x0020a023).unwrap();
    m.regs[1] = 1024;
    m.regs[2] = 0x04030201;
    let mut wide = Trace::new(m, 1024);
    let mut patched = wide.fork(1024, 4, 0).unwrap();
    assert_eq!(patched.stats().writes, 0);
    assert_eq!(
        patched.run(5, OFF, 1027, false).as_deref(),
        Some("Watchpoint")
    );
    for i in 0..4 {
        assert_eq!(patched.history(i), [2]);
    }
    assert_eq!(patched.frame()[..4], [1, 2, 3, 4]);
    assert_eq!(wide.run(1, 0, OFF, false).as_deref(), Some("Breakpoint"));
    assert_eq!(wide.time(), 0);
    wide.run(1, 0, OFF, true);
    assert_eq!(wide.time(), 1);
    wide.back();
    assert_eq!(wide.stats().writes, 0);
}

#[test]
fn limit_and_invalid_instruction() {
    let mut t = Trace::new(Machine::new(0), 1024);
    t.step();
    assert_eq!(t.machine.stop, Some(Stop::Invalid(0)));
    t.back();
    assert_eq!(t.machine.stop, None);
    let mut m = Machine::new(0);
    m.patch(0, 4, 0x6f).unwrap();
    let mut looping = Trace::new(m, 1024);
    assert_eq!(
        looping.run(LIMIT + 1, OFF, OFF, false).as_deref(),
        Some("Trace limit reached")
    );
    assert_eq!(looping.time(), LIMIT);
    looping.back();
    assert!(looping.reason().is_none());
}

#[test]
fn halt_on_batch_boundary_replays_pending_edits() {
    let (mut t, _) = harbor();
    finish(&mut t);
    let halt = t.end();
    let histories: Vec<_> = (0..PIXELS).map(|p| t.history(p).to_vec()).collect();
    let addr = t.screen + PIXELS as u32 - 1;
    let value = t.frame()[PIXELS - 1] ^ 255;
    let one = t.fork(addr, 1, value.into()).unwrap();
    let two = one.fork(addr, 1, (value ^ 7).into()).unwrap();
    for (extra, mut trace) in [t, one, two].into_iter().enumerate() {
        let final_machine = trace.machine.clone();
        let stats = trace.stats();
        trace.seek(0);
        assert_eq!(
            trace.run(LIMIT, OFF, addr, false).as_deref(),
            Some("EBREAK")
        );
        assert_eq!(trace.time(), halt + extra);
        assert_eq!(trace.machine, final_machine);
        for batch in [768, 1, 767, 769, 4096] {
            for start in [halt - batch, halt - batch - 1, halt - batch + 1] {
                trace.seek(start);
                for _ in 0..5 {
                    let before = trace.time();
                    let reason = trace.run(batch, OFF, addr, false);
                    assert!(trace.time() - before <= batch);
                    if let Some(stop) = reason {
                        assert_eq!(stop, "EBREAK");
                        break;
                    }
                    assert!(trace.time() > before);
                }
                assert_eq!(trace.time(), halt + extra, "batch {batch}, start {start}");
                assert_eq!(trace.machine, final_machine);
                assert_eq!(trace.stats(), stats);
                assert!(histories
                    .iter()
                    .enumerate()
                    .all(|(p, ids)| trace.history(p) == ids));
                assert_eq!(trace.reason().as_deref(), Some("EBREAK"));
            }
        }
        trace.seek(halt);
        for _ in 0..extra {
            assert!(trace.reason().is_none());
            assert_eq!(trace.machine.stop, Some(Stop::Ebreak));
            assert!(trace.step());
            trace.back();
            assert!(trace.step());
        }
        assert!(!trace.step());
        assert_eq!(trace.machine, final_machine);
    }
}

#[test]
fn standalone_tiles_runs_without_map_or_optional_symbols() {
    let (m, meta) = load(include_bytes!("../programs/tiles.elf"), "").unwrap();
    assert!(meta.map.is_none() && meta.source_data.is_none() && meta.stride.is_none());
    let mut t = Trace::new(m, meta.screen);
    let bytes = t.allocated_bytes();
    finish(&mut t);
    assert!(t.allocated_bytes() > bytes);
    assert_eq!(t.stats().unique, PIXELS);
    for (p, &index) in t.frame().iter().enumerate() {
        assert_eq!(
            index,
            if ((p % 128 / 8) ^ (p / 128 / 8)) & 1 == 1 {
                243
            } else {
                44
            }
        );
    }
}

#[test]
fn long_trace_keeps_per_pixel_pages_bounded() {
    let mut m = Machine::new(0);
    m.regs[1] = 1024;
    m.patch(0, 4, 0x0020a023).unwrap(); // sw x2, 0(x1)
    m.patch(4, 4, 0xffdff06f).unwrap(); // jal x0, -4
    let mut trace = Trace::new(m, 1024);
    assert_eq!(
        trace.run(LIMIT, OFF, OFF, false).as_deref(),
        Some("Trace limit reached")
    );
    assert_eq!(trace.history(0).len(), LIMIT / 2);
    assert!(trace.allocated_bytes() < 48 * 1024 * 1024);
    assert!(trace.fork(0, 1, 0).is_err());
}
