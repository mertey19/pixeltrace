use crate::{cpu::*, isa::*};

fn machine(w: u32, a: u32, b: u32) -> Machine {
    let mut m = Machine::new(16);
    m.ram[16..20].copy_from_slice(&w.to_le_bytes());
    m.regs[1] = a;
    m.regs[2] = b;
    m
}
fn run(w: u32, a: u32, b: u32) -> Machine {
    let mut m = machine(w, a, b);
    m.step().unwrap();
    assert_eq!(m.stop, None, "{w:08x}");
    m
}
fn i(f: u32, n: i32, opcode: u32) -> u32 {
    ((n as u32) << 20) | (1 << 15) | (f << 12) | (3 << 7) | opcode
}

#[test]
fn fetch_and_memory() {
    let mut m = machine(0x12345678, 0, 0);
    assert_eq!(m.fetch(), Ok(0x12345678));
    assert_eq!(m.read(17, 1), Ok(0x56));
    assert_eq!(m.read(18, 2), Ok(0x1234));
    m.pc = 18;
    assert_eq!(m.fetch(), Err(Stop::Misaligned(18, 4)));
    m.pc = RAM as u32;
    assert_eq!(m.fetch(), Err(Stop::Bounds(m.pc, 4)));
    assert!(m.read(u32::MAX, 2).is_err());
}

#[test]
fn decoding() {
    assert_eq!(decode(i(0, -2048, 19)).unwrap().imm as i32, -2048);
    assert_eq!(disassemble(0x01180023, 0), "sb a7, 0(a6)");
    assert_eq!(decode(0xffdff06f).unwrap().imm as i32, -4);
    for word in [
        0x02000033,
        0,
        0xffff_ffff,
        0x100f,
        0x200073,
        0x02001013,
        0x1067,
    ] {
        assert!(decode(word).is_none());
    }
}

#[test]
fn alu_and_zero() {
    let a = 0xffff_fffe;
    for (f, expected) in [
        (0, 31),
        (0x40000, 0xffff_ffdd),
        (1, 0xffff_fffc),
        (2, 1),
        (3, 0),
        (4, 0xffff_ffdf),
        (5, 0x7fff_ffff),
        (0x40005, u32::MAX),
        (6, u32::MAX),
        (7, 32),
    ] {
        let w = (2 << 20) | (1 << 15) | (f << 12) | (3 << 7) | 0x33;
        assert_eq!(run(w, a, 33).regs[3], expected, "{f}");
    }
    for (f, n, expected) in [
        (0, 3, 1),
        (1, 31, 0),
        (2, -1, 1),
        (3, 2, 0),
        (4, -1, 1),
        (5, 31, 1),
        (5, 1055, u32::MAX),
        (6, 1, u32::MAX),
        (7, 15, 14),
    ] {
        assert_eq!(run(i(f, n, 19), a, 0).regs[3], expected);
    }
    assert_eq!(run(0x00100013, 0, 0).regs[0], 0);
    assert_eq!(run(0xab0001b7, 0, 0).regs[3], 0xab000000);
    assert_eq!(run(0xab000197, 0, 0).regs[3], 0xab000010);
    assert_eq!(run(0x0ff0000f, 0, 0).pc, 20);
}

#[test]
fn jumps_and_branches() {
    let m = run(0xffdff1ef, 0, 0);
    assert_eq!((m.regs[3], m.pc), (20, 12));
    let m = run(i(0, -4, 0x67), 13, 0);
    assert_eq!((m.regs[3], m.pc), (20, 8));
    for (f, take) in [
        (0, false),
        (1, true),
        (4, true),
        (5, false),
        (6, false),
        (7, true),
    ] {
        let w = 0xfe208ee3 | (f << 12); // -4
        assert_eq!(run(w, u32::MAX, 1).pc, if take { 12 } else { 20 });
        assert_eq!(
            run(w, 1, 1).pc,
            if matches!(f, 0 | 5 | 7) { 12 } else { 20 }
        );
    }
    assert_eq!(run(0x00208163, 1, 2).pc, 20); // untaken, misaligned target
}

#[test]
fn loads_stores() {
    for (f, result) in [
        (0, 0xffff_ff80),
        (1, 0xffff_8080),
        (2, 0x55668080),
        (4, 128),
        (5, 0x8080),
    ] {
        let mut m = machine(i(f, -4, 3), 36, 0);
        m.patch(32, 4, 0x55668080).unwrap();
        let d = m.step().unwrap();
        assert_eq!(m.regs[3], result);
        assert_eq!(d.access.unwrap().addr, 32);
    }
    for (f, result) in [(0, 0x78), (1, 0x5678), (2, 0x12345678)] {
        let m = run(0xfe208e23 | (f << 12), 36, 0x12345678);
        assert_eq!(m.read(32, 4), Ok(result));
    }
}

#[test]
fn precise_stops_are_reversible() {
    for (w, a, reason) in [
        (0x73, 0, Stop::Ecall),
        (0x100073, 0, Stop::Ebreak),
        (0, 0, Stop::Invalid(0)),
        (0x0020a023, 33, Stop::Misaligned(33, 4)),
        (0x0020a023, RAM as u32, Stop::Bounds(RAM as u32, 4)),
        (i(1, 0, 3), 33, Stop::Misaligned(33, 2)),
        (0x002001ef, 0, Stop::Misaligned(18, 4)),
        (i(0, 0, 0x67), 7, Stop::Misaligned(6, 4)),
        (0x0000a003, 1, Stop::Misaligned(1, 4)),
    ] {
        let mut m = machine(w, a, 0xdeadbeef);
        let before = m.clone();
        let d = m.step().unwrap();
        assert_eq!(m.stop, Some(reason));
        assert_eq!(m.ram, before.ram);
        assert_eq!(m.regs, before.regs);
        assert!(m.step().is_none());
        m.undo(&d);
        assert_eq!(m, before);
    }
}
