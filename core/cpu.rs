use crate::isa::{decode, Instruction, Op::*};
use std::fmt;

pub const RAM: usize = 128 * 1024;
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stop {
    Ecall,
    Ebreak,
    Invalid(u32),
    Misaligned(u32, u8),
    Bounds(u32, u8),
}
impl fmt::Display for Stop {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match *self {
            Stop::Ecall => f.write_str("ECALL"),
            Stop::Ebreak => f.write_str("EBREAK"),
            Stop::Invalid(w) => write!(f, "Unsupported instruction 0x{w:08x}"),
            Stop::Misaligned(a, n) => write!(f, "Misaligned {n}-byte access at 0x{a:08x}"),
            Stop::Bounds(a, n) => write!(f, "Outside RAM: {n} bytes at 0x{a:08x}"),
        }
    }
}

#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Machine {
    pub pc: u32,
    pub regs: [u32; 32],
    pub ram: Vec<u8>,
    pub stop: Option<Stop>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Access {
    pub addr: u32,
    pub width: u8,
    pub write: bool,
    pub old: u32,
    pub value: u32,
}
impl Access {
    pub fn contains(self, addr: u32) -> bool {
        addr.wrapping_sub(self.addr) < self.width as u32
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Delta {
    pub pc: u32,
    pub word: u32,
    pub old_stop: Option<Stop>,
    pub reg: Option<(u8, u32)>,
    pub access: Option<Access>,
    pub patch: bool,
}

impl Machine {
    pub fn new(pc: u32) -> Self {
        Self {
            pc,
            regs: [0; 32],
            ram: vec![0; RAM],
            stop: None,
        }
    }

    pub fn read(&self, addr: u32, width: u8) -> Result<u32, Stop> {
        if !matches!(width, 1 | 2 | 4) || addr > (RAM - width as usize) as u32 {
            return Err(Stop::Bounds(addr, width));
        }
        if addr & (width as u32 - 1) != 0 {
            return Err(Stop::Misaligned(addr, width));
        }
        let mut buf = [0; 4];
        let a = addr as usize;
        buf[..width as usize].copy_from_slice(&self.ram[a..a + width as usize]);
        Ok(u32::from_le_bytes(buf))
    }
    pub fn fetch(&self) -> Result<u32, Stop> {
        self.read(self.pc, 4)
    }

    fn put(&mut self, addr: u32, width: u8, value: u32) {
        let a = addr as usize;
        self.ram[a..a + width as usize].copy_from_slice(&value.to_le_bytes()[..width as usize])
    }

    fn write(&mut self, addr: u32, width: u8, value: u32) -> Result<Access, Stop> {
        let old = self.read(addr, width)?;
        let value = value & (u32::MAX >> (32 - width * 8));
        self.put(addr, width, value);
        Ok(Access {
            addr,
            width,
            write: true,
            old,
            value,
        })
    }

    fn delta(&self) -> Delta {
        Delta {
            pc: self.pc,
            word: 0,
            old_stop: self.stop,
            reg: None,
            access: None,
            patch: false,
        }
    }
    pub fn patch(&mut self, addr: u32, width: u8, value: u32) -> Result<Delta, Stop> {
        let mut d = self.delta();
        d.access = Some(self.write(addr, width, value)?);
        d.patch = true;
        Ok(d)
    }
    pub fn step(&mut self) -> Option<Delta> {
        if self.stop.is_some() {
            return None;
        }
        let mut d = self.delta();
        let result = self.fetch().and_then(|w| {
            d.word = w;
            let ins = decode(w).ok_or(Stop::Invalid(w))?;
            self.execute(ins, &mut d)
        });
        if let Err(stop) = result {
            self.stop = Some(stop)
        }
        Some(d)
    }

    fn execute(&mut self, ins: Instruction, d: &mut Delta) -> Result<(), Stop> {
        let Instruction {
            op,
            rd,
            rs1,
            rs2,
            imm: i,
        } = ins;
        let a = self.regs[rs1 as usize];
        let b = self.regs[rs2 as usize];
        let link = self.pc.wrapping_add(4);
        let mut next = link;
        let addr = a.wrapping_add(i);
        let signed = a as i32;
        let result = match op {
            Lui => Some(i),
            Auipc => Some(self.pc.wrapping_add(i)),
            Jal | Jalr => {
                next = if op == Jal {
                    self.pc.wrapping_add(i)
                } else {
                    addr & !1
                };
                Some(link)
            }
            Beq | Bne | Blt | Bge | Bltu | Bgeu => {
                let taken = match op {
                    Beq => a == b,
                    Bne => a != b,
                    Blt => signed < (b as i32),
                    Bge => signed >= b as i32,
                    Bltu => a < b,
                    _ => a >= b,
                };
                if taken {
                    next = self.pc.wrapping_add(i);
                }
                None
            }
            Lb | Lbu | Lh | Lhu | Lw => {
                let width = match op {
                    Lb | Lbu => 1,
                    Lh | Lhu => 2,
                    _ => 4,
                };
                let value = self.read(addr, width)?;
                d.access = Some(Access {
                    addr,
                    width,
                    write: false,
                    old: value,
                    value,
                });
                Some(match op {
                    Lb => value as i8 as u32,
                    Lh => value as i16 as u32,
                    _ => value,
                })
            }
            Sb | Sh | Sw => {
                let width = match op {
                    Sb => 1,
                    Sh => 2,
                    _ => 4,
                };
                d.access = Some(self.write(addr, width, b)?);
                None
            }
            Addi => Some(addr),
            Slti => Some((signed < (i as i32)) as u32),
            Sltiu => Some((a < i) as u32),
            Xori => Some(a ^ i),
            Ori => Some(a | i),
            Andi => Some(a & i),
            Slli => Some(a << i),
            Srli => Some(a >> i),
            Srai => Some((signed >> i) as u32),
            Add => Some(a.wrapping_add(b)),
            Sub => Some(a.wrapping_sub(b)),
            Sll => Some(a.wrapping_shl(b)),
            Slt => Some((signed < (b as i32)) as u32),
            Sltu => Some((a < b) as u32),
            Xor => Some(a ^ b),
            Srl => Some(a.wrapping_shr(b)),
            Sra => Some(signed.wrapping_shr(b) as u32),
            Or => Some(a | b),
            And => Some(a & b),
            Fence => None,
            Ebreak => return Err(Stop::Ebreak),
            Ecall => return Err(Stop::Ecall),
        };
        // Only taken control transfers can misalign next. No link register is
        // committed until the target passes this check.
        if next & 3 != 0 {
            return Err(Stop::Misaligned(next, 4));
        }
        if let Some(value) = result {
            if rd != 0 {
                d.reg = Some((rd, self.regs[rd as usize]));
                self.regs[rd as usize] = value;
            }
        }
        self.pc = next;
        Ok(())
    }

    pub fn undo(&mut self, d: &Delta) {
        if let Some(access) = d.access.filter(|m| m.write) {
            self.put(access.addr, access.width, access.old);
        }
        if let Some((r, v)) = d.reg {
            self.regs[r as usize] = v;
        }
        self.pc = d.pc;
        self.stop = d.old_stop;
    }
}
