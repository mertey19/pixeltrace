use pixeltrace::{
    elf,
    trace::{Trace, LIMIT, OFF},
};
use std::{hint::black_box, time::Instant};

fn main() {
    let (machine, meta) = elf::load(
        include_bytes!("../programs/harbor.elf"),
        include_str!("../programs/harbor.json"),
    )
    .unwrap();
    let mut t = Trace::new(machine, meta.screen);
    t.run(LIMIT, OFF, OFF, false);
    let n = t.end();
    println!("Events incl. halt: {n}, logical bytes: {}", t.trace_bytes());
    let r = t.first_read(meta.stride.unwrap()).unwrap();
    println!("stride read #{r}");
    let ids = t.history(8255);
    for &id in ids {
        let d = t.events()[id as usize - 1];
        let a = d.access.unwrap();
        println!(
            "#{id} PC {:#x}, C {:?}, {} -> {}",
            d.pc,
            meta.line(d.pc),
            a.old,
            a.value
        );
    }
    let original = t.frame().to_vec();
    t.seek(r - 1);
    let mut fork = t.fork(meta.stride.unwrap(), 4, 128).unwrap();
    fork.run(LIMIT, OFF, OFF, false);
    println!(
        "Changed pixels: {}, corrected target: {}",
        original
            .iter()
            .zip(fork.frame())
            .filter(|(a, b)| a != b)
            .count(),
        fork.frame()[8255]
    );
    let mut elapsed = Vec::new();
    for _ in 0..101 {
        t.seek(n);
        let start = Instant::now();
        for _ in 0..n {
            t.back()
        }
        black_box(&t);
        elapsed.push(start.elapsed().as_nanos());
    }
    elapsed.sort();
    println!("Median full undo (101 runs): {} ns", elapsed[50]);
    let mut seek = Vec::new();
    let mut seed = 7u32;
    for _ in 0..1001 {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        let target = seed as usize % n;
        let start = Instant::now();
        t.seek(target);
        black_box(&t);
        seek.push(start.elapsed().as_nanos());
    }
    seek.sort();
    println!("Median random seek (1001 runs): {} ns", seek[500]);
}
