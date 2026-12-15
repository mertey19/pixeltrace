//! Narrow, checked ELF32 loader for little-endian, identity-mapped executables.
use crate::cpu::{Machine, RAM};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::ops::Range;

pub const PIXELS: usize = 128 * 96;
type Checked<T> = Result<T, &'static str>;

#[derive(Deserialize, Serialize, Clone)]
pub struct SourceMap {
    pub sha256: String,
    pub file: String,
    pub source: String,
    pub rows: Vec<(u32, u32, u32)>,
}
#[derive(Clone)]
pub struct Meta {
    pub text: Range<u32>,
    pub screen: u32,
    pub stride: Option<u32>,
    pub source_data: Option<u32>,
    pub map: Option<SourceMap>,
}
impl Meta {
    pub fn line(&self, pc: u32) -> Option<u32> {
        self.map
            .as_ref()?
            .rows
            .iter()
            .find(|&&(a, b, _)| a <= pc && pc < b)
            .map(|r| r.2)
    }
}

fn slice(data: &[u8], at: usize, n: usize) -> Checked<&[u8]> {
    data.get(at..at.checked_add(n).ok_or("Offset overflow")?)
        .ok_or("Truncated ELF")
}
fn word(data: &[u8], at: usize) -> Checked<u32> {
    Ok(u32::from_le_bytes(slice(data, at, 4)?.try_into().unwrap()))
}
fn half(data: &[u8], at: usize) -> Checked<usize> {
    Ok(u16::from_le_bytes(slice(data, at, 2)?.try_into().unwrap()) as usize)
}
fn range(start: u32, size: u32) -> Checked<Range<u32>> {
    let end = start.checked_add(size).ok_or("Virtual address overflow")?;
    if end > RAM as u32 {
        return Err("Segment outside RAM");
    }
    Ok(start..end)
}
fn inside(a: &Range<u32>, b: &Range<u32>) -> bool {
    a.start >= b.start && a.end <= b.end
}

pub fn load(data: &[u8], map_json: &str) -> Checked<(Machine, Meta)> {
    if slice(data, 0, 7)? != b"\x7fELF\x01\x01\x01"
        || half(data, 16)? != 2
        || half(data, 18)? != 243
        || word(data, 20)? != 1
        || half(data, 40)? != 52
        || half(data, 42)? != 32
        || half(data, 46)? != 40
    {
        return Err("Expected a RISC-V ELF32 little-endian executable");
    }
    let entry = word(data, 24)?;
    let mut machine = Machine::new(entry);
    let mut segments: Vec<(Range<u32>, u32)> = Vec::new();
    let ph = slice(data, word(data, 28)? as usize, half(data, 44)? * 32)?;
    for p in ph.as_chunks::<32>().0 {
        if word(p, 0)? != 1 {
            continue;
        }
        let off = word(p, 4)?;
        let base = word(p, 8)?;
        let len = word(p, 16)?;
        let size = word(p, 20)?;
        let align = word(p, 28)?;
        if len > size || (align > 1 && (!align.is_power_of_two() || off % align != base % align)) {
            return Err("Bad segment sizes or alignment");
        }
        let dest = range(base, size)?;
        if segments
            .iter()
            .any(|(r, _)| r.start < dest.end && dest.start < r.end)
        {
            return Err("Overlapping segments");
        }
        let bytes = slice(data, off as usize, len as usize)?;
        let mem = &mut machine.ram[dest.start as usize..dest.end as usize];
        mem[..bytes.len()].copy_from_slice(bytes);
        mem[bytes.len()..].fill(0);
        segments.push((dest, word(p, 24)?));
    }
    let mapped = |r: &Range<u32>, flag: u32| {
        segments
            .iter()
            .any(|(seg, f)| inside(r, seg) && f & flag == flag)
    };
    if entry % 4 != 0 || !mapped(&range(entry, 4)?, 1) {
        return Err("Invalid entry point");
    }

    let sh = slice(data, word(data, 32)? as usize, half(data, 48)? * 40)?;
    let section = |idx: usize| slice(sh, idx.checked_mul(40).ok_or("Bad section index")?, 40);
    let section_bytes = |s: &[u8]| slice(data, word(s, 16)? as usize, word(s, 20)? as usize);
    let mut text = None;
    let (mut screen, mut stride, mut source_data) = (None, None, None);
    for s in sh.as_chunks::<40>().0 {
        let kind = word(s, 4)?;
        if kind == 1 && word(s, 8)? & 6 == 6 {
            let r = range(word(s, 12)?, word(s, 20)?)?;
            if !mapped(&r, 1)
                || r.start % 4 != 0
                || r.end % 4 != 0
                || section_bytes(s)? != &machine.ram[r.start as usize..r.end as usize]
            {
                return Err("Invalid text");
            }
            if r.contains(&entry) {
                text = Some(r)
            }
        }
        if kind != 2 {
            continue;
        }
        let strings = section(word(s, 24)? as usize)?;
        if word(strings, 4)? != 3 || word(s, 36)? != 16 || word(s, 20)? % 16 != 0 {
            return Err("Bad symbol table");
        }
        let names = section_bytes(strings)?;
        for sym in section_bytes(s)?.as_chunks::<16>().0 {
            if half(sym, 14)? == 0 {
                continue;
            }
            let name = names
                .get(word(sym, 0)? as usize..)
                .ok_or("Bad symbol name")?;
            let name = &name[..name
                .iter()
                .position(|&b| b == 0)
                .ok_or("Unterminated name")?];
            let (target, len, flag) = match name {
                b"framebuffer" => (&mut screen, PIXELS as u32, 2),
                b"stride" => (&mut stride, 4, 2),
                b"harbor" => (&mut source_data, PIXELS as u32, 4),
                _ => continue,
            };
            let base = word(sym, 4)?;
            let sec = section(half(sym, 14)?)?;
            let r = range(base, len)?;
            if target.is_some()
                || word(sym, 8)? != len
                || !mapped(&r, flag)
                || !inside(&r, &range(word(sec, 12)?, word(sec, 20)?)?)
                || (name == b"stride" && base % 4 != 0)
            {
                return Err("Invalid symbol extent");
            }
            *target = Some(base);
        }
    }
    let text = text.ok_or("Missing executable section")?;
    let map = serde_json::from_str::<SourceMap>(map_json)
        .ok()
        .filter(|m| {
            let count = m.source.lines().count() as u32;
            m.sha256 == format!("{:x}", Sha256::digest(data))
                && m.rows.iter().all(|&(a, b, line)| {
                    a < b && inside(&(a..b), &text) && line > 0 && line <= count
                })
        });
    Ok((
        machine,
        Meta {
            text,
            screen: screen.ok_or("Missing framebuffer")?,
            stride,
            source_data,
            map,
        },
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    const BIN: &[u8] = include_bytes!("../programs/harbor.elf");
    const MAP: &str = include_str!("../programs/harbor.json");
    #[test]
    fn loads_segments_and_binds_lines() {
        let (mut m, meta) = load(BIN, MAP).unwrap();
        assert!(meta.map.is_some());
        assert!(m.ram[meta.screen as usize..][..PIXELS]
            .iter()
            .all(|b| *b == 0));
        assert_eq!(m.read(meta.stride.unwrap(), 4), Ok(127));
        assert!(load(BIN, include_str!("../programs/repeat.json"))
            .unwrap()
            .1
            .map
            .is_none());
        let mut stores = 0;
        let mut loads = 0;
        for _ in 0..120000 {
            let Some(d) = m.step() else { break };
            if let Some(a) = d.access {
                if Some(a.addr) == meta.stride {
                    assert_eq!((a.width, a.write), (4, false));
                    assert!(meta.line(d.pc).is_some());
                    loads += 1;
                } else if a.write {
                    assert_eq!(a.width, 1);
                    stores += 1;
                }
            }
        }
        assert_eq!((loads, stores), (1, PIXELS));
        assert_eq!(m.stop, Some(crate::cpu::Stop::Ebreak));
    }
    #[test]
    fn rejects_bad_elf() {
        for n in [0, 6, 23, 51, 128, BIN.len() - 1] {
            assert!(load(&BIN[..n], MAP).is_err())
        }
        let ph = word(BIN, 28).unwrap() as usize;
        for off in [
            0,
            4,
            16,
            18,
            24,
            28,
            32,
            40,
            ph + 4,
            ph + 8,
            ph + 16,
            ph + 20,
            ph + 28,
        ] {
            let mut b = BIN.to_vec();
            b[off..off + 4].fill(255);
            assert!(load(&b, MAP).is_err(), "offset {off}");
        }
    }
}
